import { useRef, useState, type FormEvent } from "react";
import {
  expenseCategories,
  settlementTotals,
  validateTripSettlement,
  type TripSettlementInput,
} from "../../../shared/src/trip-settlement";
import { sameFuelLine, settlementFuelLines } from "../../../shared/src/trip-fuel";
import type { TripCase } from "../trip-reviews";

const mxn = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN",
});
const money = (cents: number) => mxn.format(cents / 100);
type FormProps = {
  item: TripCase;
  error: string;
  onSubmit: (input: TripSettlementInput) => Promise<boolean>;
};

export function TripSettlementSummary({ item }: { item: TripCase }) {
  if (!item.settlement) return null;
  return (
    <SettlementSummary
      input={item.settlement}
      driver={item.driverName}
      submitted
    />
  );
}

function SettlementSummary({
  input,
  driver,
  submitted = false,
}: {
  input: TripSettlementInput;
  driver: string;
  submitted?: boolean;
}) {
  const totals = settlementTotals(input);
  return (
    <section className="trip-inspection-detail">
      <h3>
        {submitted
          ? "Liquidación enviada · Pendiente de validación administrativa"
          : "Revisa antes de enviar"}
      </h3>
      <p>
        {totals.kilometers} km · {totals.loadedLiters} L cargados · Anticipo:{" "}
        {money(input.advanceCents)}
      </p>
      <p>
        Gastos: {money(totals.expenses)} · Combustible efectivo:{" "}
        {money(totals.fuelCash)} · Combustible crédito:{" "}
        {money(totals.fuelCredit)}
      </p>
      <p>Importe del viaje: {money(input.tripValueCents)}</p>
      {[
        { label: driver, rate: input.operatorRateBps, totals: totals.primary },
        ...(input.secondOperator && totals.secondary
          ? [
              {
                label: input.secondOperator.name,
                rate: input.secondOperator.rateBps,
                totals: totals.secondary,
              },
            ]
          : []),
      ].map(({ label, rate, totals: row }, i) => (
        <div className="trip-inspection-detail" key={i}>
          <strong>
            {label} · {rate / 100}%
          </strong>
          <p>
            Comisión: {money(row.commission)} ·{" "}
            {row.balance < 0 ? "Gasto por conciliar" : "Sobrante de viáticos"}:{" "}
            {money(Math.abs(row.balance))}
          </p>
          <p>
            <strong>
              {row.payout < 0
                ? "Saldo por conciliar"
                : "Neto calculado a pagar"}
              : {money(Math.abs(row.payout))}
            </strong>
          </p>
        </div>
      ))}
      {totals.fuelPurchasedCentsPerKm !== null && input.fuel.length > 0 && (
        <p>
          Combustible comprado por km: {money(totals.fuelPurchasedCentsPerKm)}.
          No mide el consumo real de la unidad.
        </p>
      )}
      {input.fuel.map((v, i) => (
        <p key={i}>
          {v.station} · {v.odometer} km · {v.liters} L · {money(v.cents)} ·{" "}
          {money(v.cents / v.liters)}/L ·{" "}
          {v.payment === "cash" ? "Efectivo" : "Crédito"} ·{" "}
          {v.fullTank ? "Tanque lleno" : "Carga parcial"}
        </p>
      ))}
      {input.expenses.map((v, i) => (
        <p key={i}>
          {v.category} · {money(v.cents)}
          {v.note && " · " + v.note}
        </p>
      ))}
      <small>El sistema calcula el neto; no registra ni ejecuta el pago.</small>
    </section>
  );
}

export function TripSettlementForm({ item, error, onSubmit }: FormProps) {
  const registeredFuel = settlementFuelLines(item);
  const [fuel, setFuel] = useState<number[]>([]);
  const [expenses, setExpenses] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);
  const [hasSecond, setHasSecond] = useState(false);
  const [preview, setPreview] = useState<TripSettlementInput | null>(null);
  const [localError, setLocalError] = useState("");
  const id = useRef(0);
  function funding(name: string, includeCredit = false) {
    return (
      <select name={name} defaultValue={includeCredit ? "cash" : "primary"}>
        {includeCredit && <option value="credit">Crédito</option>}
        <option value="cash">
          {includeCredit ? "Efectivo, fuera de viáticos" : "Fuera de viáticos"}
        </option>
        <option value="primary">Viáticos de {item.driverName}</option>
        {hasSecond && (
          <option value="secondary">Viáticos del segundo operador</option>
        )}
      </select>
    );
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const data = new FormData(event.currentTarget);
    const raw = (name: string) => String(data.get(name) ?? "");
    const number = (name: string) => Number(raw(name));
    const cents = (name: string) => Math.round(number(name) * 100);
    const owner = (name: string) => {
      const value = raw(name);
      return value === "primary" || value === "secondary" ? value : undefined;
    };
    const payload: TripSettlementInput = {
      startKm: number("startKm"),
      endKm: number("endKm"),
      advanceCents: cents("advance"),
      tripValueCents: cents("tripValue"),
      operatorRateBps: cents("rate"),
      ...(hasSecond
        ? {
            secondOperator: {
              name: raw("secondName").trim(),
              rateBps: cents("secondRate"),
              advanceCents: cents("secondAdvance"),
            },
          }
        : {}),
      expenses: expenses.map((key) => ({
        category: raw(
          "category" + key,
        ) as TripSettlementInput["expenses"][number]["category"],
        cents: cents("expense" + key),
        note: raw("note" + key).trim(),
        advanceOwner: owner("expenseOwner" + key),
      })),
      fuel: fuel.map((key) => ({
        odometer: number("odo" + key),
        liters: number("liters" + key),
        cents: cents("fuelAmount" + key),
        station: raw("station" + key).trim(),
        payment: raw("payment" + key) === "credit" ? "credit" : "cash",
        fullTank: raw("tank" + key) === "full",
        advanceOwner: owner("payment" + key),
      })),
    };
    try {
      if (payload.fuel.some((row, i) => [...registeredFuel, ...payload.fuel.slice(0, i)].some((other) => sameFuelLine(row, other))))
        throw new Error("Las cargas registradas durante el viaje ya se incluyen. Elimina las duplicadas.");
      validateTripSettlement({ ...payload, fuel: [...registeredFuel, ...payload.fuel] });
      setLocalError("");
    } catch (error) {
      setPreview(null);
      setLocalError((error as Error).message);
      return;
    }
    if (!preview) {
      setPreview(payload);
      return;
    }
    setSaving(true);
    try {
      await onSubmit(payload);
    } finally {
      setSaving(false);
    }
  }
  return (
    <form
      onSubmit={submit}
      onChange={() => {
        setPreview(null);
        setLocalError("");
      }}
    >
      <p className="modal-description">
        {item.fleetNumber} · {item.detail?.destination || item.number}. Captura
        los gastos y cargas de este viaje. El sobrante de viáticos se resta de
        la comisión del operador.
      </p>
      {(error || localError) && (
        <div className="notice error" role="alert">
          {localError || error}
        </div>
      )}
      <div className="field-grid">
        <label className="field">
          Km inicial
          <input
            type="number"
            min="0"
            max="1000000000"
            step="1"
            required
            name="startKm"
            defaultValue={item.pre?.odometer}
            readOnly={item.pre?.odometer !== undefined}
          />
        </label>
        <label className="field">
          Km final
          <input
            type="number"
            min="0"
            max="1000000000"
            step="1"
            required
            name="endKm"
            defaultValue={item.post?.odometer}
            readOnly={item.post?.odometer !== undefined}
          />
        </label>
        <label className="field full">
          Importe del viaje (MXN)
          <input
            type="number"
            inputMode="decimal"
            min=".01"
            max="1000000"
            step=".01"
            name="tripValue"
            required
          />
        </label>
        <label className="field">
          Porcentaje de {item.driverName}
          <input
            type="number"
            inputMode="decimal"
            min="0"
            max="100"
            step=".01"
            name="rate"
            placeholder="Ej. 16 o 10"
            required
          />
        </label>
        <label className="field">
          Anticipo de {item.driverName} (MXN)
          <input
            type="number"
            inputMode="decimal"
            min="0"
            max="1000000"
            step=".01"
            name="advance"
            required
          />
        </label>
        <label className="field full">
          <span>
            <input
              type="checkbox"
              checked={hasSecond}
              onChange={(event) => setHasSecond(event.target.checked)}
            />{" "}
            Viajó un segundo operador
          </span>
        </label>
        {hasSecond && (
          <>
            <label className="field full">
              Nombre del segundo operador
              <input name="secondName" maxLength={120} required />
            </label>
            <label className="field">
              Porcentaje del segundo operador
              <input
                type="number"
                inputMode="decimal"
                min="0"
                max="100"
                step=".01"
                name="secondRate"
                required
              />
            </label>
            <label className="field">
              Anticipo del segundo operador (MXN)
              <input
                type="number"
                inputMode="decimal"
                min="0"
                max="1000000"
                step=".01"
                name="secondAdvance"
                required
              />
            </label>
          </>
        )}
      </div>
      <h3>Gastos del viaje</h3>
      <p className="modal-description">
        No anotes combustible como otro gasto. Regístralo abajo.
      </p>
      {expenses.map((key, n) => (
        <fieldset className="trip-inspection-detail" key={key}>
          <legend>Gasto {n + 1}</legend>
          <div className="field-grid">
            <label className="field">
              Categoría
              <select name={"category" + key}>
                {expenseCategories.map((category) => (
                  <option key={category}>{category}</option>
                ))}
              </select>
            </label>
            <label className="field">
              Importe (MXN)
              <input
                name={"expense" + key}
                type="number"
                inputMode="decimal"
                min=".01"
                max="1000000"
                step=".01"
                required
              />
            </label>
            <label className="field">
              Pagado con {funding("expenseOwner" + key)}
            </label>
            <label className="field full">
              Concepto o nota
              <input name={"note" + key} maxLength={200} />
            </label>
          </div>
          <button
            type="button"
            className="text-button"
            onClick={() => {
              setPreview(null);
              setExpenses((v) => v.filter((k) => k !== key));
            }}
          >
            Quitar gasto {n + 1}
          </button>
        </fieldset>
      ))}
      <button
        type="button"
        className="button secondary"
        disabled={saving || expenses.length >= 30}
        onClick={() => {
          setPreview(null);
          const key = ++id.current;
          setExpenses((v) => [...v, key]);
        }}
      >
        Agregar gasto
      </button>
      <h3>Cargas de combustible</h3>
      {registeredFuel.length > 0 && <p>{registeredFuel.length} cargas registradas durante el viaje ya se incluyen. Agrega solo otras cargas que no registraste.</p>}
      {fuel.map((key, n) => (
        <fieldset className="trip-inspection-detail" key={key}>
          <legend>Carga {n + 1}</legend>
          <div className="field-grid">
            <label className="field full">
              Estación
              <input name={"station" + key} maxLength={120} required />
            </label>
            <label className="field">
              Odómetro al cargar
              <input
                name={"odo" + key}
                type="number"
                min="0"
                step="1"
                max="1000000000"
                required
              />
            </label>
            <label className="field">
              Litros
              <input
                name={"liters" + key}
                type="number"
                inputMode="decimal"
                min=".001"
                max="2000"
                step=".001"
                required
              />
            </label>
            <label className="field">
              Importe del ticket (MXN)
              <input
                name={"fuelAmount" + key}
                type="number"
                inputMode="decimal"
                min=".01"
                max="1000000"
                step=".01"
                required
              />
            </label>
            <label className="field">
              Forma de pago{funding("payment" + key, true)}
            </label>
            <label className="field">
              Nivel al terminar
              <select name={"tank" + key} defaultValue="" required>
                <option value="" disabled>
                  Selecciona
                </option>
                <option value="full">Tanque lleno</option>
                <option value="partial">Carga parcial</option>
              </select>
            </label>
          </div>
          <button
            type="button"
            className="text-button"
            onClick={() => {
              setPreview(null);
              setFuel((v) => v.filter((k) => k !== key));
            }}
          >
            Quitar carga {n + 1}
          </button>
        </fieldset>
      ))}
      <button
        type="button"
        className="button secondary"
        disabled={saving || fuel.length + registeredFuel.length >= 30}
        onClick={() => {
          setPreview(null);
          const key = ++id.current;
          setFuel((v) => [...v, key]);
        }}
      >
        Agregar carga
      </button>
      <p className="modal-description">
        Al enviar, la captura queda en el historial y no se puede editar desde
        Chofer.
      </p>
      {preview && (
        <SettlementSummary input={{ ...preview, fuel: [...registeredFuel, ...preview.fuel] }} driver={item.driverName} />
      )}
      <div className="modal-actions">
        <button type="submit" className="button primary" disabled={saving}>
          {saving
            ? "Enviando…"
            : preview
              ? "Confirmar y enviar"
              : "Revisar liquidación"}
        </button>
      </div>
    </form>
  );
}

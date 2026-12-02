import { useState, type FormEvent } from "react";
import {
  fuelReceipt,
  tripContribution,
  type FuelCycle,
  type FuelInput,
  type FuelReviewStatus,
} from "../../../shared/src/trip-fuel";
import { reportWindow, type ReportPeriod } from "../report-dates";
import type { TripCase } from "../trip-reviews";

const pesos = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN",
});
const number = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 3 });
const inTijuana = new Intl.DateTimeFormat("es-MX", {
  timeZone: "America/Tijuana",
  dateStyle: "short",
  timeStyle: "short",
});
const money = (cents: number) => pesos.format(cents / 100);

export function FuelCapture({
  trip,
  onSave,
}: {
  trip: TripCase;
  onSave: (input: FuelInput) => Promise<boolean>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const f = new FormData(e.currentTarget);
    const get = (k: string) => String(f.get(k) ?? "");
    setError("");
    const when = new Date(get("when"));
    if (!Number.isFinite(when.getTime())) {
      setError("Selecciona la fecha y hora de la carga.");
      return;
    }
    setBusy(true);
    try {
      await onSave({
        fueledAt: when.toISOString(),
        fuelType: get("type") === "diesel" ? "diesel" : "gasoline",
        receipt: get("receipt"),
        station: get("station"),
        odometer: Number(get("km")),
        liters: Number(get("liters")),
        cents: Math.round(Number(get("cost")) * 100),
        payment: get("payment") === "credit" ? "credit" : "cash",
        ...(get("payment") === "advance"
          ? { advanceOwner: "primary" as const }
          : {}),
        fullTank: get("tank") === "full",
      });
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit}>
      <p className="modal-description">
        {trip.fleetNumber} · Registra la carga cuando ocurra. Se incluirá una
        sola vez en la liquidación.
      </p>
      <fieldset className="trip-inspection-detail" disabled={busy}>
        <legend>Datos de la carga</legend>
        <div className="field-grid">
          <label className="field">
            Fecha y hora (de tu dispositivo)
            <input
              name="when"
              type="datetime-local"
              required
              defaultValue={new Date(
                Date.now() - new Date().getTimezoneOffset() * 60_000,
              )
                .toISOString()
                .slice(0, 16)}
            />
          </label>
          <label className="field">
            Combustible
            <select name="type" required defaultValue="">
              <option value="" disabled>
                Selecciona
              </option>
              <option value="diesel">Diésel</option>
              <option value="gasoline">Gasolina</option>
            </select>
          </label>
          <label className="field">
            Estación
            <input name="station" required maxLength={120} />
          </label>
          <label className="field">
            Folio del ticket (si está disponible)
            <input name="receipt" maxLength={100} />
          </label>
          <label className="field">
            Odómetro al cargar (km)
            <input
              name="km"
              type="number"
              min={trip.pre?.odometer ?? 0}
              max={1_000_000_000}
              step="1"
              required
            />
          </label>
          <label className="field">
            Litros
            <input
              name="liters"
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
              name="cost"
              type="number"
              inputMode="decimal"
              min=".01"
              max="1000000"
              step=".01"
              required
            />
          </label>
          <label className="field">
            Forma de pago
            <select name="payment">
              <option value="cash">Efectivo, fuera de viáticos</option>
              <option value="advance">Efectivo de mis viáticos</option>
              <option value="credit">Crédito</option>
            </select>
          </label>
          <label className="field">
            Estado del tanque
            <select name="tank" required defaultValue="">
              <option value="" disabled>
                Selecciona
              </option>
              <option value="partial">Parcial</option>
              <option value="full">Lleno</option>
            </select>
          </label>
        </div>
      </fieldset>
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      <button type="submit" className="button primary" disabled={busy}>
        {busy ? "Guardando…" : "Guardar carga"}
      </button>
    </form>
  );
}

export function TripFuelLedger({
  trip,
  onReview,
  focusedLoad,
  reviewError,
}: {
  trip: TripCase;
  focusedLoad?: string;
  reviewError?: string;
  onReview?: (
    id: string,
    status: FuelReviewStatus,
    note: string,
    receipt?: string,
  ) => Promise<boolean>;
}) {
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState("");
  if (!trip.fuelLoads?.length) return null;
  return (
    <section className="trip-inspection-detail">
      <h3>Cargas registradas durante el viaje</h3>
      {trip.fuelLoads.map((row) => (
        <div
          className={`trip-inspection-detail ${focusedLoad === row.id ? "target-fuel" : ""}`}
          key={row.id}
          id={`trip-fuel-${row.id}`}
          tabIndex={-1}
        >
          <strong>
            {row.station} · {row.fuelType === "diesel" ? "Diésel" : "Gasolina"}{" "}
            · {money(row.cents)}
          </strong>
          <p>
            {inTijuana.format(new Date(row.fueledAt))} ·{" "}
            {number.format(row.odometer)} km · {number.format(row.liters)} L ·{" "}
            {money(row.cents / row.liters)}/L ·{" "}
            {row.payment === "credit" ? "Crédito" : "Efectivo"} ·{" "}
            {row.fullTank ? "Lleno" : "Parcial"}
          </p>
          <p>
            {fuelReceipt(row) ? "Folio: " + fuelReceipt(row) : "Sin folio"} ·{" "}
            {row.review?.status === "verified"
              ? "Conciliada"
              : row.review?.status === "observed"
                ? "Observada"
                : row.review?.status === "void"
                  ? "Anulada"
                  : "Pendiente de conciliación"}
          </p>
          {row.review && (
            <small>
              {row.review.note && row.review.note + " · "}
              {onReview && row.review.name + " · "}
              {inTijuana.format(new Date(row.review.at))}
            </small>
          )}
          {reviewError && editing === row.id && (
            <p className="notice error" role="alert">
              {reviewError}
            </p>
          )}
          {onReview && row.review?.status !== "void" && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (busy) return;
                const f = new FormData(e.currentTarget);
                const status = f.get("status") as FuelReviewStatus;
                if (!status) return;
                setEditing(row.id);
                setBusy(true);
                try {
                  await onReview(
                    row.id,
                    status,
                    String(f.get("note") ?? ""),
                    status === "verified"
                      ? String(f.get("receipt") ?? "") || undefined
                      : undefined,
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              <div className="field-grid">
                <label className="field">
                  Resultado
                  <select name="status" required defaultValue="">
                    <option value="" disabled>
                      Selecciona
                    </option>
                    <option value="verified">Conciliar con ticket</option>
                    <option value="observed">Observar</option>
                    {!trip.settlement && (
                      <option value="void">Anular captura incorrecta</option>
                    )}
                  </select>
                </label>
                {!fuelReceipt(row) && (
                  <label className="field">
                    Folio faltante (al conciliar)
                    <input name="receipt" maxLength={100} />
                  </label>
                )}
                <label className="field">
                  Nota (obligatoria para observar o anular)
                  <input name="note" maxLength={400} />
                </label>
              </div>
              <button
                type="submit"
                className="button secondary"
                disabled={busy}
              >
                Guardar conciliación
              </button>
            </form>
          )}
        </div>
      ))}
    </section>
  );
}

export function TripMargin({
  trip,
  cycles,
}: {
  trip: TripCase;
  cycles: FuelCycle[];
}) {
  const value = tripContribution(trip, cycles);
  if (!value) return null;
  return (
    <section className="trip-inspection-detail">
      <h3>Costo y margen del viaje</h3>
      <p>
        Importe capturado: {money(trip.settlement!.tripValueCents)} · Comisiones
        brutas: {money(value.commission)} · Otros gastos:{" "}
        {money(value.expenses)}
      </p>
      <p>
        Combustible comprado: {money(value.fuelPurchased)} · Costo de
        combustible atribuible:{" "}
        {value.fuel === null
          ? "sin medición del viaje completo"
          : money(value.fuel)}
      </p>
      <p>
        <strong>
          {value.margin === null
            ? "Margen pendiente de medición"
            : `Margen directo: ${money(value.margin)} (${value.marginPct!.toFixed(1)}%)`}
        </strong>
      </p>
      <small>
        No es utilidad neta. No incluye costos fijos ni mantenimiento. El
        sobrante del anticipo no cambia el costo de comisión.
      </small>
    </section>
  );
}

export function RouteMarginOverview({
  cases,
  cycles,
  onOpen,
  expanded,
}: {
  cases: TripCase[];
  cycles: FuelCycle[];
  onOpen: (id: string) => void;
  expanded?: boolean;
}) {
  const [period, setPeriod] = useState<ReportPeriod>("30");
  const { includes } = reportWindow(period);
  const settled = cases.filter(
    (t) => t.settlement && includes(t.settlement.submittedAt),
  );
  const groups = new Map<
    string,
    {
      label: string;
      trips: number;
      measured: number;
      income: number;
      margin: number;
      example: TripCase;
    }
  >();
  for (const trip of settled) {
    const label = trip.detail?.destination.trim() || "Sin destino";
    const key = label.toLocaleLowerCase("es-MX");
    const value = tripContribution(trip, cycles)!;
    const group = groups.get(key) ?? {
      label,
      trips: 0,
      measured: 0,
      income: 0,
      margin: 0,
      example: trip,
    };
    group.trips++;
    if (value.margin !== null) {
      group.margin += value.margin;
      group.income += trip.settlement!.tripValueCents;
      group.measured++;
      group.example = trip;
    }
    groups.set(key, group);
  }
  return (
    <details className="card trip-case-list" open={expanded || undefined}>
      <summary>
        <strong>Inteligencia comercial · margen directo por destino</strong>
      </summary>
      <label className="field">
        Fecha de liquidación
        <select
          value={period}
          onChange={(e) => setPeriod(e.target.value as ReportPeriod)}
        >
          <option value="30">Últimos 30 días</option>
          <option value="90">Últimos 90 días</option>
          <option value="all">Todo el historial</option>
        </select>
      </label>
      <p>
        Solo se suma el margen de viajes con un ciclo válido que cubre todo su
        recorrido. Se muestra la cobertura para no confundir un dato pendiente
        con cero.
      </p>
      {!groups.size && <p>No hay liquidaciones en este periodo.</p>}
      {[...groups.values()]
        .sort(
          (a, b) => b.trips - a.trips || a.label.localeCompare(b.label, "es"),
        )
        .map((g) => (
          <article className="report-row report-margin" key={g.label}>
            <div>
              <strong>{g.label}</strong>
              <small>
                {g.measured} de {g.trips} viajes medidos
              </small>
            </div>
            <div>
              <strong>
                {g.measured ? money(g.margin) : "Margen pendiente"}
              </strong>
              <small>
                {g.measured && g.income
                  ? `${((g.margin / g.income) * 100).toFixed(1)}% en los viajes medidos`
                  : "Sin cobertura completa"}
              </small>
            </div>
            <progress
              aria-label={`Cobertura de ${g.label}`}
              value={g.measured}
              max={g.trips}
            />
            <button
              className="button secondary"
              type="button"
              onClick={() => onOpen(g.example.id)}
            >
              Ver un viaje
            </button>
          </article>
        ))}
    </details>
  );
}

export function FuelOverview({
  cases,
  cycles,
  onOpen,
}: {
  cases: TripCase[];
  cycles: FuelCycle[];
  onOpen: (id: string, loadId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"all" | "receipt" | "observed">("all");
  const [limit, setLimit] = useState(12);
  const pending = cases.flatMap((t) =>
    (t.fuelLoads ?? [])
      .filter((v) => !v.review || v.review.status === "observed")
      .map((v) => ({ trip: t, row: v })),
  );
  const matching = pending
    .filter(
      ({ trip, row }) =>
        `${trip.fleetNumber} ${trip.number} ${row.station} ${fuelReceipt(row)}`
          .toLocaleLowerCase("es-MX")
          .includes(query.toLocaleLowerCase("es-MX").trim()) &&
        (status === "all" ||
          (status === "observed"
            ? row.review?.status === "observed"
            : !fuelReceipt(row))),
    )
    .sort((a, b) => b.row.fueledAt.localeCompare(a.row.fueledAt));
  const latest = [...cycles]
    .sort((a, b) => b.endedAt.localeCompare(a.endedAt))
    .filter(
      (v, i, all) => all.findIndex((x) => x.vehicleId === v.vehicleId) === i,
    );
  return (
    <section className="card trip-case-list">
      <div className="section-heading">
        <div>
          <h2>Control de combustible</h2>
          <p>Cargas por conciliar y último ciclo válido por unidad.</p>
        </div>
      </div>
      <p>
        {pending.length} cargas sin conciliar ·{" "}
        {pending.filter((v) => !fuelReceipt(v.row)).length} sin folio
      </p>
      <div className="field-grid dashboard-search">
        <label className="field">
          Buscar carga
          <input
            type="search"
            placeholder="Unidad, estación o folio"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(12);
            }}
          />
        </label>
        <label className="field">
          Estado de conciliación
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as typeof status);
              setLimit(12);
            }}
          >
            <option value="all">Todas por conciliar</option>
            <option value="receipt">Sin folio</option>
            <option value="observed">Observadas</option>
          </select>
        </label>
      </div>
      {matching.length === 0 && (
        <p>No hay cargas por conciliar con estos filtros.</p>
      )}
      {matching.slice(0, limit).map(({ trip, row }) => (
        <article className="report-row" key={row.id}>
          <div>
            <strong>
              {trip.fleetNumber} · {row.station}
            </strong>
            <small>
              {trip.number} · {inTijuana.format(new Date(row.fueledAt))} ·
              Folio: {fuelReceipt(row) || "Sin folio"}
              {row.review?.status === "observed" && " · Observada"}
            </small>
          </div>
          <div>
            <strong>{money(row.cents)}</strong>
            <small>{number.format(row.liters)} L</small>
          </div>
          <button
            type="button"
            className="button secondary"
            onClick={() => onOpen(trip.id, row.id)}
          >
            Revisar carga
            <span className="visually-hidden">
              {" "}
              {trip.fleetNumber} {row.station} {fuelReceipt(row)}
            </span>
          </button>
        </article>
      ))}
      {matching.length > limit && (
        <button
          className="button secondary"
          type="button"
          onClick={() => setLimit((n) => n + 12)}
        >
          Mostrar más cargas ({matching.length - limit})
        </button>
      )}
      <h3 className="report-heading">
        Rendimiento de tanque lleno a tanque lleno
      </h3>
      {!latest.length && <p>Aún no hay ciclos completos conciliados.</p>}
      {latest.map((v) => (
        <article className="report-row" key={v.vehicleId}>
          <div>
            <strong>
              {cases.find((t) => t.busId === v.vehicleId)?.fleetNumber ??
                v.vehicleId}
            </strong>
            <small>
              {v.fuelType === "diesel" ? "Diésel" : "Gasolina"} ·{" "}
              {inTijuana.format(new Date(v.endedAt))}
            </small>
          </div>
          <div>
            <strong>{number.format(v.km / v.liters)} km/L</strong>
            <small>
              {number.format(v.km)} km · {number.format(v.liters)} L ·{" "}
              {money(v.cents / v.km)}/km
            </small>
          </div>
        </article>
      ))}
    </section>
  );
}

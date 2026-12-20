import { useState, type FormEvent } from "react";
import type { Vehicle } from "../data";
import {
  tripContribution,
  type FuelCycle,
} from "../../../shared/src/trip-fuel";
import type { TripCase } from "../trip-reviews";
import {
  budgetCosts,
  quoteScenario,
  type CostPlan,
  type CostPlanInput,
} from "../../../shared/src/fleet-costs";
import {
  currentSnapshot,
  executeCommand,
  startOperations,
} from "../operations-client";
import { reportWindow } from "../report-dates";

const peso = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN",
});
const money = (cents: number) => peso.format(cents / 100);
const fmt = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 2 });
function tijuanaMonth(date: string) {
  const d = new Date(date);
  if (!Number.isFinite(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Tijuana",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(d);
  return (
    parts.find((p) => p.type === "year")?.value +
    "-" +
    parts.find((p) => p.type === "month")?.value
  );
}
const labels = [
  ["depreciationCents", "Depreciación mensual"],
  ["insurancePermitsCents", "Seguros y permisos mensuales"],
  ["fixedPayrollCents", "Nómina fija asignada (sin comisiones)"],
  ["adminCents", "Administración mensual asignada"],
  ["otherFixedCents", "Otros costos fijos asignados"],
  ["tiresCentsPerKm", "Reserva de llantas por km"],
  ["maintenanceCentsPerKm", "Reserva de mantenimiento por km"],
] as const;

export function FleetCostPlanning({
  vehicles,
  cycles,
  cases,
}: {
  vehicles: Vehicle[];
  cycles: FuelCycle[];
  cases: TripCase[];
}) {
  const [plans, setPlans] = useState<CostPlan[]>(
    () => currentSnapshot()?.costPlans ?? [],
  );
  const [unitId, setUnit] = useState(vehicles[0]?.id ?? "");
  const [month, setMonth] = useState(reportWindow("30").today.slice(0, 7));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const unit = vehicles.find((v) => v.id === unitId);
  const plan = plans.find((v) => v.unitId === unitId && v.month === month);
  async function save(input: CostPlanInput) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const snapshot = await executeCommand({ type: "cost.plan.save", input });
      setPlans(snapshot.costPlans ?? []);
      setNotice("Presupuesto registrado en el servidor.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setBusy(false);
    }
  }
  async function reload() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const s = await startOperations();
      setPlans(s.costPlans ?? []);
      setNotice(
        "Datos actualizados. Revisa el presupuesto antes de guardarlo.",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo actualizar.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card trip-case-list">
      <h2>Planeación financiera y cotización</h2>
      <p>
        Presupuesto por unidad y mes. Son estimaciones, no gastos pagados ni una
        actualización de liquidaciones. Introduce cero explícitamente cuando un
        concepto no aplique.
      </p>
      <div className="field-grid">
        <label className="field">
          Unidad
          <select
            value={unitId}
            disabled={busy}
            onChange={(e) => {
              setUnit(e.target.value);
              setNotice("");
              setError("");
            }}
          >
            <option value="">Selecciona</option>
            {vehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {v.fleetNumber}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Mes del presupuesto
          <input
            type="month"
            value={month}
            min="2000-01"
            max="2099-12"
            disabled={busy}
            onChange={(e) => {
              setMonth(e.target.value);
              setNotice("");
              setError("");
            }}
          />
        </label>
      </div>
      {error && (
        <div className="notice error" role="alert">
          {error}{" "}
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={() => void reload()}
          >
            Recargar datos
          </button>
        </div>
      )}
      {notice && (
        <div className="notice success" role="status">
          {notice}
        </div>
      )}
      {plans.some((p) => p.month === month) && (
        <div
          className="table-scroll"
          role="region"
          tabIndex={0}
          aria-label="Presupuestos y costo estimado por unidad"
        >
          <table className="data-table performance-table">
            <thead>
              <tr>
                <th>Unidad</th>
                <th>Fijos presupuestados/mes</th>
                <th>Fijos y reservas/km</th>
                <th>Directo medido/km</th>
                <th>Integral estimado/km</th>
                <th>Cobertura</th>
              </tr>
            </thead>
            <tbody>
              {plans
                .filter((p) => p.month === month)
                .map((p) => {
                  const rows = cases.filter(
                    (t) =>
                      t.busId === p.unitId &&
                      t.settlement &&
                      tijuanaMonth(t.settlement.submittedAt) === month,
                  );
                  const measured = rows.reduce(
                    (a, t) => {
                      const contribution = tripContribution(t, cycles);
                      const km = t.settlement!.endKm - t.settlement!.startKm;
                      if (
                        contribution?.fuel === null ||
                        !contribution ||
                        km <= 0
                      )
                        return a;
                      return {
                        cost:
                          a.cost +
                          contribution.fuel +
                          contribution.expenses +
                          contribution.commission,
                        km: a.km + km,
                        n: a.n + 1,
                      };
                    },
                    { cost: 0, km: 0, n: 0 },
                  );
                  const b = budgetCosts(p);
                  return (
                    <tr key={p.unitId}>
                      <th scope="row">
                        {vehicles.find((v) => v.id === p.unitId)?.fleetNumber ??
                          p.unitId}
                      </th>
                      <td>{money(b.monthlyFixed)}</td>
                      <td>{money(b.additionalPerKm)}</td>
                      <td>
                        {measured.km
                          ? money(measured.cost / measured.km)
                          : "Sin medición"}
                      </td>
                      <td>
                        {measured.km
                          ? money(
                              measured.cost / measured.km + b.additionalPerKm,
                            )
                          : "Sin medición"}
                      </td>
                      <td>
                        {measured.n}/{rows.length} viajes ·{" "}
                        {fmt.format(measured.km)} km
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
          <p>
            Integral estimado: costo directo medido de viajes liquidados ese mes
            más fijos y reservas por km presupuestados. No incluye gastos de
            taller reales adicionales ni sustituye el cierre contable.
          </p>
        </div>
      )}
      {unit && /^20\d{2}-(0[1-9]|1[0-2])$/.test(month) && (
        <>
          <BudgetForm
            key={unitId + month}
            unitId={unitId}
            month={month}
            plan={plan}
            busy={busy}
            save={save}
          />
          {plan ? (
            <QuoteCalculator
              key={unitId + month + plan.revision}
              plan={plan}
              cycles={cycles}
            />
          ) : (
            <p>Guarda el presupuesto para activar el cálculo de cotización.</p>
          )}
        </>
      )}
    </section>
  );
}

function BudgetForm({
  unitId,
  month,
  plan,
  busy,
  save,
}: {
  unitId: string;
  month: string;
  plan?: CostPlan;
  busy: boolean;
  save: (input: CostPlanInput) => Promise<void>;
}) {
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const fields = Object.fromEntries(
      labels.map(([k]) => [k, Math.round(Number(fd.get(k)) * 100)]),
    ) as Pick<CostPlanInput, (typeof labels)[number][0]>;
    await save({
      unitId,
      month,
      ...fields,
      plannedKm: Number(fd.get("plannedKm")),
      fuelType: fd.get("fuelType") === "diesel" ? "diesel" : "gasoline",
      targetKmPerLiter: Number(fd.get("targetKmPerLiter")),
    });
  }
  return (
    <form onSubmit={submit}>
      <h3>Costos presupuestados (MXN)</h3>
      {plan && (
        <p>
          Último guardado: {new Date(plan.savedAt).toLocaleDateString("es-MX")}{" "}
          · {plan.savedBy}
        </p>
      )}
      <fieldset disabled={busy} className="trip-inspection-detail">
        <div className="field-grid">
          <label className="field">
            Kilómetros previstos al mes
            <input
              name="plannedKm"
              type="number"
              required
              min="1"
              max="100000"
              step="1"
              defaultValue={plan?.plannedKm}
            />
          </label>
          {labels.map(([key, label]) => (
            <label key={key} className="field">
              {label}
              <input
                name={key}
                type="number"
                inputMode="decimal"
                required
                min="0"
                max={key.endsWith("PerKm") ? 1000 : 1000000}
                step=".01"
                defaultValue={plan ? plan[key] / 100 : undefined}
              />
            </label>
          ))}
          <label className="field">
            Combustible de la unidad
            <select
              name="fuelType"
              defaultValue={plan?.fuelType ?? ""}
              required
            >
              <option value="">Selecciona</option>
              <option value="diesel">Diésel</option>
              <option value="gasoline">Gasolina</option>
            </select>
          </label>
          <label className="field">
            Meta de rendimiento (km/L)
            <input
              name="targetKmPerLiter"
              type="number"
              required
              min=".01"
              max="100"
              step=".01"
              defaultValue={plan?.targetKmPerLiter}
            />
          </label>
        </div>
      </fieldset>
      <p>
        Asigna solo la parte de los gastos generales correspondiente a esta
        unidad. No dupliques comisiones ni reservas con gastos de taller reales.
      </p>
      <button type="submit" className="button primary" disabled={busy}>
        {busy ? "Guardando…" : "Guardar presupuesto"}
      </button>
    </form>
  );
}

function QuoteCalculator({
  plan,
  cycles,
}: {
  plan: CostPlan;
  cycles: FuelCycle[];
}) {
  const w = reportWindow("90");
  const measured = cycles
    .filter(
      (c) =>
        c.vehicleId === plan.unitId &&
        c.fuelType === plan.fuelType &&
        w.includes(c.endedAt),
    )
    .reduce(
      (a, c) => ({
        km: a.km + c.km,
        liters: a.liters + c.liters,
        cents: a.cents + c.cents,
        count: a.count + 1,
      }),
      { km: 0, liters: 0, cents: 0, count: 0 },
    );
  const historic = measured.km > 0 ? measured.cents / measured.km : null;
  const efficiency = measured.liters > 0 ? measured.km / measured.liters : null;
  const b = budgetCosts(plan);
  const [km, setKm] = useState("");
  const [fuel, setFuel] = useState(
    historic === null ? "" : (historic / 100).toFixed(2),
  );
  const [expenses, setExpenses] = useState("");
  const [commission, setCommission] = useState("");
  const [margin, setMargin] = useState("");
  let quote: ReturnType<typeof quoteScenario> | null = null;
  let validation = "";
  if ([km, fuel, expenses, commission, margin].every((v) => v.trim() !== "")) {
    try {
      quote = quoteScenario(plan, {
        km: Number(km),
        fuelCentsPerKm: Number(fuel) * 100,
        expensesCents: Number(expenses) * 100,
        commissionPct: Number(commission),
        targetMarginPct: Number(margin),
      });
    } catch (e) {
      validation = e instanceof Error ? e.message : "Revisa la captura.";
    }
  }
  return (
    <section className="trip-inspection-detail">
      <h3>Modelo de costo por kilómetro</h3>
      <div className="performance-kpis">
        <div>
          <small>Fijos mensuales</small>
          <strong>{money(b.monthlyFixed)}</strong>
        </div>
        <div>
          <small>Fijos previstos/km</small>
          <strong>{money(b.fixedPerKm)}</strong>
        </div>
        <div>
          <small>Reservas/km</small>
          <strong>{money(b.reservePerKm)}</strong>
        </div>
        <div>
          <small>Combustible medido/km (90 días)</small>
          <strong>
            {historic === null ? "Sin medición" : money(historic)}
          </strong>
          <span>
            {measured.count} ciclos · {fmt.format(measured.km)} km
          </span>
        </div>
      </div>
      <p>
        Meta: {fmt.format(plan.targetKmPerLiter)} km/L · Rendimiento medido:{" "}
        {efficiency === null
          ? "Sin medición"
          : fmt.format(efficiency) + " km/L"}
        .
      </p>
      {measured.count >= 2 &&
        efficiency !== null &&
        efficiency < plan.targetKmPerLiter && (
          <div className="notice error" role="status">
            Rendimiento inferior a la meta configurada. Revisar condiciones del
            recorrido, carga y estado de unidad antes de atribuir causas.
          </div>
        )}
      {measured.count < 2 && (
        <p>
          Se necesitan al menos 2 ciclos conciliados para avisar de desviaciones
          frente a la meta.
        </p>
      )}
      <h3>Simular una cotización</h3>
      <p>
        Incluye los kilómetros de ida, retorno y recorridos vacíos. La comisión
        se calcula sobre la tarifa de venta total (suma de ambos operadores si
        corresponde).
      </p>
      <div className="field-grid">
        <label className="field">
          Kilómetros totales
          <input
            type="number"
            min="1"
            value={km}
            onChange={(e) => setKm(e.target.value)}
          />
        </label>
        <label className="field">
          Combustible previsto MXN/km
          <input
            type="number"
            min=".01"
            step=".01"
            value={fuel}
            onChange={(e) => setFuel(e.target.value)}
          />
        </label>
        <label className="field">
          Gastos previstos (casetas, viáticos, etc.)
          <input
            type="number"
            min="0"
            step=".01"
            value={expenses}
            onChange={(e) => setExpenses(e.target.value)}
          />
        </label>
        <label className="field">
          Comisión total (%)
          <input
            type="number"
            min="0"
            max="99"
            step=".01"
            value={commission}
            onChange={(e) => setCommission(e.target.value)}
          />
        </label>
        <label className="field">
          Margen objetivo (%)
          <input
            type="number"
            min="0"
            max="99"
            step=".01"
            value={margin}
            onChange={(e) => setMargin(e.target.value)}
          />
        </label>
      </div>
      {historic !== null && (
        <small>
          El combustible se propone con base en ciclos conciliados de los
          últimos 90 días; puedes ajustar el supuesto. El cálculo no modifica
          ninguna tarifa.
        </small>
      )}
      {validation && <p role="alert">{validation}</p>}
      {quote && (
        <div className="performance-kpis">
          <div>
            <small>Costos sin comisión</small>
            <strong>{money(quote.nonCommission)}</strong>
            <span>
              Comb.: {money(quote.fuel)} · Fijos: {money(quote.fixed)} ·
              Reservas: {money(quote.reserve)}
            </span>
          </div>
          <div>
            <small>Costo integral previsto/km al equilibrio</small>
            <strong>{money(quote.costPerKmAtBreakEven)}</strong>
          </div>
          <div>
            <small>Tarifa de equilibrio</small>
            <strong>{money(quote.breakEven)}</strong>
          </div>
          <div>
            <small>Tarifa para margen objetivo</small>
            <strong>{money(quote.suggested)}</strong>
          </div>
        </div>
      )}
      <small>
        Valores estimados antes de impuestos y cargos no presupuestados;
        confirma gastos reales y condiciones comerciales. No son utilidad
        contable ni cotización emitida.
      </small>
    </section>
  );
}

import { useMemo, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  BusFront,
  CheckCheck,
  ClipboardList,
  Fuel,
  MessageSquare,
  Package,
  Route,
  ShieldAlert,
  Wallet,
  Wrench,
} from "lucide-react";
import type { Catalogs } from "../catalogs";
import type { Workbench } from "../requests";
import type { TripCase } from "../trip-reviews";
import {
  activeFuelLoads,
  fuelReceipt,
  tripContribution,
  verifiedFuelCycles,
} from "../../../shared/src/trip-fuel";
import { vehicleIncidents } from "../../../shared/src/fleet";
import { directCostPerKm, performanceReport } from "../fleet-performance";
import { settlementTotals } from "../../../shared/src/trip-settlement";
import {
  latestCirculation,
} from "../../../shared/src/unit-records";
import { workshopReport } from "../workshop-report";
import { reportWindow, type ReportPeriod } from "../report-dates";
import {
  maintenancePriorities,
  warehousePriorities,
} from "./OperationsPriorities";

export type DashboardPage =
  | "workshop-control"
  | "trip-reviews"
  | "admin-settlements"
  | "fuel"
  | "margin"
  | "vehicles"
  | "orders"
  | "materials"
  | "inventory-report"
  | "requests";
const money = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN",
});
const number = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 2 });
const displayCurrency = (cents: number) => money.format(cents / 100);
const display = (count: number) => number.format(count);

export function dashboardMetrics(
  catalogs: Catalogs,
  data: Workbench,
  trips: TripCase[],
  period: ReportPeriod,
  now = new Date(),
) {
  const { today, start, includes: inPeriod } = reportWindow(period, now);
  const loads = trips.flatMap(activeFuelLoads);
  // The cycle is calculated from all history, even when the baseline fill is outside this view.
  const cycles = verifiedFuelCycles(trips);
  const purchases = loads.filter((row) => inPeriod(row.fueledAt));
  const settled = trips.flatMap((t) =>
    t.settlement && inPeriod(t.settlement.submittedAt) ? [t] : [],
  );
  const totals = settled.map((t) => settlementTotals(t.settlement!));
  const margins = settled.flatMap((t) => {
    const margin = tripContribution(t, cycles)?.margin;
    return margin == null ? [] : [margin];
  });
  const measured = (["diesel", "gasoline"] as const).map((type) => {
    const rows = cycles.filter(
      (cycle) => cycle.fuelType === type && inPeriod(cycle.endedAt),
    );
    const sum = rows.reduce(
      (total, v) => ({
        km: total.km + v.km,
        liters: total.liters + v.liters,
        cents: total.cents + v.cents,
      }),
      { km: 0, liters: 0, cents: 0 },
    );
    return {
      type,
      cycles: rows.length,
      units: new Set(rows.map((v) => v.vehicleId)).size,
      ...sum,
    };
  });
  const direct = performanceReport(trips, cycles, catalogs.vehicles, period, "unit", "all", "", now).total;
  const workshop = maintenancePriorities(catalogs, data, trips);
  const stock = warehousePriorities(catalogs, data);
  const work = workshopReport(data, period, now);
  const movements = data.orders
    .flatMap((o) => o.materialConfirmations ?? [])
    .filter((v) => inPeriod(v.at));
  const outside = (data.externalServices ?? []).filter((v) => inPeriod(v.date));
  const statuses = catalogs.vehicles.map(
    (v) => latestCirculation(data, v.id)?.status ?? "unevaluated",
  );
  const unresolved = new Set(catalogs.vehicles.flatMap((v) =>
    vehicleIncidents(v.id, data, trips).filter((i) => !i.resolution).map((i) => i.sourceId),
  ));
  const critical = trips.reduce((sum, t) => sum + (["pre", "post"] as const).reduce((n, stage) =>
    n + Object.entries(t[stage]?.faultDetails ?? {}).filter(([id, d]) =>
      d.severity === "critical" && unresolved.has(`trip:${t.id}:${stage}:${id}`)).length, 0), 0);
  return {
    critical,
    today,
    start,
    settled: settled.length,
    units: catalogs.vehicles.length,
    authorized: statuses.filter((v) => v === "authorized").length,
    unauthorized: statuses.filter((v) => v === "unauthorized").length,
    unevaluated: statuses.filter((v) => v === "unevaluated").length,
    requests: data.requests.filter((v) => v.status === "pending").length,
    openOrders: data.orders.filter((v) => v.status !== "Finalizada").length,
    overdueUnits: workshop.filter((v) => v.flags.some((f) => f.overdue)).length,
    workshop,
    workshopPaused:work.paused, workshopWaiting:work.pendingSupplies, workshopLate:work.late,
    workshopClosed:work.closed.length,
    shortages: stock.filter((v) => v.short).length,
    minimum: stock.filter((v) => v.minimum).length,
    onTrip: trips.filter((t) => t.pre && !t.post && !t.closedAt).length,
    prePending: trips.filter((t) => !t.pre && !t.closedAt).length,
    postPending: trips.filter((t) => t.pre && t.post && !t.closedAt).length,
    settlementPending: trips.filter((t) => t.pre && t.post && !t.settlement)
      .length,
    fuelPending: loads.filter((v) => v.review?.status !== "verified").length,
    noReceipt: loads.filter((v) => !fuelReceipt(v).trim()).length,
    purchased: purchases.length,
    fuelSpend: purchases.reduce((sum, v) => sum + v.cents, 0),
    measured,
    income: settled.reduce((sum, t) => sum + t.settlement!.tripValueCents, 0),
    expenses: totals.reduce((sum, v) => sum + v.expenses, 0),
    commission: totals.reduce(
      (sum, v) => sum + v.primary.commission + (v.secondary?.commission ?? 0),
      0,
    ),
    movements: movements.length,
    internalAmount:work.internal,
    externalServices: outside.length,
    externalAmount:work.external,
    directCost: directCostPerKm(direct),
    measuredKm: direct.measuredKm,
    measuredTrips: margins.length,
    margin: margins.reduce((sum, v) => sum + v, 0),
  };
}

export function AdminDashboard({
  catalogs,
  data,
  trips,
  onOpen,
  onUnit,
}: {
  catalogs: Catalogs;
  data: Workbench;
  trips: TripCase[];
  onOpen: (page: DashboardPage) => void;
  onUnit: (id: string) => void;
}) {
  const [period, setPeriod] = useState<ReportPeriod>("30");
  const m = useMemo(
    () => dashboardMetrics(catalogs, data, trips, period),
    [catalogs, data, trips, period],
  );
  const tasks = [
    {
      title: "Post trip por aprobar",
      count: m.postPending,
      action: "Ver revisiones",
      icon: CheckCheck,
      page: "trip-reviews",
    },
    {
      title: "Solicitudes por atender",
      count: m.requests,
      action: "Ver solicitudes",
      icon: MessageSquare,
      page: "requests",
    },
    {
      title: "Liquidaciones sin enviar",
      count: m.settlementPending,
      action: "Ver liquidaciones",
      icon: Wallet,
      page: "admin-settlements",
    },
    {
      title: "Cargas por conciliar",
      count: m.fuelPending,
      action: "Ver combustible",
      icon: Fuel,
      page: "fuel",
    },
    {
      title: "Órdenes abiertas",
      count: m.openOrders,
      action: "Ver órdenes",
      icon: ClipboardList,
      page: "orders",
    },
    {
      title: "Artículos con faltante",
      count: m.shortages,
      action: "Ver almacén",
      icon: Package,
      page: "materials",
    },
  ] as const;
  const statuses = [
    ["authorized", "Autorizadas", m.authorized],
    ["unauthorized", "No autorizadas", m.unauthorized],
    ["unevaluated", "Sin evaluar", m.unevaluated],
  ] as const;

  return (
    <div className="admin-dashboard">
      <section className="dash-intro" aria-label="Operación en curso">
        <div>
          <span className="dash-overline">ESTADO DE LA OPERACIÓN</span>
          <h2>Lo que necesita tu atención</h2>
          <p>Pendientes de toda la operación, sin filtro de fecha.</p>
        </div>
        <div className="dash-trip-live">
          <BusFront size={26} aria-hidden="true" />
          <div>
            <strong>
              {display(m.onTrip)}{" "}
              <span>
                {m.onTrip === 1 ? "viaje en curso" : "viajes en curso"}
              </span>
            </strong>
            <small>{display(m.prePending)} sin revisión de salida</small>
          </div>
        </div>
      </section>

      {m.critical > 0 && <div className="notice error" role="status">
        <strong>{display(m.critical)} incidencias críticas sin resolver.</strong> Consulta el expediente de las unidades y coordina la revisión con Taller.
      </div>}
      <div className="dash-tasks" aria-label="Accesos a pendientes">
        {tasks.map(({ title, count, action, icon: Icon, page }) => (
          <button
            type="button"
            className="dash-task"
            key={page}
            onClick={() => onOpen(page)}
          >
            <span className={`task-symbol ${count > 0 ? "task-alert" : ""}`}>
              <Icon size={21} aria-hidden="true" />
            </span>
            <strong className="dash-count">{display(count)}</strong>
            <span className="dash-task-title">{title}</span>
            <span className="dash-action">
              {action}
              <ArrowUpRight size={15} aria-hidden="true" />
            </span>
          </button>
        ))}
      </div>

      <div className="dash-pair">
        <section className="dash-card" aria-labelledby="fleet-panel">
          <div className="dash-card-heading">
            <span className="task-symbol">
              <BusFront size={21} aria-hidden="true" />
            </span>
            <h2 id="fleet-panel">Circulación de la flota</h2>
          </div>
          <p>
            {display(m.units)} unidades registradas. Solo una decisión explícita
            autoriza circular.
          </p>
          {m.units > 0 ? (
            <div className="dash-status-bar" aria-hidden="true">
              {statuses
                .filter(([, , total]) => total > 0)
                .map(([state, , total]) => (
                  <span
                    key={state}
                    className={state}
                    style={{ flexGrow: total }}
                  />
                ))}
            </div>
          ) : (
            <p>Aún no hay unidades registradas.</p>
          )}
          <ul className="dash-legend">
            {statuses.map(([state, label, total]) => (
              <li key={state}>
                <span className={state} aria-hidden="true" />
                {label}
                <strong>{display(total)}</strong>
              </li>
            ))}
          </ul>
          <button className="dash-link" onClick={() => onOpen("vehicles")}>
            Consultar unidades <ArrowRight size={17} aria-hidden="true" />
          </button>
        </section>
        <section className="dash-card" aria-labelledby="workshop-panel">
          <div className="dash-card-heading">
            <span className="task-symbol">
              <Wrench size={21} aria-hidden="true" />
            </span>
            <h2 id="workshop-panel">Prioridades de Taller</h2>
          </div>
          <p>
            {display(m.overdueUnits)} con preventivos vencidos. Revisa primero
            las unidades que no pueden circular.
            <br />{display(m.workshopPaused)} pausadas · {display(m.workshopWaiting)} sin surtir por completo · {display(m.workshopLate)} atrasadas.
          </p>
          <ul className="dash-legend dash-unit-list">
            {m.workshop
              .filter(
                (v) =>
                  v.state === "unauthorized" || v.flags.some((f) => f.overdue),
              )
              .slice(0, 4)
              .map(({ v, flags, state }) => (
                <li key={v.id}>
                  <button className="dash-link" onClick={() => onUnit(v.id)}>
                    <ShieldAlert size={16} aria-hidden="true" /> {v.fleetNumber}
                    <small>
                      {state === "unauthorized"
                        ? "No autorizada"
                        : flags.find((f) => f.overdue)?.label}
                    </small>
                    <ArrowRight size={16} aria-hidden="true" />
                  </button>
                </li>
              ))}
          </ul>
          <button className="dash-link" onClick={() => onOpen("workshop-control")}>
            Abrir control de Taller{" "}
            <ArrowRight size={17} aria-hidden="true" />
          </button>
        </section>
      </div>

      <section aria-labelledby="period-title" className="dash-period">
        <div className="dash-period-heading">
          <div>
            <span className="dash-overline">DESEMPEÑO</span>
            <h2 id="period-title">Viajes, costos y combustible</h2>
            <p>
              MXN · Fechas de Tijuana. El periodo no cambia los pendientes de
              arriba.
            </p>
          </div>
          <label className="field">
            Periodo del reporte
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value as ReportPeriod)}
            >
              <option value="30">Últimos 30 días</option>
              <option value="90">Últimos 90 días</option>
              <option value="all">Todo el historial</option>
            </select>
          </label>
        </div>
        <div className="dash-pair">
          <section className="dash-card" aria-labelledby="finance-panel">
            <div className="dash-card-heading">
              <span className="task-symbol">
                <Route size={21} aria-hidden="true" />
              </span>
              <h3 id="finance-panel">Liquidaciones y margen</h3>
            </div>
            <p>
              Por fecha de envío. Los importes capturados no representan cobros
              o pagos confirmados.
            </p>
            <dl className="dash-metrics">
              <div>
                <dt>Liquidaciones enviadas</dt>
                <dd>{display(m.settled)}</dd>
              </div>
              <div>
                <dt>Valor de viajes liquidados</dt>
                <dd>
                  {m.settled ? displayCurrency(m.income) : "Sin registros"}
                </dd>
              </div>
              <div>
                <dt>Viáticos y otros gastos</dt>
                <dd>
                  {m.settled ? displayCurrency(m.expenses) : "Sin registros"}
                </dd>
              </div>
              <div>
                <dt>Comisiones brutas</dt>
                <dd>
                  {m.settled ? displayCurrency(m.commission) : "Sin registros"}
                </dd>
              </div>
            </dl>
            <div className="dash-coverage">
              <span>
                Margen directo medido <small>No es utilidad neta</small>
              </span>
              <strong>
                {m.measuredTrips ? displayCurrency(m.margin) : "Sin medición"}
              </strong>
              {m.settled > 0 && (
                <progress
                  aria-label="Cobertura del margen directo"
                  value={m.measuredTrips}
                  max={m.settled}
                />
              )}
              <small>
                Costo directo/km: {m.directCost === null ? "Sin medición" : displayCurrency(m.directCost)} · {display(m.measuredKm)} km medidos.
              </small>
              <small>
                {display(m.measuredTrips)} de {display(m.settled)} viajes con
                combustible conciliado y medido para todo el recorrido.
              </small>
            </div>
            <button className="dash-link" onClick={() => onOpen("margin")}>
              Comparar rentabilidad y costos <ArrowRight size={17} aria-hidden="true" />
            </button>
          </section>
          <section className="dash-card" aria-labelledby="fuel-panel">
            <div className="dash-card-heading">
              <span className="task-symbol">
                <Fuel size={21} aria-hidden="true" />
              </span>
              <h3 id="fuel-panel">Combustible</h3>
            </div>
            <p>
              Compras por fecha de carga, incluidos tickets pendientes. Comprar
              no es lo mismo que consumir.
            </p>
            <dl className="dash-metrics">
              <div>
                <dt>Compras registradas</dt>
                <dd>
                  {m.purchased ? displayCurrency(m.fuelSpend) : "Sin registros"}
                </dd>
              </div>
              <div>
                <dt>Cargas capturadas</dt>
                <dd>{display(m.purchased)}</dd>
              </div>
            </dl>
            <div className="dash-coverage">
              <strong>Rendimiento medido</strong>
              <small>Ciclos conciliados que terminaron en el periodo.</small>
              {m.measured.map(({ type, km, liters, cents, cycles, units }) => (
                <div className="dash-fuel-row" key={type}>
                  <span>
                    {type === "diesel" ? "Diésel" : "Gasolina"}
                    <small>
                      {display(cycles)} ciclos · {display(units)} unidades
                    </small>
                  </span>
                  <strong>
                    {liters > 0
                      ? `${display(km / liters)} km/L`
                      : "Sin medición"}
                    <small>{km > 0 ? `${displayCurrency(cents / km)}/km · ${display(km)} km medidos` : ""}</small>
                  </strong>
                </div>
              ))}
            </div>
            <button className="dash-link" onClick={() => onOpen("fuel")}>
              Conciliar cargas y ver rendimiento{" "}
              <ArrowRight size={17} aria-hidden="true" />
            </button>
          </section>
          <section className="dash-card" aria-labelledby="workshop-cost-panel">
            <div className="dash-card-heading">
              <span className="task-symbol">
                <Wrench size={21} aria-hidden="true" />
              </span>
              <h3 id="workshop-cost-panel">Costos registrados de Taller</h3>
              <p>{display(m.workshopClosed)} órdenes terminadas en el periodo.</p>
            </div>
            <p>
              Salidas menos devoluciones por fecha de movimiento. Servicios
              externos por fecha de servicio, aunque estén vinculados a una
              orden.
            </p>
            <dl className="dash-metrics">
              <div>
                <dt>Materiales internos netos</dt>
                <dd>
                  {m.movements
                    ? displayCurrency(m.internalAmount)
                    : "Sin registros"}
                </dd>
              </div>
              <div>
                <dt>Servicios externos ({display(m.externalServices)})</dt>
                <dd>
                  {m.externalServices
                    ? displayCurrency(m.externalAmount)
                    : "Sin registros"}
                </dd>
              </div>
            </dl>
            <small>
              No incluye mano de obra interna ni costos fijos; no se descuenta
              del margen directo.
            </small>
            <button className="dash-link" onClick={() => onOpen("vehicles")}>
              Ver historial por unidad{" "}
              <ArrowRight size={17} aria-hidden="true" />
            </button>
          </section>
          <section className="dash-card" aria-labelledby="stock-panel">
            <div className="dash-card-heading">
              <span className="task-symbol">
                <Package size={21} aria-hidden="true" />
              </span>
              <h3 id="stock-panel">Abasto de piezas</h3>
            </div>
            <p>
              Saldo y demanda vigentes, sin filtro de fecha. No se generan
              compras ni reservas.
            </p>
            <dl className="dash-metrics">
              <div>
                <dt>Artículos registrados</dt>
                <dd>{display(catalogs.products.length)}</dd>
              </div>
              <div>
                <dt>Con faltante para órdenes</dt>
                <dd>{display(m.shortages)}</dd>
              </div>
              <div>
                <dt>En o bajo el mínimo configurado</dt>
                <dd>{display(m.minimum)}</dd>
              </div>
            </dl>
            <button className="dash-link" onClick={() => onOpen("inventory-report")}>
              Ver costos y movimientos <ArrowRight size={17} aria-hidden="true" />
            </button>
          </section>
        </div>
      </section>
    </div>
  );
}

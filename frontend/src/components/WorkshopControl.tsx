import { useMemo, useState } from "react";
import {
  ArrowRight,
  CalendarClock,
  ClipboardCheck,
  ClipboardList,
  Package,
  Pause,
  Wrench,
} from "lucide-react";
import type { Catalogs } from "../catalogs";
import type { Workbench } from "../requests";
import type { TripCase } from "../trip-reviews";
import type { ReportPeriod } from "../report-dates";
import { workshopReport, type WorkshopFilter } from "../workshop-report";
import { MaintenancePriorities } from "./OperationsPriorities";

const money = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN",
});
const decimal = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 1 });
const currency = (c: number) => money.format(c / 100);
const filters: [WorkshopFilter, string][] = [
  ["open", "Abiertas"],
  ["blocked", "Pausas y surtido"],
  ["late", "Atrasadas"],
  ["closed", "Terminadas"],
];

export function WorkshopControl({
  catalogs,
  data,
  trips,
  admin,
  onOrder,
  onUnit,
  onRequests,
  onReviews,
  onPreventive,
  onNewOrder,
}: {
  catalogs: Catalogs;
  data: Workbench;
  trips: TripCase[];
  admin: boolean;
  onOrder: (id: string) => void;
  onUnit: (id: string) => void;
  onRequests: () => void;
  onReviews: () => void;
  onPreventive: () => void;
  onNewOrder: () => void;
}) {
  const [filter, setFilter] = useState<WorkshopFilter>("open");
  const [period, setPeriod] = useState<ReportPeriod>("30");
  const [limit, setLimit] = useState(12);
  const [costLimit, setCostLimit] = useState(8);
  const report = useMemo(() => workshopReport(data, period), [data, period]);
  const names = new Map(catalogs.vehicles.map((v) => [v.id, v.fleetNumber]));
  const titleFor = (id: string) => names.get(id) ?? "Unidad sin ficha";
  const pendingRequests = data.requests.filter(
    (r) => r.status === "pending",
  ).length;
  const pendingPost = trips.filter((t) => t.post && !t.closedAt).length;
  const openRows =
    filter === "blocked"
      ? report.open.filter((r) => r.supplies || r.order.status === "Pausada")
      : filter === "late"
        ? report.open.filter((r) => r.late)
        : report.open;
  const counts = {
    open: report.open.length,
    blocked: report.blocked,
    late: report.late,
    closed: report.closed.length,
  };
  return (
    <div className="workshop-control">
      <section className="inventory-home card">
        <div className="inventory-banner">
          <div>
            <span className="dash-overline">TALLER · OPERACIÓN DIARIA</span>
            <h2>¿Qué sigue en Taller?</h2>
            <p>
              Revisa lo urgente, lo que espera material y las órdenes listas
              para retomar.
            </p>
          </div>
          <button className="button primary" onClick={onNewOrder}>
            <Wrench size={18} aria-hidden="true" /> Nueva orden
          </button>
        </div>
        <div className="workshop-shortcuts">
          <button className="button secondary" onClick={onRequests}>
            <ClipboardList size={18} aria-hidden="true" /> Solicitudes (
            {pendingRequests})
          </button>
          <button className="button secondary" onClick={onReviews}>
            <ClipboardCheck size={18} aria-hidden="true" /> Post-trip (
            {pendingPost})
          </button>
          <button className="button secondary" onClick={onPreventive}>
            <CalendarClock size={18} aria-hidden="true" /> Revisiones periódicas
          </button>
        </div>
        <div className="workshop-stats">
          <div>
            <strong>{report.open.length}</strong>
            <span>Órdenes abiertas</span>
          </div>
          <div>
            <strong>{report.working}</strong>
            <span>En proceso</span>
          </div>
          <div>
            <strong>{report.paused}</strong>
            <span>Pausadas</span>
          </div>
          <div>
            <strong>{report.pendingSupplies}</strong>
            <span>Sin surtir por completo</span>
          </div>
        </div>
        <h3>Cola de trabajo</h3>
        <div
          className="order-category-tabs inventory-tabs"
          role="group"
          aria-label="Filtrar órdenes de Taller"
        >
          {filters.map(([id, label]) => (
            <button
              key={id}
              className={filter === id ? "selected" : ""}
              aria-pressed={filter === id}
              onClick={() => {
                setFilter(id);
                setLimit(12);
              }}
            >
              {label} <strong>{counts[id]}</strong>
            </button>
          ))}
        </div>
        <p className="muted">
          {filter === "closed"
            ? "Cierres del periodo seleccionado en este tablero."
            : filter === "late"
              ? `La fecha estimada ya pasó. ${report.planned} de ${report.open.length} órdenes abiertas tienen fecha estimada.`
              : "Primero urgentes y de prioridad alta. Una pausa o falta de material no equivale a una decisión de circulación."}
        </p>
        {!(filter === "closed" ? report.closed.length : openRows.length) && (
          <p>No hay órdenes en esta vista.</p>
        )}
        {filter === "closed"
          ? report.closed.slice(0, limit).map((o) => (
              <button
                className="inventory-list-button"
                key={o.id}
                onClick={() => onOrder(o.id)}
              >
                <span>
                  <strong>
                    {o.number} · {titleFor(o.form.busId)}
                  </strong>
                  <small>
                    {o.form.reason} · Cierre {o.completion?.date}
                  </small>
                </span>
                <ArrowRight size={18} aria-hidden="true" />
              </button>
            ))
          : openRows
              .slice(0, limit)
              .map(({ order: o, supplies, late, pause }) => (
                <button
                  className="inventory-list-button"
                  key={o.id}
                  onClick={() => onOrder(o.id)}
                >
                  <span>
                    <strong>
                      {o.number} · {titleFor(o.form.busId)} · {o.form.priority}
                    </strong>
                    <small>
                      {o.form.reason} · {o.status}
                    </small>
                    <small>
                      {o.form.assignee?.name || "Sin responsable"} ·{" "}
                      {o.form.estimatedCompletion
                        ? "Entrega " + o.form.estimatedCompletion
                        : "Sin fecha estimada"}
                      {late ? " · Atrasada" : ""}
                    </small>
                    {supplies && (
                      <small>
                        <Package size={14} aria-hidden="true" /> Pendiente de
                        surtido
                      </small>
                    )}
                    {pause && (
                      <small>
                        <Pause size={14} aria-hidden="true" /> Pausa:{" "}
                        {pause.notes}
                      </small>
                    )}
                  </span>
                  <ArrowRight size={18} aria-hidden="true" />
                </button>
              ))}
        {(filter === "closed" ? report.closed.length : openRows.length) >
          limit && (
          <button
            className="button secondary"
            onClick={() => setLimit((n) => n + 12)}
          >
            Ver más órdenes
          </button>
        )}
      </section>
      <MaintenancePriorities
        catalogs={catalogs}
        data={data}
        trips={trips}
        onOpen={onUnit}
      />
      <section
        className="inventory-home card"
        aria-label="Resultados de Taller"
      >
        <div className="inventory-banner">
          <div>
            <span className="dash-overline">SEGUIMIENTO</span>
            <h2>Resultados de Taller</h2>
            <p>
              Fechas de Tijuana. El periodo no cambia la cola de órdenes
              abiertas.
            </p>
          </div>
          <label className="field workshop-period">
            Periodo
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
        <div className="workshop-stats">
          <div>
            <strong>{report.closed.length}</strong>
            <span>Órdenes terminadas</span>
          </div>
          <div>
            <strong>{report.preventive}</strong>
            <span>Tareas preventivas realizadas</span>
          </div>
          <div>
            <strong>{report.corrective}</strong>
            <span>Tareas correctivas realizadas</span>
          </div>
          <div>
            <strong>
              {report.medianHours === null
                ? "Sin datos"
                : decimal.format(report.medianHours) + " h"}
            </strong>
            <span>
              Mediana de apertura a cierre registrado ({report.measuredCycles})
            </span>
          </div>
        </div>
        <p>
          El tiempo de apertura a cierre incluye esperas. No es tiempo de
          reparación ni de unidad parada.
        </p>
        {admin && (
          <div className="workshop-costs">
            <h3>Costos registrados por unidad</h3>
            <p>
              Solo material de almacén neto y servicios externos registrados. No
              incluye mano de obra interna, piezas por pedido ni costos sin
              capturar. El servicio externo se cuenta una vez, aunque esté
              ligado a una orden.
            </p>
            <div className="workshop-stats">
              <div>
                <strong>{currency(report.internal)}</strong>
                <span>Material de almacén neto</span>
              </div>
              <div>
                <strong>{currency(report.external)}</strong>
                <span>Servicios externos</span>
              </div>
              <div>
                <strong>{currency(report.internal + report.external)}</strong>
                <span>Total registrado, MXN</span>
              </div>
            </div>
            {!report.unitCosts.length && (
              <p>No hay movimientos con costo registrado en este periodo.</p>
            )}
            {report.unitCosts.slice(0, costLimit).map((row) => (
              <button
                className="inventory-list-button"
                key={row.unitId}
                onClick={() => onUnit(row.unitId)}
              >
                <span>
                  <strong>
                    {titleFor(row.unitId)} ·{" "}
                    {currency(row.internal + row.external)}
                  </strong>
                  <small>
                    Almacén {currency(row.internal)} · Externos{" "}
                    {currency(row.external)} ({row.externalJobs})
                  </small>
                </span>
                <ArrowRight size={18} aria-hidden="true" />
              </button>
            ))}
            {report.unitCosts.length > costLimit && (
              <button
                className="button secondary"
                onClick={() => setCostLimit((n) => n + 8)}
              >
                Ver más unidades
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

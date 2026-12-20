import { useMemo, useState } from "react";
import type { TripCase } from "../trip-reviews";
import { vehicleTypeLabel, type Vehicle } from "../data";
import type { FuelCycle } from "../../../shared/src/trip-fuel";
import {
  directCostPerKm,
  performanceReport,
  unitFuelReport,
  type PerformanceGroup,
  type VehicleFilter,
} from "../fleet-performance";
import type { ReportPeriod } from "../report-dates";
import { workshopReport } from "../workshop-report";
import type { Workbench } from "../requests";

const fmt = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 2 });
const currency = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN",
});
const money = (n: number) => currency.format(n / 100);
const rate = (n: number | null) =>
  n === null ? "Sin medición" : `${money(n)}/km`;

const periods = (
  <>
    <option value="30">Últimos 30 días</option>
    <option value="90">Últimos 90 días</option>
    <option value="all">Todo el historial</option>
  </>
);

export function FleetPerformance({
  cases,
  cycles,
  vehicles,
  data,
  onOpen,
  expanded,
}: {
  cases: TripCase[];
  cycles: FuelCycle[];
  vehicles: Vehicle[];
  data: Workbench;
  onOpen: (id: string) => void;
  expanded?: boolean;
}) {
  const [period, setPeriod] = useState<ReportPeriod>("30");
  const [group, setGroup] = useState<PerformanceGroup>("unit");
  const [kind, setKind] = useState<VehicleFilter>("all");
  const [unit, setUnit] = useState("");
  const [sort, setSort] = useState("trips");
  const [selected, setSelected] = useState("");
  const { rows, total } = useMemo(
    () => performanceReport(cases, cycles, vehicles, period, group, kind, unit),
    [cases, cycles, vehicles, period, group, kind, unit],
  );
  const sorted = [...rows].sort((a, b) => {
    if (sort === "cost")
      return (
        (directCostPerKm(b) ?? -Infinity) - (directCostPerKm(a) ?? -Infinity)
      );
    if (sort === "margin")
      return (
        (b.measured ? b.margin : -Infinity) -
        (a.measured ? a.margin : -Infinity)
      );
    return b.trips - a.trips || a.label.localeCompare(b.label, "es");
  });
  const current = rows.find((r) => r.id === selected);
  const workshopCosts = useMemo(
    () =>
      workshopReport(data, period).unitCosts.filter(
        (r) =>
          (!unit || r.unitId === unit) &&
          (kind === "all" ||
            vehicles.find((v) => v.id === r.unitId)?.type === kind),
      ),
    [data, period, kind, unit, vehicles],
  );
  return (
    <details className="card trip-case-list" open={expanded || undefined}>
      <summary>
        <strong>Rentabilidad y costo por kilómetro</strong>
      </summary>
      <p>
        Liquidaciones enviadas, no pagos confirmados. Compara grupos usando el
        mismo periodo y tipo de unidad.
      </p>
      <div className="field-grid">
        <label className="field">
          Fecha de liquidación
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value as ReportPeriod)}
          >
            {periods}
          </select>
        </label>
        <label className="field">
          Agrupar por
          <select
            value={group}
            onChange={(e) => {
              setGroup(e.target.value as PerformanceGroup);
              setSelected("");
            }}
          >
            <option value="unit">Unidad</option>
            <option value="driver">Operador titular</option>
            <option value="destination">Destino</option>
          </select>
        </label>
        <label className="field">
          Tipo de unidad
          <select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as VehicleFilter);
              setUnit("");
              setSelected("");
            }}
          >
            <option value="all">Todos</option>
            <option value="bus">Autobús</option>
            <option value="truck">Sprinter</option>
          </select>
        </label>
        <label className="field">
          Unidad
          <select
            value={unit}
            onChange={(e) => {
              setUnit(e.target.value);
              setSelected("");
            }}
          >
            <option value="">Todas</option>
            {vehicles
              .filter((v) => kind === "all" || v.type === kind)
              .map((v) => (
                <option value={v.id} key={v.id}>
                  {v.fleetNumber} · {vehicleTypeLabel(v.type)}
                </option>
              ))}
          </select>
        </label>
        <label className="field">
          Ordenar por
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="trips">Más viajes</option>
            <option value="cost">Mayor costo directo/km</option>
            <option value="margin">Mayor margen directo</option>
          </select>
        </label>
      </div>
      <div className="performance-kpis">
        <div>
          <small>Viajes liquidados</small>
          <strong>{fmt.format(total.trips)}</strong>
          <span>{fmt.format(total.km)} km registrados</span>
        </div>
        <div>
          <small>Valor de viajes</small>
          <strong>
            {total.trips ? money(total.revenue) : "Sin registros"}
          </strong>
          <span>Importe capturado</span>
        </div>
        <div>
          <small>Costo directo medido/km</small>
          <strong>{rate(directCostPerKm(total))}</strong>
          <span>{fmt.format(total.measuredKm)} km medidos</span>
        </div>
        <div>
          <small>Margen directo medido</small>
          <strong>
            {total.measured ? money(total.margin) : "Sin medición"}
          </strong>
          <span>
            {total.measured} de {total.trips} viajes medidos
          </span>
        </div>
      </div>
      <p>
        El costo directo incluye combustible medido, gastos y comisiones brutas.
        Solo se calcula con cobertura completa de combustible; no incluye
        taller, costos fijos ni depreciación. Los importes sin medición no son
        cero.
      </p>
      {group === "driver" && (
        <p>
          Los viajes se atribuyen al titular registrado, incluso cuando hay dos
          operadores. No es una evaluación de conducción individual; carga,
          tráfico, unidad y recorrido también influyen.
        </p>
      )}
      {!sorted.length ? (
        <p>No hay liquidaciones para estos filtros.</p>
      ) : (
        <div
          className="table-scroll"
          tabIndex={0}
          role="region"
          aria-label="Comparativo de viajes y costos"
        >
          <table className="data-table performance-table">
            <thead>
              <tr>
                <th scope="col">
                  {group === "unit"
                    ? "Unidad"
                    : group === "driver"
                      ? "Titular"
                      : "Destino"}
                </th>
                <th scope="col">Viajes / km</th>
                <th scope="col">Valor de viajes</th>
                <th scope="col">Gastos y comisión</th>
                <th scope="col">Cobertura</th>
                <th scope="col">Combustible/km y rendimiento</th>
                <th scope="col">Costo directo/km</th>
                <th scope="col">Margen directo</th>
                <th scope="col">Detalle</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((r) => (
                <tr key={r.id}>
                  <th scope="row">{r.label}</th>
                  <td>
                    {r.trips} viajes
                    <small>
                      {fmt.format(r.km)} km
                      {group === "driver" && r.teamTrips > 0
                        ? ` · ${r.teamTrips} en equipo`
                        : ""}
                    </small>
                  </td>
                  <td>{money(r.revenue)}</td>
                  <td>
                    {money(r.expense)}
                    <small>Comisión: {money(r.commission)}</small>
                  </td>
                  <td>
                    {r.measured}/{r.trips}
                    <progress
                      value={r.measured}
                      max={r.trips}
                      aria-label={`Cobertura de ${r.label}`}
                    />
                    <small>{fmt.format(r.measuredKm)} km</small>
                  </td>
                  <td>
                    {rate(r.measuredKm ? r.fuel / r.measuredKm : null)}
                    <small>
                      {r.fuelTypes.size > 1
                        ? "Combustibles mixtos"
                        : r.fuelLiters > 0
                          ? `${fmt.format(r.measuredKm / r.fuelLiters)} km/L · ${r.fuelTypes.has("diesel") ? "Diésel" : "Gasolina"}`
                          : ""}
                    </small>
                  </td>
                  <td>{rate(directCostPerKm(r))}</td>
                  <td>
                    {r.measured ? money(r.margin) : "Sin medición"}
                    <small>
                      {r.measuredRevenue > 0
                        ? `${fmt.format((100 * r.margin) / r.measuredRevenue)}% medido`
                        : ""}
                    </small>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="button secondary"
                      aria-expanded={selected === r.id}
                      onClick={() => setSelected(selected === r.id ? "" : r.id)}
                    >
                      Viajes
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {current && (
        <section className="trip-inspection-detail">
          <h3>Viajes · {current.label}</h3>
          {current.cases.map((t) => (
            <article className="report-row" key={t.id}>
              <div>
                <strong>
                  {t.number} · {t.fleetNumber}
                </strong>
                <small>
                  {t.detail?.destination || "Sin destino"} · {t.returnDate}
                </small>
              </div>
              <div>
                <strong>{money(t.settlement!.tripValueCents)}</strong>
                <small>
                  {fmt.format(t.settlement!.endKm - t.settlement!.startKm)} km
                </small>
              </div>
              <button
                className="button secondary"
                type="button"
                onClick={() => onOpen(t.id)}
              >
                Ver liquidación
              </button>
            </article>
          ))}
        </section>
      )}
      <h3>Costos de taller registrados por unidad</h3>
      <p>
        Materiales netos por fecha de movimiento y servicios externos por fecha
        de servicio. No se imputan a los viajes ni se duplican en el costo
        directo.
      </p>
      {!workshopCosts.length ? (
        <p>Sin movimientos o servicios externos para estos filtros.</p>
      ) : (
        <div
          className="table-scroll"
          tabIndex={0}
          role="region"
          aria-label="Costos de taller por unidad"
        >
          <table className="data-table">
            <thead>
              <tr>
                <th>Unidad</th>
                <th>Materiales netos</th>
                <th>Servicios externos</th>
                <th>Total registrado</th>
              </tr>
            </thead>
            <tbody>
              {workshopCosts.map((r) => (
                <tr key={r.unitId}>
                  <th scope="row">
                    {vehicles.find((v) => v.id === r.unitId)?.fleetNumber ??
                      r.unitId}
                  </th>
                  <td>{money(r.internal)}</td>
                  <td>{money(r.external)}</td>
                  <td>{money(r.internal + r.external)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
}

export function UnitFuelPerformance({
  cases,
  cycles,
}: {
  cases: TripCase[];
  cycles: FuelCycle[];
}) {
  const [period, setPeriod] = useState<ReportPeriod>("30");
  const [type, setType] = useState("all");
  const rows = unitFuelReport(cycles, period)
    .filter((r) => type === "all" || r.fuelType === type)
    .sort((a, b) => b.km - a.km);
  return (
    <section>
      <h3 className="report-heading">Rendimiento acumulado por unidad</h3>
      <div className="field-grid">
        <label className="field">
          Ciclos terminados en
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value as ReportPeriod)}
          >
            {periods}
          </select>
        </label>
        <label className="field">
          Tipo de combustible
          <select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="all">Todos</option>
            <option value="diesel">Diésel</option>
            <option value="gasoline">Gasolina</option>
          </select>
        </label>
      </div>
      <p>
        Tanque lleno a tanque lleno: kilómetros, litros e importes acumulados de
        ciclos conciliados. No se promedian rendimientos individuales.
      </p>
      {!rows.length ? (
        <p>Aún no hay ciclos completos conciliados en este periodo.</p>
      ) : (
        <div
          className="table-scroll"
          tabIndex={0}
          role="region"
          aria-label="Rendimiento acumulado de combustible"
        >
          <table className="data-table performance-table">
            <thead>
              <tr>
                <th>Unidad</th>
                <th>Combustible</th>
                <th>Ciclos</th>
                <th>km</th>
                <th>Litros</th>
                <th>km/L</th>
                <th>MXN/km</th>
                <th>MXN/L</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.vehicleId}:${r.fuelType}`}>
                  <th scope="row">
                    {cases.find((t) => t.busId === r.vehicleId)?.fleetNumber ??
                      r.vehicleId}
                  </th>
                  <td>{r.fuelType === "diesel" ? "Diésel" : "Gasolina"}</td>
                  <td>{r.count}</td>
                  <td>{fmt.format(r.km)}</td>
                  <td>{fmt.format(r.liters)}</td>
                  <td>{fmt.format(r.km / r.liters)}</td>
                  <td>{money(r.cents / r.km)}</td>
                  <td>{money(r.cents / r.liters)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

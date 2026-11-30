import { useState } from "react";
import { vehicleTypeLabel, type Vehicle } from "../data";
import { vehicleIncidents } from "../fleet";
import { orderCategory } from "../orders";
import type { Workbench } from "../requests";
import { loadTripCases, type TripCase } from "../trip-reviews";
import { circulationLabels, latestCirculation } from "../unit-records";

const dateFormat = new Intl.DateTimeFormat("es-MX", {
  dateStyle: "medium",
  timeZone: "UTC",
});

export function UnitAvailability({
  vehicles,
  data,
  onOpenVehicle,
}: {
  vehicles: Vehicle[];
  data: Workbench;
  onOpenVehicle: (vehicle: Vehicle) => void;
}) {
  const [filter, setFilter] = useState("");
  let trips: TripCase[] = [];
  let tripError = false;
  try {
    trips = loadTripCases();
  } catch {
    tripError = true;
  }

  const units = vehicles
    .map((vehicle) => ({
      vehicle,
      status: latestCirculation(data, vehicle.id)?.status ?? "unevaluated",
    }))
    .filter(({ status }) => !filter || status === filter);

  return (
    <section
      className="card circulation-summary"
      aria-labelledby="unit-availability"
    >
      <h2 id="unit-availability">Disponibilidad técnica</h2>
      <p>
        Consulta la autorización de circulación, las incidencias y las órdenes
        abiertas de cada unidad.
      </p>
      <label className="availability-filter">
        Estado de circulación
        <select
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        >
          <option value="">Todos los estados</option>
          {Object.entries(circulationLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {tripError && (
        <p role="alert">No se pudieron consultar las incidencias de viaje.</p>
      )}
      {!units.length && <p>No hay unidades para este filtro.</p>}
      <ul className="availability-list">
        {units.map(({ vehicle, status }) => {
          const orders = data.orders.filter(
            (order) =>
              order.form.busId === vehicle.id &&
              orderCategory(order) !== "finished",
          );
          const incidents = vehicleIncidents(vehicle.id, data, trips).filter(
            (incident) => !incident.resolution,
          );
          return (
            <li className="availability-unit" key={vehicle.id}>
              <div>
                <h3>
                  {vehicle.fleetNumber} · {vehicleTypeLabel(vehicle.type)}
                </h3>
                {vehicle.plate && <p>Placas {vehicle.plate}</p>}
                <button
                  className="button secondary"
                  onClick={() => onOpenVehicle(vehicle)}
                >
                  Abrir expediente de {vehicle.fleetNumber}
                </button>
              </div>
              <div>
                <span
                  className={`badge ${status === "authorized" ? "green" : status === "unauthorized" ? "red" : "amber"}`}
                >
                  {circulationLabels[status]}
                </span>
                <p>
                  {incidents.length}{" "}
                  {incidents.length === 1
                    ? "incidencia sin resolver"
                    : "incidencias sin resolver"}
                  {tripError && " (consulta parcial)"}
                </p>
              </div>
              <div>
                {!orders.length && <p>Sin órdenes abiertas</p>}
                {orders.length > 0 && (
                  <ul className="availability-orders">
                    {orders.map((order) => {
                      const pause =
                        order.status === "Pausada"
                          ? order.events
                              ?.filter((event) => event.action === "Pausada")
                              .at(-1)
                          : undefined;
                      const estimate = new Date(
                        `${order.form.estimatedCompletion}T00:00:00Z`,
                      );
                      return (
                        <li key={order.id}>
                          <strong>
                            {order.number} · {order.status}
                          </strong>
                          {pause?.notes && (
                            <p>Motivo de pausa: {pause.notes}</p>
                          )}
                          <p>
                            {Number.isFinite(estimate.getTime())
                              ? `Fecha estimada: ${dateFormat.format(estimate)}`
                              : "Sin fecha estimada"}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

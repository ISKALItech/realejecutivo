import type { Catalogs } from "../catalogs";
import type { Workbench } from "../requests";
import {
  currentOdometer,
  fleetRecords,
  lastCaf,
  remainingDays,
} from "../../../shared/src/fleet";
import {
  availableStock,
  orderMaterials,
  pendingSupply,
} from "../../../shared/src/orders";
import {
  circulationLabels,
  latestCirculation,
} from "../../../shared/src/unit-records";
import type { TripCase } from "../trip-reviews";

export function maintenancePriorities(
  catalogs: Catalogs,
  data: Workbench,
  trips: TripCase[],
) {
  const jobs = fleetRecords(data).reviewJobs;
  const rows = catalogs.vehicles
    .map((v) => {
      const pendingOrders = data.orders.filter(
        (x) => x.form.busId === v.id && x.status !== "Finalizada",
      ).length;
      const state = latestCirculation(data, v.id)?.status ?? "unevaluated";
      const baseline = lastCaf(v.id, data);
      const lastKm = trips
        .filter((t) => t.busId === v.id)
        .flatMap((t) => [t.pre?.odometer ?? 0, t.post?.odometer ?? 0])
        .reduce((a, b) => Math.max(a, b), currentOdometer(v, data));
      const flags: { label: string; overdue: boolean }[] = [];
      if (baseline) {
        const left = 15_000 - (lastKm - baseline.odometer);
        if (left <= 1_000)
          flags.push({
            label:
              left < 0 ? `CAF vencido por ${-left} km` : `CAF en ${left} km`,
            overdue: left <= 0,
          });
      } else flags.push({ label: "CAF sin referencia", overdue: false });
      for (const tpl of catalogs.reviews.filter(
        (x) => x.frequency !== "trip" && x.intervalDays,
      )) {
        const last = jobs
          .filter(
            (x) => x.busId === v.id && x.template.id === tpl.id && x.completion,
          )
          .map((x) => x.completion!.date)
          .sort()
          .at(-1);
        if (!last) {
          flags.push({ label: tpl.name + " sin captura", overdue: false });
          continue;
        }
        const days = remainingDays(last, tpl.intervalDays!);
        if (days <= 7)
          flags.push({
            label:
              days < 0
                ? `${tpl.name} vencida hace ${-days} días`
                : `${tpl.name}: ${days} días`,
            overdue: days <= 0,
          });
      }
      return { v, flags, pendingOrders, state };
    })
    .filter(
      (v) => v.flags.length || v.pendingOrders || v.state !== "authorized",
    )
    .sort(
      (a, b) =>
        Number(b.state === "unauthorized") -
          Number(a.state === "unauthorized") ||
        b.flags.filter((f) => f.overdue).length -
          a.flags.filter((f) => f.overdue).length,
    );
  return rows;
}

export function MaintenancePriorities({
  catalogs,
  data,
  trips,
  onOpen,
}: {
  catalogs: Catalogs;
  data: Workbench;
  trips: TripCase[];
  onOpen: (id: string) => void;
}) {
  const rows = maintenancePriorities(catalogs, data, trips);
  return (
    <details className="card trip-case-list">
      <summary>
        <strong>Prioridades de Taller · {rows.length} unidades</strong>
      </summary>
      <p>
        Órdenes abiertas, circulación y preventivos. Los avisos no modifican la
        autorización.
      </p>
      {!rows.length && <p>No hay unidades con pendientes en esta vista.</p>}
      {rows.map(({ v, state, flags, pendingOrders }) => (
        <p key={v.id}>
          <button
            className="text-button"
            onClick={() => onOpen(v.id)}
            type="button"
          >
            {v.fleetNumber}
          </button>{" "}
          · {circulationLabels[state]} · {pendingOrders} órdenes abiertas
          {flags.map((f) => (
            <span
              className={f.overdue ? "badge red" : "badge neutral"}
              key={f.label}
            >
              {f.label}
            </span>
          ))}
        </p>
      ))}
    </details>
  );
}

export function warehousePriorities(catalogs: Catalogs, data: Workbench) {
  const demand = new Map<string, { qty: number; orders: string[] }>();
  for (const order of data.orders.filter((v) => v.status !== "Finalizada")) {
    for (const row of orderMaterials(order)) {
      const qty = pendingSupply(row.estimated, row.delivered - row.returned);
      if (qty <= 0) continue;
      const current = demand.get(row.productId) ?? { qty: 0, orders: [] };
      current.qty += qty;
      current.orders.push(order.number);
      demand.set(row.productId, current);
    }
  }
  const rows = catalogs.products
    .map((p) => {
      const balance = availableStock(p, data.orders);
      const request = demand.get(p.id);
      return {
        p,
        balance,
        request,
        short: (request?.qty ?? 0) > balance + 1e-6,
        minimum: p.minStock != null && balance <= p.minStock,
      };
    })
    .filter((v) => v.short || v.minimum)
    .sort((a, b) => Number(b.short) - Number(a.short));
  return rows;
}

export function WarehousePriorities({
  catalogs,
  data,
}: {
  catalogs: Catalogs;
  data: Workbench;
}) {
  const rows = warehousePriorities(catalogs, data);
  const n = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 3 });
  return (
    <details className="card trip-case-list">
      <summary>
        <strong>Prioridades de Almacén · {rows.length} artículos</strong>
      </summary>
      <p>
        Saldo registrado frente a demanda pendiente de órdenes abiertas. No
        reserva ni compra artículos.
      </p>
      {!rows.length && <p>Sin faltantes ni alertas de mínimo configuradas.</p>}
      {rows.map(({ p, balance, request, short, minimum }) => (
        <p key={p.id}>
          <strong>
            {p.sku} · {p.name}
          </strong>{" "}
          · Saldo: {n.format(balance)} {p.unit}
          {request && (
            <>
              {" "}
              · Demanda: {n.format(request.qty)} ({request.orders.join(", ")})
            </>
          )}
          {short && (
            <span className="badge red">
              Faltan {n.format((request?.qty ?? 0) - balance)} {p.unit}
            </span>
          )}
          {minimum && <span className="badge amber">En o bajo mínimo</span>}
        </p>
      ))}
    </details>
  );
}

import type { SavedOrder } from "../../shared/src/data";
import { hasPartialSupply } from "../../shared/src/orders";
import { lineCents } from "./inventory-report";
import { externalTotal } from "../../shared/src/unit-records";
import type { Workbench } from "./requests";
import { reportWindow, type ReportPeriod } from "./report-dates";

export type WorkshopFilter = "open" | "blocked" | "late" | "closed";

export function workshopReport(
  data: Workbench,
  period: ReportPeriod,
  now = new Date(),
) {
  const window = reportWindow(period, now);
  const open = data.orders
    .filter((o) => o.status !== "Finalizada")
    .map((order) => ({
      order,
      supplies: hasPartialSupply(order),
      late:
        !!order.form.estimatedCompletion &&
        order.form.estimatedCompletion < window.today,
      pause:
        order.status === "Pausada"
          ? [...(order.events ?? [])]
              .reverse()
              .find((e) => e.action === "Pausada")
          : undefined,
    }))
    .sort((a, b) => {
      const priority = { Urgente: 2, Alta: 1, Normal: 0 };
      return (
        priority[b.order.form.priority] - priority[a.order.form.priority] ||
        Number(b.late) - Number(a.late) ||
        Number(!!b.pause || b.supplies) - Number(!!a.pause || a.supplies) ||
        a.order.createdAt.localeCompare(b.order.createdAt)
      );
    });
  const closed = data.orders
    .filter(
      (o) =>
        o.status === "Finalizada" &&
        o.completion &&
        window.includes(o.completion.date),
    )
    .sort((a, b) =>
      (b.completion?.recordedAt ?? "").localeCompare(
        a.completion?.recordedAt ?? "",
      ),
    );
  const durations = closed
    .flatMap((o) => {
      const started = new Date(o.createdAt).getTime(),
        ended = new Date(o.completion!.recordedAt).getTime();
      return Number.isFinite(started) &&
        Number.isFinite(ended) &&
        ended >= started
        ? [(ended - started) / 3600000]
        : [];
    })
    .sort((a, b) => a - b);
  const mid = Math.floor(durations.length / 2);
  const medianHours = !durations.length
    ? null
    : durations.length % 2
      ? durations[mid]
      : (durations[mid - 1] + durations[mid]) / 2;

  const costs = new Map<
    string,
    { unitId: string; internal: number; external: number; externalJobs: number }
  >();
  const unit = (id: string) => {
    const existing = costs.get(id);
    if (existing) return existing;
    const newRow = { unitId: id, internal: 0, external: 0, externalJobs: 0 };
    costs.set(id, newRow);
    return newRow;
  };
  for (const order of data.orders) {
    for (const movement of order.materialConfirmations ?? []) {
      if (!window.includes(movement.at)) continue;
      for (const line of movement.lines)
        unit(order.form.busId).internal +=
          lineCents(line.delivered, line.unitCost) -
          Math.sign(line.returned) *
            lineCents(Math.abs(line.returned), line.unitCost);
    }
  }
  for (const service of data.externalServices ?? []) {
    if (!window.includes(service.date)) continue;
    const row = unit(service.busId);
    row.external += Math.round(externalTotal(service) * 100);
    row.externalJobs += 1;
  }
  const unitCosts = [...costs.values()].sort(
    (a, b) => b.internal + b.external - a.internal - a.external,
  );
  const completedTasks = closed.flatMap((o) => performedTasks(o));
  return {
    open,
    closed,
    medianHours,
    measuredCycles: durations.length,
    unitCosts,
    working: open.filter((o) => o.order.status === "En proceso").length,
    paused: open.filter((o) => o.order.status === "Pausada").length,
    pendingSupplies: open.filter((o) => o.supplies).length,
    blocked: open.filter((o) => o.supplies || o.order.status === "Pausada")
      .length,
    late: open.filter((o) => o.late).length,
    planned: open.filter((o) => !!o.order.form.estimatedCompletion).length,
    preventive: completedTasks.filter(
      (s) =>
        (s.maintenanceType ??
          (s.catalogId === "oil-change" ? "preventive" : "corrective")) ===
        "preventive",
    ).length,
    corrective: completedTasks.filter(
      (s) =>
        (s.maintenanceType ??
          (s.catalogId === "oil-change" ? "preventive" : "corrective")) ===
        "corrective",
    ).length,
    internal: unitCosts.reduce((n, r) => n + r.internal, 0),
    external: unitCosts.reduce((n, r) => n + r.external, 0),
  };
}

function performedTasks(order: SavedOrder) {
  return order.form.services.filter((s) =>
    order.completion?.performedServiceIds.includes(s.id),
  );
}

import type { Catalogs } from "./catalogs";
import type { Workbench } from "./requests";
import {
  orderMaterials,
  pendingSupply,
  orderedPartTotals,
} from "../../shared/src/orders";
import { stock } from "../../shared/src/catalogs";
import { reportWindow, type ReportPeriod } from "./report-dates";

export type MovementKind =
  | "purchase"
  | "opening"
  | "other"
  | "legacy"
  | "out"
  | "return"
  | "correction"
  | "count";
export const movementLabels: Record<MovementKind, string> = {
  purchase: "Compra recibida",
  opening: "Inventario inicial",
  other: "Otra entrada",
  legacy: "Entrada histórica sin clasificar",
  out: "Entrega a orden",
  return: "Devolución",
  correction: "Corrección de devolución",
  count: "Conteo físico",
};
export type Movement = {
  id: string;
  date: string;
  kind: MovementKind;
  productId: string;
  sku: string;
  name: string;
  unit: string;
  quantity: number;
  cents: number | null;
  reference: string;
  at: string;
  actor: string;
};
export function lineCents(quantity: number, unitPrice: number) {
  // Preserve fractional liters and legacy prices to six decimals. Round each positive line to a cent.
  const numerator =
    BigInt(Math.round(quantity * 1_000_000)) *
    BigInt(Math.round(unitPrice * 1_000_000));
  const denominator = 10_000_000_000n;
  return Number((numerator + denominator / 2n) / denominator);
}
const qty = (amount: number) => Math.round(amount * 1e6) / 1e6;
const add = (
  list: Map<string, { id: string; label: string; cents: number }>,
  id: string,
  label: string,
  amount: number,
) => {
  const item = list.get(id) ?? { id, label, cents: 0 };
  item.cents += amount;
  list.set(id, item);
};
const ranked = (m: Map<string, { id: string; label: string; cents: number }>) =>
  [...m.values()].sort(
    (a, b) => b.cents - a.cents || a.label.localeCompare(b.label, "es-MX"),
  );
const fmtDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Tijuana",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const activityDay = (value: string) =>
  Number.isFinite(Date.parse(value)) ? fmtDay.format(new Date(value)) : "";

export function inventoryPosition(catalogs: Catalogs, data: Workbench) {
  const orders = data.orders.filter((o) => o.status !== "Finalizada");
  const need = new Map<string, { pending: number; ids: string[] }>();
  const net = new Map<string, number>();
  for (const order of data.orders) {
    for (const line of orderMaterials(order)) {
      net.set(
        line.productId,
        (net.get(line.productId) ?? 0) + line.delivered - line.returned,
      );
      if (order.status === "Finalizada") continue;
      const pending = pendingSupply(
        line.estimated,
        line.delivered - line.returned,
      );
      if (!pending) continue;
      const row = need.get(line.productId) ?? { pending: 0, ids: [] };
      row.pending += pending;
      row.ids.push(order.id);
      need.set(line.productId, row);
    }
  }
  const pendingOrders = orders.flatMap((order) => {
    const requested = orderMaterials(order).filter(
      (line) =>
        pendingSupply(line.estimated, line.delivered - line.returned) > 0,
    ).length;
    const ordered = (order.form.orderedParts ?? []).filter((p) => {
      const totals = orderedPartTotals(order, p.partId);
      return pendingSupply(p.quantity, totals.delivered - totals.returned) > 0;
    }).length;
    return requested > 0 || ordered > 0 ? [{ order, requested, ordered }] : [];
  });
  const rows = catalogs.products.map((product) => {
    const physical = qty(stock(product) - (net.get(product.id) ?? 0));
    const pending = qty(need.get(product.id)?.pending ?? 0);
    const projected = qty(physical - pending);
    const shortage = qty(Math.max(0, -projected));
    const below = product.minStock != null && projected <= product.minStock;
    const upper = product.maxStock != null && physical > product.maxStock;
    const target = product.maxStock ?? product.minStock ?? 0;
    const suggested =
      below || shortage > 0
        ? qty(Math.max(shortage, target - projected, 0))
        : 0;
    // This is an indicative value, not a valuation method: only use the last documented entry with a positive reference price.
    const last = product.entries.at(-1);
    const referencePrice = last && last.unitCost > 0 ? last.unitCost : null;
    const stockValue =
      physical <= 0
        ? null
        : referencePrice == null
          ? null
          : lineCents(physical, referencePrice);
    return {
      product,
      physical,
      pending,
      projected,
      shortage,
      below,
      upper,
      suggested,
      referencePrice,
      stockValue,
      orderIds: need.get(product.id)?.ids ?? [],
    };
  });
  return {
    rows,
    pendingOrders,
    shortages: rows.filter((r) => r.shortage > 0).length,
    reorder: rows
      .filter((r) => r.below || r.shortage > 0)
      .sort(
        (a, b) =>
          Number(b.shortage > 0) - Number(a.shortage > 0) ||
          a.product.name.localeCompare(b.product.name, "es-MX"),
      ),
    stockValue: rows.reduce((sum, r) => sum + (r.stockValue ?? 0), 0),
    priced: rows.filter((r) => r.stockValue !== null).length,
    positive: rows.filter((r) => r.physical > 0).length,
    negative: rows.filter((r) => r.physical < 0).length,
  };
}

export function inventoryReport(
  catalogs: Catalogs,
  data: Workbench,
  period: ReportPeriod,
  now = new Date(),
) {
  const position = inventoryPosition(catalogs, data);
  const periodFilter = reportWindow(period, now);
  const movements: Movement[] = [];
  const products = new Map(catalogs.products.map((p) => [p.id, p]));
  const unitNames = new Map(
    catalogs.vehicles.map((v) => [v.id, v.fleetNumber]),
  );
  const units = new Map<string, { id: string; label: string; cents: number }>();
  const items = new Map<string, { id: string; label: string; cents: number }>();
  const byOrder = new Map<
    string,
    { id: string; label: string; cents: number }
  >();
  const suppliers = new Map<
    string,
    { id: string; label: string; cents: number }
  >();
  const usedRecently = new Set<string>();
  const priceChanges = catalogs.products
    .flatMap((p) => {
      const [last, previous] = p.entries
        .filter(
          (e) =>
            e.kind === "purchase" &&
            e.unitCost > 0 &&
            e.occurredOn <= periodFilter.today,
        )
        .sort(
          (a, b) =>
            b.occurredOn.localeCompare(a.occurredOn) ||
            b.createdAt.localeCompare(a.createdAt),
        )
        .slice(0, 2);
      if (
        !last ||
        !previous ||
        !periodFilter.includes(last.occurredOn) ||
        last.unitCost === previous.unitCost
      )
        return [];
      return [
        {
          product: p,
          previous,
          last,
          change: (last.unitCost / previous.unitCost - 1) * 100,
        },
      ];
    })
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
  const within90 = reportWindow("90", now);
  let purchases = 0,
    unclassified = 0,
    opening = 0,
    other = 0,
    issued = 0,
    returned = 0,
    corrected = 0;
  let countChanges = 0,
    countChecks = 0,
    purchaseCount = 0,
    outCount = 0,
    unclassifiedCount = 0;
  for (const p of catalogs.products) {
    for (const row of p.entries) {
      if (!periodFilter.includes(row.occurredOn)) continue;
      const kind = row.kind ?? "legacy";
      const value = lineCents(row.quantity, row.unitCost);
      if (kind === "purchase") {
        purchases += value;
        purchaseCount++;
        const label = row.supplier.trim() || "Proveedor no registrado";
        add(suppliers, label.toLocaleLowerCase("es-MX"), label, value);
      } else if (kind === "opening") opening += value;
      else if (kind === "other") other += value;
      else {
        unclassified += value;
        unclassifiedCount++;
      }
      movements.push({
        id: row.id,
        date: row.occurredOn,
        kind,
        productId: p.id,
        sku: p.sku,
        name: p.name,
        unit: p.unit,
        quantity: row.quantity,
        cents: value,
        reference: [row.supplier, row.receiptReference, row.reason]
          .filter(Boolean)
          .join(" · "),
        at: row.createdAt,
        actor: row.actor?.name ?? "",
      });
    }
    for (const row of p.counts ?? []) {
      const date = activityDay(row.recordedAt);
      if (!date || !periodFilter.includes(date)) continue;
      const delta = qty(row.counted - row.previous);
      countChecks++;
      if (delta !== 0) countChanges++;
      movements.push({
        id: row.id,
        date,
        kind: "count",
        productId: p.id,
        sku: p.sku,
        name: p.name,
        unit: p.unit,
        quantity: delta,
        cents: null,
        reference: row.reason,
        at: row.recordedAt,
        actor: row.actorName,
      });
    }
  }
  for (const order of data.orders)
    for (const e of order.materialConfirmations ?? []) {
      const date = activityDay(e.at);
      for (const l of e.lines) {
        if (date && l.delivered > 0 && within90.includes(date))
          usedRecently.add(l.productId);
        if (!date || !periodFilter.includes(date)) continue;
        const p = products.get(l.productId);
        const unitName =
          unitNames.get(order.form.busId) ?? (order.form.busId || "Sin unidad");
        let net = 0;
        for (const [kind, quantity] of [
          ["out", l.delivered],
          ["return", Math.max(0, l.returned)],
          ["correction", Math.max(0, -l.returned)],
        ] as const) {
          if (quantity === 0) continue;
          const value = lineCents(quantity, l.unitCost);
          if (kind === "out") {
            issued += value;
            outCount++;
            net += value;
          }
          if (kind === "return") {
            returned += value;
            net -= value;
          }
          if (kind === "correction") {
            corrected += value;
            net += value;
          }
          movements.push({
            id: `${e.id}:${l.productId}:${kind}`,
            date,
            kind,
            productId: l.productId,
            sku: l.sku || p?.sku || "",
            name: l.name || p?.name || l.productId,
            unit: l.unit,
            quantity: kind === "return" ? quantity : -quantity,
            cents: kind === "return" ? -value : value,
            reference: `${order.number} · ${unitName}`,
            at: e.at,
            actor: e.actorName,
          });
        }
        add(units, order.form.busId, unitName, net);
        add(items, l.productId, `${l.sku} · ${l.name}`, net);
        add(byOrder, order.id, `${order.number} · ${unitName}`, net);
      }
    }
  return {
    position,
    movements: movements.sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        b.at.localeCompare(a.at) ||
        a.id.localeCompare(b.id),
    ),
    purchases,
    unclassified,
    unclassifiedCount,
    opening,
    other,
    issued,
    returned,
    corrected,
    net: issued - returned + corrected,
    priceChanges,
    countChecks,
    countChanges,
    purchaseCount,
    outCount,
    units: ranked(units),
    items: ranked(items),
    orders: ranked(byOrder),
    suppliers: ranked(suppliers),
    withoutRecentUse: position.rows
      .filter((r) => r.physical > 0 && !usedRecently.has(r.product.id))
      .sort(
        (a, b) =>
          (b.stockValue ?? 0) - (a.stockValue ?? 0) ||
          a.product.name.localeCompare(b.product.name, "es-MX"),
      ),
  };
}

export function movementCsv(rows: Movement[]) {
  const quote = (input: string | number | null) => {
    const text = input === null ? "" : String(input);
    // Prevent CSV spreadsheet formulas and retain ordinary negative numeric values.
    const escaped =
      typeof input === "string" && /^[\u0000-\u0020]*[=+\-@]/u.test(text)
        ? "'" + text
        : text;
    return '"' + escaped.replaceAll('"', '""') + '"';
  };
  return (
    "\ufeff" +
    [
      [
        "Fecha Tijuana",
        "Movimiento",
        "SKU",
        "Artículo",
        "Unidad",
        "Cambio de existencia",
        "Importe MXN",
        "Referencia",
        "Registró",
      ],
      ...rows.map((row) => [
        row.date,
        movementLabels[row.kind],
        row.sku,
        row.name,
        row.unit,
        row.quantity,
        row.cents === null ? null : row.cents / 100,
        row.reference,
        row.actor,
      ]),
    ]
      .map((row) => row.map(quote).join(","))
      .join("\r\n")
  );
}

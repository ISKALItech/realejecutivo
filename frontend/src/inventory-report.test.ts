import { describe, expect, it } from "vitest";
import {
  inventoryPosition,
  inventoryReport,
  movementCsv,
} from "./inventory-report";
import { defaultCatalogs } from "./catalogs";
import type { Workbench } from "./requests";
import { emptyForm, type Product, type SavedOrder } from "./data";

const time = new Date("2026-12-15T07:10:00Z");
const date = "2026-12-14";
const at = "2026-12-15T03:00:00Z"; // December 14 in Tijuana.
const base = defaultCatalogs();
const unit = base.vehicles[0];
const product: Product = {
  id: "p",
  sku: "F-01",
  name: "Filtro de aceite",
  description: "",
  location: "A-03",
  unit: "pza",
  cost: 120,
  minStock: 3,
  maxStock: 8,
  entries: [
    {
      id: "opening",
      kind: "opening",
      occurredOn: date,
      createdAt: at,
      quantity: 10,
      unitCost: 100,
      supplier: "",
      receiptReference: "",
    },
    {
      id: "old",
      occurredOn: date,
      createdAt: at,
      quantity: 2,
      unitCost: 90,
      supplier: "Histórico",
      receiptReference: "OLD-1",
    },
    {
      id: "new",
      kind: "purchase",
      occurredOn: date,
      createdAt: at,
      quantity: 6,
      unitCost: 120,
      supplier: "Proveedor A",
      receiptReference: "F-110",
      actor: { id: "w", name: "Almacén" },
    },
  ],
  counts: [
    {
      id: "n",
      previous: 12,
      counted: 10,
      reason: "Faltante cotejado",
      recordedAt: at,
      actorId: "w",
      actorName: "Almacén",
    },
  ],
};
const missing: Product = {
  ...product,
  id: "l",
  sku: "AC-1",
  name: "Aceite",
  unit: "L",
  minStock: null,
  maxStock: null,
  cost: 0,
  counts: undefined,
  entries: [
    {
      id: "zero",
      kind: "other",
      occurredOn: date,
      createdAt: at,
      quantity: 0.625,
      unitCost: 0,
      supplier: "",
      receiptReference: "",
    },
  ],
};
const line = (delivered: number, returned: number) => ({
  productId: product.id,
  name: product.name,
  sku: product.sku,
  unit: product.unit,
  delivered,
  returned,
  unitCost: 110,
});
const order: SavedOrder = {
  id: "o",
  number: "OT-4",
  status: "En proceso",
  createdAt: at,
  form: {
    ...emptyForm(),
    busId: unit.id,
    services: [
      {
        id: "s",
        catalogId: "oil-change",
        name: "CAF",
        category: "Motor",
        hours: 1,
        assignee: "",
        instructions: "",
        materials: [
          { productId: product.id, id: "d", quantity: 15 },
          { productId: missing.id, id: "l1", quantity: 1 },
        ],
      },
    ],
  },
  materialConfirmations: [
    {
      id: "delivered",
      at,
      actorId: "w",
      actorName: "Almacén",
      notes: "",
      lines: [line(8, 0)],
    },
    {
      id: "returned",
      at,
      actorId: "w",
      actorName: "Almacén",
      notes: "",
      lines: [line(0, 3)],
    },
    {
      id: "correction",
      at,
      actorId: "w",
      actorName: "Almacén",
      notes: "Conteo",
      correction: true,
      lines: [line(0, -1)],
    },
  ],
};
const cat = { ...base, products: [product, missing] };
const data: Workbench = { orders: [order], requests: [] };
describe("Almacén, datos operativos y decisiones", () => {
  it("no mezcla compras, saldo valorizado, surtido ni correcciones", () => {
    const r = inventoryReport(cat, data, "30", time);
    expect(r).toMatchObject({
      purchases: 72000,
      unclassified: 18000,
      opening: 100000,
      issued: 88000,
      returned: 33000,
      corrected: 11000,
      net: 66000,
      countChecks: 1,
      countChanges: 1,
    });
    expect(r.position).toMatchObject({
      stockValue: 120000,
      positive: 2,
      priced: 1,
      shortages: 1,
    });
    expect(r.units[0]).toMatchObject({ label: unit.fleetNumber, cents: 66000 });
    expect(r.orders[0]).toMatchObject({ id: order.id, cents: 66000 });
    expect(r.suppliers).toEqual([
      { id: "proveedor a", label: "Proveedor A", cents: 72000 },
    ]);
    expect(r.movements.find((v) => v.kind === "count")).toMatchObject({
      quantity: -2,
      cents: null,
      date,
    });
    expect(r.movements.find((v) => v.kind === "return")).toMatchObject({
      quantity: 3,
      cents: -33000,
    });
    expect(r.movements.find((v) => v.kind === "correction")).toMatchObject({
      quantity: -1,
      cents: 11000,
    });
  });
  it("proyecta mínimos y calcula litros faltantes, sin considerar demanda de órdenes finalizadas", () => {
    const p = inventoryPosition(cat, data);
    expect(p.rows.find((v) => v.product.id === "p")).toMatchObject({
      physical: 10,
      pending: 9,
      projected: 1,
      shortage: 0,
      suggested: 7,
    });
    expect(p.rows.find((v) => v.product.id === "l")).toMatchObject({
      physical: 0.625,
      pending: 1,
      projected: -0.375,
      shortage: 0.375,
      suggested: 0.375,
      stockValue: null,
    });
    const finished = inventoryReport(
      cat,
      { ...data, orders: [{ ...order, status: "Finalizada" }] },
      "30",
      time,
    );
    expect(finished.position.pendingOrders).toHaveLength(0);
    expect(finished.net).toBe(66000);
  });
  it("respeta el periodo sin cambiar el saldo vigente", () => {
    const report = inventoryReport(
      cat,
      data,
      "30",
      new Date("2027-02-14T20:00:00Z"),
    );
    expect(report.movements).toHaveLength(0);
    expect(report.position.stockValue).toBe(120000);
  });
  it("redondea media fracción de centavo en litros y compara compras del mismo SKU", () => {
    const fluid: Product = {
      ...missing,
      entries: [
        {
          ...missing.entries[0],
          id: "prev",
          kind: "purchase",
          occurredOn: "2026-12-13",
          quantity: 0.005,
          unitCost: 199,
          supplier: "Antes",
        },
        {
          ...missing.entries[0],
          id: "last",
          kind: "purchase",
          quantity: 0.005,
          unitCost: 201,
          supplier: "Reciente",
        },
      ],
    };
    const r = inventoryReport(
      { ...cat, products: [fluid] },
      { orders: [], requests: [] },
      "30",
      time,
    );
    expect(r.movements.find((v) => v.id === "last")).toMatchObject({
      cents: 101,
    });
    expect(r.priceChanges[0]).toMatchObject({
      previous: { supplier: "Antes" },
      last: { supplier: "Reciente" },
    });
  });
  it("escapa fórmulas y respeta cantidades negativas en CSV", () => {
    const out = movementCsv([
      {
        id: "a",
        date,
        kind: "out",
        name: 'Filtro "C"',
        sku: "=1+1",
        productId: "a",
        unit: "pza",
        quantity: -2,
        cents: 100,
        reference: "  @SUMA",
        at,
        actor: "",
      },
    ]);
    expect(out).toContain('"\'=1+1"');
    expect(out).toContain('"\'  @SUMA"');
    expect(out).toContain('"Filtro ""C"""');
    expect(out).toContain('"-2"');
  });
});

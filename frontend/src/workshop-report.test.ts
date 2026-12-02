import { describe, expect, it } from "vitest";
import type { SavedOrder } from "../../shared/src/data";
import type { Workbench } from "./requests";
import { workshopReport } from "./workshop-report";

const now = new Date("2026-12-03T06:00:00.000Z"); // 2 dic en Tijuana.
const form: SavedOrder["form"] = {
  busId: "bus",
  reason: "Prueba",
  priority: "Normal",
  scheduledDate: "",
  odometer: "1",
  services: [
    {
      id: "caf",
      catalogId: "oil-change",
      name: "CAF",
      category: "Motor",
      hours: 1,
      assignee: "",
      instructions: "",
      materials: [],
    },
    {
      id: "unscheduled",
      catalogId: "free:u",
      name: "No realizado",
      category: "Motor",
      hours: 1,
      assignee: "",
      instructions: "",
      materials: [],
    },
  ],
};
const order = (id: string, patch: Partial<SavedOrder> = {}): SavedOrder => ({
  id,
  number: id,
  status: "En proceso",
  createdAt: "2026-12-02T18:00:00Z",
  form,
  ...patch,
});
const completion: NonNullable<SavedOrder["completion"]> = {
  date: "2026-12-02",
  odometer: 500,
  performedServiceIds: ["caf"],
  unperformedReasons: { unscheduled: "Pendiente" },
  notes: "",
  actorId: "x",
  actorName: "Taller",
  recordedAt: "2026-12-02T22:00:00Z",
};
const data = (orders: SavedOrder[]): Workbench => ({ orders, requests: [] });
const movement = (
  at: string,
  delivered: number,
  returned: number,
): NonNullable<SavedOrder["materialConfirmations"]>[0] => ({
  id: at,
  at,
  actorId: "x",
  actorName: "Almacén",
  notes: "",
  lines: [
    {
      productId: "p",
      name: "Aceite",
      sku: "P",
      unit: "L",
      delivered,
      returned,
      unitCost: 120,
    },
  ],
});

describe("Control de Taller", () => {
  it("prioriza urgentes y muestra faltante, pausa, atraso y cobertura sin duplicar el bloqueo", () => {
    const missing = {
      ...form,
      priority: "Urgente" as const,
      estimatedCompletion: "2026-12-01",
      services: [
        {
          ...form.services[0],
          materials: [{ id: "m", productId: "p", quantity: 2, unitCost: 120 }],
        },
      ],
    };
    const paused = order("p", {
      status: "Pausada",
      form: missing,
      events: [
        {
          id: "event",
          at: "2026-12-02T19:00:00Z",
          action: "Pausada",
          notes: "Por refacción",
          actorId: "x",
          actorName: "Taller",
        },
      ],
    });
    const other = order("o", {
      form: { ...form, estimatedCompletion: "2026-12-02" },
    });
    const r = workshopReport(
      data([other, paused, order("no-date")]),
      "30",
      now,
    );
    expect(r.open[0]).toMatchObject({
      order: { id: "p" },
      supplies: true,
      late: true,
      pause: { notes: "Por refacción" },
    });
    expect(r).toMatchObject({
      working: 2,
      paused: 1,
      blocked: 1,
      pendingSupplies: 1,
      late: 1,
      planned: 2,
      medianHours: null,
    });
  });
  it("filtra por fecha de trabajo y calcula mediana sólo con duraciones verificables, contando tareas realizadas", () => {
    const orders = [
      order("a", { status: "Finalizada", completion }),
      order("b", {
        status: "Finalizada",
        completion: { ...completion, recordedAt: "2026-12-03T02:00:00Z" },
      }),
      order("old", {
        createdAt: "2026-07-01T18:00:00Z",
        status: "Finalizada",
        completion: {
          ...completion,
          date: "2026-07-01",
          recordedAt: "2026-07-01T17:00:00Z",
        },
      }),
    ];
    expect(workshopReport(data(orders), "30", now)).toMatchObject({
      medianHours: 6,
      measuredCycles: 2,
      preventive: 2,
      corrective: 0,
    });
    const all = workshopReport(data(orders), "all", now);
    expect(all.closed).toHaveLength(3);
    expect(all.measuredCycles).toBe(2);
  });
  it("separa materiales netos y externo vinculado que no duplica el costo; conserva devoluciones como ajuste", () => {
    const o = order("a", {
      materialConfirmations: [
        movement("2026-12-02T20:00:00Z", 5, 0),
        movement("2026-12-02T22:00:00Z", 0, 2),
        movement("2026-12-03T00:00:00Z", 0, -0.5),
        movement("2026-09-01T20:00:00Z", 12, 0),
      ],
    });
    const v: Workbench = {
      ...data([o]),
      externalServices: [
        {
          id: "e",
          busId: "bus",
          orderId: "a",
          kind: "external",
          date: "2026-12-02",
          recordedAt: "2026-12-02T20:00:00Z",
          actorId: "x",
          actorName: "Taller",
          description: "Eléctrico",
          provider: "Demo",
          materialsCost: 700,
          laborCost: 1350,
          notes: "",
        },
      ],
    };
    const r = workshopReport(v, "30", now);
    expect(r).toMatchObject({
      internal: 42000,
      external: 205000,
      unitCosts: [
        { unitId: "bus", internal: 42000, external: 205000, externalJobs: 1 },
      ],
    });
    expect(workshopReport(v, "all", now).internal).toBe(186000);
  });
});

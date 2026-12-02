import { fireEvent, render, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import { AdminDashboard, dashboardMetrics } from "./AdminDashboard";
import { defaultCatalogs } from "../catalogs";
import type { TripCase } from "../trip-reviews";
import type { FuelLoad } from "../../../shared/src/trip-fuel";
import { emptyForm } from "../data";
import type { Workbench } from "../requests";

const catalogs = defaultCatalogs();
const bus = catalogs.vehicles[0];
const now = new Date("2026-12-03T08:02:00Z");
const pre = {
  odometer: 1000,
  answers: {},
  notes: "",
  submittedAt: "2026-12-02T23:00:00Z",
  submittedBy: "driver",
};
const post = { ...pre, odometer: 1600 };
function fill(
  id: string,
  fueledAt: string,
  odometer: number,
  liters: number,
  verified = true,
): FuelLoad {
  return {
    id,
    odometer,
    liters,
    fueledAt,
    enteredAt: fueledAt,
    enteredBy: "driver",
    station: "Demo",
    cents: liters * 2500,
    payment: "credit",
    fullTank: id !== "mid",
    fuelType: "diesel",
    receipt: id === "mid" ? "" : id,
    ...(verified
      ? {
          review: {
            status: "verified",
            note: "",
            at: fueledAt,
            userId: "admin",
            name: "Admin",
            receipt: id,
          },
        }
      : {}),
  };
}
const fuelLoads = [
  fill("init", "2026-12-02T23:00:00Z", 1000, 10),
  fill("mid", "2026-12-03T02:00:00Z", 1300, 30),
  fill("end", "2026-12-03T04:00:00Z", 1600, 120),
];
const complete: TripCase = {
  id: "trip",
  number: "REV-1",
  busId: bus.id,
  fleetNumber: bus.fleetNumber,
  driverId: "driver",
  driverName: "Chofer",
  departureDate: "2026-12-02",
  returnDate: "2026-12-02",
  createdAt: pre.submittedAt,
  pre,
  post,
  template: null,
  closedAt: null,
  closedBy: null,
  closingNotes: "",
  fuelLoads,
  settlement: {
    submittedAt: "2026-12-03T07:50:00Z",
    submittedBy: "driver",
    startKm: 1000,
    endKm: 1600,
    advanceCents: 150000,
    tripValueCents: 1600000,
    operatorRateBps: 1600,
    fuel: fuelLoads,
    expenses: [
      {
        category: "Alimentos",
        cents: 90000,
        note: "",
        advanceOwner: "primary",
      },
    ],
  },
};
const data: Workbench = {
  requests: [],
  orders: [
    {
      id: "order",
      number: "OT-1",
      status: "En proceso",
      createdAt: pre.submittedAt,
      form: { ...emptyForm(), busId: bus.id },
      materialConfirmations: [
        {
          id: "m",
          at: "2026-12-03T07:55:00Z",
          actorId: "w",
          actorName: "Almacén",
          notes: "",
          lines: [
            {
              productId: "p",
              sku: "P",
              name: "Filtro",
              unit: "pza",
              delivered: 3,
              returned: 1,
              unitCost: 45.5,
            },
          ],
        },
      ],
    },
  ],
  externalServices: [
    {
      id: "service",
      busId: bus.id,
      orderId: "order",
      actorId: "a",
      actorName: "Admin",
      recordedAt: "2026-12-03T07:55:00Z",
      date: "2026-12-02",
      kind: "external",
      description: "Servicio ficticio",
      provider: "Demo",
      materialsCost: 175,
      laborCost: 75,
      notes: "",
    },
  ],
  circulationDecisions: [
    {
      busId: bus.id,
      status: "unauthorized",
      id: "stop",
      actorId: "a",
      actorName: "Admin",
      recordedAt: pre.submittedAt,
    },
  ],
};

test("resume datos de operación, separa compras y consumo y no suma dos veces servicios vinculados", () => {
  const m = dashboardMetrics(catalogs, data, [complete], "30", now);
  expect(m).toMatchObject({
    today: "2026-12-03",
    postPending: 1,
    settlementPending: 0,
    fuelPending: 0,
    settled: 1,
    measuredTrips: 1,
    fuelSpend: 400000,
    income: 1600000,
    expenses: 90000,
    commission: 256000,
    margin: 879000,
    unauthorized: 1,
    unevaluated: catalogs.vehicles.length - 1,
    movements: 1,
    internalAmount: 9100,
    externalServices: 1,
    externalAmount: 25000,
  });
  expect(m.measured).toEqual([
    {
      type: "diesel",
      cycles: 1,
      km: 600,
      liters: 150,
      cents: 375000,
      units: 1,
    },
    { type: "gasoline", cycles: 0, km: 0, liters: 0, cents: 0, units: 0 },
  ]);
});

test("no equipara dato faltante con cero; el periodo no altera la bandeja de trabajo", () => {
  const incomplete = {
    ...complete,
    fuelLoads: [
      fuelLoads[0],
      { ...fuelLoads[1], review: undefined },
      fuelLoads[2],
    ],
  };
  const m = dashboardMetrics(catalogs, data, [incomplete], "30", now);
  expect(m).toMatchObject({
    measuredTrips: 0,
    fuelPending: 1,
    postPending: 1,
    noReceipt: 1,
    purchased: 3,
  });
  const later = dashboardMetrics(
    catalogs,
    data,
    [incomplete],
    "30",
    new Date("2027-01-04T12:00:00Z"),
  );
  expect(later).toMatchObject({
    settled: 0,
    measuredTrips: 0,
    postPending: 1,
    fuelPending: 1,
    purchased: 0,
  });
});

test("cada pendiente lleva a su módulo y la cobertura se representa sin inventar datos", () => {
  const open = vi.fn();
  render(
    <AdminDashboard
      catalogs={catalogs}
      data={data}
      trips={[]}
      onOpen={open}
      onUnit={vi.fn()}
    />,
  );
  expect(
    within(
      screen.getByRole("region", { name: "Liquidaciones y margen" }),
    ).getByText("Sin medición"),
  ).toBeInTheDocument();
  fireEvent.change(
    screen.getByRole("combobox", { name: "Periodo del reporte" }),
    { target: { value: "all" } },
  );
  fireEvent.click(
    screen.getByRole("button", { name: /Post trip por aprobar/ }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: /Liquidaciones sin enviar/ }),
  );
  fireEvent.click(screen.getByRole("button", { name: /Cargas por conciliar/ }));
  fireEvent.click(
    screen.getByRole("button", { name: /Artículos con faltante/ }),
  );
  expect(open.mock.calls.map(([page]) => page)).toEqual([
    "trip-reviews",
    "admin-settlements",
    "fuel",
    "materials",
  ]);
});

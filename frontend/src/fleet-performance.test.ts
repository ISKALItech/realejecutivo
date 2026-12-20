import {
  performanceReport,
  directCostPerKm,
  unitFuelReport,
} from "./fleet-performance";
import type { TripCase } from "./trip-reviews";
import type { FuelCycle, FuelLoad } from "../../shared/src/trip-fuel";
import { defaultCatalogs } from "./catalogs";

const base = defaultCatalogs().vehicles;
const bus = base.find((v) => v.type === "bus")!;
const sprinter = {
  ...bus,
  id: "SPR-DEMO",
  fleetNumber: "SPR-DEMO",
  type: "truck" as const,
};
const vehicles = [...base, sprinter];
const now = new Date("2026-12-20T20:00:00Z");
function trip(
  id: string,
  km: number,
  fuel: number,
  vehicle = bus,
): { trip: TripCase; cycle: FuelCycle } {
  const date = "2026-12-19T20:00:00Z";
  const load = (suffix: string, odometer: number): FuelLoad => ({
    id: id + suffix,
    odometer,
    liters: fuel / 2500,
    cents: fuel,
    fuelType: "diesel",
    fullTank: true,
    station: "Demo",
    receipt: id + suffix,
    payment: "credit",
    fueledAt: date,
    enteredAt: date,
    enteredBy: "driver",
    review: {
      status: "verified",
      note: "",
      at: date,
      name: "Admin",
      userId: "admin",
    },
  });
  const from = load("start", 1000),
    to = load("end", 1000 + km);
  return {
    trip: {
      id,
      number: id,
      busId: vehicle.id,
      fleetNumber: vehicle.fleetNumber,
      driverId: "driver",
      driverName: "Chofer titular",
      departureDate: "2026-12-19",
      returnDate: "2026-12-19",
      createdAt: date,
      template: null,
      pre: null,
      post: null,
      closedAt: null,
      closedBy: null,
      closingNotes: "",
      detail: { destination: "Ensenada", folio: id },
      fuelLoads: [from, to],
      settlement: {
        submittedAt: date,
        submittedBy: "driver",
        startKm: 1000,
        endKm: 1000 + km,
        advanceCents: 0,
        tripValueCents: 1000000,
        operatorRateBps: 1000,
        secondOperator: { name: "Segundo", rateBps: 1000, advanceCents: 0 },
        expenses: [{ category: "Casetas", cents: 10000, note: "" }],
        fuel: [from, to],
      },
    },
    cycle: {
      vehicleId: vehicle.id,
      fuelType: "diesel",
      fromLoadId: from.id,
      toLoadId: to.id,
      fromKm: 1000,
      toKm: 1000 + km,
      km,
      liters: fuel / 2500,
      cents: fuel,
      endedAt: date,
    },
  };
}
test("suma numerador y denominador medidos, excluye faltantes sin ocultarlos y no duplica viajes con dos operadores", () => {
  const a = trip("a", 100, 10000);
  const b = trip("b", 300, 60000);
  const c = trip("c", 500, 100000);
  const { rows, total } = performanceReport(
    [a.trip, b.trip, c.trip],
    [a.cycle, b.cycle],
    vehicles,
    "30",
    "driver",
    "all",
    "",
    now,
  );
  expect(rows).toHaveLength(1);
  expect(total).toMatchObject({
    trips: 3,
    teamTrips: 3,
    km: 900,
    revenue: 3000000,
    measured: 2,
    measuredKm: 400,
    fuel: 70000,
    measuredExpense: 20000,
    measuredCommission: 400000,
    margin: 1510000,
  });
  expect(directCostPerKm(total)).toBe(1225);
  expect(total.fuelLiters).toBe(28);
  expect(
    directCostPerKm(
      performanceReport([c.trip], [], vehicles, "30", "unit", "all", "", now)
        .total,
    ),
  ).toBeNull();
});
test("filtra Sprinter y periodo, agrupa por destino y no asigna ciclos de otro viaje", () => {
  const a = trip("a", 100, 10000);
  const b = trip("b", 300, 60000, sprinter);
  const all = [a.trip, b.trip];
  const r = performanceReport(
    all,
    [a.cycle],
    vehicles,
    "30",
    "destination",
    "truck",
    "",
    now,
  );
  expect(r.rows).toHaveLength(1);
  expect(r.total).toMatchObject({ trips: 1, measured: 0 });
  expect(
    performanceReport(
      all,
      [a.cycle, b.cycle],
      vehicles,
      "30",
      "unit",
      "all",
      "",
      new Date("2027-03-01"),
    ).rows,
  ).toHaveLength(0);
});
test("agrupa ciclos de unidad y tipo, suma km y litros y respeta fecha de finalización", () => {
  const a = trip("a", 100, 10000),
    b = trip("b", 300, 60000);
  const rows = unitFuelReport(
    [
      a.cycle,
      b.cycle,
      { ...a.cycle, fuelType: "gasoline" },
      { ...a.cycle, endedAt: "2026-01-01" },
    ],
    "30",
    now,
  );
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({
    count: 2,
    km: 400,
    liters: 28,
    cents: 70000,
  });
});

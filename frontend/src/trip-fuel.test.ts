import { describe, expect, it } from "vitest";
import {
  activeFuelLoads,
  addTripFuel,
  fuelReceipt,
  reviewTripFuel,
  tripContribution,
  verifiedFuelCycles,
  type FuelInput,
} from "../../shared/src/trip-fuel";
import {
  submitTripSettlement,
  type TripSettlementInput,
} from "../../shared/src/trip-settlement";
import type { TripCase } from "../../shared/src/trip-reviews";
import type { AuthUser } from "../../shared/src/auth";

const driver = { id: "d", name: "Chofer", role: "DRIVER" } as AuthUser;
const admin = { id: "a", name: "Admin", role: "ADMIN" } as AuthUser;
const clock = new Date("2026-12-03T01:00:00Z");
const pre = {
  odometer: 1000,
  answers: {},
  notes: "",
  submittedAt: "2026-12-02T15:00:00Z",
  submittedBy: driver.id,
};
const trip = {
  id: "t",
  number: "REV-1",
  busId: "bus",
  fleetNumber: "DEMO",
  driverId: driver.id,
  driverName: driver.name,
  departureDate: "2026-12-02",
  returnDate: "2026-12-02",
  createdAt: pre.submittedAt,
  pre,
  post: null,
  closedAt: null,
  closedBy: null,
  closingNotes: "",
  template: null,
} satisfies TripCase;
const load = (
  hour: string,
  odometer: number,
  liters: number,
  receipt: string,
  fullTank = false,
): FuelInput => ({
  fueledAt: `2026-12-02T${hour}:00:00Z`,
  odometer,
  liters,
  receipt,
  fullTank,
  station: "Estación",
  cents: liters * 2500,
  payment: "credit",
  fuelType: "diesel",
});
const start = load("16", 1000, 10, "A-1", true);
const partial = load("17", 1200, 20, "A-2");
const secondPartial = load("18", 1400, 30, "A-3");
const end = load("19", 1600, 100, "A-4", true);
const capture = (...rows: FuelInput[]) =>
  rows.reduce<TripCase[]>(
    (all, row, i) => addTripFuel(all, driver, "t", String(i), row, clock),
    [trip],
  );
const verify = (all: TripCase[], id: string) =>
  reviewTripFuel(all, admin, "t", id, "verified", "", undefined, clock);
const finish = (all: TripCase[]) =>
  all.map((t) => ({ ...t, post: { ...pre, odometer: 1600 } }));
const input: TripSettlementInput = {
  startKm: 1000,
  endKm: 1600,
  advanceCents: 150000,
  tripValueCents: 1600000,
  operatorRateBps: 1600,
  expenses: [
    { category: "Alimentos", cents: 90000, note: "", advanceOwner: "primary" },
  ],
  fuel: [],
};
describe("Cargas, conciliación y margen de viaje", () => {
  it("suma todas las parciales conciliadas, no suma el llenado inicial y distingue compra de consumo", () => {
    const all = ["0", "1", "2", "3"].reduce(
      verify,
      capture(start, partial, secondPartial, end),
    );
    const settled = submitTripSettlement(finish(all), driver, "t", input);
    const cycles = verifiedFuelCycles(settled);
    expect(cycles).toEqual([
      expect.objectContaining({ km: 600, liters: 150, cents: 375000 }),
    ]);
    expect(settled[0].settlement?.fuel).toHaveLength(4);
    expect(tripContribution(settled[0], cycles)).toEqual(
      expect.objectContaining({
        commission: 256000,
        expenses: 90000,
        fuelPurchased: 400000,
        fuel: 375000,
        margin: 879000,
      }),
    );
  });
  it("no inventa margen si falta verificar una carga parcial o el ciclo abarca otro viaje", () => {
    const all = ["0", "2"].reduce(verify, capture(start, partial, end));
    const settled = submitTripSettlement(finish(all), driver, "t", input);
    expect(verifiedFuelCycles(settled)).toEqual([]);
    expect(tripContribution(settled[0], [])).toMatchObject({
      margin: null,
      fuel: null,
    });
    expect(
      tripContribution(settled[0], [
        {
          vehicleId: "bus",
          fuelType: "diesel",
          fromLoadId: "0",
          toLoadId: "2",
          fromKm: 999,
          toKm: 1600,
          km: 601,
          liters: 150,
          cents: 375000,
          endedAt: end.fueledAt,
        },
      ])?.margin,
    ).toBeNull();
  });
  it("bloquea otro chofer, carga duplicada, fecha fuera de viaje y doble captura en liquidación", () => {
    const all = capture(start);
    expect(() =>
      addTripFuel([trip], { ...driver, id: "other" }, "t", "x", start, clock),
    ).toThrow(/titular/);
    expect(() =>
      addTripFuel(all, driver, "t", "x", { ...partial, receipt: "A 1" }, clock),
    ).toThrow(/ya existe/i);
    expect(() =>
      addTripFuel(
        all,
        driver,
        "t",
        "x",
        { ...partial, fueledAt: "2026-12-02T01:00:00Z" },
        clock,
      ),
    ).toThrow(/fecha/);
    expect(() =>
      submitTripSettlement(finish(all), driver, "t", {
        ...input,
        fuel: [start],
      }),
    ).toThrow(/duplicadas/);
    expect(() =>
      addTripFuel(finish(all), driver, "t", "x", partial, clock),
    ).toThrow(/Post trip/);
  });
  it("solo Admin concilia; puede completar un folio faltante conservando el original", () => {
    const all = capture({ ...start, receipt: "" });
    expect(() => verify(all, "0")).toThrow(/folio/);
    expect(() =>
      reviewTripFuel(all, driver, "t", "0", "verified", "", "X", clock),
    ).toThrow(/Administración/);
    const reviewed = reviewTripFuel(
      all,
      admin,
      "t",
      "0",
      "verified",
      "",
      "T-012",
      clock,
    );
    expect(reviewed[0].fuelLoads?.[0].receipt).toBe("");
    expect(fuelReceipt(reviewed[0].fuelLoads![0])).toBe("T-012");
    expect(reviewed[0].fuelLoads?.[0].review).toMatchObject({
      status: "verified",
      userId: "a",
    });
    expect(() =>
      reviewTripFuel(reviewed, admin, "t", "0", "verified", "", "OTRO", clock),
    ).toThrow();
  });
  it("permite anular con motivo antes de liquidar y conserva historial", () => {
    const all = capture(start);
    const settled = submitTripSettlement(finish(all), driver, "t", input);
    expect(() =>
      reviewTripFuel(
        settled,
        admin,
        "t",
        "0",
        "void",
        "Duplicado",
        undefined,
        clock,
      ),
    ).toThrow(/después/);
    const voided = reviewTripFuel(
      all,
      admin,
      "t",
      "0",
      "void",
      "Duplicado",
      undefined,
      clock,
    );
    expect(activeFuelLoads(voided[0])).toEqual([]);
    expect(voided[0].fuelLoads?.[0].review?.note).toBe("Duplicado");
  });
  it("un llenado conciliado sin movimiento no pierde lo consumido en espera", () => {
    const all = ["0", "1", "2"].reduce(
      verify,
      capture(start, load("17", 1000, 8, "Z", true), end),
    );
    expect(verifiedFuelCycles(all)).toEqual([
      expect.objectContaining({ liters: 108 }),
    ]);
  });
});

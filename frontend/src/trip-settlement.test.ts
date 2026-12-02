import {
  applyCommand,
  emptyOperations,
  type Command,
} from "../../shared/src/operations";
import {
  inspectionTemplate,
  checkInGroups,
} from "../../shared/src/trip-check-in";
import { defaultCatalogs } from "./catalogs";
import { loadTripCases } from "./trip-reviews";
import {
  settlementTotals,
  type TripSettlementInput,
} from "../../shared/src/trip-settlement";
import { testUsers } from "./testing/WorkbenchHarness";

const input: TripSettlementInput = {
  startKm: 1900,
  endKm: 2800,
  tripValueCents: 1_600_000,
  operatorRateBps: 1600,
  advanceCents: 150_000,
  expenses: [
    { category: "Casetas", cents: 90_000, note: "", advanceOwner: "primary" },
  ],
  fuel: [
    {
      odometer: 2500,
      liters: 50,
      cents: 130_000,
      station: "Estación de prueba",
      payment: "credit",
      fullTank: false,
    },
  ],
};

test("liquida $1,960 en el caso confirmado y no descuenta el combustible a crédito", () => {
  const result = settlementTotals(input);
  expect(result.primary).toEqual({
    commission: 256_000,
    balance: 60_000,
    payout: 196_000,
  });
  expect(result.fuelCredit).toBe(130_000);
  expect(result.kilometers).toBe(900);
});

test("dos operadores al 10% del mismo viaje con viáticos separados", () => {
  const result = settlementTotals({
    ...input,
    operatorRateBps: 1000,
    secondOperator: {
      name: "Segundo operador",
      rateBps: 1000,
      advanceCents: 0,
    },
  });
  expect(result.primary).toMatchObject({
    commission: 160_000,
    payout: 100_000,
  });
  expect(result.secondary).toEqual({
    commission: 160_000,
    balance: 0,
    payout: 160_000,
  });
});

test("viaje, Pre trip, Post trip y liquidación comparten persistencia y dueño", () => {
  const initial = emptyOperations();
  const data = defaultCatalogs();
  initial.catalogs.vehicles = data.vehicles;
  initial.catalogs.reviews = data.reviews.map((review) =>
    review.id === "trip"
      ? { ...review, aspects: [{ id: "frenos", text: "Frenos" }] }
      : review,
  );
  const driver = testUsers.driver;
  const id = crypto.randomUUID();
  const started = applyCommand(
    initial,
    driver,
    {
      type: "trip.start",
      clientId: id,
      input: {
        busId: data.vehicles[0].id,
        departureDate: "2026-12-01",
        returnDate: "2026-12-02",
        detail: { destination: "Mexicali", folio: "0001" },
      },
    },
    1,
  );
  const template = inspectionTemplate(
    started.trips[0],
    initial.catalogs.reviews.find((r) => r.id === "trip"),
  )!;
  expect(checkInGroups(template).map((g) => g.title)).toEqual([
    "Revisión física",
    "Revisión mecánica visual y funcional",
    "Puntos adicionales de la unidad",
  ]);
  const checks = Object.fromEntries(
    template.aspects.map((a) => [a.id, "good" as const]),
  );
  const pre: Command = {
    type: "trip.submit",
    id,
    stage: "pre",
    templateId: template.id,
    answers: checks,
    notes: "",
    odometer: 1900,
  };
  const post: Command = { ...pre, stage: "post", odometer: 2800 };
  const settle: Command = { type: "trip.settle", id, input };
  expect(() => applyCommand(started, driver, post, 2)).toThrow("primero");
  expect(() => applyCommand(started, driver, settle, 2)).toThrow("revisiones");
  expect(() =>
    applyCommand(started, driver, { ...pre, answers: { frenos: "good" } }, 2),
  ).toThrow("todos los aspectos");
  const checked = applyCommand(started, driver, pre, 2);
  expect(() =>
    applyCommand(
      checked,
      testUsers.mechanic,
      { type: "trip.close", id, notes: "" },
      3,
    ),
  ).toThrow("ambas revisiones");
  expect(() =>
    applyCommand(checked, driver, { ...post, odometer: 1899 }, 3),
  ).toThrow("odómetro");
  const completed = applyCommand(checked, driver, post, 3);
  const approve = { type: "trip.close", id, notes: "Revisado" } as const;
  expect(() => applyCommand(completed, driver, approve, 4)).toThrow("perfil");
  const approved = applyCommand(completed, testUsers.mechanic, approve, 4);
  expect(approved.trips[0].closedBy?.id).toBe(testUsers.mechanic.id);
  expect(approved.trips[0].closingNotes).toBe("Revisado");
  expect(approved.workbench).toEqual(completed.workbench);
  expect(() => applyCommand(completed, testUsers.mechanic, settle, 4)).toThrow(
    "perfil",
  );
  expect(() =>
    applyCommand(completed, { ...driver, id: "otro" }, settle, 4),
  ).toThrow("Solo el chofer");
  expect(() =>
    applyCommand(
      completed,
      driver,
      { ...settle, input: { ...input, endKm: 2801 } },
      4,
    ),
  ).toThrow("coincidir");
  expect(() =>
    applyCommand(
      completed,
      driver,
      {
        ...settle,
        input: {
          ...input,
          fuel: [{ ...input.fuel[0], advanceOwner: "primary" }],
        },
      },
      4,
    ),
  ).toThrow("carga");
  const settled = applyCommand(completed, driver, settle, 4);
  expect(loadTripCases(JSON.stringify(settled.trips))[0]).toMatchObject({
    id,
    detail: { destination: "Mexicali", folio: "0001" },
    settlement: { ...input, submittedBy: driver.id },
  });
  expect(() => applyCommand(settled, driver, settle, 5)).toThrow(
    "una sola vez",
  );
});

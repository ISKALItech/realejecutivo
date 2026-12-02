import type { AuthUser } from "./auth";
import type { TripCase } from "./trip-reviews";
import { sameFuelLine, settlementFuelLines } from "./trip-fuel";

export const expenseCategories = [
  "Casetas",
  "Alimentos",
  "Hospedaje",
  "Estacionamiento",
  "Otros",
] as const;
export type TripSettlementInput = {
  startKm: number;
  endKm: number;
  advanceCents: number;
  tripValueCents: number;
  operatorRateBps: number;
  secondOperator?: { name: string; rateBps: number; advanceCents: number };
  expenses: {
    category: (typeof expenseCategories)[number];
    cents: number;
    note: string;
    advanceOwner?: "primary" | "secondary";
  }[];
  fuel: {
    odometer: number;
    liters: number;
    cents: number;
    station: string;
    payment: "cash" | "credit";
    fullTank: boolean;
    advanceOwner?: "primary" | "secondary";
  }[];
};
export type TripSettlement = TripSettlementInput & {
  submittedAt: string;
  submittedBy: string;
};
const integral = (v: number, min = 0, max = 1_000_000_000) =>
  Number.isSafeInteger(v) && v >= min && v <= max;
const cash = (v: number, min = 0) => integral(v, min, 100_000_000);

export function validateTripSettlement(input: TripSettlementInput): void {
  if (
    !integral(input.startKm) ||
    !integral(input.endKm) ||
    input.endKm < input.startKm
  )
    throw new Error("El odómetro final no puede ser menor que el inicial.");
  if (
    !cash(input.advanceCents) ||
    !Array.isArray(input.expenses) ||
    !Array.isArray(input.fuel) ||
    input.expenses.length > 30 ||
    input.fuel.length > 30
  )
    throw new Error(
      "Revisa el anticipo o la cantidad de registros (máximo 30 de cada tipo).",
    );
  if (
    !cash(input.tripValueCents, 1) ||
    !integral(input.operatorRateBps, 0, 10_000) ||
    (input.secondOperator &&
      (typeof input.secondOperator.name !== "string" ||
        !input.secondOperator.name.trim() ||
        input.secondOperator.name.length > 120 ||
        !cash(input.secondOperator.advanceCents) ||
        !integral(input.secondOperator.rateBps, 0, 10_000) ||
        input.secondOperator.rateBps + input.operatorRateBps > 10_000))
  )
    throw new Error(
      "Revisa el importe del viaje, los operadores y sus porcentajes (hasta 100% en total).",
    );
  const validOwner = (v: unknown) =>
    v === undefined ||
    v === "primary" ||
    (v === "secondary" && Boolean(input.secondOperator));
  for (const line of input.expenses) {
    if (
      !line ||
      !validOwner(line.advanceOwner) ||
      !expenseCategories.includes(line.category) ||
      !cash(line.cents, 1) ||
      typeof line.note !== "string" ||
      line.note.length > 200 ||
      (line.category === "Otros" && !line.note.trim())
    )
      throw new Error(
        "Cada gasto necesita categoría e importe. Especifica el concepto de Otros.",
      );
  }
  for (const line of input.fuel) {
    if (
      !line ||
      !integral(line.odometer, input.startKm, input.endKm) ||
      !Number.isFinite(line.liters) ||
      line.liters < 0.001 ||
      line.liters > 2000 ||
      Math.abs(line.liters * 1000 - Math.round(line.liters * 1000)) > 0.00001 ||
      !cash(line.cents, 1) ||
      typeof line.station !== "string" ||
      !line.station.trim() ||
      line.station.length > 120 ||
      !["cash", "credit"].includes(line.payment) ||
      !validOwner(line.advanceOwner) ||
      (line.payment === "credit" && line.advanceOwner !== undefined) ||
      typeof line.fullTank !== "boolean"
    )
      throw new Error(
        "Revisa estación, odómetro, litros, forma de pago e importe de cada carga.",
      );
  }
}

export function submitTripSettlement(
  cases: TripCase[],
  user: AuthUser,
  id: string,
  input: TripSettlementInput,
): TripCase[] {
  const trip = cases.find((item) => item.id === id);
  if (!trip || user.role !== "DRIVER" || trip.driverId !== user.id)
    throw new Error("Solo el chofer del viaje puede enviar su liquidación.");
  if (!trip.pre || !trip.post || trip.settlement)
    throw new Error(
      "Completa las dos revisiones y envía la liquidación una sola vez.",
    );
  const registered = settlementFuelLines(trip);
  if (input.fuel.some((row, i) => [...registered, ...input.fuel.slice(0,i)].some((other) => sameFuelLine(row, other))))
    throw new Error("Hay cargas duplicadas. Las registradas durante el viaje ya se incluyen.");
  const combined = { ...input, fuel: [...registered, ...input.fuel] };
  validateTripSettlement(combined);
  if (
    (trip.pre.odometer !== undefined && trip.pre.odometer !== input.startKm) ||
    (trip.post.odometer !== undefined && trip.post.odometer !== input.endKm)
  )
    throw new Error(
      "El kilometraje debe coincidir con lo registrado en las revisiones.",
    );
  return cases.map((item) =>
    item.id === id
      ? {
          ...item,
          settlement: {
            ...structuredClone(combined),
            submittedAt: new Date().toISOString(),
            submittedBy: user.id,
          },
        }
      : item,
  );
}

export function settlementTotals(input: TripSettlementInput) {
  const fuelCash = input.fuel
    .filter((v) => v.payment === "cash")
    .reduce((sum, v) => sum + v.cents, 0);
  const fuelCredit = input.fuel
    .filter((v) => v.payment === "credit")
    .reduce((sum, v) => sum + v.cents, 0);
  const expenses = input.expenses.reduce((sum, v) => sum + v.cents, 0);
  const operatorTotals = (
    owner: "primary" | "secondary",
    advance: number,
    rateBps: number,
  ) => {
    const spent = [...input.expenses, ...input.fuel]
      .filter((v) => v.advanceOwner === owner)
      .reduce((sum, v) => sum + v.cents, 0);
    const balance = advance - spent;
    const commission = Math.round((input.tripValueCents * rateBps) / 10_000);
    // A shortfall is reconciled separately and never increases the operator payout.
    return { balance, commission, payout: commission - Math.max(0, balance) };
  };
  const primary = operatorTotals(
    "primary",
    input.advanceCents,
    input.operatorRateBps,
  );
  const secondary = input.secondOperator
    ? operatorTotals(
        "secondary",
        input.secondOperator.advanceCents,
        input.secondOperator.rateBps,
      )
    : null;
  const kilometers = input.endKm - input.startKm;
  return {
    fuelCash,
    fuelCredit,
    expenses,
    primary,
    secondary,
    kilometers,
    loadedLiters:
      input.fuel.reduce((sum, v) => sum + Math.round(v.liters * 1000), 0) /
      1000,
    fuelPurchasedCentsPerKm:
      kilometers > 0 ? (fuelCash + fuelCredit) / kilometers : null,
  };
}

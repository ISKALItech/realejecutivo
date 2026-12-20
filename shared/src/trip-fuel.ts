import type { AuthUser } from "./auth";
import type { TripCase } from "./trip-reviews";
import { settlementTotals, type TripSettlementInput } from "./trip-settlement";

type FuelLine = TripSettlementInput["fuel"][number];
export type FuelInput = Omit<FuelLine, "advanceOwner"> & {
  fueledAt: string;
  fuelType: "diesel" | "gasoline";
  receipt: string;
  advanceOwner?: "primary";
};
export type FuelReviewStatus = "verified" | "observed" | "void";
export type FuelLoad = FuelInput & {
  id: string;
  enteredAt: string;
  enteredBy: string;
  review?: {
    status: FuelReviewStatus;
    note: string;
    at: string;
    userId: string;
    name: string;
    receipt?: string;
  };
};

export const fuelReceipt = (row: FuelLoad) =>
  row.review?.receipt || row.receipt;
const key = (value: string) =>
  value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
export const sameFuelLine = (a: FuelLine, b: FuelLine) =>
  a.odometer === b.odometer &&
  a.cents === b.cents &&
  Math.round(a.liters * 1000) === Math.round(b.liters * 1000) &&
  key(a.station) === key(b.station);
export const activeFuelLoads = (trip: TripCase) =>
  (trip.fuelLoads ?? []).filter((v) => v.review?.status !== "void");
export const settlementFuelLines = (trip: TripCase): FuelLine[] =>
  activeFuelLoads(trip).map(
    ({
      odometer,
      liters,
      cents,
      station,
      payment,
      fullTank,
      advanceOwner,
    }) => ({
      odometer,
      liters,
      cents,
      station,
      payment,
      fullTank,
      advanceOwner,
    }),
  );

export function addTripFuel(
  cases: TripCase[],
  user: AuthUser,
  tripId: string,
  id: string,
  input: FuelInput,
  now = new Date(),
): TripCase[] {
  const trip = cases.find((t) => t.id === tripId);
  if (!trip || user.role !== "DRIVER" || trip.driverId !== user.id)
    throw new Error(
      "Solo el chofer titular puede registrar cargas de este viaje.",
    );
  if (
    trip.pre?.odometer === undefined ||
    trip.post ||
    trip.closedAt ||
    trip.settlement
  )
    throw new Error(
      "Registra la carga después del Pre trip y antes del Post trip.",
    );
  const at = new Date(input.fueledAt);
  const millis = at.getTime();
  const localDay = Number.isFinite(millis)
    ? new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Tijuana",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(at)
    : [];
  const day = ["year", "month", "day"]
    .map((type) => localDay.find((p) => p.type === type)?.value)
    .join("-");
  if (
    !Number.isFinite(millis) ||
    millis > now.getTime() + 300_000 ||
    day < trip.departureDate ||
    !Number.isSafeInteger(input.odometer) ||
    input.odometer < trip.pre.odometer ||
    input.odometer > 1_000_000_000 ||
    !Number.isFinite(input.liters) ||
    input.liters < 0.001 ||
    input.liters > 2000 ||
    Math.abs(input.liters * 1000 - Math.round(input.liters * 1000)) > 0.00001 ||
    !Number.isSafeInteger(input.cents) ||
    input.cents < 1 ||
    input.cents > 100_000_000 ||
    !key(input.station) ||
    input.station.length > 120 ||
    input.receipt.length > 100 ||
    (input.receipt.trim() && !key(input.receipt)) ||
    !["cash", "credit"].includes(input.payment) ||
    !["diesel", "gasoline"].includes(input.fuelType) ||
    typeof input.fullTank !== "boolean" ||
    (input.advanceOwner !== undefined &&
      (input.advanceOwner !== "primary" || input.payment !== "cash"))
  )
    throw new Error(
      "Revisa la fecha del viaje, odómetro, estación, folio, litros e importe de la carga.",
    );
  if ((trip.fuelLoads?.length ?? 0) >= 30)
    throw new Error("Este viaje alcanzó el máximo de 30 registros de carga.");
  const normalized = {
    ...input,
    fueledAt: at.toISOString(),
    station: input.station.trim(),
    receipt: input.receipt.trim(),
  };
  if (
    cases.some((row) => row.fuelLoads?.some((v) => v.id === id)) ||
    cases.some((row) =>
      activeFuelLoads(row).some(
        (v) =>
          (row.busId === trip.busId && sameFuelLine(v, normalized)) ||
          (normalized.receipt &&
            key(fuelReceipt(v)) === key(normalized.receipt) &&
            key(v.station) === key(normalized.station) &&
            new Date(v.fueledAt).getTime() >= millis - 86_400_000 &&
            new Date(v.fueledAt).getTime() <= millis + 86_400_000),
      ),
    )
  )
    throw new Error(
      "Ya existe una carga con esos datos o ese folio de estación.",
    );
  const existing = activeFuelLoads(trip);
  if (
    existing.some(
      (v) =>
        (v.fueledAt < normalized.fueledAt &&
          v.odometer > normalized.odometer) ||
        (v.fueledAt > normalized.fueledAt && v.odometer < normalized.odometer),
    )
  )
    throw new Error(
      "El odómetro no coincide con la secuencia de cargas del viaje.",
    );
  return cases.map((t) =>
    t.id === tripId
      ? {
          ...t,
          fuelLoads: [
            ...(t.fuelLoads ?? []),
            {
              ...normalized,
              id,
              enteredAt: now.toISOString(),
              enteredBy: user.id,
            },
          ],
        }
      : t,
  );
}

export function reviewTripFuel(
  cases: TripCase[],
  user: AuthUser,
  tripId: string,
  loadId: string,
  status: FuelReviewStatus,
  note: string,
  suppliedReceipt?: string,
  now = new Date(),
): TripCase[] {
  if (user.role !== "ADMIN")
    throw new Error("Solo Administración puede conciliar las cargas.");
  const trip = cases.find((t) => t.id === tripId);
  const row = trip?.fuelLoads?.find((v) => v.id === loadId);
  if (!trip || !row || row.review?.status === "void")
    throw new Error("La carga no está disponible.");
  const priorReceipt = fuelReceipt(row);
  const receipt = suppliedReceipt?.trim() || priorReceipt;
  if (
    !["verified", "observed", "void"].includes(status) ||
    note.length > 400 ||
    receipt.length > 100 ||
    (suppliedReceipt?.trim() && (status !== "verified" || !!priorReceipt)) ||
    (status === "verified" ? !key(receipt) : !note.trim())
  )
    throw new Error(
      "Para conciliar se requiere folio; para observar o anular, indica un motivo.",
    );
  if (
    status === "verified" &&
    cases.some((t) =>
      activeFuelLoads(t).some(
        (v) =>
          v.id !== row.id &&
          key(fuelReceipt(v)) === key(receipt) &&
          key(v.station) === key(row.station) &&
          Math.abs(Date.parse(v.fueledAt) - Date.parse(row.fueledAt)) <=
            86_400_000,
      ),
    )
  )
    throw new Error("El folio ya existe en otra carga de esa estación.");
  if (status === "void" && trip.settlement)
    throw new Error(
      "No se puede anular una carga después de enviar la liquidación.",
    );
  return cases.map((t) =>
    t.id === tripId
      ? {
          ...t,
          fuelLoads: t.fuelLoads!.map((v) =>
            v.id !== loadId
              ? v
              : {
                  ...v,
                  review: {
                    status,
                    note: note.trim(),
                    at: now.toISOString(),
                    userId: user.id,
                    name: user.name,
                    ...(receipt && !v.receipt ? { receipt } : {}),
                  },
                },
          ),
        }
      : t,
  );
}

export type FuelCycle = {
  vehicleId: string;
  fuelType: FuelInput["fuelType"];
  fromLoadId: string;
  toLoadId: string;
  fromKm: number;
  toKm: number;
  km: number;
  liters: number;
  cents: number;
  endedAt: string;
};
export function verifiedFuelCycles(cases: TripCase[]): FuelCycle[] {
  const ids = new Set(cases.map((v) => v.busId));
  const cycles: FuelCycle[] = [];
  for (const vehicleId of ids) {
    const trips = cases.filter((v) => v.busId === vehicleId);
    const rows = trips
      .flatMap(activeFuelLoads)
      .sort(
        (a, b) =>
          a.fueledAt.localeCompare(b.fueledAt) || a.odometer - b.odometer,
      );
    // Cargas históricas sin fecha/folio no acreditan cobertura de un ciclo.
    const unlinked = trips.flatMap((t) => {
      const logged = settlementFuelLines(t);
      return (t.settlement?.fuel ?? []).filter(
        (v) => !logged.some((w) => sameFuelLine(v, w)),
      );
    });
    let start: FuelLoad | undefined;
    let litersM = 0,
      cents = 0,
      lastKm = 0;
    for (const row of rows) {
      if (
        row.review?.status !== "verified" ||
        (start && (row.fuelType !== start.fuelType || row.odometer < lastKm))
      )
        start = undefined;
      if (row.review?.status !== "verified") continue;
      if (start) {
        litersM += Math.round(row.liters * 1000);
        cents += row.cents;
        if (
          row.fullTank &&
          row.odometer > start.odometer &&
          !unlinked.some(
            (v) => v.odometer >= start!.odometer && v.odometer <= row.odometer,
          )
        ) {
          cycles.push({
            vehicleId,
            fuelType: row.fuelType,
            fromLoadId: start.id,
            toLoadId: row.id,
            fromKm: start.odometer,
            toKm: row.odometer,
            km: row.odometer - start.odometer,
            liters: litersM / 1000,
            cents,
            endedAt: row.fueledAt,
          });
        }
      }
      if (row.fullTank && (!start || row.odometer > start.odometer)) {
        start = row;
        litersM = 0;
        cents = 0;
      }
      lastKm = row.odometer;
    }
  }
  return cycles;
}

export function tripContribution(trip: TripCase, cycles: FuelCycle[]) {
  const s = trip.settlement;
  if (!s) return null;
  const t = settlementTotals(s);
  const loadIds = new Set(activeFuelLoads(trip).map((row) => row.id));
  const contained = cycles
    .filter(
      (v) =>
        v.vehicleId === trip.busId &&
        loadIds.has(v.fromLoadId) &&
        loadIds.has(v.toLoadId) &&
        v.fromKm >= s.startKm &&
        v.toKm <= s.endKm,
    )
    .sort((a, b) => a.fromKm - b.fromKm);
  const exact =
    contained.length > 0 &&
    contained[0].fromKm === s.startKm &&
    contained.at(-1)?.toKm === s.endKm &&
    contained.every(
      (v, i) =>
        i === 0 ||
        (contained[i - 1].toKm === v.fromKm &&
          contained[i - 1].toLoadId === v.fromLoadId),
    );
  const fuel = exact ? contained.reduce((sum, v) => sum + v.cents, 0) : null;
  const commission = t.primary.commission + (t.secondary?.commission ?? 0);
  const margin =
    fuel === null ? null : s.tripValueCents - fuel - t.expenses - commission;
  return {
    commission,
    expenses: t.expenses,
    fuelPurchased: t.fuelCash + t.fuelCredit,
    fuel,
    fuelLiters: exact ? contained.reduce((sum, v) => sum + v.liters, 0) : null,
    fuelTypes: exact ? [...new Set(contained.map((v) => v.fuelType))] : [],
    margin,
    marginPct: margin === null ? null : (margin / s.tripValueCents) * 100,
  };
}

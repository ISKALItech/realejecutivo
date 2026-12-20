import type { TripCase } from "./trip-reviews";
import type { Vehicle } from "./data";
import { tripContribution, type FuelCycle } from "../../shared/src/trip-fuel";
import { reportWindow, type ReportPeriod } from "./report-dates";

export type PerformanceGroup = "unit" | "driver" | "destination";
export type VehicleFilter = "all" | Vehicle["type"];

export function performanceReport(
  trips: TripCase[],
  cycles: FuelCycle[],
  vehicles: Vehicle[],
  period: ReportPeriod,
  group: PerformanceGroup,
  vehicleType: VehicleFilter,
  unitId = "",
  now = new Date(),
) {
  const { includes } = reportWindow(period, now);
  const units = new Map(vehicles.map((v) => [v.id, v]));
  const eligible = trips.filter(
    (t) =>
      t.settlement &&
      includes(t.settlement.submittedAt) &&
      (vehicleType === "all" || units.get(t.busId)?.type === vehicleType) &&
      (!unitId || t.busId === unitId),
  );
  const fresh = () => ({
    trips: 0,
    km: 0,
    revenue: 0,
    expense: 0,
    commission: 0,
    measured: 0,
    measuredKm: 0,
    measuredRevenue: 0,
    measuredExpense: 0,
    measuredCommission: 0,
    fuel: 0,
    fuelLiters: 0,
    fuelTypes: new Set<FuelCycle["fuelType"]>(),
    margin: 0,
    teamTrips: 0,
  });
  type Totals = ReturnType<typeof fresh>;
  const total = fresh();
  const rows = new Map<
    string,
    Totals & { id: string; label: string; cases: TripCase[] }
  >();
  for (const t of eligible) {
    const s = t.settlement!;
    const value = tripContribution(t, cycles)!;
    const label =
      group === "unit"
        ? t.fleetNumber
        : group === "driver"
          ? t.driverName
          : t.detail?.destination.trim() || "Sin destino";
    const id =
      group === "unit"
        ? t.busId
        : group === "driver"
          ? t.driverId
          : label.replace(/\s+/g, " ").toLocaleLowerCase("es-MX");
    const row = rows.get(id) ?? { ...fresh(), id, label, cases: [] };
    row.cases.push(t);
    rows.set(id, row);
    for (const r of [row, total]) {
      r.trips++;
      const km = s.endKm - s.startKm;
      r.km += km;
      r.revenue += s.tripValueCents;
      r.expense += value.expenses;
      r.commission += value.commission;
      if (s.secondOperator) r.teamTrips++;
      // Only matched journeys enter either numerator or denominator.
      if (value.fuel === null || value.margin === null || km <= 0) continue;
      r.measured++;
      r.measuredKm += km;
      r.measuredRevenue += s.tripValueCents;
      r.measuredExpense += value.expenses;
      r.measuredCommission += value.commission;
      r.fuel += value.fuel;
      r.fuelLiters += value.fuelLiters ?? 0;
      value.fuelTypes.forEach((type) => r.fuelTypes.add(type));
      r.margin += value.margin;
    }
  }
  return { total, rows: [...rows.values()] };
}

export function directCostPerKm(row: {
  fuel: number;
  measuredExpense: number;
  measuredCommission: number;
  measuredKm: number;
}) {
  return row.measuredKm > 0
    ? (row.fuel + row.measuredExpense + row.measuredCommission) / row.measuredKm
    : null;
}

export function unitFuelReport(
  cycles: FuelCycle[],
  period: ReportPeriod,
  now = new Date(),
) {
  const { includes } = reportWindow(period, now);
  const rows = new Map<
    string,
    {
      vehicleId: string;
      fuelType: FuelCycle["fuelType"];
      count: number;
      km: number;
      liters: number;
      cents: number;
    }
  >();
  for (const cycle of cycles) {
    if (!includes(cycle.endedAt)) continue;
    const id = `${cycle.vehicleId}:${cycle.fuelType}`;
    const row = rows.get(id) ?? {
      vehicleId: cycle.vehicleId,
      fuelType: cycle.fuelType,
      count: 0,
      km: 0,
      liters: 0,
      cents: 0,
    };
    row.count++;
    row.km += cycle.km;
    row.liters += cycle.liters;
    row.cents += cycle.cents;
    rows.set(id, row);
  }
  return [...rows.values()];
}

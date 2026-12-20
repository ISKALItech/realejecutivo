export type CostPlanInput = {
  unitId: string;
  month: string;
  plannedKm: number;
  depreciationCents: number;
  insurancePermitsCents: number;
  fixedPayrollCents: number;
  adminCents: number;
  otherFixedCents: number;
  tiresCentsPerKm: number;
  maintenanceCentsPerKm: number;
  fuelType: "diesel" | "gasoline";
  targetKmPerLiter: number;
};
export type CostPlan = CostPlanInput & {
  revision: number;
  savedAt: string;
  savedBy: string;
};
export const fixedCostFields = [
  "depreciationCents",
  "insurancePermitsCents",
  "fixedPayrollCents",
  "adminCents",
  "otherFixedCents",
] as const;

export function validateCostPlan(p: CostPlanInput) {
  if (
    !/^20\d{2}-(0[1-9]|1[0-2])$/.test(p.month) ||
    !Number.isSafeInteger(p.plannedKm) ||
    p.plannedKm < 1 ||
    p.plannedKm > 100000 ||
    fixedCostFields.some(
      (key) =>
        !Number.isSafeInteger(p[key]) || p[key] < 0 || p[key] > 100000000,
    ) ||
    [p.tiresCentsPerKm, p.maintenanceCentsPerKm].some(
      (n) => !Number.isSafeInteger(n) || n < 0 || n > 100000,
    ) ||
    !["diesel", "gasoline"].includes(p.fuelType) ||
    !Number.isFinite(p.targetKmPerLiter) ||
    p.targetKmPerLiter <= 0 ||
    p.targetKmPerLiter > 100
  )
    throw new Error("Revisa mes, kilometraje, importes y meta de rendimiento.");
}
export function budgetCosts(p: CostPlanInput) {
  validateCostPlan(p);
  const monthlyFixed = fixedCostFields.reduce((sum, key) => sum + p[key], 0);
  const fixedPerKm = monthlyFixed / p.plannedKm;
  const reservePerKm = p.tiresCentsPerKm + p.maintenanceCentsPerKm;
  return {
    monthlyFixed,
    fixedPerKm,
    reservePerKm,
    additionalPerKm: fixedPerKm + reservePerKm,
  };
}
export function quoteScenario(
  p: CostPlanInput,
  input: {
    km: number;
    fuelCentsPerKm: number;
    expensesCents: number;
    commissionPct: number;
    targetMarginPct: number;
  },
) {
  const { km, fuelCentsPerKm, expensesCents, commissionPct, targetMarginPct } =
    input;
  if (
    !Object.values(input).every(Number.isFinite) ||
    km <= 0 ||
    km > 100000 ||
    fuelCentsPerKm <= 0 ||
    expensesCents < 0 ||
    commissionPct < 0 ||
    targetMarginPct < 0 ||
    commissionPct + targetMarginPct >= 100
  )
    throw new Error(
      "Revisa los datos: comisión más margen debe ser menor a 100%.",
    );
  const costs = budgetCosts(p);
  const fuel = km * fuelCentsPerKm;
  const fixed = km * costs.fixedPerKm;
  const reserve = km * costs.reservePerKm;
  const nonCommission = fuel + fixed + reserve + expensesCents;
  const breakEven = Math.ceil(nonCommission / (1 - commissionPct / 100));
  const suggested = Math.ceil(
    nonCommission / (1 - (commissionPct + targetMarginPct) / 100),
  );
  return {
    fuel,
    fixed,
    reserve,
    nonCommission,
    breakEven,
    suggested,
    costPerKmAtBreakEven: breakEven / km,
  };
}

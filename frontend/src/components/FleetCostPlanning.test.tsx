import { render, screen, fireEvent } from "@testing-library/react";
import { vi } from "vitest";
import { FleetCostPlanning } from "./FleetCostPlanning";
import { defaultCatalogs } from "../catalogs";
import { reportWindow } from "../report-dates";
const bus = defaultCatalogs().vehicles[0];
vi.mock("../operations-client", () => ({
  currentSnapshot: () => ({
    costPlans: [
      {
        unitId: bus.id,
        month: reportWindow("30").today.slice(0, 7),
        plannedKm: 5000,
        depreciationCents: 1000000,
        insurancePermitsCents: 500000,
        fixedPayrollCents: 500000,
        adminCents: 250000,
        otherFixedCents: 250000,
        tiresCentsPerKm: 50,
        maintenanceCentsPerKm: 100,
        fuelType: "diesel",
        targetKmPerLiter: 4,
        revision: 1,
        savedAt: new Date().toISOString(),
        savedBy: "Admin",
      },
    ],
  }),
  executeCommand: vi.fn(),
  startOperations: vi.fn(),
}));
test("no inventa el combustible y permite calcular tarifa con supuestos explícitos", () => {
  render(<FleetCostPlanning vehicles={[bus]} cycles={[]} cases={[]} />);
  expect(screen.getByLabelText("Combustible previsto MXN/km")).toHaveValue(
    null,
  );
  const set = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  set("Kilómetros totales", "600");
  set("Combustible previsto MXN/km", "6.25");
  set("Gastos previstos (casetas, viáticos, etc.)", "900");
  set("Comisión total (%)", "16");
  set("Margen objetivo (%)", "20");
  expect(screen.getByText("Tarifa para margen objetivo")).toBeInTheDocument();
  expect(screen.getByText("$13,359.38")).toBeInTheDocument();
});

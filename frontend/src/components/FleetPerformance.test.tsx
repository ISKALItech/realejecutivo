import { fireEvent, render, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import { FleetPerformance, UnitFuelPerformance } from "./FleetPerformance";
import { defaultCatalogs } from "../catalogs";
import type { TripCase } from "../trip-reviews";
const bus = defaultCatalogs().vehicles[0];
const date = "2026-12-19T20:00:00Z";
const trip: TripCase = {
  id: "t",
  number: "REV-TEST",
  busId: bus.id,
  fleetNumber: bus.fleetNumber,
  driverId: "d",
  driverName: "Titular prueba",
  departureDate: "2026-12-19",
  returnDate: "2026-12-19",
  createdAt: date,
  template: null,
  pre: null,
  post: null,
  closedAt: null,
  closedBy: null,
  closingNotes: "",
  detail: { destination: "Destino prueba", folio: "" },
  settlement: {
    startKm: 1000,
    endKm: 1300,
    tripValueCents: 100000,
    operatorRateBps: 1600,
    advanceCents: 0,
    expenses: [],
    fuel: [],
    submittedAt: date,
    submittedBy: "d",
  },
};
test("permite seleccionar agrupación, comprobar cobertura y abrir todos los viajes del grupo", () => {
  const open = vi.fn();
  render(
    <FleetPerformance
      cases={[trip]}
      cycles={[]}
      vehicles={[bus]}
      data={{ requests: [], orders: [] }}
      onOpen={open}
      expanded
    />,
  );
  fireEvent.change(screen.getByLabelText("Fecha de liquidación"), {
    target: { value: "all" },
  });
  fireEvent.change(screen.getByLabelText("Agrupar por"), {
    target: { value: "destination" },
  });
  const table = within(
    screen.getByRole("region", { name: "Comparativo de viajes y costos" }),
  );
  expect(table.getByText("Destino prueba")).toBeInTheDocument();
  expect(table.getByText("0/1")).toBeInTheDocument();
  fireEvent.click(table.getByRole("button", { name: "Viajes" }));
  fireEvent.click(screen.getByRole("button", { name: "Ver liquidación" }));
  expect(open).toHaveBeenCalledWith("t");
  fireEvent.change(screen.getByLabelText("Tipo de unidad"), {
    target: { value: bus.type === "bus" ? "truck" : "bus" },
  });
  expect(
    screen.getByText("No hay liquidaciones para estos filtros."),
  ).toBeInTheDocument();
});
test("muestra ciclos medidos y permite filtrar combustible sin datos ficticios", () => {
  render(
    <UnitFuelPerformance
      cases={[trip]}
      cycles={[
        {
          vehicleId: bus.id,
          fuelType: "diesel",
          fromLoadId: "a",
          toLoadId: "b",
          fromKm: 1000,
          toKm: 1300,
          km: 300,
          liters: 75,
          cents: 187500,
          endedAt: date,
        },
      ]}
    />,
  );
  fireEvent.change(screen.getByLabelText("Ciclos terminados en"), {
    target: { value: "all" },
  });
  expect(
    screen.getByRole("region", {
      name: "Rendimiento acumulado de combustible",
    }),
  ).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Tipo de combustible"), {
    target: { value: "gasoline" },
  });
  expect(
    screen.getByText(
      "Aún no hay ciclos completos conciliados en este periodo.",
    ),
  ).toBeInTheDocument();
});

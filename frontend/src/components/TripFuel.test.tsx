import { fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { FuelCapture, TripFuelLedger, TripMargin } from "./TripFuel";
import type { TripCase } from "../trip-reviews";

const stage = {
  odometer: 1000,
  answers: {},
  notes: "",
  submittedAt: "2026-12-01T16:00:00Z",
  submittedBy: "d",
};
const trip: TripCase = {
  id: "t",
  number: "REV-1",
  busId: "b",
  fleetNumber: "DEMO",
  driverId: "d",
  driverName: "Chofer",
  departureDate: "2026-12-01",
  returnDate: "2026-12-01",
  createdAt: stage.submittedAt,
  template: null,
  pre: stage,
  post: null,
  closedAt: null,
  closedBy: null,
  closingNotes: "",
};

test("captura fecha real, folio, centavos y forma de pago", () => {
  const onSave = vi.fn().mockResolvedValue(true);
  render(<FuelCapture trip={trip} onSave={onSave} />);
  const set = (label: RegExp, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  set(/Fecha y hora/, "2026-12-01T12:00");
  set(/^Combustible$/, "diesel");
  set(/^Estación$/, "Estación ficticia");
  set(/^Folio/, "F001");
  set(/^Odómetro/, "1500");
  set(/^Litros$/, "20.125");
  set(/^Importe/, "500.25");
  set(/^Forma/, "advance");
  set(/^Estado/, "full");
  fireEvent.click(screen.getByRole("button", { name: "Guardar carga" }));
  expect(onSave).toHaveBeenCalledWith(
    expect.objectContaining({
      receipt: "F001",
      station: "Estación ficticia",
      odometer: 1500,
      fuelType: "diesel",
      liters: 20.125,
      cents: 50025,
      fullTank: true,
      payment: "cash",
      advanceOwner: "primary",
    }),
  );
});

test("muestra folio pendiente y permite a administración conciliarlo", () => {
  const onReview = vi.fn().mockResolvedValue(true);
  render(
    <TripFuelLedger
      trip={{
        ...trip,
        fuelLoads: [
          {
            id: "load",
            enteredBy: "d",
            enteredAt: stage.submittedAt,
            fueledAt: stage.submittedAt,
            receipt: "",
            station: "Estación",
            odometer: 1000,
            fuelType: "diesel",
            liters: 20,
            cents: 50000,
            fullTank: true,
            payment: "credit",
          },
        ],
      }}
      onReview={onReview}
    />,
  );
  expect(screen.getByText(/Sin folio · Pendiente/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Resultado"), {
    target: { value: "verified" },
  });
  fireEvent.change(screen.getByLabelText(/Folio faltante/), {
    target: { value: "DEMO-21" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Guardar conciliación" }));
  expect(onReview).toHaveBeenCalledWith("load", "verified", "", "DEMO-21");
});

test("no muestra un margen inventado cuando solo hay compras", () => {
  render(
    <TripMargin
      trip={{
        ...trip,
        settlement: {
          startKm: 1000,
          endKm: 1600,
          advanceCents: 0,
          tripValueCents: 1600000,
          operatorRateBps: 1600,
          expenses: [],
          fuel: [
            {
              station: "Estación",
              odometer: 1500,
              liters: 20,
              cents: 50000,
              fullTank: false,
              payment: "credit",
            },
          ],
          submittedAt: stage.submittedAt,
          submittedBy: "d",
        },
      }}
      cycles={[]}
    />,
  );
  expect(screen.getByText(/Combustible comprado/)).toHaveTextContent(
    "sin medición",
  );
  expect(screen.getByText(/Margen pendiente de medición/)).toBeInTheDocument();
});

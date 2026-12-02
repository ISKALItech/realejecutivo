import { fireEvent, render, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import { TripSettlementForm } from "./TripSettlementForm";
import type { TripCase } from "../trip-reviews";

test("previews the operator payout and only submits after confirmation", () => {
  const onSubmit = vi.fn().mockResolvedValue(true);
  const stage = {
    answers: {},
    notes: "",
    submittedAt: "2026-12-01",
    submittedBy: "driver",
  };
  const item: TripCase = {
    id: "t",
    number: "REV-1",
    busId: "b",
    fleetNumber: "BUS-01",
    driverId: "driver",
    driverName: "Chofer de prueba",
    departureDate: "2026-12-01",
    returnDate: "2026-12-02",
    createdAt: "2026-12-01",
    template: null,
    pre: { ...stage, odometer: 1900 },
    post: { ...stage, odometer: 2800 },
    closedAt: null,
    closedBy: null,
    closingNotes: "",
  };
  render(<TripSettlementForm item={item} error="" onSubmit={onSubmit} />);
  const fill = (name: string | RegExp, value: string) =>
    fireEvent.change(screen.getByLabelText(name), { target: { value } });
  expect(screen.getByLabelText("Km inicial")).toHaveAttribute("readonly");
  fill("Importe del viaje (MXN)", "16000");
  fill(/Porcentaje de Chofer/, "16");
  fill(/Anticipo de Chofer/, "1500");
  fireEvent.click(screen.getByRole("button", { name: "Agregar gasto" }));
  const expense = within(screen.getByRole("group", { name: "Gasto 1" }));
  fireEvent.change(expense.getByLabelText("Importe (MXN)"), {
    target: { value: "900" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Revisar liquidación" }));
  expect(screen.getByText(/Neto calculado a pagar.*1,960/)).toBeInTheDocument();
  expect(onSubmit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Confirmar y enviar" }));
  expect(onSubmit).toHaveBeenCalledWith(
    expect.objectContaining({
      startKm: 1900,
      endKm: 2800,
      operatorRateBps: 1600,
    }),
  );
});

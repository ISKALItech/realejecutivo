import { fireEvent, render, screen, within } from "@testing-library/react";
import { buses, emptyForm, type SavedOrder } from "../data";
import { UnitAvailability } from "./UnitAvailability";

test("muestra órdenes abiertas y filtra por la decisión registrada, incluso con una orden pausada", () => {
  const bus = buses[0];
  const sprinter = {
    ...bus,
    id: "sprinter-test",
    fleetNumber: "SPR-01",
    type: "truck",
  } as const;
  const order: SavedOrder = {
    id: "open",
    number: "OT-01",
    status: "Pausada",
    createdAt: "2026-11-28",
    form: {
      ...emptyForm(),
      busId: sprinter.id,
      estimatedCompletion: "2026-12-01",
    },
    events: [
      {
        id: "pause",
        at: "2026-11-29",
        action: "Pausada",
        notes: "En espera de una refacción",
        actorId: "mechanic",
        actorName: "Taller",
      },
    ],
  };
  const openVehicle = vi.fn();
  render(
    <UnitAvailability
      vehicles={[bus, sprinter]}
      data={{
        orders: [
          order,
          { ...order, id: "closed", number: "OT-02", status: "Finalizada" },
        ],
        requests: [],
        circulationDecisions: [
          {
            id: "decision",
            busId: sprinter.id,
            status: "authorized",
            recordedAt: "2026-11-30",
            actorId: "mechanic",
            actorName: "Taller",
          },
        ],
      }}
      onOpenVehicle={openVehicle}
    />,
  );

  const [busRow, sprinterRow] = screen
    .getAllByRole("listitem")
    .filter((row) => within(row).queryByRole("heading"));
  expect(busRow).toHaveTextContent("Sin evaluar");
  expect(sprinterRow).toHaveTextContent("Autorizado");
  expect(sprinterRow).toHaveTextContent("OT-01 · Pausada");
  expect(sprinterRow).toHaveTextContent("En espera de una refacción");
  expect(sprinterRow).toHaveTextContent("Fecha estimada:");
  expect(screen.queryByText(/OT-02/)).not.toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("Estado de circulación"), {
    target: { value: "authorized" },
  });
  expect(busRow).not.toBeInTheDocument();
  fireEvent.click(
    screen.getByRole("button", { name: "Abrir expediente de SPR-01" }),
  );
  expect(openVehicle).toHaveBeenCalledWith(sprinter);
});

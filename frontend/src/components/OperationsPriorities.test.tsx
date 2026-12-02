import { fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";
import {
  MaintenancePriorities,
  WarehousePriorities,
} from "./OperationsPriorities";
import { defaultCatalogs } from "../catalogs";
import { emptyForm, type Product, type SavedOrder } from "../data";

test("almacén contrasta entregas netas contra lo pendiente sin reservar existencias", () => {
  const product: Product = {
    id: "p",
    sku: "DEMO-P",
    name: "Filtro",
    description: "",
    unit: "pza",
    cost: 200,
    minStock: 2,
    entries: [
      {
        id: "e",
        quantity: 4,
        unitCost: 200,
        occurredOn: "2026-12-01",
        supplier: "",
        receiptReference: "",
        createdAt: "",
      },
    ],
  };
  const order: SavedOrder = {
    id: "o",
    number: "OT-001",
    createdAt: "2026-12-01",
    status: "En proceso",
    form: {
      ...emptyForm(),
      services: [
        {
          id: "s",
          catalogId: "oil-change",
          name: "CAF",
          category: "",
          hours: 1,
          assignee: "",
          instructions: "",
          materials: [{ id: "m", productId: "p", quantity: 5 }],
        },
      ],
    },
    materialConfirmations: [
      {
        id: "c",
        at: "",
        actorId: "",
        actorName: "",
        notes: "",
        lines: [
          {
            productId: "p",
            name: "Filtro",
            sku: "DEMO-P",
            unit: "pza",
            delivered: 3,
            returned: 1,
            unitCost: 200,
          },
        ],
      },
    ],
  };
  const catalogs = { ...defaultCatalogs(), products: [product] };
  render(
    <WarehousePriorities
      catalogs={catalogs}
      data={{ orders: [order], requests: [] }}
    />,
  );
  expect(screen.getByText(/Saldo: 2 pza/)).toBeInTheDocument();
  expect(screen.getByText(/Demanda: 3.*OT-001/)).toBeInTheDocument();
  expect(screen.getByText(/Faltan 1 pza/)).toBeInTheDocument();
  expect(screen.getByText(/En o bajo mínimo/)).toBeInTheDocument();
});

test("taller conserva la decisión explícita de circulación y permite abrir la unidad", () => {
  const onOpen = vi.fn();
  const catalogs = defaultCatalogs();
  const vehicle = catalogs.vehicles[0];
  render(
    <MaintenancePriorities
      catalogs={{ ...catalogs, vehicles: [vehicle] }}
      data={{
        orders: [],
        requests: [],
        circulationDecisions: [
          {
            busId: vehicle.id,
            status: "unauthorized",
            actorId: "a",
            actorName: "A",
            id: "d",
            recordedAt: "2026-12-01",
          },
        ],
      }}
      trips={[]}
      onOpen={onOpen}
    />,
  );
  fireEvent.click(screen.getByText(/Prioridades de Taller/));
  expect(screen.getByText(/No autorizado/)).toBeInTheDocument();
  expect(screen.getByText(/CAF sin referencia/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: vehicle.fleetNumber }));
  expect(onOpen).toHaveBeenCalledWith(vehicle.id);
});

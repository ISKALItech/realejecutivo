import {
  buses,
  catalog,
  products,
  type Vehicle,
  type Product,
  type StockEntry,
  type CatalogService,
} from "./data";
import { validServiceQuantity } from "./quantities";
import { domainStorage } from "./storage";

export type ReviewAspect = { id: string; text: string };
export type ReviewType = {
  id: string;
  name: string;
  description: string;
  frequency: "days" | "yearly" | "trip";
  intervalDays: number | null;
  aspects: ReviewAspect[];
  version: number;
};
export type Catalogs = {
  version: 1;
  vehicles: Vehicle[];
  products: Product[];
  services: CatalogService[];
  reviews: ReviewType[];
};
export type CatalogSection = "materials" | "vehicles" | "services" | "reviews";
export const CATALOGS_KEY = "real-ejecutivo.demo.catalogs.v1";
export const defaultCatalogs = (): Catalogs =>
  structuredClone({
    version: 1,
    vehicles: buses,
    products,
    services: catalog,
    reviews: [
      {
        id: "general",
        name: "Revisión general",
        description: "",
        frequency: "days",
        intervalDays: 30,
        aspects: [],
        version: 1,
      },
      {
        id: "emergency",
        name: "Salidas de emergencia",
        description: "",
        frequency: "days",
        intervalDays: 90,
        aspects: [],
        version: 1,
      },
      {
        id: "annual",
        name: "Revisión anual",
        description: "",
        frequency: "yearly",
        intervalDays: null,
        aspects: [],
        version: 1,
      },
      {
        id: "trip",
        name: "Revisión de viaje",
        description: "",
        frequency: "trip",
        intervalDays: null,
        aspects: [],
        version: 1,
      },
    ],
  });

const normalized = (value: string) => value.trim().toLocaleUpperCase("es-MX");
const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const record = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === "object" && !Array.isArray(value));
const texts = (value: Record<string, unknown>, fields: string[]) =>
  fields.every((field) => typeof value[field] === "string");

// Validar el formato almacenado sin descartar silenciosamente altas existentes.
export function loadCatalogs(
  raw?: string | null,
  projection = false,
): Catalogs {
  const stored =
    raw === undefined ? domainStorage().getItem(CATALOGS_KEY) : raw;
  if (!stored) return defaultCatalogs();
  let value: unknown;
  try {
    value = JSON.parse(stored);
  } catch {
    throw new Error(
      "Los catálogos locales no se pueden leer. No se sobrescribieron los datos.",
    );
  }
  const valid =
    record(value) &&
    value.version === 1 &&
    Array.isArray(value.vehicles) &&
    value.vehicles.every(
      (item) =>
        record(item) &&
        texts(item, [
          "id",
          "fleetNumber",
          "brand",
          "model",
          "plate",
          "vin",
          "note",
        ]) &&
        ["bus", "truck"].includes(String(item.type)) &&
        finite(item.odometer) &&
        (item.year === null || finite(item.year)),
    ) &&
    Array.isArray(value.products) &&
    value.products.every(
      (item) =>
        record(item) &&
        texts(item, ["id", "sku", "name", "description"]) &&
        ["pza", "L"].includes(String(item.unit)) &&
        finite(item.cost) &&
        (item.location === undefined || typeof item.location === "string") &&
        (item.counts === undefined || (
          Array.isArray(item.counts) && item.counts.every((count) =>
            record(count) && texts(count, ["id", "reason", "recordedAt", "actorId", "actorName"]) &&
            finite(count.previous) && finite(count.counted) && count.counted >= 0,
          )
        )) &&
        Array.isArray(item.entries) &&
        item.entries.every(
          (entry) =>
            record(entry) &&
            texts(entry, [
              "id",
              "occurredOn",
              "supplier",
              "receiptReference",
              "createdAt",
            ]) &&
            finite(entry.quantity) &&
            finite(entry.unitCost) &&
            (entry.kind === undefined || ["purchase", "opening", "other"].includes(String(entry.kind))) &&
            (entry.reason === undefined || typeof entry.reason === "string") &&
            (entry.actor === undefined || (record(entry.actor) && texts(entry.actor, ["id", "name"]))),
        ),
    ) &&
    Array.isArray(value.services) &&
    value.services.every(
      (item) =>
        record(item) &&
        texts(item, ["id", "name", "category", "description"]) &&
        finite(item.hours) &&
        Array.isArray(item.compatibleVehicleIds) &&
        item.compatibleVehicleIds.every((id) => typeof id === "string") &&
        Array.isArray(item.materials) &&
        item.materials.every(
          (material) =>
            record(material) &&
            typeof material.productId === "string" &&
            finite(material.quantity),
        ),
    ) &&
    (value.services.filter((item) => item.id === "oil-change").length === 1 ||
      (projection && value.services.length === 0)) &&
    Array.isArray(value.reviews) &&
    value.reviews.every(
      (item) =>
        record(item) &&
        texts(item, ["id", "name", "description"]) &&
        ["days", "yearly", "trip"].includes(String(item.frequency)) &&
        (item.intervalDays === null || finite(item.intervalDays)) &&
        finite(item.version) &&
        Array.isArray(item.aspects) &&
        item.aspects.every(
          (aspect) => record(aspect) && texts(aspect, ["id", "text"]),
        ),
    );
  if (!valid)
    throw new Error(
      "Los catálogos locales tienen un formato incompatible. No se sobrescribieron los datos.",
    );
  const data = value as Catalogs;
  const uniqueIds = (items: { id: string }[]) =>
    new Set(items.map((item) => item.id)).size === items.length;
  const referencesValid =
    [data.vehicles, data.products, data.services, data.reviews].every(
      uniqueIds,
    ) &&
    data.vehicles.every(
      (vehicle) =>
        Number.isSafeInteger(vehicle.odometer) && vehicle.odometer >= 0,
    ) &&
    data.products.every(
      (product) =>
        product.cost >= 0 &&
        product.entries.every(
          (entry) =>
            entry.quantity > 0 &&
            entry.unitCost >= 0 &&
            (product.unit !== "pza" || Number.isInteger(entry.quantity)),
        ),
    ) &&
    data.services.every(
      (service) =>
        service.hours > 0 &&
        service.compatibleVehicleIds.every((id) =>
          data.vehicles.some((vehicle) => vehicle.id === id),
        ) &&
        service.materials.every((material) => {
          const product = data.products.find(
            (item) => item.id === material.productId,
          );
          return (
            product &&
            material.quantity > 0 &&
            (product.unit !== "pza" || Number.isInteger(material.quantity))
          );
        }),
    ) &&
    data.reviews.every(
      (review) =>
        uniqueIds(review.aspects) &&
        (review.frequency !== "days" ||
          (Number.isSafeInteger(review.intervalDays) &&
            review.intervalDays! > 0)),
    );
  if (!referencesValid)
    throw new Error(
      "Los catálogos locales contienen referencias o cantidades incompatibles. No se sobrescribieron los datos.",
    );
  return data;
}

export function persistCatalogs(value: Catalogs): void {
  domainStorage().setItem(CATALOGS_KEY, JSON.stringify(value));
}
export const stock = (product: Product) =>
  product.entries.reduce((sum, entry) => sum + entry.quantity, 0) +
  (product.counts ?? []).reduce((sum, count) => sum + count.counted - count.previous, 0);
export const reviewFrequency = (review: ReviewType) =>
  review.frequency === "days"
    ? `Cada ${review.intervalDays} días`
    : review.frequency === "yearly"
      ? "Anual"
      : "Cada viaje";

export function saveVehicle(
  data: Catalogs,
  input: Omit<Vehicle, "id">,
  id?: string,
): Catalogs {
  const fleetNumber = normalized(input.fleetNumber);
  const plate = normalized(input.plate);
  const vin = normalized(input.vin);
  if (!vin && (!id || data.vehicles.find((v) => v.id === id)?.vin.trim()))
    throw new Error(
      "El VIN es obligatorio para registrar una unidad y no puede retirarse de una ficha completa.",
    );
  if (!fleetNumber || fleetNumber.length > 30)
    throw new Error("Escribe un número económico de hasta 30 caracteres.");
  if (
    data.vehicles.some(
      (item) => item.id !== id && normalized(item.fleetNumber) === fleetNumber,
    )
  )
    throw new Error("El número económico ya está registrado en otra unidad.");
  if (
    plate &&
    data.vehicles.some(
      (item) => item.id !== id && normalized(item.plate) === plate,
    )
  )
    throw new Error("Las placas ya están registradas.");
  if (vin && !/^[A-HJ-NPR-Z0-9]{17}$/.test(vin))
    throw new Error("El VIN debe tener 17 caracteres válidos, sin I, O o Q.");
  if (
    vin &&
    data.vehicles.some((item) => item.id !== id && normalized(item.vin) === vin)
  )
    throw new Error("El VIN ya está registrado.");
  if (!["bus", "truck"].includes(input.type))
    throw new Error("Selecciona Autobús o Sprinter.");
  if (!Number.isSafeInteger(input.odometer) || input.odometer < 0)
    throw new Error("El odómetro debe ser un entero igual o mayor a cero.");
  if (
    input.year !== null &&
    (!Number.isInteger(input.year) ||
      input.year < 1900 ||
      input.year > new Date().getFullYear() + 1)
  )
    throw new Error("Revisa el año de la unidad.");
  const old = data.vehicles.find((item) => item.id === id);
  if (id && !old) throw new Error("La unidad ya no está disponible.");
  const vehicle: Vehicle = {
    ...input,
    id: old?.id ?? crypto.randomUUID(),
    fleetNumber,
    plate,
    vin,
    brand: input.brand.trim(),
    model: input.model.trim(),
    note: input.note.trim(),
  };
  return {
    ...data,
    vehicles: old
      ? data.vehicles.map((item) => (item.id === id ? vehicle : item))
      : [...data.vehicles, vehicle],
  };
}

export type EntryInput = Omit<StockEntry, "id" | "createdAt" | "actor">;
function validateEntry(
  input: EntryInput,
  unit: Product["unit"],
  allowZero = false,
): void {
  if (
    !finite(input.quantity) ||
    input.quantity < 0 ||
    (!allowZero && input.quantity === 0) ||
    (unit === "pza" && !Number.isInteger(input.quantity)) ||
    (unit === "L" && Math.abs(input.quantity * 1000 - Math.round(input.quantity * 1000)) > 1e-6)
  )
    throw new Error(
      "Usa cantidades positivas: piezas enteras o litros con hasta tres decimales.",
    );
  if (
    !finite(input.unitCost) ||
    input.unitCost < 0 ||
    Math.abs(input.unitCost * 100 - Math.round(input.unitCost * 100)) > 0.000001
  )
    throw new Error(
      "El costo unitario debe ser no negativo y tener máximo dos decimales.",
    );
  if (input.kind === "other" && (!input.reason?.trim() || input.reason.trim().length > 300))
    throw new Error("Explica el motivo de esta entrada en hasta 300 caracteres.");
  if (input.kind === "purchase" && (!input.supplier.trim() || !input.receiptReference.trim()))
    throw new Error("La compra necesita proveedor y folio de recepción o comprobante.");
  if (input.kind === "purchase" && input.occurredOn > new Intl.DateTimeFormat("en-CA", {
    timeZone:"America/Tijuana", year:"numeric", month:"2-digit", day:"2-digit",
  }).format(new Date())) throw new Error("La fecha de recepción no puede estar en el futuro.");
  const entryDate = new Date(`${input.occurredOn}T12:00:00Z`);
  if (
    input.quantity > 0 &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(input.occurredOn) ||
      !Number.isFinite(entryDate.getTime()) ||
      entryDate.toISOString().slice(0, 10) !== input.occurredOn)
  )
    throw new Error("Selecciona una fecha válida para la entrada.");
}

export function addStockEntry(
  data: Catalogs,
  productId: string,
  input: EntryInput,
  actor?: StockEntry["actor"],
): Catalogs {
  const product = data.products.find((item) => item.id === productId);
  if (!product) throw new Error("El artículo no existe.");
  validateEntry(input, product.unit);
  const key = (v: string) => normalized(v.trim().replace(/\s+/g, " "));
  if (input.kind === "purchase" && product.entries.some(entry =>
    entry.kind === "purchase" && key(entry.supplier) === key(input.supplier) &&
    key(entry.receiptReference) === key(input.receiptReference)))
    throw new Error("Ya se registró una compra de este artículo con ese proveedor y folio.");
  const entry: StockEntry = {
    ...input,
    ...(actor ? {actor: {id:actor.id,name:actor.name}} : {}),
    ...(input.reason ? {reason:input.reason.trim()} : {}),
    supplier: input.supplier.trim(),
    receiptReference: input.receiptReference.trim(),
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  };
  return {
    ...data,
    products: data.products.map((item) =>
      item.id === productId
        ? { ...item, cost: input.unitCost, entries: [...item.entries, entry] }
        : item,
    ),
  };
}

export function saveProduct(
  data: Catalogs,
  input: {
    sku: string;
    name: string;
    description: string;
    unit: Product["unit"];
    location?: string;
    minStock?: number | null;
    maxStock?: number | null;
  },
  initial: EntryInput,
  id?: string,
  actor?: StockEntry["actor"],
): Catalogs {
  const sku = normalized(input.sku);
  const previous = data.products.find((item) => item.id === id);
  input = {
    ...input,
    minStock:
      input.minStock === undefined ? previous?.minStock : input.minStock,
    maxStock:
      input.maxStock === undefined ? previous?.maxStock : input.maxStock,
  };
  for (const n of [input.minStock, input.maxStock])
    if (
      n != null &&
      (!finite(n) || n < 0 || (input.unit === "pza" && !Number.isInteger(n)))
    )
      throw new Error(
        "Los límites de stock deben ser no negativos y respetar la unidad.",
      );
  if (
    input.minStock != null &&
    input.maxStock != null &&
    input.minStock > input.maxStock
  )
    throw new Error("El stock mínimo no puede superar al máximo.");
  const location = input.location?.trim() ?? previous?.location;
  if (location && location.length > 120) throw new Error("Usa hasta 120 caracteres para la ubicación.");
  const name = input.name.trim();
  if (!sku || !name || sku.length > 40 || name.length > 150)
    throw new Error(
      "Escribe un código (máximo 40 caracteres) y nombre (máximo 150).",
    );
  if (
    data.products.some((item) => item.id !== id && normalized(item.sku) === sku)
  )
    throw new Error("El código del artículo ya existe.");
  if (!["pza", "L"].includes(input.unit))
    throw new Error("La unidad debe ser pieza o litro.");
  const old = data.products.find((item) => item.id === id);
  if (id && !old) throw new Error("El artículo ya no está disponible.");
  if (old && old.unit !== input.unit)
    throw new Error(
      "La unidad de medida no se cambia después del alta; crea otro artículo para no reinterpretar cantidades históricas.",
    );
  if (!old) validateEntry(initial, input.unit, true);
  const product: Product = {
    ...input,
    sku,
    name,
    description: input.description.trim(),
    id: old?.id ?? crypto.randomUUID(),
    cost: old?.cost ?? initial.unitCost,
    entries: old?.entries ?? [],
    location,
    counts: old?.counts,
  };
  const next = {
    ...data,
    products: old
      ? data.products.map((item) => (item.id === id ? product : item))
      : [...data.products, product],
  };
  return !old && initial.quantity > 0
    ? addStockEntry(next, product.id, { ...initial, kind: "opening" }, actor)
    : next;
}

export function saveService(
  data: Catalogs,
  input: Omit<CatalogService, "id">,
  id?: string,
): Catalogs {
  if (!input.name.trim() || input.name.trim().length > 150)
    throw new Error("Escribe el nombre del servicio (máximo 150 caracteres).");
  if (
    data.services.some(
      (item) =>
        item.id !== id && normalized(item.name) === normalized(input.name),
    )
  )
    throw new Error("Ese tipo de servicio ya está registrado.");
  if (
    id !== "oil-change" &&
    /\bCAF\b|CAMBIO\s+DE\s+ACEITE\s+Y\s+FILTRO/i.test(input.name)
  )
    throw new Error(
      "CAF ya existe. Edita el servicio CAF en vez de duplicarlo.",
    );
  if (!finite(input.hours) || input.hours <= 0)
    throw new Error("El tiempo estimado debe ser mayor a cero.");
  if (
    input.compatibleVehicleIds.some(
      (value) => !data.vehicles.some((vehicle) => vehicle.id === value),
    )
  )
    throw new Error("Revisa las unidades compatibles.");
  for (const material of input.materials) {
    const product = data.products.find(
      (item) => item.id === material.productId,
    );
    if (!product || !validServiceQuantity(material.quantity, product.unit))
      throw new Error(
        "Revisa los materiales: piezas enteras y litros en incrementos de 0.5, siempre positivos.",
      );
  }
  if (
    new Set(input.materials.map((item) => item.productId)).size !==
    input.materials.length
  )
    throw new Error("No repitas un artículo: ajusta su cantidad.");
  const old = data.services.find((item) => item.id === id);
  if (id && !old) throw new Error("El servicio ya no está disponible.");
  const previousType =
    old?.maintenanceType ?? (id === "oil-change" ? "preventive" : "corrective");
  if (old && input.maintenanceType && input.maintenanceType !== previousType)
    throw new Error(
      "La clasificación de los servicios existentes se conserva.",
    );
  if (
    input.maintenanceType &&
    !["preventive", "corrective"].includes(input.maintenanceType)
  )
    throw new Error("Selecciona preventivo o correctivo.");
  const service: CatalogService = {
    ...input,
    maintenanceType: old ? old.maintenanceType : input.maintenanceType,
    id: old?.id ?? crypto.randomUUID(),
    name:
      id === "oil-change"
        ? "CAF · Cambio de aceite y filtro"
        : input.name.trim(),
    category: input.category.trim(),
    description: input.description.trim(),
  };
  return {
    ...data,
    services: old
      ? data.services.map((item) => (item.id === id ? service : item))
      : [...data.services, service],
  };
}

export function saveReview(
  data: Catalogs,
  input: Omit<ReviewType, "id" | "version">,
  id?: string,
): Catalogs {
  if (!input.name.trim() || input.name.trim().length > 150)
    throw new Error("Escribe un nombre de revisión de hasta 150 caracteres.");
  if (
    data.reviews.some(
      (item) =>
        item.id !== id && normalized(item.name) === normalized(input.name),
    )
  )
    throw new Error("Ese tipo de revisión ya existe.");
  if (!["days", "yearly", "trip"].includes(input.frequency))
    throw new Error("Selecciona una periodicidad.");
  if (
    input.frequency === "days" &&
    (!Number.isSafeInteger(input.intervalDays) || input.intervalDays! <= 0)
  )
    throw new Error("Indica un intervalo positivo en días.");
  if (
    !input.aspects.length ||
    input.aspects.some(
      (aspect) => !aspect.text.trim() || aspect.text.trim().length > 300,
    )
  )
    throw new Error(
      "Agrega al menos un aspecto y completa cada texto (máximo 300 caracteres).",
    );
  if (
    new Set(input.aspects.map((aspect) => normalized(aspect.text))).size !==
    input.aspects.length
  )
    throw new Error("No repitas aspectos en una misma revisión.");
  const old = data.reviews.find((item) => item.id === id);
  if (id && !old) throw new Error("La revisión ya no está disponible.");
  const review: ReviewType = {
    ...input,
    id: old?.id ?? crypto.randomUUID(),
    version: (old?.version ?? 0) + 1,
    name: input.name.trim(),
    description: input.description.trim(),
    intervalDays: input.frequency === "days" ? input.intervalDays : null,
    aspects: input.aspects.map((aspect) => ({
      ...aspect,
      text: aspect.text.trim(),
    })),
  };
  return {
    ...data,
    reviews: old
      ? data.reviews.map((item) => (item.id === id ? review : item))
      : [...data.reviews, review],
  };
}

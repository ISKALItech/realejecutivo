import type { ReviewType } from "./catalogs";
import type { TripCase } from "./trip-reviews";

const physical = [
  { id: "re-physical-body", text: "Carrocería, cristales y espejos" },
  {
    id: "re-physical-interior",
    text: "Puertas, interior y salidas de emergencia",
  },
  { id: "re-physical-wheels", text: "Estado visible de llantas y ruedas" },
];
const mechanical = [
  { id: "re-mechanical-dashboard", text: "Testigos y avisos del tablero" },
  { id: "re-mechanical-lights", text: "Luces y señalización" },
  {
    id: "re-mechanical-controls",
    text: "Dirección y frenos: reportar anomalías según el protocolo del taller",
  },
  { id: "re-mechanical-leaks", text: "Fugas visibles o ruidos anormales" },
];

export const checkInGroups = (template: ReviewType) =>
  [
    {
      title: "Revisión física",
      aspects: template.aspects.filter((a) =>
        physical.some((v) => v.id === a.id),
      ),
    },
    {
      title: "Revisión mecánica visual y funcional",
      aspects: template.aspects.filter((a) =>
        mechanical.some((v) => v.id === a.id),
      ),
    },
    {
      title: "Puntos adicionales de la unidad",
      aspects: template.aspects.filter(
        (a) => ![...physical, ...mechanical].some((v) => v.id === a.id),
      ),
    },
  ].filter((group) => group.aspects.length);

export function inspectionTemplate(trip: TripCase, selected?: ReviewType) {
  if (trip.template) return trip.template;
  if (!trip.checkInV1) return selected;
  const mandatory = [...physical, ...mechanical];
  const base: ReviewType =
    selected?.frequency === "trip"
      ? selected
      : {
          id: "trip",
          name: "Inspección de viaje",
          description: "",
          frequency: "trip",
          intervalDays: null,
          aspects: [],
          version: 1,
        };
  return {
    ...base,
    aspects: [
      ...mandatory,
      ...base.aspects.filter((a) => !mandatory.some((v) => v.id === a.id)),
    ],
  };
}

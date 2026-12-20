import * as d from "../../shared/src/trip-reviews";
import { track, persistTracked } from "./operations-client";
export * from "../../shared/src/trip-reviews";
export const persistTripCases = (value: d.TripCase[]) =>
  persistTracked(value, () => d.persistTripCases(value));
export const startTripCase: typeof d.startTripCase = (
  cases,
  user,
  input,
  vehicles,
) => {
  const next = d.startTripCase(cases, user, input, vehicles);
  return track(next, { type: "trip.start", input, clientId: next[0].id });
};
export const submitTripInspection: typeof d.submitTripInspection = (
  cases,
  user,
  id,
  stage,
  answers,
  notes,
  template,
  articleCounts,
  faultActions,
  odometer,
  faultDetails,
) =>
  track(
    d.submitTripInspection(
      cases,
      user,
      id,
      stage,
      answers,
      notes,
      template,
      articleCounts,
      faultActions,
      odometer,
      faultDetails,
    ),
    {
      type: "trip.submit",
      id,
      stage,
      answers,
      notes,
      templateId: template?.id,
      articleCounts,
      faultActions,
      odometer,
      faultDetails,
    },
  );
export const closeTripCase: typeof d.closeTripCase = (cases, user, id, notes) =>
  track(d.closeTripCase(cases, user, id, notes), {
    type: "trip.close",
    id,
    notes,
  });

import { submitTripSettlement as settle } from "../../shared/src/trip-settlement";
export const submitTripSettlement: typeof settle = (cases, user, id, input) =>
  track(settle(cases, user, id, input), { type: "trip.settle", id, input });

import { addTripFuel as addFuel, reviewTripFuel as reviewFuel } from "../../shared/src/trip-fuel";
export const addTripFuel: typeof addFuel = (cases, user, id, loadId, input) =>
  track(addFuel(cases, user, id, loadId, input), { type: "trip.fuel.add", id, loadId, input });
export const reviewTripFuel: typeof reviewFuel = (cases, user, id, loadId, status, note, receipt) =>
  track(reviewFuel(cases, user, id, loadId, status, note, receipt), { type: "trip.fuel.review", id, loadId, status, note, receipt });

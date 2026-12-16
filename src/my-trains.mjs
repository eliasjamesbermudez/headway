// "My trains": the next few trains for my route, from my starting station's board.
// Spec: test/my-trains.test.mjs

import { servesRoute } from "./route.mjs";
import { timeValue } from "../public/format.mjs";

export const SHOW = 4;

// The board's times, track, and delay are for the station it was fetched at,
// so it must be the board for `from`. Fetch Hoboken's board for the trip home.
// `limit` is how many to return; the server passes Infinity to count them all.
export function myTrains(board, from, to, limit = SHOW) {
  if (board.STATION_2CHAR !== from) {
    throw new Error(`Wrong board: board is for ${board.STATION_2CHAR}, trip starts at ${from}`);
  }
  return (board.ITEMS ?? [])
    .filter((train) => servesRoute(train, from, to))
    .filter((train) => train.STOPS[fromIndex(train, from)].DEPARTED !== "YES")
    // Scheduled order, not estimated: trains on this line can't pass each other.
    .sort((a, b) => timeValue(a.SCHED_DEP_DATE) - timeValue(b.SCHED_DEP_DATE))
    .slice(0, limit)
    .map((train) => {
      const end = destinationStop(train, from, to);
      // In NJ Transit's stop list, TIME looks like the estimated arrival and
      // DEP_TIME like the scheduled departure (not documented; inferred from data,
      // see decision 9). There is no scheduled arrival field.
      return {
        trainId: train.TRAIN_ID,
        track: train.TRACK,
        departs: { scheduled: train.SCHED_DEP_DATE, secondsLate: delay(train.SEC_LATE) },
        arrives: { estimated: end.TIME, scheduledDeparture: end.DEP_TIME },
      };
    });
}

// servesRoute already confirmed both stations are on the list, in order.
function fromIndex(train, from) {
  return train.STOPS.findIndex((stop) => stop.STATION_2CHAR === from);
}

// The first `to` after `from`, so a route that passes a station twice gets the right one.
function destinationStop(train, from, to) {
  const start = fromIndex(train, from);
  return train.STOPS.find((stop, i) => i > start && stop.STATION_2CHAR === to);
}

// NJ Transit's delay in seconds, or null if they didn't give one.
// Never fill in 0: "on time" would be our guess, not their data.
function delay(secLate) {
  if (secLate === undefined || secLate === null || secLate === "") return null;
  const seconds = Number(secLate);
  return Number.isFinite(seconds) ? seconds : null;
}

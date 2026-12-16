// "My ride": one pinned train's full stop list, my part of it, and my arrival.
// Spec: test/my-ride.test.mjs

import { timeValue, easternValue } from "../public/format.mjs";

// Thrown when the train doesn't make the trip, so the server can say so plainly.
export class TripError extends Error {}

// `stopList` is NJ Transit's getTrainStopList answer for one train.
// `now` is the real time (ms), used only for the end of the line, below.
export function myRide(stopList, from, to, now = Date.now()) {
  const stops = stopList.STOPS ?? [];
  const start = stops.findIndex((stop) => stop.STATION_2CHAR === from);
  // The first `to` after boarding, so a route that passes a station twice gets the right one.
  const end = start === -1 ? -1 : stops.findIndex((stop, i) => i > start && stop.STATION_2CHAR === to);
  if (end === -1) {
    throw new TripError(`Train ${stopList.TRAIN_ID} doesn't stop at ${from} and then ${to}`);
  }

  // Trust the furthest stop NJ Transit marks departed: if a later stop is
  // departed, every stop before it is behind the train, marked or not.
  let lastDeparted = stops.findLastIndex((stop) => stop.DEPARTED === "YES");

  // NJ Transit never marks Hoboken departed (the train's last stop on the way in;
  // still unmarked hours later), while Spring Valley does get marked. So the
  // last stop counts as reached once the stop before it has departed and
  // NJ Transit's own estimate for it has passed.
  const last = stops.length - 1;
  // This is our inference, so it's flagged for the screen to label.
  const inferred = lastDeparted === last - 1 && timeValue(stops[last].TIME) <= easternValue(now);
  if (inferred) lastDeparted = last;
  const arrival = stops[end];

  return {
    trainId: stopList.TRAIN_ID,
    stops: stops.map((stop, i) => ({
      code: stop.STATION_2CHAR,
      name: stop.STATIONNAME,
      // NJ Transit's estimate, or its recorded time once departed (decision 9).
      time: stop.TIME,
      scheduledDeparture: stop.DEP_TIME,
      passed: i <= lastDeparted,
      inTrip: i >= start && i <= end,
      role: i === start ? "board" : i === end ? "get-off" : null,
      inferred: inferred && i === last,
    })),
    next: stops[lastDeparted + 1]?.STATION_2CHAR ?? null,
    arrival: {
      name: arrival.STATIONNAME,
      estimated: arrival.TIME,
      scheduledDeparture: arrival.DEP_TIME,
      arrived: end <= lastDeparted,
      inferred: inferred && end === last,
    },
  };
}

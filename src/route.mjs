// Route filtering: which trains on a station's board serve my trip?
//
// A train qualifies if it stops at `from` AND stops at `to` later on.
// Stations are 2-letter codes, like "HD" (Hillsdale) and "HB" (Hoboken).
//
// A train looks like this (trimmed):
//   {
//     TRAIN_ID: "1634",
//     DESTINATION: "Hoboken -SEC",
//     STOPS: [
//       { STATION_2CHAR: "SV", STATIONNAME: "Spring Valley", DEPARTED: "NO" },
//       ...
//       { STATION_2CHAR: "HB", STATIONNAME: "Hoboken", DEPARTED: "NO" },
//     ],
//   }
// STOPS is in travel order, first stop to last. It can be null.

// True if `train` stops at `from` and then at `to`, in that order.
export function servesRoute(train, from, to) {
  const stops = train.STOPS ?? []; // no stop data: treat as no stops
  const fromAt = stops.findIndex((s) => s.STATION_2CHAR === from);
  if (fromAt < 0) return false; // findIndex gives -1 for "not found"
  // Look for `to` only after `from`, so a route that passes a station twice still works.
  return stops.some((s, i) => i > fromAt && s.STATION_2CHAR === to);
}

// Only the trains that serve the trip, in board order.
export function trainsForRoute(trains, from, to) {
  return trains.filter((train) => servesRoute(train, from, to));
}

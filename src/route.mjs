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

// YOUR TURN: return true if `train` serves the trip from `from` to `to`.
export function servesRoute(train, from, to) {
  throw new Error("Not written yet");
}

// YOUR TURN: return only the trains that serve the trip.
export function trainsForRoute(trains, from, to) {
  throw new Error("Not written yet");
}

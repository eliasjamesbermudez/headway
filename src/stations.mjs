// NJ Transit's rail stations, for the trip dropdowns and for checking station codes.
// Spec: test/stations.test.mjs

import { readFileSync } from "node:fs";

// Raw getStationList response -> [{ code, name }], sorted by name.
export function stationList(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((s) => s?.STATION_2CHAR && s?.STATIONNAME)
    .map((s) => ({ code: s.STATION_2CHAR, name: s.STATIONNAME }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// The list saved by scripts/fetch-stations.mjs.
export function savedStations() {
  return JSON.parse(readFileSync(new URL("../data/stations.json", import.meta.url), "utf8"));
}

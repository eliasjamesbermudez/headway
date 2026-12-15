// Fetch NJ Transit's rail station list and save it to data/stations.json.
// Stations rarely change, so run this by hand now and then, not on every start.
// Run: node --env-file=.env scripts/fetch-stations.mjs

import { writeFile } from "node:fs/promises";
import { call } from "../src/njt.mjs";
import { stationList } from "../src/stations.mjs";

const stations = stationList(await call("getStationList", {}));
const file = new URL("../data/stations.json", import.meta.url);
await writeFile(file, JSON.stringify(stations, null, 2) + "\n");
console.log(`Saved ${stations.length} stations to data/stations.json`);

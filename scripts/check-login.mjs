// Smoke test: log in (or reuse the saved token) and fetch the station list.
// Run: node --env-file=.env scripts/check-login.mjs

import { call } from "../src/njt.mjs";

const stations = await call("getStationList");
const find = (code) => stations.find((s) => s.STATION_2CHAR === code)?.STATIONNAME ?? "NOT FOUND";

console.log(`Connected. ${stations.length} stations.`);
console.log(`HD = ${find("HD")}, HB = ${find("HB")}`);

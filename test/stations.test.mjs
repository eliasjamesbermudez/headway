// Tests for src/stations.mjs: turning NJ Transit's station list into dropdown options.
// Run: node --test

import { test } from "node:test";
import assert from "node:assert/strict";
import { stationList } from "../src/stations.mjs";

// Trimmed from NJ Transit's real getStationList response.
const raw = [
  { STATION_2CHAR: "HD", STATIONNAME: "Hillsdale", STATION_14CHAR: "Hillsdale", WHEELCHAIR_ACCESSIBLE: "False" },
  { STATION_2CHAR: "AM", STATIONNAME: "Aberdeen-Matawan", STATION_14CHAR: "Matawan", WHEELCHAIR_ACCESSIBLE: "True" },
  { STATION_2CHAR: "TS", STATIONNAME: "Secaucus Lower Lvl", STATION_14CHAR: "Secaucus", WHEELCHAIR_ACCESSIBLE: "True" },
  { STATION_2CHAR: "HB", STATIONNAME: "Hoboken", STATION_14CHAR: "Hoboken", WHEELCHAIR_ACCESSIBLE: "True" },
];

test("stations are listed by name, A to Z, with code and name only", () => {
  assert.deepEqual(stationList(raw), [
    { code: "AM", name: "Aberdeen-Matawan" },
    { code: "HD", name: "Hillsdale" },
    { code: "HB", name: "Hoboken" },
    { code: "TS", name: "Secaucus Lower Lvl" }, // NJ Transit's name, as-is
  ]);
});

test("entries without a code or name are left out", () => {
  const messy = [...raw, { STATIONNAME: "No code" }, { STATION_2CHAR: "XX" }, null];
  assert.equal(stationList(messy).length, 4);
});

test("a missing or broken list gives an empty list, not a crash", () => {
  assert.deepEqual(stationList(null), []);
  assert.deepEqual(stationList({ errorMessage: "nope" }), []);
});

test("the saved station list includes the stations this app was built for", async () => {
  const { readFile } = await import("node:fs/promises");
  const saved = JSON.parse(await readFile(new URL("../data/stations.json", import.meta.url), "utf8"));
  const codes = saved.map((s) => s.code);
  for (const code of ["HD", "HB", "TS"]) assert.ok(codes.includes(code), code);
});

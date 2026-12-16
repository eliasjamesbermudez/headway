// Tests for the server's /api/path: a PATH station's board, for the app.
// Uses a fake feed and a fake clock, so no real calls are made.
// Run: node --test

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createApp } from "../src/server.mjs";

const feed = JSON.parse(readFileSync(new URL("./fixtures/ridepath-2026-12-15.json", import.meta.url), "utf8"));
const pathStations = JSON.parse(readFileSync(new URL("../data/path-stations.json", import.meta.url), "utf8"));

function setup() {
  const pa = {
    calls: 0,
    down: false,
    async fetchPath() {
      pa.calls++;
      if (pa.down) throw new Error("Port Authority unreachable");
      return feed;
    },
  };
  let t = Date.parse("2026-12-16T01:07:30Z");
  const clock = { now: () => t, advance: (s) => (t += s * 1000) };
  const app = createApp({
    fetchBoard: async () => null,
    fetchPath: pa.fetchPath,
    now: clock.now,
    stations: [{ code: "HD", name: "Hillsdale" }],
    pathStations,
  });
  const ask = (station = "HOB") => app.handle(`/api/path?station=${station}`);
  return { pa, clock, app, ask };
}

// Spec 11.
test("asking for a station returns its board, name, and when it was fetched", async () => {
  const { ask } = setup();
  const res = await ask("HOB");
  assert.equal(res.status, 200);
  assert.equal(res.body.station, "HOB");
  assert.equal(res.body.name, "Hoboken");
  assert.equal(res.body.fetchedAt, "2026-12-16T01:07:30.000Z");
  assert.equal(res.body.updated, "2026-12-16T01:07:17.281Z");
  assert.deepEqual(res.body.directions[0].destinations.map((d) => d.name), ["33rd Street", "World Trade Center"]);
});

test("the app can get the PATH station list for its dropdown", async () => {
  const { pa, app } = setup();
  const res = await app.handle("/api/path-stations");
  assert.equal(res.status, 200);
  assert.equal(res.body.stations.length, 13);
  assert.equal(pa.calls, 0);
});

test("an unknown or missing station never reaches the Port Authority", async () => {
  const { pa, app, ask } = setup();
  for (const res of [await ask("XYZ"), await ask("hob"), await app.handle("/api/path")]) {
    assert.equal(res.status, 400);
    assert.ok(res.body.error);
  }
  assert.equal(pa.calls, 0);
});

// Spec 12.
test("one feed fetch serves every station for 30 seconds", async () => {
  const { pa, clock, ask } = setup();
  await ask("HOB");
  await ask("WTC");
  clock.advance(29);
  await ask("33S");
  assert.equal(pa.calls, 1);
  clock.advance(2);
  await ask("HOB");
  assert.equal(pa.calls, 2);
});

// Spec 13.
test("if the feed fails, it returns the last board with its real age and a note", async () => {
  const { pa, clock, ask } = setup();
  await ask();
  clock.advance(60);
  pa.down = true;
  const res = await ask();
  assert.equal(res.status, 200);
  assert.equal(res.body.fetchedAt, "2026-12-16T01:07:30.000Z");
  assert.match(res.body.notice, /couldn't refresh/i);
});

test("if the feed fails with nothing saved, it's a clear error", async () => {
  const { pa, ask } = setup();
  pa.down = true;
  const res = await ask();
  assert.equal(res.status, 502);
  assert.match(res.body.error, /PATH/);
});

test("a feed in an unexpected shape is treated as a failed fetch", async () => {
  const app = createApp({
    fetchBoard: async () => null,
    fetchPath: async () => ({ stations: [] }),
    now: () => 0,
    stations: [{ code: "HD", name: "Hillsdale" }],
    pathStations,
  });
  assert.equal((await app.handle("/api/path?station=HOB")).status, 502);
});

// Spec 9.
test("a station missing from the feed gets an empty board, not an error", async () => {
  const app = createApp({
    fetchBoard: async () => null,
    fetchPath: async () => ({ results: [] }),
    now: () => 0,
    stations: [{ code: "HD", name: "Hillsdale" }],
    pathStations,
  });
  const res = await app.handle("/api/path?station=HOB");
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.directions, []);
});

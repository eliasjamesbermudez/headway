// Tests for the server's /api/my-ride: one pinned train's stops, for the app.
// Uses a fake NJ Transit and a fake clock, so no real API calls are made.
// Run: node --test

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createApp, listen } from "../src/server.mjs";

const stopList1634 = JSON.parse(
  readFileSync(new URL("./fixtures/stoplist-1634-2026-12-14.json", import.meta.url), "utf8"),
);

// A fake NJ Transit stop list call that counts calls and can fail or forget the train.
function fakeNJT() {
  const njt = {
    calls: [],
    down: false,
    gone: false,
    async fetchStopList(train) {
      njt.calls.push(train);
      if (njt.down) throw new Error("NJ Transit unreachable, token=secret-token-123");
      // What NJ Transit sends for a train it doesn't have (checked live: no number, no stops).
      if (njt.gone) return { TRAIN_ID: null, STOPS: null };
      return stopList1634;
    },
  };
  return njt;
}

function fakeClock(start = "2026-12-15T03:30:00Z") {
  let t = Date.parse(start);
  return { now: () => t, advance: (seconds) => (t += seconds * 1000) };
}

const stations = [
  { code: "HD", name: "Hillsdale" },
  { code: "HB", name: "Hoboken" },
  { code: "TS", name: "Secaucus Lower Lvl" },
];

function setup() {
  const njt = fakeNJT();
  const clock = fakeClock();
  const app = createApp({
    fetchBoard: async () => { throw new Error("boards aren't used here"); },
    fetchStopList: njt.fetchStopList,
    now: clock.now,
    stations,
  });
  const ask = (train = "1634", from = "HD", to = "HB") =>
    app.handle(`/api/my-ride?train=${train}&from=${from}&to=${to}`);
  return { njt, clock, app, ask };
}

// Spec 13.
test("asking for a pinned train returns its ride and when the data was fetched", async () => {
  const { njt, ask } = setup();
  const res = await ask();
  assert.equal(res.status, 200);
  assert.equal(res.body.ride.trainId, "1634");
  assert.equal(res.body.ride.stops.length, 18);
  assert.equal(res.body.ride.arrival.name, "Hoboken");
  assert.equal(res.body.fetchedAt, "2026-12-15T03:30:00.000Z");
  assert.deepEqual(njt.calls, ["1634"]);
});

test("a stop list fetched in the last 30 seconds is reused, then refreshed", async () => {
  const { njt, clock, ask } = setup();
  await ask();
  clock.advance(29);
  await ask("1634", "HD", "TS"); // same train, different trip: still one call
  assert.deepEqual(njt.calls, ["1634"]);
  clock.advance(2);
  const res = await ask();
  assert.deepEqual(njt.calls, ["1634", "1634"]);
  assert.equal(res.body.fetchedAt, "2026-12-15T03:30:31.000Z");
});

test("a bad train number or station never reaches NJ Transit", async () => {
  const { njt, app, ask } = setup();
  for (const res of [
    await app.handle("/api/my-ride?from=HD&to=HB"), // no train
    await ask("1634; drop", "HD", "HB"),
    await ask("12345678", "HD", "HB"), // too long to be a train number
    await ask("1634", "hd", "HB"),
    await ask("1634", "HD", "HD"),
    await ask("1634", "HD", "ZZ"), // no such station
  ]) {
    assert.equal(res.status, 400);
    assert.ok(res.body.error);
  }
  assert.deepEqual(njt.calls, []);
});

// Spec 12.
test("a train that doesn't make the trip gets a clear error", async () => {
  const { ask } = setup();
  const res = await ask("1634", "HB", "HD"); // wrong direction
  assert.equal(res.status, 400);
  assert.match(res.body.error, /1634 doesn't stop at HB and then HD/);
});

// Spec 10.
test("a train NJ Transit no longer has comes back as gone, not as an error", async () => {
  const { njt, ask } = setup();
  njt.gone = true;
  const res = await ask();
  assert.equal(res.status, 200);
  assert.equal(res.body.gone, true);
  assert.equal(res.body.ride, undefined);
});

// Spec 11.
test("if NJ Transit fails, it returns the last stop list with its real age and a note", async () => {
  const { njt, clock, ask } = setup();
  await ask();
  clock.advance(60);
  njt.down = true;
  const res = await ask();
  assert.equal(res.status, 200);
  assert.equal(res.body.ride.trainId, "1634");
  assert.equal(res.body.fetchedAt, "2026-12-15T03:30:00.000Z");
  assert.match(res.body.notice, /couldn't refresh/i);
});

test("if NJ Transit fails with nothing saved, it's a clear error without the token", async () => {
  const { njt, ask } = setup();
  njt.down = true;
  const res = await ask();
  assert.equal(res.status, 502);
  assert.match(res.body.error, /NJ Transit/);
  assert.doesNotMatch(JSON.stringify(res.body), /secret-token-123/);
});

test("after a failure, it waits 30 seconds before asking NJ Transit again", async () => {
  const { njt, clock, ask } = setup();
  njt.down = true;
  await ask();
  clock.advance(10);
  await ask();
  assert.deepEqual(njt.calls, ["1634"]);
  njt.down = false;
  clock.advance(21);
  assert.equal((await ask()).status, 200);
  assert.deepEqual(njt.calls, ["1634", "1634"]);
});

test("a stop list for a different train is treated as a failed fetch", async () => {
  const app = createApp({
    fetchBoard: async () => null,
    fetchStopList: async () => ({ ...stopList1634, TRAIN_ID: "1636" }),
    now: fakeClock().now,
    stations,
  });
  assert.equal((await app.handle("/api/my-ride?train=1634&from=HD&to=HB")).status, 502);
});

test("the web server also sends the ride rules file the screen needs", async () => {
  const { app } = setup();
  const server = await listen(app, 0);
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/ride.mjs`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /javascript/);
  } finally {
    server.close();
  }
});

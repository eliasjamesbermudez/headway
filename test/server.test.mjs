// Tests for src/server.mjs: what the app gets back when it asks for a trip.
// Uses a fake NJ Transit and a fake clock, so no real API calls are made.
// Run: node --test

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createApp, listen } from "../src/server.mjs";

const hillsdale = JSON.parse(
  readFileSync(new URL("./fixtures/hillsdale-board-2026-12-14.json", import.meta.url), "utf8"),
);
const hoboken = { STATION_2CHAR: "HB", ITEMS: [] };

// A fake NJ Transit that counts calls and can be told to fail.
function fakeNJT() {
  const njt = {
    calls: [],
    down: false,
    async fetchBoard(station) {
      njt.calls.push(station);
      if (njt.down) throw new Error("NJ Transit unreachable, token=secret-token-123");
      return station === "HB" ? hoboken : hillsdale;
    },
  };
  return njt;
}

// A fake clock we move forward by hand.
function fakeClock(start = "2026-12-14T20:03:00Z") {
  let t = Date.parse(start);
  return { now: () => t, advance: (seconds) => (t += seconds * 1000) };
}

const stations = [
  { code: "HD", name: "Hillsdale" },
  { code: "HB", name: "Hoboken" },
  { code: "SV", name: "Spring Valley" },
];

function setup() {
  const njt = fakeNJT();
  const clock = fakeClock();
  const app = createApp({ fetchBoard: njt.fetchBoard, now: clock.now, stations });
  const ask = (from, to) => app.handle(`/api/my-trains?from=${from}&to=${to}`);
  return { njt, clock, app, ask };
}

// Rule 1.
test("asking for a trip returns the My trains list", async () => {
  const { ask } = setup();
  const res = await ask("HD", "HB");
  assert.equal(res.status, 200);
  assert.deepEqual(
    res.body.trains.map((t) => t.trainId),
    ["1634", "1636"],
  );
});

test("the answer includes station names for the header", async () => {
  const { ask } = setup();
  const res = await ask("HD", "HB");
  assert.equal(res.body.fromName, "Hillsdale");
  assert.equal(res.body.toName, "Hoboken");
});

// Rule 2.
test("the answer says when the data was fetched from NJ Transit", async () => {
  const { ask } = setup();
  const res = await ask("HD", "HB");
  assert.equal(res.body.fetchedAt, "2026-12-14T20:03:00.000Z");
});

// Rule 3.
test("it fetches the starting station's board, and flipping swaps it", async () => {
  const { njt, ask } = setup();
  await ask("HD", "HB");
  await ask("HB", "HD");
  assert.deepEqual(njt.calls, ["HD", "HB"]);
});

// Rule 4.
test("a board fetched in the last 30 seconds is reused", async () => {
  const { njt, clock, ask } = setup();
  await ask("HD", "HB");
  clock.advance(29);
  const res = await ask("HD", "HB");
  assert.deepEqual(njt.calls, ["HD"]); // no second call
  assert.equal(res.body.fetchedAt, "2026-12-14T20:03:00.000Z"); // true age, not "now"
});

test("after 30 seconds it fetches a fresh board", async () => {
  const { njt, clock, ask } = setup();
  await ask("HD", "HB");
  clock.advance(31);
  const res = await ask("HD", "HB");
  assert.deepEqual(njt.calls, ["HD", "HD"]);
  assert.equal(res.body.fetchedAt, "2026-12-14T20:03:31.000Z");
});

// Rule 5.
test("if NJ Transit fails, it returns the last board with its real age and a note", async () => {
  const { njt, clock, ask } = setup();
  await ask("HD", "HB");
  clock.advance(120);
  njt.down = true;
  const res = await ask("HD", "HB");
  assert.equal(res.status, 200);
  assert.equal(res.body.trains.length, 2);
  assert.equal(res.body.fetchedAt, "2026-12-14T20:03:00.000Z");
  assert.match(res.body.notice, /couldn't refresh/i);
});

test("if NJ Transit fails and there's no earlier board, it returns a clear error", async () => {
  const { njt, ask } = setup();
  njt.down = true;
  const res = await ask("HD", "HB");
  assert.equal(res.status, 502);
  assert.match(res.body.error, /NJ Transit/);
});

test("after a failure, it waits 30 seconds before calling NJ Transit again", async () => {
  const { njt, clock, ask } = setup();
  await ask("HD", "HB");
  clock.advance(31);
  njt.down = true;
  await ask("HD", "HB"); // fails, falls back
  clock.advance(10);
  const res = await ask("HD", "HB");
  assert.deepEqual(njt.calls, ["HD", "HD"]); // no third call
  assert.match(res.body.notice, /couldn't refresh/i);
  njt.down = false;
  clock.advance(21);
  await ask("HD", "HB");
  assert.deepEqual(njt.calls, ["HD", "HD", "HD"]); // tries again after 30 seconds
});

test("a board for the wrong station is treated as a failed fetch, not kept", async () => {
  const clock = fakeClock();
  const app = createApp({ fetchBoard: async () => hoboken, now: clock.now, stations }); // always Hoboken's
  const res = await app.handle("/api/my-trains?from=HD&to=HB");
  assert.equal(res.status, 502);
});

// Rule 6.
test("a missing or invalid station gets a clear error", async () => {
  const { njt, app, ask } = setup();
  for (const res of [
    await app.handle("/api/my-trains?to=HB"), // no starting station
    await app.handle("/api/my-trains?from=HD"), // no destination
    await ask("hillsdale", "HB"), // not a 2-character code
    await ask("HD", "HD"), // same station twice
    await ask("HD", "ZZ"), // looks like a code, but no such station
  ]) {
    assert.equal(res.status, 400);
    assert.ok(res.body.error);
  }
  assert.deepEqual(njt.calls, []); // bad requests never reach NJ Transit
});

test("the answer includes the alerts for this trip", async () => {
  const pvAlert = {
    MSG_ID: "9", MSG_TEXT: "PASC trains are up to 15 minutes late.", MSG_LINE_SCOPE: "*Pascack Valley Line",
    MSG_PUBDATE: "12/14/2026 2:55:00 PM", MSG_PUBDATE_UTC: "12/14/2026 7:55:00 PM", MSG_URL: "u",
  };
  const clock = fakeClock();
  const app = createApp({
    fetchBoard: async () => ({ ...hillsdale, STATIONMSGS: [pvAlert] }),
    now: clock.now,
    stations,
  });
  const res = await app.handle("/api/my-trains?from=HD&to=HB");
  assert.deepEqual(res.body.alerts.map((a) => a.id), ["9"]);
});

test("each fresh board is handed to the alert log, and reused boards are not", async () => {
  const logged = [];
  const njt = fakeNJT();
  const clock = fakeClock();
  const app = createApp({ fetchBoard: njt.fetchBoard, now: clock.now, stations, onBoard: (s) => logged.push(s) });
  await app.handle("/api/my-trains?from=HD&to=HB");
  await app.handle("/api/my-trains?from=HD&to=HB"); // reused, not logged again
  assert.deepEqual(logged, ["HD"]);
});

test("a broken alert log never breaks the answer", async () => {
  const njt = fakeNJT();
  const app = createApp({
    fetchBoard: njt.fetchBoard, now: fakeClock().now, stations,
    onBoard: () => { throw new Error("disk full"); },
  });
  assert.equal((await app.handle("/api/my-trains?from=HD&to=HB")).status, 200);
});

test("the accuracy log shares boards with the app instead of fetching again", async () => {
  const { njt, app, ask } = setup();
  await ask("HD", "HB");
  const shared = await app.board("HD");
  assert.equal(shared.board.STATION_2CHAR, "HD");
  assert.deepEqual(njt.calls, ["HD"]); // one fetch for both
});

test("the app can get the station list for its dropdowns", async () => {
  const { njt, app } = setup();
  const res = await app.handle("/api/stations");
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.stations, stations);
  assert.deepEqual(njt.calls, []); // served from the saved list, no NJ Transit call
});

test("an unknown station names the code in the error", async () => {
  const { ask } = setup();
  assert.match((await ask("ZZ", "HB")).body.error, /Unknown station: ZZ/);
});

test("an unknown address gets not found", async () => {
  const { app } = setup();
  assert.equal((await app.handle("/api/nope")).status, 404);
});

test("a destination missing from every stop list shows its code as the name", async () => {
  const { ask } = setup();
  const res = await ask("HB", "HD"); // the fake Hoboken board has no trains
  assert.equal(res.body.toName, "HD");
});

test("the web server sends the screen's files and nothing else from disk", async () => {
  const { app } = setup();
  const server = await listen(app, 0); // 0: any free port
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const page = await fetch(`${base}/`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<title>My trains<\/title>/);
    for (const path of ["/src/njt.mjs", "/../.env", "/%2e%2e/.env", "/public/app.mjs", "/.token.json"]) {
      assert.equal((await fetch(`${base}${path}`)).status, 404, path);
    }
  } finally {
    server.close();
  }
});

// No more trains tonight: the server says whether later trains are listed.
test("says no later trains are listed when the board isn't cut off and all trip trains are shown", async () => {
  const { ask } = setup();
  assert.equal((await ask("HD", "HB")).body.noLaterTrains, true); // 6-train board, 2 for the trip
});

test("a board cut off at 19 trains never says no later trains", async () => {
  const other = hillsdale.ITEMS.find((t) => t.STOPS.every((s) => s.STATION_2CHAR !== "HB")) ?? {
    ...hillsdale.ITEMS[0], TRAIN_ID: "X", STOPS: [],
  };
  const full = { ...hillsdale, ITEMS: [...hillsdale.ITEMS, ...Array.from({ length: 13 }, () => other)] };
  assert.equal(full.ITEMS.length, 19);
  const app = createApp({ fetchBoard: async () => full, now: fakeClock().now, stations });
  const res = await app.handle("/api/my-trains?from=HD&to=HB");
  assert.equal(res.body.trains.length, 2);
  assert.equal(res.body.noLaterTrains, false);
});

test("more trip trains than fit on screen never says no later trains", async () => {
  const trip = hillsdale.ITEMS.find((t) => t.TRAIN_ID === "1634");
  const many = {
    ...hillsdale,
    ITEMS: ["1", "2", "3", "4", "5"].map((n, i) => ({
      ...trip, TRAIN_ID: n, SCHED_DEP_DATE: `14-Dec-2026 10:0${i}:00 PM`,
    })),
  };
  const app = createApp({ fetchBoard: async () => many, now: fakeClock().now, stations });
  const res = await app.handle("/api/my-trains?from=HD&to=HB");
  assert.equal(res.body.trains.length, 4);
  assert.equal(res.body.noLaterTrains, false);
});

test("a board with no train list never says no later trains", async () => {
  const app = createApp({ fetchBoard: async () => ({ STATION_2CHAR: "HD" }), now: fakeClock().now, stations });
  const res = await app.handle("/api/my-trains?from=HD&to=HB");
  assert.equal(res.body.trains.length, 0);
  assert.equal(res.body.noLaterTrains, false);
});

test("a morning train on the list never says no later trains tonight", async () => {
  // Overnight boards haven't been observed; one listing the 5:30 AM must not read as "tonight".
  const trip = hillsdale.ITEMS.find((t) => t.TRAIN_ID === "1634");
  const early = { ...hillsdale, ITEMS: [{ ...trip, TRAIN_ID: "1602", SCHED_DEP_DATE: "15-Dec-2026 05:30:00 AM" }] };
  const app = createApp({ fetchBoard: async () => early, now: fakeClock().now, stations });
  const res = await app.handle("/api/my-trains?from=HD&to=HB");
  assert.equal(res.body.trains.length, 1);
  assert.equal(res.body.noLaterTrains, false);
});

test("a train just after midnight still counts as tonight", async () => {
  const { ask } = setup(); // the fixture's 1636 leaves Hillsdale at 12:29 AM
  const res = await ask("HD", "HB");
  assert.ok(res.body.trains.some((t) => t.trainId === "1636"));
  assert.equal(res.body.noLaterTrains, true);
});

// Rule 7.
test("nothing sent back contains the login or token, even in errors", async () => {
  const { njt, ask } = setup();
  njt.down = true;
  const res = await ask("HD", "HB");
  assert.doesNotMatch(JSON.stringify(res.body), /secret-token-123/);
});

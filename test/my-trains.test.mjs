// Tests for src/my-trains.mjs: the "My trains" list.
// Real trains come from Hillsdale's board on 2026-12-14 at 8:03 PM.
// Made-up trains cover cases that board didn't have (late, already left, many trains).
// Run: node --test

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { myTrains } from "../src/my-trains.mjs";

const hillsdale = JSON.parse(
  readFileSync(new URL("./fixtures/hillsdale-board-2026-12-14.json", import.meta.url), "utf8"),
);
const ids = (list) => list.map((t) => t.trainId);

// A made-up board at `station`. Each train runs HD -> TS -> HB, or the reverse.
function board(station, trains) {
  return { STATION_2CHAR: station, ITEMS: trains };
}
function train({ id, departs, late = "0", leftStation = false, southbound = true }) {
  const route = southbound ? ["HD", "TS", "HB"] : ["HB", "TS", "HD"];
  return {
    TRAIN_ID: id,
    SCHED_DEP_DATE: departs,
    SEC_LATE: late,
    TRACK: "Single",
    STOPS: route.map((code, i) => ({
      STATION_2CHAR: code,
      TIME: `estimate ${code} on train ${id}`, // stands in for NJ Transit's estimate
      DEP_TIME: `schedule ${code} on train ${id}`, // stands in for the scheduled time
      DEPARTED: i === 0 && leftStation ? "YES" : "NO",
    })),
  };
}

// Rule 1 and 3: only trains on my route, soonest first.
test("shows only trains from my station to my destination", () => {
  // Of the 6 trains on this board, only 1634 and 1636 go Hillsdale to Hoboken.
  assert.deepEqual(ids(myTrains(hillsdale, "HD", "HB")), ["1634", "1636"]);
});

// Rule 5: what each train shows.
test("each train shows number, track, departure with delay, and arrival", () => {
  const [first] = myTrains(hillsdale, "HD", "HB");
  assert.deepEqual(first, {
    trainId: "1634",
    track: "Single",
    departs: { scheduled: "14-Dec-2026 09:38:30 PM", secondsLate: 0 }, // Hillsdale
    arrives: {
      estimated: "14-Dec-2026 10:32:00 PM", // Hoboken
      scheduledDeparture: "14-Dec-2026 10:32:00 PM",
    },
  });
});

test("a late train shows how late it is at both ends, from NJ Transit's own times", () => {
  // Real: 1641 was running about 10 minutes late, Hillsdale to Spring Valley.
  const [late] = myTrains(hillsdale, "HD", "SV");
  assert.equal(late.trainId, "1641");
  assert.deepEqual(late.departs, { scheduled: "14-Dec-2026 08:18:30 PM", secondsLate: 585 });
  assert.deepEqual(late.arrives, {
    estimated: "14-Dec-2026 08:50:57 PM",
    scheduledDeparture: "14-Dec-2026 08:40:00 PM",
  });
});

// Rule 6: NJ Transit's numbers, never ours.
test("delay and arrival are NJ Transit's numbers, unchanged", () => {
  const late = train({ id: "1", departs: "14-Dec-2026 08:18:30 PM", late: "585" });
  const [shown] = myTrains(board("HD", [late]), "HD", "HB");
  assert.deepEqual(shown.departs, { scheduled: "14-Dec-2026 08:18:30 PM", secondsLate: 585 });
  assert.deepEqual(shown.arrives, {
    estimated: "estimate HB on train 1",
    scheduledDeparture: "schedule HB on train 1",
  });
});

test("a missing delay shows as unknown, not on time", () => {
  for (const late of [undefined, null, "", "not a number"]) {
    const t = train({ id: "1", departs: "14-Dec-2026 08:00:00 PM" });
    t.SEC_LATE = late;
    const [shown] = myTrains(board("HD", [t]), "HD", "HB");
    assert.equal(shown.departs.secondsLate, null, `SEC_LATE = ${JSON.stringify(late)}`);
  }
});

test("on a route that passes my destination twice, arrival is the stop after mine", () => {
  // Made-up loop: HB (already passed), HD, HB.
  const loop = {
    TRAIN_ID: "loop",
    SCHED_DEP_DATE: "14-Dec-2026 08:00:00 PM",
    SEC_LATE: "0",
    TRACK: "Single",
    STOPS: [
      { STATION_2CHAR: "HB", TIME: "early HB", DEPARTED: "YES" },
      { STATION_2CHAR: "HD", TIME: "HD", DEPARTED: "NO" },
      { STATION_2CHAR: "HB", TIME: "later HB", DEPARTED: "NO" },
    ],
  };
  const [shown] = myTrains(board("HD", [loop]), "HD", "HB");
  assert.equal(shown.arrives.estimated, "later HB");
});

// Rule 2.
test("hides trains that have already left my station", () => {
  const trains = [
    train({ id: "gone", departs: "14-Dec-2026 08:00:00 PM", leftStation: true }),
    train({ id: "next", departs: "14-Dec-2026 09:00:00 PM" }),
  ];
  assert.deepEqual(ids(myTrains(board("HD", trains), "HD", "HB")), ["next"]);
});

// Rule 3, including a board that runs past midnight.
test("lists the soonest train first, even across midnight", () => {
  const trains = [
    train({ id: "after-midnight", departs: "15-Dec-2026 12:02:00 AM" }),
    train({ id: "late-evening", departs: "14-Dec-2026 11:50:00 PM" }),
    train({ id: "evening", departs: "14-Dec-2026 09:00:00 PM" }),
  ];
  assert.deepEqual(ids(myTrains(board("HD", trains), "HD", "HB")), [
    "evening",
    "late-evening",
    "after-midnight",
  ]);
});

// Rule 4.
test("shows at most the next 4 trains", () => {
  const trains = [1, 2, 3, 4, 5, 6].map((n) =>
    train({ id: `t${n}`, departs: `14-Dec-2026 0${n}:00:00 PM` }),
  );
  assert.deepEqual(ids(myTrains(board("HD", trains), "HD", "HB")), ["t1", "t2", "t3", "t4"]);
});

// Rule 7.
test("no matching trains gives an empty list, not a crash", () => {
  assert.deepEqual(myTrains(hillsdale, "HD", "NP"), []); // no Newark Penn on this line
  assert.deepEqual(myTrains({ STATION_2CHAR: "HD", ITEMS: null }, "HD", "HB"), []);
  assert.deepEqual(myTrains({ STATION_2CHAR: "HD" }, "HD", "HB"), []);
});

// Rule 8: flipping direction is the same rules with the stations swapped.
test("the trip home uses the same rules on the Hoboken board", () => {
  const hoboken = board("HB", [
    train({ id: "home", departs: "14-Dec-2026 06:00:00 PM", southbound: false }),
    train({ id: "wrong-way", departs: "14-Dec-2026 06:10:00 PM", southbound: true }),
  ]);
  assert.deepEqual(ids(myTrains(hoboken, "HB", "HD")), ["home"]);
});

// Rule 9 (added 2026-12-14): a board's times and delays are for its own station,
// so using Hillsdale's board for a trip from Hoboken would show wrong times.
test("refuses a board from a different station than my starting one", () => {
  assert.throws(() => myTrains(hillsdale, "HB", "HD"), /board is for HD/);
});

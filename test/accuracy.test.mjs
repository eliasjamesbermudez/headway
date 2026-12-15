// Tests for src/accuracy.mjs: the accuracy log and its report.
// Uses train 1634's real stop list from 2026-12-14, fetched after it reached Hoboken.
// Run: node --test

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createTracker, summarize } from "../src/accuracy.mjs";

const stopList1634 = JSON.parse(
  readFileSync(new URL("./fixtures/stoplist-1634-2026-12-14.json", import.meta.url), "utf8"),
);

// Clock: minutes after 9:30 PM Eastern on 2026-12-14.
const T0 = Date.parse("2026-12-15T02:30:00Z");
const at = (minutes) => T0 + minutes * 60 * 1000;

// A made-up Hillsdale board with 1634 heading to Hoboken.
function board({ status = "in 8 Min", late = "0", track = "Single", trains } = {}) {
  return {
    STATION_2CHAR: "HD",
    ITEMS: trains ?? [
      {
        TRAIN_ID: "1634",
        SCHED_DEP_DATE: "14-Dec-2026 09:38:30 PM",
        STATUS: status,
        SEC_LATE: late,
        TRACK: track,
        STOPS: [
          { STATION_2CHAR: "HD", TIME: "14-Dec-2026 09:38:00 PM", DEPARTED: "NO" },
          { STATION_2CHAR: "HB", TIME: "14-Dec-2026 10:32:00 PM", DEPARTED: "NO" },
        ],
      },
    ],
  };
}
const trip = { from: "HD", to: "HB" };

// Rules 3 to 5: what one check records.
test("a check records NJ Transit's board view, our view, and their stop-list estimate", () => {
  const tracker = createTracker();
  const [event] = tracker.checkBoard(trip, board({ late: "360" }), at(0));
  assert.deepEqual(event, {
    type: "board",
    at: new Date(at(0)).toISOString(),
    trip: "HD-HB",
    train: "1634",
    scheduled: "14-Dec-2026 09:38:30 PM",
    theirStatus: "in 8 Min", // what their app's board shows
    secondsLate: 360,
    ourView: "9:44 PM, 6 min late", // what our screen shows
    njtEstimate: "14-Dec-2026 09:38:00 PM",
    track: "Single",
  });
});

test("only trains on the trip are recorded", () => {
  const tracker = createTracker();
  const wrongWay = board().ITEMS[0];
  wrongWay.TRAIN_ID = "1645";
  wrongWay.STOPS = [...wrongWay.STOPS].reverse(); // Hoboken first: going the other way
  assert.deepEqual(tracker.checkBoard(trip, board({ trains: [wrongWay] }), at(0)), []);
});

// Rule 6.
test("a line is written only when something changes", () => {
  const tracker = createTracker();
  assert.equal(tracker.checkBoard(trip, board(), at(0)).length, 1);
  assert.equal(tracker.checkBoard(trip, board(), at(2)).length, 0); // nothing new
  assert.equal(tracker.checkBoard(trip, board({ status: "in 6 Min" }), at(4)).length, 1);
});

// Rules 7 and 8: when it left, and how long it stays trackable.
test("a train that leaves the board is followed by its stop list", () => {
  const tracker = createTracker();
  tracker.checkBoard(trip, board(), at(0));
  const events = tracker.checkBoard(trip, board({ trains: [] }), at(16));
  assert.deepEqual(events, [
    { type: "left-board", at: new Date(at(16)).toISOString(), trip: "HD-HB", train: "1634" },
  ]);
  assert.deepEqual(tracker.stopListsDue(at(16)), ["1634"]); // check right away
});

test("the stop list gives NJ Transit's recorded departure time", () => {
  const tracker = createTracker();
  tracker.checkBoard(trip, board(), at(0));
  tracker.checkBoard(trip, board({ trains: [] }), at(16));
  const [event] = tracker.checkStopList("1634", stopList1634, at(16));
  assert.deepEqual(event, {
    type: "stoplist",
    at: new Date(at(16)).toISOString(),
    trip: "HD-HB",
    train: "1634",
    departed: true,
    recordedTime: "14-Dec-2026 09:43:44 PM", // real: 1634 left Hillsdale at 9:43:44
    recordedTimeUtc: "15-Dec-2026 02:43:44 AM",
  });
});

test("stop lists are checked every 5 minutes until the train is gone", () => {
  const tracker = createTracker();
  tracker.checkBoard(trip, board(), at(0));
  tracker.checkBoard(trip, board({ trains: [] }), at(16));
  tracker.checkStopList("1634", stopList1634, at(16));
  assert.deepEqual(tracker.stopListsDue(at(18)), []); // too soon
  assert.deepEqual(tracker.stopListsDue(at(21)), ["1634"]);
  assert.equal(tracker.checkStopList("1634", stopList1634, at(21)).length, 0); // unchanged: no line
  const [gone] = tracker.checkStopList("1634", null, at(90)); // NJ Transit no longer has it
  assert.equal(gone.type, "stoplist-gone");
  assert.deepEqual(tracker.stopListsDue(at(200)), []); // stop following
});

test("following stops after 12 hours even if the train is still there", () => {
  const tracker = createTracker();
  tracker.checkBoard(trip, board(), at(0));
  tracker.checkBoard(trip, board({ trains: [] }), at(16));
  assert.deepEqual(tracker.stopListsDue(at(16 + 12 * 60 + 1)), []);
});

// Report: rules 9 to 11.
function eventsFor1634() {
  const tracker = createTracker();
  return [
    ...tracker.checkBoard(trip, board({ track: "" }), at(-60)),
    ...tracker.checkBoard(trip, board({ track: "2" }), at(-30)), // made-up: track posted
    ...tracker.checkBoard(trip, board({ status: "in 2 Min", late: "360", track: "2" }), at(11)),
    ...tracker.checkBoard(trip, board({ trains: [] }), at(16)),
    ...tracker.checkStopList("1634", stopList1634, at(16)),
    ...tracker.checkStopList("1634", null, at(96)),
  ];
}

test("the report shows each train: their board, our view, and when it really left", () => {
  const [row] = summarize(eventsFor1634());
  assert.equal(row.trip, "HD-HB");
  assert.equal(row.train, "1634");
  assert.equal(row.scheduled, "9:38 PM");
  assert.equal(row.theirLastStatus, "in 2 Min");
  assert.equal(row.ourLastView, "9:44 PM, 6 min late");
  assert.equal(row.left, "9:43 PM");
  // Minutes the train left after each estimate (negative: it left before).
  assert.equal(row.scheduleOffBy, 5); // 9:43:44 vs the 9:38:30 NJ Transit's board showed
  assert.equal(row.oursOffBy, -1); // 9:43:44 vs our 9:44:30 (scheduled + 6 min): 46 sec early
});

test("the report shows when the track appeared and how long the train stayed trackable", () => {
  const [row] = summarize(eventsFor1634());
  assert.equal(row.trackPosted, "2"); // "Single" and blanks don't count
  assert.equal(row.trackMinutesBefore, 38); // first seen at 9:00 PM, 38.5 min before 9:38:30
  assert.equal(row.trackableFor, 82); // left 9:43:44; the 11:06 PM check found it gone
});

test("a train cancelled on the board is flagged", () => {
  const tracker = createTracker();
  const events = tracker.checkBoard(trip, board({ status: "Cancelled" }), at(0));
  assert.equal(summarize(events)[0].cancelled, true);
});

test("a train that vanished without ever departing is flagged as possibly cancelled", () => {
  const tracker = createTracker();
  const notDeparted = { ...stopList1634, STOPS: stopList1634.STOPS.map((s) => ({ ...s, DEPARTED: "NO" })) };
  const events = [
    ...tracker.checkBoard(trip, board(), at(0)),
    ...tracker.checkBoard(trip, board({ trains: [] }), at(16)),
    ...tracker.checkStopList("1634", notDeparted, at(16)),
    ...tracker.checkStopList("1634", null, at(40)),
  ];
  assert.equal(summarize(events)[0].cancelled, "possibly");
});

test("a missing delay is recorded as unknown, not on time", () => {
  const tracker = createTracker();
  const [event] = tracker.checkBoard(trip, board({ late: "" }), at(0));
  assert.equal(event.secondsLate, null);
  assert.equal(event.ourView, "9:38 PM, Delay unknown");
});

test("a failed stop-list call keeps following the train and logs nothing", () => {
  // Found in review: a network blip must not count as NJ Transit dropping the train.
  const tracker = createTracker();
  tracker.checkBoard(trip, board(), at(0));
  tracker.checkBoard(trip, board({ trains: [] }), at(16));
  assert.deepEqual(tracker.stopListFailed("1634", at(16)), []);
  assert.deepEqual(tracker.stopListsDue(at(18)), []); // waits 5 minutes
  assert.deepEqual(tracker.stopListsDue(at(21)), ["1634"]); // then tries again
});

test("NJ Transit's answer for a train it no longer has counts as gone", () => {
  // Real shape: asking for a train that isn't running returns STOPS: null.
  const tracker = createTracker();
  tracker.checkBoard(trip, board(), at(0));
  tracker.checkBoard(trip, board({ trains: [] }), at(16));
  const gone = { TRAIN_ID: null, LINECODE: null, DESTINATION: null, STOPS: null, CAPACITY: null };
  assert.equal(tracker.checkStopList("1634", gone, at(16))[0].type, "stoplist-gone");
});

test("after quiet hours, trains from last night aren't logged as leaving the board", () => {
  const tracker = createTracker();
  tracker.checkBoard(trip, board(), at(0)); // 9:30 PM
  tracker.forgetBoards(); // quiet hours
  assert.deepEqual(tracker.checkBoard(trip, board({ trains: [] }), at(8 * 60)), []);
});

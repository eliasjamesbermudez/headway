// Tests for public/format.mjs: how times and data age read on the screen.
// Run: node --test

import { test } from "node:test";
import assert from "node:assert/strict";
import { departureStatus, arrivalStatus, ageText, trackText, postedText } from "../public/format.mjs";

const at = (time) => `14-Dec-2026 ${time}`;

// Departure. Rule 3: on time shows the scheduled time only.
test("a train on schedule shows the scheduled time and 'On time'", () => {
  assert.deepEqual(departureStatus({ scheduled: at("09:38:30 PM"), secondsLate: 0 }), {
    time: "9:38 PM",
    was: null,
    label: "On time",
  });
});

test("less than 2 minutes late counts as on time", () => {
  assert.equal(departureStatus({ scheduled: at("09:38:30 PM"), secondsLate: 90 }).label, "On time");
});

// Rule 4: 2 minutes or more off gets the strikethrough.
test("a late train shows the new time, the struck scheduled time, and how late", () => {
  // Real: 1641 at Hillsdale, 585 seconds late. 8:18:30 + 9:45 = 8:28:15.
  assert.deepEqual(departureStatus({ scheduled: at("08:18:30 PM"), secondsLate: 585 }), {
    time: "8:28 PM",
    was: "8:18 PM",
    label: "10 min late",
  });
});

test("exactly 2 minutes late counts as late", () => {
  assert.equal(departureStatus({ scheduled: at("08:00:00 PM"), secondsLate: 120 }).label, "2 min late");
});

test("an early train says early", () => {
  assert.deepEqual(departureStatus({ scheduled: at("09:45:00 PM"), secondsLate: -180 }), {
    time: "9:42 PM",
    was: "9:45 PM",
    label: "3 min early",
  });
});

test("lateness that crosses midnight still counts correctly", () => {
  assert.deepEqual(departureStatus({ scheduled: at("11:58:00 PM"), secondsLate: 420 }), {
    time: "12:05 AM",
    was: "11:58 PM",
    label: "7 min late",
  });
});

// Rule 5: never assume on time.
test("a missing delay says 'Delay unknown'", () => {
  for (const secondsLate of [undefined, null, NaN]) {
    assert.deepEqual(departureStatus({ scheduled: at("09:38:30 PM"), secondsLate }), {
      time: "9:38 PM",
      was: null,
      label: "Delay unknown",
    });
  }
});

// Arrival: NJ Transit's estimate, struck through only when clearly late.
test("arrival shows NJ Transit's estimate", () => {
  // Real: 1634 at Hoboken, the end of the line.
  assert.deepEqual(
    arrivalStatus({ estimated: at("10:32:00 PM"), scheduledDeparture: at("10:32:00 PM") }),
    { time: "10:32 PM", was: null },
  );
});

test("an on-time train with a long wait at the stop is not shown as early", () => {
  // Real: on-time 1634 at Nanuet pulls in at 9:18 and is scheduled to leave at 9:20.
  assert.deepEqual(
    arrivalStatus({ estimated: at("09:18:00 PM"), scheduledDeparture: at("09:20:00 PM") }),
    { time: "9:18 PM", was: null },
  );
});

test("a late arrival strikes through the scheduled time", () => {
  // Real: 1641 at Spring Valley.
  assert.deepEqual(
    arrivalStatus({ estimated: at("08:50:57 PM"), scheduledDeparture: at("08:40:00 PM") }),
    { time: "8:50 PM", was: "8:40 PM" },
  );
});

test("a missing arrival estimate shows nothing, not a guess", () => {
  assert.deepEqual(arrivalStatus({ estimated: undefined, scheduledDeparture: at("08:40:00 PM") }), {
    time: "",
    was: null,
  });
});

// Rule 6: data age, and the notice after 1 minute.
test("data age reads in seconds, then minutes, and is stale after 1 minute", () => {
  const fetched = "2026-12-14T20:03:00.000Z";
  const plus = (s) => Date.parse(fetched) + s * 1000;
  assert.deepEqual(ageText(fetched, plus(20)), { text: "Updated 20 sec ago", stale: false });
  assert.deepEqual(ageText(fetched, plus(60)), { text: "Updated 1 min ago", stale: false });
  assert.deepEqual(ageText(fetched, plus(61)), { text: "Updated 1 min ago", stale: true });
  assert.deepEqual(ageText(fetched, plus(600)), { text: "Updated 10 min ago", stale: true });
});

test("track shows when it's useful, and hides 'Single' or a blank", () => {
  assert.equal(trackText("10"), "Track 10"); // seen live from Hoboken 2026-12-14, not in a saved sample
  assert.equal(trackText("Single"), ""); // real: Hillsdale, one platform
  assert.equal(trackText(""), ""); // not posted yet
  assert.equal(trackText(undefined), "");
});

test("an alert's posted time reads as a clock time", () => {
  assert.equal(postedText("12/14/2026 8:21:24 AM"), "Posted 8:21 AM"); // real, from Penn Station
  assert.equal(postedText("12/14/2026 12:05:00 PM"), "Posted 12:05 PM");
  assert.equal(postedText("garbled"), "");
});

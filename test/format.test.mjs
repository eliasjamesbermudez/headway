// Tests for public/format.mjs: how times and data age read on the screen.
// Run: node --test

import { test } from "node:test";
import assert from "node:assert/strict";
import { departureStatus, arrivalStatus, ageText, trackText, postedText, nightText, PATH_STALE_MS } from "../public/format.mjs";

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

// No more trains tonight. December is Eastern Standard Time, UTC-5.
const eastern = (iso) => Date.parse(iso); // written as UTC below, Eastern in comments
// A list of n trains that NJ Transit says are the last listed tonight.
const last = (n) => ({ trainCount: n, noLaterTrains: true });
const LATER = "No later trains listed tonight. Check back in the morning.";
const OVER = "No more trains on this trip tonight. Check back in the morning.";

test("at night, a short list gets a note that no later trains are listed", () => {
  const at1115pm = eastern("2026-12-16T04:15:00Z");
  assert.equal(nightText(last(1), at1115pm), LATER);
  assert.equal(nightText(last(3), at1115pm), LATER);
});

test("at night, no note when NJ Transit lists later trains", () => {
  assert.equal(nightText({ trainCount: 4, noLaterTrains: false }, eastern("2026-12-16T04:15:00Z")), null);
});

test("at night, four trains that are the last listed still get the note", () => {
  assert.equal(nightText(last(4), eastern("2026-12-16T04:15:00Z")), LATER);
});

test("at night, a cut-off board gets no note, even with an empty list", () => {
  // Hoboken's board fills up at 19 trains, so a missing train may just be past the cutoff.
  const at9pm = eastern("2026-12-16T02:00:00Z");
  assert.equal(nightText({ trainCount: 1, noLaterTrains: false }, at9pm), null);
  assert.equal(nightText({ trainCount: 0, noLaterTrains: false }, at9pm), null);
});

test("at night, an empty list says service is over for the night", () => {
  assert.equal(nightText(last(0), eastern("2026-12-16T04:15:00Z")), OVER);
});

test("night starts at 8 PM", () => {
  assert.equal(nightText(last(1), eastern("2026-12-16T00:59:00Z")), null); // 7:59 PM
  assert.equal(nightText(last(1), eastern("2026-12-16T01:00:00Z")), LATER); // 8:00 PM
});

test("night lasts past midnight and ends at 5 AM", () => {
  assert.equal(nightText(last(0), eastern("2026-12-16T06:30:00Z")), OVER); // 1:30 AM
  assert.equal(nightText(last(0), eastern("2026-12-16T09:59:00Z")), OVER); // 4:59 AM
  assert.equal(nightText(last(0), eastern("2026-12-16T10:00:00Z")), null); // 5:00 AM
});

test("in the daytime, nothing changes: no note, and an empty list keeps the setup message", () => {
  const noon = eastern("2026-12-15T17:00:00Z");
  assert.equal(nightText(last(0), noon), null);
  assert.equal(nightText(last(2), noon), null);
});

test("night follows Eastern clock time in summer too", () => {
  // July is Eastern Daylight Time, UTC-4: 00:30 UTC is 8:30 PM.
  assert.equal(nightText(last(1), eastern("2027-07-15T00:30:00Z")), LATER);
  assert.equal(nightText(last(1), eastern("2027-07-14T23:30:00Z")), null); // 7:30 PM
});

// PATH's warning threshold (decision 17).
test("PATH data warns only past 3 minutes, since its feed is normally up to 2 minutes old", () => {
  const stamp = "2026-12-16T01:00:00Z";
  assert.equal(ageText(stamp, Date.parse("2026-12-16T01:02:00Z"), PATH_STALE_MS).stale, false);
  assert.equal(ageText(stamp, Date.parse("2026-12-16T01:03:01Z"), PATH_STALE_MS).stale, true);
  assert.equal(ageText(stamp, Date.parse("2026-12-16T01:02:00Z")).stale, true); // NJ Transit: still 1 minute
});

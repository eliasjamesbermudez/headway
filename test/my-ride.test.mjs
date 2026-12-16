// Tests for "My ride": one pinned train's stops and the arrival at your station.
// Uses a real NJ Transit stop list for train 1634 (14 Dec 2026, Spring Valley to
// Hoboken), saved when the train was between Secaucus and Hoboken.
// Run: node --test

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { myRide } from "../src/my-ride.mjs";
import { keepPin, arrivalText } from "../public/ride.mjs";

const real = JSON.parse(
  readFileSync(new URL("./fixtures/stoplist-1634-2026-12-14.json", import.meta.url), "utf8"),
);

// When the stop list was saved: 10:25 PM Eastern, between Secaucus and Hoboken.
const SAVED = Date.parse("2026-12-15T03:25:00Z");

// A copy of 1634 where only the first `n` stops have departed.
function departedThrough(n) {
  const copy = structuredClone(real);
  copy.STOPS.forEach((stop, i) => (stop.DEPARTED = i < n ? "YES" : "NO"));
  return copy;
}

// Spec 5: the full stop list, not just my part of it.
test("shows every stop on the train, in NJ Transit's order", () => {
  const ride = myRide(real, "HD", "HB", SAVED);
  assert.equal(ride.trainId, "1634");
  assert.equal(ride.stops.length, 18);
  assert.equal(ride.stops[0].name, "Spring Valley");
  assert.equal(ride.stops.at(-1).name, "Hoboken");
});

test("marks where I board and get off, and which stops are on my trip", () => {
  const ride = myRide(real, "HD", "HB", SAVED);
  const byCode = Object.fromEntries(ride.stops.map((s) => [s.code, s]));
  assert.equal(byCode.HD.role, "board");
  assert.equal(byCode.HB.role, "get-off");
  assert.equal(byCode.WW.role, null);
  assert.equal(byCode.WL.inTrip, false); // before I board
  assert.equal(byCode.HD.inTrip, true);
  assert.equal(byCode.TS.inTrip, true);
  assert.equal(byCode.HB.inTrip, true);
});

test("each stop has NJ Transit's time and scheduled departure, as given", () => {
  const hd = myRide(real, "HD", "HB", SAVED).stops.find((s) => s.code === "HD");
  assert.equal(hd.time, "14-Dec-2026 09:43:44 PM");
  assert.equal(hd.scheduledDeparture, "14-Dec-2026 09:38:30 PM");
});

test("a trip that ends before the last stop leaves the later stops off my trip", () => {
  const ride = myRide(real, "HD", "TS", SAVED);
  assert.equal(ride.stops.find((s) => s.code === "TS").role, "get-off");
  assert.equal(ride.stops.find((s) => s.code === "HB").inTrip, false);
});

// Spec 5: passed stops and the next stop.
test("stops NJ Transit marks departed are passed; the next stop is the first one after", () => {
  const ride = myRide(departedThrough(9), "HD", "HB", SAVED); // through Emerson
  assert.equal(ride.stops.find((s) => s.code === "EN").passed, true);
  assert.equal(ride.stops.find((s) => s.code === "OD").passed, false);
  assert.equal(ride.next, "OD");
});

test("a stop NJ Transit forgot to mark doesn't become the next stop once later ones have departed", () => {
  const list = departedThrough(9); // through Emerson
  list.STOPS[3].DEPARTED = "NO"; // Montvale unmarked, but later stops are departed
  assert.equal(myRide(list, "HD", "HB", SAVED).next, "OD");
});

test("before the train leaves its first stop, the next stop is the first one", () => {
  assert.equal(myRide(departedThrough(0), "HD", "HB", SAVED).next, "SV");
});

// Spec 4 and 8: the arrival at my stop.
test("arrival is NJ Transit's time at my stop, with its scheduled departure for comparison", () => {
  const { arrival } = myRide(real, "HD", "HB", SAVED);
  assert.deepEqual(arrival, {
    name: "Hoboken",
    estimated: "14-Dec-2026 10:32:20 PM",
    scheduledDeparture: "14-Dec-2026 10:32:00 PM",
    arrived: false,
    inferred: false,
  });
});

test("once my stop is departed, the ride has arrived", () => {
  const ride = myRide(departedThrough(17), "HD", "TS", SAVED); // through Secaucus
  assert.equal(ride.arrival.arrived, true);
  assert.equal(ride.arrival.estimated, "14-Dec-2026 10:21:22 PM"); // now the recorded time
});

test("the last stop counts as arrived if NJ Transit marks it departed", () => {
  // Spring Valley, the other end of the line, does get marked.
  assert.equal(myRide(departedThrough(18), "HD", "HB", SAVED).arrival.arrived, true);
  assert.equal(myRide(departedThrough(18), "HD", "HB", SAVED).next, null);
});

// NJ Transit never marks Hoboken departed, even hours after the train gets in.
test("the last stop counts as reached once the stop before it departed and its estimate has passed", () => {
  const atHoboken = Date.parse("2026-12-15T03:33:00Z"); // 10:33 PM, estimate was 10:32:20
  const ride = myRide(real, "HD", "HB", atHoboken);
  assert.equal(ride.arrival.arrived, true);
  assert.equal(ride.stops.at(-1).passed, true);
  assert.equal(ride.next, null);
  assert.equal(ride.arrival.inferred, true); // our inference, labeled on screen
  assert.equal(ride.stops.at(-1).inferred, true);
  assert.deepEqual(arrivalText(ride.arrival), {
    lead: "Arrived Hoboken", time: "10:32 PM", was: null, label: "Our estimate",
  });
});

test("a stop NJ Transit marked departed is never labeled as our inference", () => {
  const ride = myRide(departedThrough(18), "HD", "HB", SAVED);
  assert.equal(ride.arrival.inferred, false);
  assert.ok(ride.stops.every((s) => !s.inferred));
});

test("the last stop is not reached before its estimate", () => {
  const ride = myRide(real, "HD", "HB", Date.parse("2026-12-15T03:32:00Z")); // 10:32:00 PM
  assert.equal(ride.arrival.arrived, false);
  assert.equal(ride.next, "HB");
});

test("the last stop is not reached by time alone if the stop before it hasn't departed", () => {
  const late = Date.parse("2026-12-15T05:00:00Z"); // well past the estimate
  assert.equal(myRide(departedThrough(16), "HD", "HB", late).arrival.arrived, false); // Secaucus not departed
});

// Spec 12: a train that doesn't make my trip.
test("refuses a train that doesn't stop at both stations in order", () => {
  assert.throws(() => myRide(real, "HB", "HD", SAVED), /doesn't stop at HB and then HD/);
  assert.throws(() => myRide(real, "HD", "NY", SAVED), /doesn't stop at HD and then NY/);
});

test("uses the first stop after boarding when a station appears twice", () => {
  const loop = structuredClone(real);
  loop.STOPS.unshift({ ...structuredClone(real.STOPS[17]), DEPARTED: "YES" }); // Hoboken first, too
  const ride = myRide(loop, "HD", "HB", SAVED);
  assert.equal(ride.stops[0].role, null);
  assert.equal(ride.stops.at(-1).role, "get-off");
  assert.equal(ride.arrival.arrived, false);
});

// Spec 9: when the phone forgets the pinned train. Times are the phone's clock.
const HOUR = 60 * 60 * 1000;
const pinnedAt = Date.parse("2026-12-15T22:00:00Z");
const pin = { legs: [{ trainId: "1634", from: "HD", to: "HB" }], pinnedAt };

test("a pin is kept while riding", () => {
  assert.equal(keepPin(pin, pinnedAt + 2 * HOUR), true);
});

test("a pin is kept for an hour after arriving, then cleared", () => {
  const arrived = { ...pin, arrivedAt: pinnedAt + HOUR };
  assert.equal(keepPin(arrived, pinnedAt + 1.9 * HOUR), true);
  assert.equal(keepPin(arrived, pinnedAt + 2.1 * HOUR), false);
});

test("a pin older than 12 hours is cleared, even if arrival was never seen", () => {
  assert.equal(keepPin(pin, pinnedAt + 11.9 * HOUR), true);
  assert.equal(keepPin(pin, pinnedAt + 12.1 * HOUR), false);
});

test("a late-night ride isn't cleared just because midnight passed", () => {
  const lateNight = { ...pin, pinnedAt: Date.parse("2026-12-16T04:50:00Z") }; // 11:50 PM Eastern
  assert.equal(keepPin(lateNight, Date.parse("2026-12-16T05:20:00Z")), true); // 12:20 AM
});

test("a damaged or old-format pin is cleared", () => {
  assert.equal(keepPin(null, pinnedAt), false);
  assert.equal(keepPin({ trainId: "1634" }, pinnedAt), false);
  assert.equal(keepPin({ legs: [], pinnedAt }, pinnedAt), false);
  assert.equal(keepPin({ legs: [{ trainId: "1634", from: "HD" }], pinnedAt }, pinnedAt), false);
  assert.equal(keepPin({ ...pin, pinnedAt: "yesterday" }, pinnedAt), false);
});

// Spec 4 and 8: the top line.
test("the top line reads on time when the estimate is within 2 minutes", () => {
  assert.deepEqual(arrivalText(myRide(real, "HD", "HB", SAVED).arrival), {
    lead: "Arrives Hoboken", time: "10:32 PM", was: null, label: "On time",
  });
});

test("the top line strikes the schedule and says how late, at 2+ minutes", () => {
  // 1634 reached Hillsdale at 9:43, scheduled 9:38.
  const hd = { name: "Hillsdale", estimated: "14-Dec-2026 09:43:44 PM", scheduledDeparture: "14-Dec-2026 09:38:30 PM", arrived: false };
  assert.deepEqual(arrivalText(hd), { lead: "Arrives Hillsdale", time: "9:43 PM", was: "9:38 PM", label: "5 min late" });
});

test("after arriving, the top line says arrived, with the recorded time and no label", () => {
  const { arrival } = myRide(departedThrough(18), "HD", "HB", SAVED);
  assert.deepEqual(arrivalText(arrival), { lead: "Arrived Hoboken", time: "10:32 PM", was: null, label: "" });
});

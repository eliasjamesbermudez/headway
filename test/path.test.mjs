// Tests for the PATH tab: a station's departures from the Port Authority's feed.
// Uses a real feed saved 15 Dec 2026 around 8:07 PM, covering all 13 stations.
// Run: node --test

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathBoard, PathFeedError } from "../src/path.mjs";
import { alertEntries, alertKey } from "../src/path-alerts.mjs";
import { countdownText } from "../public/format.mjs";

const feed = JSON.parse(readFileSync(new URL("./fixtures/ridepath-2026-12-15.json", import.meta.url), "utf8"));

// Spec 5: grouped by direction, then destination.
test("groups a station's trains by direction, using the feed's own direction", () => {
  const board = pathBoard(feed, "33S");
  assert.deepEqual(board.directions.map((d) => d.label), ["To New Jersey"]);
  const hob = pathBoard(feed, "HOB");
  assert.deepEqual(hob.directions.map((d) => d.label), ["To New York"]);
});

test("a station with both directions lists both", () => {
  assert.deepEqual(pathBoard(feed, "GRV").directions.map((d) => d.label), ["To New Jersey", "To New York"]);
});

test("within a direction, trains are grouped by destination, soonest destination first", () => {
  const [toNY] = pathBoard(feed, "HOB").directions;
  assert.deepEqual(toNY.destinations.map((d) => d.name), ["33rd Street", "World Trade Center"]);
  assert.equal(toNY.destinations[0].arrivals.length, 2);
});

// Spec 7: the time is their timestamp plus their countdown.
test("each arrival is the feed's timestamp plus its countdown", () => {
  const [toNY] = pathBoard(feed, "HOB").directions;
  // lastUpdated 8:07:17.28 PM Eastern; 283 and 883 seconds later.
  assert.deepEqual(toNY.destinations[0].arrivals, ["2026-12-16T01:12:00.281Z", "2026-12-16T01:22:00.281Z"]);
});

// Spec 6: line colors from the feed.
test("each destination carries its line color from the feed", () => {
  const [toNY] = pathBoard(feed, "HOB").directions;
  assert.equal(toNY.destinations[0].color, "#4D92FB");
});

test("a combined line's two colors are both kept, for a split dot", () => {
  // Nights and weekends, Journal Square to 33rd Street runs via Hoboken with two colors.
  const odd = structuredClone(feed);
  odd.results.find((s) => s.consideredStation === "HOB").destinations[0].messages[0].lineColor = "FF9900,4D92FB";
  const dest = pathBoard(odd, "HOB").directions[0].destinations[0];
  assert.deepEqual(dest.colors, ["#FF9900", "#4D92FB"]);
  assert.equal(dest.color, "#FF9900");
});

test("a destination without a headsign uses the feed's station code", () => {
  const odd = structuredClone(feed);
  for (const m of odd.results.find((s) => s.consideredStation === "HOB").destinations[0].messages) m.headSign = "";
  assert.deepEqual(pathBoard(odd, "HOB").directions[0].destinations.map((d) => d.name), ["33S", "WTC"]);
});

test("a line color that isn't a plain hex color is dropped, not passed to the screen", () => {
  const odd = structuredClone(feed);
  odd.results.find((s) => s.consideredStation === "HOB").destinations[0].messages[0].lineColor = "red;background:url(x)";
  assert.equal(pathBoard(odd, "HOB").directions[0].destinations[0].color, null);
  assert.deepEqual(pathBoard(odd, "HOB").directions[0].destinations[0].colors, []);
});

// Spec 8: data age from the feed's own timestamp.
test("the board's age is the station's oldest timestamp, so it never looks fresher than it is", () => {
  assert.equal(pathBoard(feed, "HOB").updated, "2026-12-16T01:07:17.281Z");
  // Harrison's two directions were stamped 5 seconds apart; the older one counts.
  const har = feed.results.find((s) => s.consideredStation === "HAR");
  const stamps = har.destinations.map((d) => Date.parse(d.messages[0].lastUpdated));
  assert.equal(pathBoard(feed, "HAR").updated, new Date(Math.min(...stamps)).toISOString());
});

// Spec 9 and 13: missing and broken data.
test("a station the feed doesn't list has an empty board", () => {
  assert.deepEqual(pathBoard({ results: [] }, "HOB"), { directions: [], updated: null });
});

test("a train with an unreadable countdown is skipped, not shown at a made-up time", () => {
  const odd = structuredClone(feed);
  odd.results.find((s) => s.consideredStation === "HOB").destinations[0].messages[0].secondsToArrival = "Delayed";
  const [toNY] = pathBoard(odd, "HOB").directions;
  assert.equal(toNY.destinations.find((d) => d.name === "33rd Street").arrivals.length, 1);
});

test("a feed in an unexpected shape is an error, so the server treats it as a failed fetch", () => {
  assert.throws(() => pathBoard({ stations: [] }, "HOB"), PathFeedError);
  assert.throws(() => pathBoard(null, "HOB"), PathFeedError);
});

// Spec 7: how an arrival reads on screen.
const at = (iso) => Date.parse(iso);
test("an arrival reads as its clock time and minutes away", () => {
  assert.deepEqual(countdownText("2026-12-16T01:12:00Z", at("2026-12-16T01:07:00Z")), { clock: "8:12 PM", away: "5 min" });
});

test("minutes away round to the nearest minute, like PATH's signs", () => {
  // 343 seconds: the feed says "6 min".
  assert.equal(countdownText("2026-12-16T01:12:43Z", at("2026-12-16T01:07:00Z")).away, "6 min");
});

test("minutes away keep counting down between refreshes", () => {
  assert.equal(countdownText("2026-12-16T01:12:00Z", at("2026-12-16T01:10:00Z")).away, "2 min");
});

test("under half a minute reads Now", () => {
  assert.equal(countdownText("2026-12-16T01:12:00Z", at("2026-12-16T01:11:40Z")).away, "Now");
});

test("a train stays as Now for a minute after its time, then drops off", () => {
  assert.equal(countdownText("2026-12-16T01:12:00Z", at("2026-12-16T01:12:50Z")).away, "Now");
  assert.equal(countdownText("2026-12-16T01:12:00Z", at("2026-12-16T01:13:01Z")), null);
});

test("clock time follows Eastern time in summer too", () => {
  assert.equal(countdownText("2027-07-15T00:12:00Z", at("2027-07-15T00:07:00Z")).clock, "8:12 PM");
});

// Spec 14: the alert log.
test("alert entries come from either a plain list or a list under data", () => {
  assert.deepEqual(alertEntries([{ ebid: 1 }]), [{ ebid: 1 }]);
  assert.deepEqual(alertEntries({ status: "Success", data: [{ ebid: 2 }] }), [{ ebid: 2 }]);
  assert.deepEqual(alertEntries({ status: "Success", data: [] }), []);
  assert.deepEqual(alertEntries("nonsense"), []);
});

test("an alert's key is its id when it has one, otherwise its full content", () => {
  assert.equal(alertKey({ ebid: 77, text: "a" }), "ebid:77");
  assert.equal(alertKey({ id: "x9" }), "id:x9");
  assert.equal(alertKey({ text: "Delays" }), alertKey({ text: "Delays" }));
  assert.notEqual(alertKey({ text: "Delays" }), alertKey({ text: "Suspended" }));
});

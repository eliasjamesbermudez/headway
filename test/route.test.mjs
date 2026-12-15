// Tests for src/route.mjs, using real trains saved from Hillsdale's board.
// Run: node --test

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { servesRoute, trainsForRoute } from "../src/route.mjs";

const { trains } = JSON.parse(
  readFileSync(new URL("./fixtures/hillsdale-board.json", import.meta.url), "utf8"),
);
const train = (id) => trains.find((t) => t.TRAIN_ID === id);
const ids = (list) => list.map((t) => t.TRAIN_ID);

test("a Hoboken-bound train serves Hillsdale to Hoboken", () => {
  assert.equal(servesRoute(train("1634"), "HD", "HB"), true);
});

test("a train going the other way does not", () => {
  // 1643 stops at both stations, but reaches Hoboken first.
  assert.equal(servesRoute(train("1643"), "HD", "HB"), false);
});

test("the reverse trip works with the same function", () => {
  assert.equal(servesRoute(train("1643"), "HB", "HD"), true);
});

test("a stop in the middle of the line works as a destination", () => {
  // Secaucus Lower Level is a mid-line stop, not the end of the line.
  assert.equal(servesRoute(train("1634"), "HD", "TS"), true);
});

test("a station the train never visits means no", () => {
  assert.equal(servesRoute(train("1634"), "HD", "NP"), false); // Newark Penn
});

test("missing stop data means no, not a crash", () => {
  assert.equal(servesRoute({ TRAIN_ID: "9999", STOPS: null }, "HD", "HB"), false);
});

test("missing or empty stop lists mean no", () => {
  assert.equal(servesRoute({ TRAIN_ID: "9998" }, "HD", "HB"), false);
  assert.equal(servesRoute({ TRAIN_ID: "9997", STOPS: [] }, "HD", "HB"), false);
});

test("a station that appears before and after the origin still counts", () => {
  // Made-up loop route: B, A, B. Pascack Valley doesn't do this, but other lines might.
  const stop = (code) => ({ STATION_2CHAR: code });
  const loop = { TRAIN_ID: "9996", STOPS: [stop("BB"), stop("AA"), stop("BB")] };
  assert.equal(servesRoute(loop, "AA", "BB"), true);
});

test("the same station twice is not a trip", () => {
  assert.equal(servesRoute(train("1634"), "HD", "HD"), false);
});

test("trainsForRoute keeps only the matching trains", () => {
  assert.deepEqual(ids(trainsForRoute(trains, "HD", "HB")), ["1634"]);
  assert.deepEqual(ids(trainsForRoute(trains, "HB", "HD")), ["1641", "1643"]);
});

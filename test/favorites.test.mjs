// Tests for favorites and the Home tab's compact cards.
// Run: node --test

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readFavorites, toggleFavorite, isFavorite, favoritesOfType, favoritesWithLink, MAX_FAVORITES } from "../public/favorites.mjs";
import { homeTrains, homePath, alertLine, openingScreen } from "../public/home.mjs";
import { pathBoard } from "../src/path.mjs";

const toWork = { type: "njt", from: "HD", to: "HB" };
const toHome = { type: "njt", from: "HB", to: "HD" };
const hoboken = { type: "path", station: "HOB" };
const json = (value) => JSON.stringify(value);

// Spec 2 and 3: reading what's saved on the phone.
test("favorites are read back in the order they were added", () => {
  assert.deepEqual(readFavorites(json([toWork, hoboken, toHome]), null), [toWork, hoboken, toHome]);
});

test("the first time, the usual trip becomes the first favorite", () => {
  assert.deepEqual(readFavorites(null, json({ from: "HD", to: "HB" })), [toWork]);
});

test("with no favorites and no usual trip, the list starts empty", () => {
  assert.deepEqual(readFavorites(null, null), []);
});

test("once favorites exist, the old usual trip is not added back", () => {
  assert.deepEqual(readFavorites(json([]), json({ from: "HD", to: "HB" })), []); // all removed on purpose
});

test("damaged or unknown entries are dropped, the rest kept", () => {
  const saved = json([toWork, { type: "bus", stop: "1" }, { type: "njt", from: "HD", to: "HD" }, { type: "path", station: "../x" }, hoboken]);
  assert.deepEqual(readFavorites(saved, null), [toWork, hoboken]);
  assert.deepEqual(readFavorites("not json", null), []);
  assert.deepEqual(readFavorites(json({ not: "a list" }), null), []);
});

test("duplicates are dropped and only the first 6 are kept", () => {
  const many = [toWork, toWork, ...["HOB", "WTC", "33S", "JSQ", "NWK", "GRV"].map((station) => ({ type: "path", station }))];
  const read = readFavorites(json(many), null);
  assert.equal(read.length, MAX_FAVORITES);
  assert.deepEqual(read[0], toWork);
  assert.deepEqual(read[1], hoboken);
});

test("only the fields a favorite needs are kept", () => {
  assert.deepEqual(readFavorites(json([{ ...toWork, extra: "<script>" }]), null), [toWork]);
});

// A setup link like /?from=HD&to=HB.
test("on a phone with no favorites, a setup link's trip becomes the first favorite", () => {
  assert.deepEqual(favoritesWithLink([], { from: "HD", to: "HB" }), [toWork]);
});

test("with favorites already, a setup link adds nothing", () => {
  assert.deepEqual(favoritesWithLink([hoboken], { from: "HD", to: "HB" }), [hoboken]);
});

test("a bad setup link adds nothing", () => {
  assert.deepEqual(favoritesWithLink([], { from: "HD", to: "HD" }), []);
  assert.deepEqual(favoritesWithLink([], null), []);
});

// Spec 1: the star.
test("starring adds a favorite at the end", () => {
  const { favorites, result } = toggleFavorite([toWork], hoboken);
  assert.equal(result, "added");
  assert.deepEqual(favorites, [toWork, hoboken]);
});

test("starring a favorite again removes it", () => {
  const { favorites, result } = toggleFavorite([toWork, hoboken], { type: "path", station: "HOB" });
  assert.equal(result, "removed");
  assert.deepEqual(favorites, [toWork]);
});

test("a favorite is one direction: the reverse trip is a separate favorite", () => {
  assert.equal(isFavorite([toWork], toHome), false);
  assert.deepEqual(toggleFavorite([toWork], toHome).favorites, [toWork, toHome]);
});

test("a 7th favorite is refused and the list is unchanged", () => {
  const six = ["HOB", "WTC", "33S", "JSQ", "NWK", "GRV"].map((station) => ({ type: "path", station }));
  const { favorites, result } = toggleFavorite(six, toWork);
  assert.equal(result, "full");
  assert.deepEqual(favorites, six);
});

test("starring never changes the list it was given", () => {
  const list = [toWork];
  toggleFavorite(list, hoboken);
  assert.deepEqual(list, [toWork]);
});

// The chips row in each tab.
test("each tab's chips are its own favorites, in order", () => {
  const all = [toWork, hoboken, toHome];
  assert.deepEqual(favoritesOfType(all, "njt"), [toWork, toHome]);
  assert.deepEqual(favoritesOfType(all, "path"), [hoboken]);
});

// Spec 6: where the app opens.
test("the app opens on Home, or straight to My ride when a train is pinned", () => {
  assert.equal(openingScreen({ pinned: false }), "home");
  assert.equal(openingScreen({ pinned: true }), "ride");
});

// Spec 8: compact cards.
test("an NJ Transit card shows the next 2 trains", () => {
  const trains = ["1", "2", "3", "4"].map((trainId) => ({ trainId }));
  assert.deepEqual(homeTrains(trains).map((t) => t.trainId), ["1", "2"]);
  assert.deepEqual(homeTrains([]), []);
});

test("an alert line counts NJ Transit's alerts for the trip", () => {
  assert.equal(alertLine([]), null);
  assert.equal(alertLine([{}]), "1 NJ Transit alert");
  assert.equal(alertLine([{}, {}]), "2 NJ Transit alerts");
  assert.equal(alertLine(undefined), null);
});

const feed = JSON.parse(readFileSync(new URL("./fixtures/ridepath-2026-12-15.json", import.meta.url), "utf8"));

test("a PATH card lists each destination with its next 2 trains, soonest first", () => {
  const board = pathBoard(feed, "GRV"); // both directions
  const rows = homePath(board.directions, Date.parse("2026-12-16T01:07:30Z"));
  assert.deepEqual(rows.map((r) => r.name), ["Newark", "World Trade Center", "33rd Street", "Journal Square"]);
  assert.ok(rows.every((r) => r.times.length >= 1 && r.times.length <= 2));
  assert.deepEqual(Object.keys(rows[0].times[0]), ["clock", "away"]);
});

test("a PATH destination whose trains have all left is left off the card", () => {
  const board = pathBoard(feed, "HOB");
  const muchLater = Date.parse("2026-12-16T02:00:00Z"); // after every listed train
  assert.deepEqual(homePath(board.directions, muchLater), []);
});

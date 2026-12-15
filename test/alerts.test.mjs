// Tests for src/alerts.mjs: which NJ Transit alerts to show for a trip.
// Alerts are real, from Penn Station's board on 2026-12-14. Trains are made up,
// with real line names, because that board has no stop lists.
// Run: node --test

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { routeAlerts } from "../src/alerts.mjs";

const penn = JSON.parse(
  readFileSync(new URL("./fixtures/penn-board-2026-12-14.json", import.meta.url), "utf8"),
);
const [necLate, necCancelled, meLate] = penn.STATIONMSGS; // NEC #3713, NEC #3932, M&E #416
const ids = (list) => list.map((a) => a.id);

// 9:00 AM Eastern on 2026-12-14, shortly after these alerts were posted.
const morning = Date.parse("2026-12-14T14:00:00Z");

// Real line names from NJ Transit boards.
const LINES = {
  NEC: { LINE: "Northeast Corrdr Line", LINECODE: "NE", LINEABBREVIATION: "NEC" },
  ME: { LINE: "Morristown Line", LINECODE: "ME", LINEABBREVIATION: "M&E" },
  PV: { LINE: "Pascack Valley Line", LINECODE: "PV", LINEABBREVIATION: "PASC" },
  AMTRAK: { LINE: "Amtrak", LINECODE: "AM", LINEABBREVIATION: "AMTK" },
  GLADSTONE: { LINE: "Gladstone Branch", LINECODE: "GS", LINEABBREVIATION: "M&E" },
};
function board(station, alerts, ...trains) {
  return { STATION_2CHAR: station, STATIONMSGS: alerts, ITEMS: trains };
}
function train(line, stops) {
  return { ...LINES[line], STOPS: stops.map((code) => ({ STATION_2CHAR: code })) };
}
function alert(fields) {
  return {
    MSG_ID: "1",
    MSG_TEXT: "Something is happening.",
    MSG_LINE_SCOPE: " ",
    MSG_PUBDATE: "12/14/2026 8:30:00 AM",
    MSG_PUBDATE_UTC: "12/14/2026 1:30:00 PM",
    MSG_URL: "https://www.njtransit.com/node/1",
    ...fields,
  };
}

// Rule 1: word for word, with when it was posted.
test("an alert is shown word for word, with when it was posted", () => {
  const b = board("NY", [necLate], train("NEC", ["NY", "NP", "TR"]));
  assert.deepEqual(routeAlerts(b, "NY", "TR", morning), [
    {
      id: "2214395",
      text: necLate.MSG_TEXT,
      posted: "12/14/2026 8:21:24 AM",
      url: "https://www.njtransit.com/node/2214395",
    },
  ]);
});

// Rule 2: any name of a line that serves the trip.
test("shows alerts for a line that serves my trip, matched by any of its names", () => {
  // NEC alerts are tagged "*Northeast Corridor Line", which doesn't match the
  // trains' "Northeast Corrdr Line", but their text says "NEC train".
  const b = board("NY", penn.STATIONMSGS, train("NEC", ["NY", "NP", "TR"]));
  assert.deepEqual(ids(routeAlerts(b, "NY", "TR", morning)), ["2214395", "2214389"]);
});

test("matches a line by its code in the alert's line tag", () => {
  // Tagged "*ME Line"; Morristown Line trains have code ME.
  const b = board("NY", penn.STATIONMSGS, train("ME", ["NY", "SE", "ST"]));
  assert.deepEqual(ids(routeAlerts(b, "NY", "ST", morning)), ["2214398"]);
});

test("matches a Pascack Valley alert by name, code, or short name", () => {
  const pvAlerts = [
    alert({ MSG_ID: "a", MSG_LINE_SCOPE: "*Pascack Valley Line" }),
    alert({ MSG_ID: "b", MSG_LINE_SCOPE: "*PV Line" }),
    alert({ MSG_ID: "c", MSG_LINE_SCOPE: "*Main Line", MSG_TEXT: "PASC train #1634 is 10 minutes late." }),
  ];
  const b = board("HD", pvAlerts, train("PV", ["HD", "TS", "HB"]));
  assert.deepEqual(ids(routeAlerts(b, "HD", "HB", morning)), ["a", "b", "c"]);
});

test("a short code only matches as a whole word", () => {
  // "PV" must not match inside another word, like "UPVOTE".
  const b = board("HD", [alert({ MSG_LINE_SCOPE: "*Main Line", MSG_TEXT: "UPVOTE the survey." })],
    train("PV", ["HD", "TS", "HB"]));
  assert.deepEqual(routeAlerts(b, "HD", "HB", morning), []);
});

test("a two-letter code doesn't match a clock time in the alert text", () => {
  // Real: Amtrak's code is AM, and the NEC alert text says "8:05 AM". Found in review.
  const b = board("NY", penn.STATIONMSGS, train("AMTRAK", ["NY", "NP", "TR"]));
  assert.deepEqual(routeAlerts(b, "NY", "TR", morning), []);
});

test("a short name with & also matches it written with 'and'", () => {
  // Real: Gladstone trains are M&E; NJ Transit's alert text says "M and E train #416".
  const b = board("HB", [meLate], train("GLADSTONE", ["HB", "ST", "GL"]));
  assert.deepEqual(ids(routeAlerts(b, "HB", "GL", morning)), ["2214398"]);
});

// Rule 3: alerts that name no line are shown to everyone.
test("shows alerts that name no line", () => {
  const tunnel = alert({ MSG_TEXT: "Due to fire department activity in one of the Hudson River Tunnels, service is subject to up to 30-minute delays." });
  const b = board("HD", [tunnel], train("PV", ["HD", "TS", "HB"]));
  assert.equal(routeAlerts(b, "HD", "HB", morning).length, 1);
});

test("shows alerts tagged for the whole system, not one line", () => {
  const b = board("HD", [
    alert({ MSG_ID: "a", MSG_LINE_SCOPE: "*All Rail Lines" }),
    alert({ MSG_ID: "b", MSG_LINE_SCOPE: "*Hoboken Division" }),
  ], train("PV", ["HD", "TS", "HB"]));
  assert.deepEqual(ids(routeAlerts(b, "HD", "HB", morning)), ["a", "b"]);
});

// Rule 4: alerts only about other lines are hidden.
test("hides alerts that only name other lines", () => {
  const b = board("HD", penn.STATIONMSGS, train("PV", ["HD", "TS", "HB"]));
  assert.deepEqual(routeAlerts(b, "HD", "HB", morning), []);
});

test("only lines that serve my trip count, not every line at the station", () => {
  // Penn has NEC and Morristown trains; only Morristown goes to Summit.
  const b = board("NY", penn.STATIONMSGS, train("NEC", ["NY", "NP", "TR"]), train("ME", ["NY", "SE", "ST"]));
  assert.deepEqual(ids(routeAlerts(b, "NY", "ST", morning)), ["2214398"]);
});

// Rule 5: alerts more than 6 hours old are hidden.
test("hides alerts posted more than 6 hours ago", () => {
  // Real: these 8 AM alerts were still on Penn Station's board at 9:47 PM.
  const evening = Date.parse("2026-12-15T02:47:00Z");
  const b = board("NY", penn.STATIONMSGS, train("NEC", ["NY", "NP", "TR"]));
  assert.deepEqual(routeAlerts(b, "NY", "TR", evening), []);
});

test("an alert with an unreadable date is shown, not hidden", () => {
  const b = board("HD", [alert({ MSG_PUBDATE_UTC: "sometime" })], train("PV", ["HD", "TS", "HB"]));
  assert.equal(routeAlerts(b, "HD", "HB", morning).length, 1);
});

// Housekeeping.
test("the same alert listed twice is shown once", () => {
  const b = board("HD", [alert({}), alert({})], train("PV", ["HD", "TS", "HB"]));
  assert.equal(routeAlerts(b, "HD", "HB", morning).length, 1);
});

test("alerts without an ID are each shown, not merged", () => {
  const b = board("HD", [alert({ MSG_ID: undefined, MSG_TEXT: "One." }), alert({ MSG_ID: undefined, MSG_TEXT: "Two." })],
    train("PV", ["HD", "TS", "HB"]));
  assert.equal(routeAlerts(b, "HD", "HB", morning).length, 2);
});

test("no alerts, or a missing alert list, gives an empty list", () => {
  assert.deepEqual(routeAlerts(board("HD", [], train("PV", ["HD", "HB"])), "HD", "HB", morning), []);
  assert.deepEqual(routeAlerts({ STATION_2CHAR: "HD" }, "HD", "HB", morning), []);
});

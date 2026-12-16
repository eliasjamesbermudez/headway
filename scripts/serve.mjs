// Start the server against the real NJ Transit API.
//
// On this computer only:
//   node --env-file=.env scripts/serve.mjs
//   then open http://localhost:3000/?from=HD&to=HB (on a phone with no favorites,
//   the link's trip becomes the first one)
//
// For your phone, over Tailscale (your own private network, see decision 10):
//   caffeinate -s node --env-file=.env scripts/serve.mjs --tailscale
//   (caffeinate keeps the Mac awake while plugged in, so the server stays reachable)
//   If the phone can't connect after the Mac sleeps or Tailscale reconnects,
//   stop the server (Ctrl+C) and start it again.
//
// Accuracy log (decision 14): add --log-accuracy HD-HB to also check that trip,
// both directions, every 2 minutes from 5 AM to 1 AM, into samples/accuracy.jsonl.
// Read it with: node scripts/accuracy-report.mjs
//
// PATH alerts: every 5 minutes, 5 AM to 1 AM, new alerts from the Port Authority
// are saved to samples/path-alerts.jsonl, to learn their format (decision 17).

import { networkInterfaces } from "node:os";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { call } from "../src/njt.mjs";
import { createApp, listen } from "../src/server.mjs";
import { savedStations } from "../src/stations.mjs";
import { createTracker } from "../src/accuracy.mjs";
import { fetchPathFeed, fetchPathAlerts, PATH_ALERT_URLS } from "../src/panynj.mjs";
import { alertEntries, alertKey } from "../src/path-alerts.mjs";

const port = Number(process.env.PORT) || 3000;
const host = process.argv.includes("--tailscale") ? tailscaleAddress() : "127.0.0.1";

const app = createApp({
  fetchBoard: (station) => call("getTrainSchedule", { station }), // board with stop lists
  fetchStopList: (train) => call("getTrainStopList", { train }), // one train, for My ride
  fetchPath: fetchPathFeed, // PATH's live feed, every station at once
  stations: savedStations(), // from data/stations.json
  pathStations: JSON.parse(readFileSync(new URL("../data/path-stations.json", import.meta.url), "utf8")),
  onBoard: logNewAlerts,
});
await listen(app, port, host);
console.log(`Headway server on http://${host}:${port}`);
startAccuracyLog();
startPathAlertLog();

// A JSON-lines log's entries. A half-written line (say, after a crash) is
// skipped, so it can't stop the server from starting.
function readLog(url) {
  return readFileSync(url, "utf8").split("\n").filter(Boolean).flatMap((line) => {
    try {
      return [JSON.parse(line)];
    } catch {
      return [];
    }
  });
}

// Save each alert the first time we see it to samples/alerts.jsonl (gitignored),
// so the line matching can be checked against real alerts (decision 12).
const ALERT_LOG = new URL("../samples/alerts.jsonl", import.meta.url);
const seenAlerts = new Set(
  existsSync(ALERT_LOG) // remember alerts logged before a restart
    ? readLog(ALERT_LOG).map((entry) => entry.MSG_ID)
    : [],
);
function logNewAlerts(station, board) {
  for (const msg of board.STATIONMSGS ?? []) {
    if (!msg?.MSG_ID || seenAlerts.has(msg.MSG_ID)) continue;
    seenAlerts.add(msg.MSG_ID);
    const lines = [...new Set((board.ITEMS ?? []).map((t) => t.LINE))];
    mkdirSync(new URL("../samples/", import.meta.url), { recursive: true });
    appendFileSync(
      ALERT_LOG,
      JSON.stringify({ seenAt: new Date().toISOString(), station, boardLines: lines, ...msg }) + "\n",
    );
  }
}

// Quiet hours for the logs: 1 AM to 5 AM Eastern.
function quietHours() {
  const hour = Number(new Date().toLocaleString("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }));
  return hour >= 1 && hour < 5;
}

// PATH alerts: we haven't seen one yet, so save each new one whole.
function startPathAlertLog() {
  const log = new URL("../samples/path-alerts.jsonl", import.meta.url);
  const seen = new Set(
    existsSync(log) // remember alerts logged before a restart
      ? readLog(log).map((entry) => entry.key)
      : [],
  );
  async function check() {
    if (quietHours()) return;
    for (const url of PATH_ALERT_URLS) {
      try {
        for (const alert of alertEntries(await fetchPathAlerts(url))) {
          const key = alertKey(alert);
          if (seen.has(key)) continue;
          seen.add(key);
          mkdirSync(new URL("../samples/", import.meta.url), { recursive: true });
          appendFileSync(log, JSON.stringify({ seenAt: new Date().toISOString(), source: new URL(url).pathname, key, alert }) + "\n");
        }
      } catch (err) {
        console.error(`PATH alerts check failed: ${err.message}`);
      }
    }
  }
  check();
  setInterval(check, 5 * 60 * 1000);
}

// --log-accuracy HD-HB: every 2 minutes, 5 AM to 1 AM, record both directions.
function startAccuracyLog() {
  const i = process.argv.indexOf("--log-accuracy");
  if (i === -1) return;
  const [a, b] = (process.argv[i + 1] ?? "").split("-");
  const known = new Set(savedStations().map((s) => s.code));
  if (!known.has(a) || !known.has(b) || a === b) {
    console.error("Use --log-accuracy with two station codes, like --log-accuracy HD-HB");
    process.exit(1);
  }
  const trips = [{ from: a, to: b }, { from: b, to: a }];
  const tracker = createTracker();
  const log = new URL("../samples/accuracy.jsonl", import.meta.url);
  mkdirSync(new URL("../samples/", import.meta.url), { recursive: true });
  const write = (events) => {
    for (const e of events) appendFileSync(log, JSON.stringify(e) + "\n");
  };

  async function tick() {
    if (quietHours()) {
      tracker.forgetBoards(); // quiet from 1 AM to 5 AM: no board checks
    } else {
      for (const trip of trips) {
        const result = await app.board(trip.from); // shared with the app; null if NJ Transit failed
        if (result && !result.notice) write(tracker.checkBoard(trip, result.board, Date.now()));
      }
    }
    // Follow departed trains all night too, so "trackable for" isn't inflated.
    for (const train of tracker.stopListsDue(Date.now())) {
      try {
        const stopList = await call("getTrainStopList", { train });
        write(tracker.checkStopList(train, stopList, Date.now()));
      } catch (err) {
        console.error(`Stop list for ${train} failed: ${err.message}`);
        tracker.stopListFailed(train, Date.now()); // retry later; not "gone"
      }
    }
  }
  let running = false; // skip a tick if the last one is still waiting on NJ Transit
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await tick();
    } catch (err) {
      console.error(`Accuracy log: ${err.message}`);
    } finally {
      running = false;
    }
  };
  run();
  setInterval(run, 2 * 60 * 1000);
  console.log(`Accuracy log on for ${a} and ${b}, both directions: samples/accuracy.jsonl`);
}

// Tailscale gives each device an address from 100.64.0.0 to 100.127.255.255,
// on a macOS network connection named utun<number>. Phone carriers and hotspots
// sometimes use the same range, so check the connection name too. Listening only
// there means devices on the same Wi-Fi can't reach the server.
function tailscaleAddress() {
  for (const [name, addresses] of Object.entries(networkInterfaces())) {
    if (!name.startsWith("utun")) continue;
    for (const { family, address } of addresses ?? []) {
      const [a, b] = address.split(".").map(Number);
      if (family === "IPv4" && a === 100 && b >= 64 && b <= 127) return address;
    }
  }
  console.error("No Tailscale address found. Is Tailscale on and signed in?");
  process.exit(1);
}

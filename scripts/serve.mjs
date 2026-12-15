// Start the server against the real NJ Transit API.
//
// On this computer only:
//   node --env-file=.env scripts/serve.mjs
//   then open http://localhost:3000/?from=HD&to=HB
//
// For your phone, over Tailscale (your own private network, see decision 10):
//   caffeinate -s node --env-file=.env scripts/serve.mjs --tailscale
//   (caffeinate keeps the Mac awake while plugged in, so the server stays reachable)
//   If the phone can't connect after the Mac sleeps or Tailscale reconnects,
//   stop the server (Ctrl+C) and start it again.

import { networkInterfaces } from "node:os";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { call } from "../src/njt.mjs";
import { createApp, listen } from "../src/server.mjs";
import { savedStations } from "../src/stations.mjs";

const port = Number(process.env.PORT) || 3000;
const host = process.argv.includes("--tailscale") ? tailscaleAddress() : "127.0.0.1";

const app = createApp({
  fetchBoard: (station) => call("getTrainSchedule", { station }), // board with stop lists
  stations: savedStations(), // from data/stations.json
  onBoard: logNewAlerts,
});
await listen(app, port, host);
console.log(`Headway server on http://${host}:${port}`);

// Save each alert the first time we see it to samples/alerts.jsonl (gitignored),
// so the line matching can be checked against real alerts (decision 12).
const ALERT_LOG = new URL("../samples/alerts.jsonl", import.meta.url);
const seenAlerts = new Set(
  existsSync(ALERT_LOG) // remember alerts logged before a restart
    ? readFileSync(ALERT_LOG, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line).MSG_ID)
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

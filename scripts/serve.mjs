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
import { call } from "../src/njt.mjs";
import { createApp, listen } from "../src/server.mjs";
import { savedStations } from "../src/stations.mjs";

const port = Number(process.env.PORT) || 3000;
const host = process.argv.includes("--tailscale") ? tailscaleAddress() : "127.0.0.1";

const app = createApp({
  fetchBoard: (station) => call("getTrainSchedule", { station }), // board with stop lists
  stations: savedStations(), // from data/stations.json
});
await listen(app, port, host);
console.log(`Pascack server on http://${host}:${port}`);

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

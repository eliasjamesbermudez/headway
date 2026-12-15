// Print the accuracy log as one row per train.
// Run: node scripts/accuracy-report.mjs
//
// Off by: minutes the train left after that estimate (negative: it left before).
// "Their board" is the scheduled time NJ Transit's board shows; "ours" adds their delay.

import { readFileSync, existsSync } from "node:fs";
import { summarize } from "../src/accuracy.mjs";

const log = new URL("../samples/accuracy.jsonl", import.meta.url);
if (!existsSync(log)) {
  console.log("No accuracy log yet. Start the server with --log-accuracy HD-HB.");
  process.exit(0);
}
const events = readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
const rows = summarize(events);

const cols = [
  ["Trip", (r) => r.trip],
  ["Train", (r) => r.train],
  ["Sched", (r) => r.scheduled ?? ""],
  ["Their status", (r) => r.theirLastStatus ?? ""],
  ["Our view", (r) => r.ourLastView ?? ""],
  ["Left", (r) => r.left ?? ""],
  ["Board off", (r) => r.scheduleOffBy ?? ""],
  ["Ours off", (r) => r.oursOffBy ?? ""],
  ["Track (min before)", (r) => (r.trackPosted ? `${r.trackPosted} (${r.trackMinutesBefore})` : "")],
  ["Trackable after (min)", (r) => r.trackableFor ?? ""],
  ["Cancelled", (r) => (r.cancelled === true ? "yes" : r.cancelled === "possibly" ? "maybe" : "")],
];
const table = [cols.map(([h]) => h), ...rows.map((r) => cols.map(([, f]) => String(f(r))))];
const widths = cols.map((_, i) => Math.max(...table.map((row) => row[i].length)));
for (const row of table) console.log(row.map((cell, i) => cell.padEnd(widths[i])).join("  "));
console.log(`\n${rows.length} trains`);

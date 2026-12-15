// Fetch a station's live departure board and save the raw response.
// Run: node --env-file=.env scripts/fetch-board.mjs HD
//
// Saves to samples/<station>-<timestamp>.json so we can study real data
// and write tests against it without calling the API every time.

import { mkdir, writeFile } from "node:fs/promises";
import { call } from "../src/njt.mjs";

const station = process.argv[2] ?? "HD";
const board = await call("getTrainSchedule19Rec", { station });

// Local time (Sweden's date format happens to be YYYY-MM-DD HH:MM).
const stamp = new Date().toLocaleString("sv-SE").slice(0, 16).replace(/[: ]/g, "-");
const dir = new URL("../samples/", import.meta.url);
await mkdir(dir, { recursive: true });
const file = new URL(`${station}-${stamp}.json`, dir);
await writeFile(file, JSON.stringify(board, null, 2));

const trains = board.ITEMS ?? [];
console.log(`${board.STATIONNAME}: ${trains.length} trains. Saved ${file.pathname.split("/").slice(-2).join("/")}`);
for (const t of trains) {
  const late = Number(t.SEC_LATE) ? ` (${Math.round(t.SEC_LATE / 60)} min late)` : "";
  console.log(
    `${t.SCHED_DEP_DATE.slice(12)}  #${t.TRAIN_ID.padEnd(5)} ${t.LINEABBREVIATION.padEnd(5)} to ${t.DESTINATION.padEnd(22)} track ${t.TRACK || "-"}  ${t.STATUS || ""}${late}`,
  );
}

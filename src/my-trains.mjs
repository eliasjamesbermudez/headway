// "My trains": the next few trains for my route, from my starting station's board.
// Spec: test/my-trains.test.mjs

import { servesRoute } from "./route.mjs";

const SHOW = 4;

// The board's times, track, and delay are for the station it was fetched at,
// so it must be the board for `from`. Fetch Hoboken's board for the trip home.
export function myTrains(board, from, to) {
  if (board.STATION_2CHAR !== from) {
    throw new Error(`Wrong board: board is for ${board.STATION_2CHAR}, trip starts at ${from}`);
  }
  return (board.ITEMS ?? [])
    .filter((train) => servesRoute(train, from, to))
    .filter((train) => train.STOPS[fromIndex(train, from)].DEPARTED !== "YES")
    // Scheduled order, not estimated: trains on this line can't pass each other.
    .sort((a, b) => sortKey(a.SCHED_DEP_DATE) - sortKey(b.SCHED_DEP_DATE))
    .slice(0, SHOW)
    .map((train) => ({
      trainId: train.TRAIN_ID,
      departs: train.SCHED_DEP_DATE,
      secondsLate: delay(train.SEC_LATE),
      track: train.TRACK,
      arrives: destinationStop(train, from, to).TIME,
    }));
}

// servesRoute already confirmed both stations are on the list, in order.
function fromIndex(train, from) {
  return train.STOPS.findIndex((stop) => stop.STATION_2CHAR === from);
}

// The first `to` after `from`, so a route that passes a station twice gets the right one.
function destinationStop(train, from, to) {
  const start = fromIndex(train, from);
  return train.STOPS.find((stop, i) => i > start && stop.STATION_2CHAR === to);
}

// NJ Transit's delay in seconds, or null if they didn't give one.
// Never fill in 0: "on time" would be our guess, not their data.
function delay(secLate) {
  if (secLate === undefined || secLate === null || secLate === "") return null;
  const seconds = Number(secLate);
  return Number.isFinite(seconds) ? seconds : null;
}

// NJ Transit times look like "14-Dec-2026 09:38:30 PM". Turn one into a number
// that sorts in time order. Only used for sorting, never shown.
// Treats Eastern time as UTC, so the repeated 1 AM hour when clocks fall back
// could sort out of order. Rare enough to accept for now.
const MONTHS = "JanFebMarAprMayJunJulAugSepOctNovDec";
function sortKey(time) {
  const m = /^(\d+)-(\w{3})-(\d{4}) (\d+):(\d+):(\d+) (AM|PM)$/.exec(time ?? "");
  if (!m) return Infinity; // unreadable time: put it last
  const [, day, mon, year, hour, min, sec, ampm] = m;
  const hour24 = (Number(hour) % 12) + (ampm === "PM" ? 12 : 0);
  return Date.UTC(year, MONTHS.indexOf(mon) / 3, day, hour24, min, sec);
}

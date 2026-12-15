// The accuracy log: what NJ Transit's board showed, what our screen showed, and
// what actually happened, for every train on the watched trips.
// Spec: test/accuracy.test.mjs. Runs from scripts/serve.mjs --log-accuracy.

import { servesRoute } from "./route.mjs";
import { departureStatus, timeValue } from "../public/format.mjs";

const STOPLIST_EVERY_MS = 5 * 60 * 1000;
const FOLLOW_FOR_MS = 12 * 60 * 60 * 1000;

// Remembers the last thing written for each train, so only changes are logged,
// and which departed trains still need their stop list checked.
export function createTracker() {
  const last = new Map(); // "HD-HB:1634" -> last board event
  const onBoard = new Map(); // "HD-HB" -> Set of trains on the board last check
  const following = new Map(); // train -> { trip, leftAt, lastCheck, lastEvent }

  function checkBoard({ from, to }, board, now) {
    const trip = `${from}-${to}`;
    const events = [];
    const seen = new Set();
    for (const train of board.ITEMS ?? []) {
      if (!servesRoute(train, from, to)) continue;
      seen.add(train.TRAIN_ID);
      const secondsLate = parseDelay(train.SEC_LATE);
      const status = departureStatus({ scheduled: train.SCHED_DEP_DATE, secondsLate });
      const start = train.STOPS.find((s) => s.STATION_2CHAR === from);
      const event = {
        type: "board",
        at: iso(now),
        trip,
        train: train.TRAIN_ID,
        scheduled: train.SCHED_DEP_DATE,
        theirStatus: train.STATUS ?? "",
        secondsLate,
        ourView: `${status.time}, ${status.label}`,
        njtEstimate: start?.TIME ?? "",
        track: train.TRACK ?? "",
      };
      const key = `${trip}:${train.TRAIN_ID}`;
      if (!sameReading(last.get(key), event)) events.push(event);
      last.set(key, event);
    }
    // Trains that were on the board last time and aren't now: follow their stop list.
    for (const train of onBoard.get(trip) ?? []) {
      if (seen.has(train)) continue;
      events.push({ type: "left-board", at: iso(now), trip, train });
      following.set(train, { trip, from, leftAt: now, lastCheck: null, lastEvent: null });
    }
    onBoard.set(trip, seen);
    return events;
  }

  // Trains whose stop list should be checked now.
  function stopListsDue(now) {
    const due = [];
    for (const [train, f] of following) {
      if (now - f.leftAt > FOLLOW_FOR_MS) following.delete(train);
      else if (f.lastCheck === null || now - f.lastCheck >= STOPLIST_EVERY_MS) due.push(train);
    }
    return due;
  }

  // A stop-list call that failed (network, timeout, login): not the same as
  // NJ Transit dropping the train. Try again in 5 minutes; log nothing.
  function stopListFailed(train, now) {
    const f = following.get(train);
    if (f) f.lastCheck = now;
    return [];
  }

  // Quiet hours: forget who was on the board, so trains don't all look like they
  // "left" when checks resume at 5 AM. Stop-list follow-ups keep running.
  function forgetBoards() {
    onBoard.clear();
  }

  // `stopList` is NJ Transit's getTrainStopList answer. A train it no longer has
  // comes back as an answer with STOPS: null.
  function checkStopList(train, stopList, now) {
    const f = following.get(train);
    if (!f) return [];
    f.lastCheck = now;
    if (!stopList?.STOPS?.length) {
      following.delete(train);
      return [{ type: "stoplist-gone", at: iso(now), trip: f.trip, train }];
    }
    const stop = stopList.STOPS.find((s) => s.STATION_2CHAR === f.from);
    const event = {
      type: "stoplist",
      at: iso(now),
      trip: f.trip,
      train,
      departed: stop?.DEPARTED === "YES",
      recordedTime: stop?.TIME ?? "",
      recordedTimeUtc: stop?.TIME_UTC_FORMAT ?? "",
    };
    const changed = !f.lastEvent || f.lastEvent.departed !== event.departed || f.lastEvent.recordedTime !== event.recordedTime;
    f.lastEvent = event;
    return changed ? [event] : [];
  }

  return { checkBoard, stopListsDue, checkStopList, stopListFailed, forgetBoards };
}

function sameReading(a, b) {
  if (!a) return false;
  return ["theirStatus", "secondsLate", "ourView", "njtEstimate", "track"].every((k) => a[k] === b[k]);
}

// One row per train and trip, from the log's events.
export function summarize(events) {
  const rows = new Map();
  const row = (e) => {
    const key = `${e.trip}:${e.train}`;
    if (!rows.has(key)) rows.set(key, { trip: e.trip, train: e.train, cancelled: false });
    return rows.get(key);
  };
  for (const e of events) {
    const r = row(e);
    if (e.type === "board") {
      r.scheduledRaw = e.scheduled;
      r.scheduled = clockOf(e.scheduled);
      r.theirLastStatus = e.theirStatus;
      r.ourLastView = e.ourView;
      r.secondsLate = e.secondsLate;
      if (/cancel/i.test(e.theirStatus)) r.cancelled = true;
      const track = (e.track ?? "").trim();
      if (r.trackPosted === undefined && track && track.toLowerCase() !== "single") {
        r.trackPosted = track;
        r.trackMinutesBefore = Math.floor((timeValue(e.scheduled) - easternValue(Date.parse(e.at))) / 60000);
      }
    } else if (e.type === "stoplist" && e.departed) {
      r.leftRaw = e.recordedTime;
      r.left = clockOf(e.recordedTime);
      r.leftUtc = utcValue(e.recordedTimeUtc);
    } else if (e.type === "stoplist") {
      r.sawNotDeparted = true;
    } else if (e.type === "stoplist-gone") {
      if (r.leftUtc) r.trackableFor = Math.floor((Date.parse(e.at) - r.leftUtc) / 60000);
      else if (r.sawNotDeparted && r.cancelled === false) r.cancelled = "possibly";
    }
  }
  for (const r of rows.values()) {
    if (r.leftRaw && r.scheduledRaw) {
      const left = timeValue(r.leftRaw);
      const planned = timeValue(r.scheduledRaw);
      r.scheduleOffBy = Math.round((left - planned) / 60000);
      if (r.secondsLate !== null && r.secondsLate !== undefined) {
        r.oursOffBy = Math.round((left - (planned + r.secondsLate * 1000)) / 60000);
      }
    }
    delete r.scheduledRaw;
    delete r.leftRaw;
    delete r.leftUtc;
    delete r.secondsLate;
    delete r.sawNotDeparted;
  }
  return [...rows.values()];
}

const iso = (ms) => new Date(ms).toISOString();

// NJ Transit's SEC_LATE, or null if missing (never assume on time).
function parseDelay(value) {
  if (value === undefined || value === null || String(value).trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

// "14-Dec-2026 09:43:44 PM" -> "9:43 PM"
function clockOf(text) {
  const m = / (\d+):(\d+):\d+ (AM|PM)$/.exec(text ?? "");
  return m ? `${Number(m[1])}:${m[2]} ${m[3]}` : "";
}

// NJ Transit's UTC stamp "15-Dec-2026 02:43:44 AM" -> milliseconds.
function utcValue(text) {
  const v = timeValue(text); // same format; timeValue reads it as UTC already
  return Number.isFinite(v) ? v : null;
}

// A real moment -> the same scale as timeValue (Eastern wall-clock time read as UTC),
// so it can be compared with NJ Transit's Eastern times.
function easternValue(ms) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      year: "numeric", month: "numeric", day: "numeric",
      hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23",
    })
      .formatToParts(ms)
      .map((p) => [p.type, Number(p.value)]),
  );
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
}

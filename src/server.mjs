// The server the app talks to. Holds the NJ Transit login; the app never sees it.
// Spec: test/server.test.mjs

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { myTrains, SHOW } from "./my-trains.mjs";
import { timeValue } from "../public/format.mjs";
import { routeAlerts } from "./alerts.mjs";
import { myRide, TripError } from "./my-ride.mjs";
import { pathBoard } from "./path.mjs";

const STATION_CODE = /^[A-Z0-9]{2}$/; // NJ Transit's 2-character codes, like HD
const TRAIN_NUMBER = /^[A-Za-z0-9]{1,6}$/; // like 1634; never pass anything else on
const MORNING_STARTS = 3; // 3 AM to noon Eastern counts as morning
const MORNING_ENDS = 12;
const BOARD_MAX = 19; // NJ Transit's board stops at 19 trains (Hoboken fills it)
const REUSE_MS = 30 * 1000;

// The request handler: all the rules, no networking.
// `fetchBoard`, `fetchStopList`, `fetchPath`, `now`, and the station lists are passed
// in so tests can use fakes. `stations` is NJ Transit's [{ code, name }], from
// src/stations.mjs; `pathStations` is PATH's, from data/path-stations.json.
// `onBoard(station, board)` is called for each fresh board, for logging.
export function createApp({
  fetchBoard,
  fetchStopList = async () => { throw new Error("no fetchStopList given"); },
  fetchPath = async () => { throw new Error("no fetchPath given"); },
  now = Date.now,
  stations = [],
  pathStations = [],
  onBoard = () => {},
}) {
  if (!stations.length) throw new Error("createApp needs the station list (see src/stations.mjs)");
  const known = new Set(stations.map((s) => s.code));
  const pathNames = new Map(pathStations.map((s) => [s.code, s.name]));

  // Only keep an answer that is really for what we asked (an unknown code or a
  // partial response could come back as something else).
  const getBoard = reuse({
    fetch: fetchBoard,
    check: (station, board) => board?.STATION_2CHAR === station || `got a board for ${board?.STATION_2CHAR ?? "nothing"}`,
    onFresh: (station, board) => {
      try {
        onBoard(station, board);
      } catch (err) {
        console.error(`onBoard failed: ${err.message}`); // logging must never break a request
      }
    },
    what: "board",
    source: "NJ Transit",
    now,
  });
  const getStopList = reuse({
    fetch: fetchStopList,
    // A train NJ Transit doesn't have comes back with no stops and often no train number.
    check: (train, list) =>
      (list && (list.STOPS === null || list.TRAIN_ID === train)) || `got a stop list for ${list?.TRAIN_ID ?? "nothing"}`,
    what: "stop list",
    source: "NJ Transit",
    now,
  });
  // One feed covers every PATH station, so it's kept under a single key.
  const getPathFeed = reuse({
    fetch: () => fetchPath(),
    check: (key, feed) => Array.isArray(feed?.results) || "PATH feed in an unexpected shape",
    what: "PATH board",
    source: "the Port Authority",
    now,
  });

  async function pathReply(station) {
    const result = await getPathFeed("all");
    if (!result) return reply(502, { error: "Couldn't reach PATH's data. Try again in a minute." });
    return reply(200, {
      station,
      name: pathNames.get(station),
      fetchedAt: new Date(result.fetchedAt).toISOString(),
      ...pathBoard(result.value, station),
      ...(result.notice && { notice: result.notice }),
    });
  }

  // Shared checks for both trip endpoints. Returns an error reply, or null.
  function badTrip(from, to) {
    if (!STATION_CODE.test(from ?? "") || !STATION_CODE.test(to ?? "")) {
      return reply(400, { error: "Give two station codes, like ?from=HD&to=HB" });
    }
    if (from === to) return reply(400, { error: "Starting station and destination are the same" });
    for (const code of [from, to]) {
      if (!known.has(code)) return reply(400, { error: `Unknown station: ${code}` });
    }
    return null;
  }

  async function myTrainsReply(from, to) {
    const result = await getBoard(from);
    if (!result) return reply(502, { error: "Couldn't reach NJ Transit. Try again in a minute." });
    const board = result.value;
    const upcoming = myTrains(board, from, to, Infinity);
    return reply(200, {
      from,
      to,
      fromName: board.STATIONNAME ?? from,
      toName: stationName(board, to),
      fetchedAt: new Date(result.fetchedAt).toISOString(),
      trains: upcoming.slice(0, SHOW),
      noLaterTrains: noLaterTrains(board, upcoming),
      alerts: routeAlerts(board, from, to, now()),
      ...(result.notice && { notice: result.notice }),
    });
  }

  async function myRideReply(train, from, to) {
    const result = await getStopList(train);
    if (!result) return reply(502, { error: "Couldn't reach NJ Transit. Try again in a minute." });
    const common = {
      train,
      from,
      to,
      fetchedAt: new Date(result.fetchedAt).toISOString(),
      ...(result.notice && { notice: result.notice }),
    };
    // NJ Transit answers a train it no longer has with no stops.
    if (!result.value.STOPS) return reply(200, { ...common, gone: true });
    try {
      return reply(200, { ...common, ride: myRide(result.value, from, to, now()) });
    } catch (err) {
      if (err instanceof TripError) return reply(400, { error: err.message });
      throw err;
    }
  }

  return {
    // The same 30-second shared board the app uses, for the accuracy log.
    board: async (station) => {
      const result = await getBoard(station);
      return result && { board: result.value, fetchedAt: result.fetchedAt, notice: result.notice };
    },

    async handle(url) {
      const { pathname, searchParams } = new URL(url, "http://localhost");
      const from = searchParams.get("from");
      const to = searchParams.get("to");
      if (pathname === "/api/stations") return reply(200, { stations });
      if (pathname === "/api/path-stations") return reply(200, { stations: pathStations });
      if (pathname === "/api/path") {
        const station = searchParams.get("station");
        if (!pathNames.has(station)) return reply(400, { error: "Give a PATH station, like ?station=HOB" });
        return pathReply(station);
      }
      if (pathname === "/api/my-trains") return badTrip(from, to) ?? myTrainsReply(from, to);
      if (pathname === "/api/my-ride") {
        const train = searchParams.get("train");
        if (!TRAIN_NUMBER.test(train ?? "")) return reply(400, { error: "Give a train number, like ?train=1634" });
        return badTrip(from, to) ?? myRideReply(train, from, to);
      }
      return reply(404, { error: "Not found" });
    },
  };
}

// Keeps NJ Transit answers by key (a station or a train number).
// An answer under 30 seconds old is reused instead of fetched again.
// If fetching fails, fall back to the last answer we have, with a notice,
// and wait 30 seconds before trying NJ Transit again, so a bad stretch
// can't burn through the daily call and login limits.
// `check(key, value)` returns true, or a reason the answer is wrong.
// Returns { value, fetchedAt, notice? }, or null if there's nothing to show.
function reuse({ fetch, check, onFresh = () => {}, what, source, now }) {
  const saved = new Map(); // key -> { value, fetchedAt }: last good answer
  const failedAt = new Map(); // key -> time of the last failed fetch

  function fallback(last) {
    if (!last) return null;
    return { ...last, notice: `Couldn't refresh from ${source}. Showing the last ${what} we have.` };
  }

  return async function get(key) {
    const last = saved.get(key);
    if (last && now() - last.fetchedAt < REUSE_MS) return last;
    if (now() - (failedAt.get(key) ?? -Infinity) < REUSE_MS) return fallback(last);
    try {
      const value = await fetch(key);
      const ok = check(key, value);
      if (ok !== true) throw new Error(ok);
      const fresh = { value, fetchedAt: now() };
      saved.set(key, fresh);
      failedAt.delete(key);
      onFresh(key, value);
      return fresh;
    } catch (err) {
      // Details go to the server log only. The app gets a plain message,
      // because raw errors can carry things it must never see.
      console.error(`${what} fetch failed for ${key}: ${err.message}`);
      failedAt.set(key, now());
      return fallback(last);
    }
  };
}

// True only if NJ Transit lists no later trains for the trip tonight: the board
// came back with a train list that wasn't cut off at 19, every trip train on it
// is on screen, and none of them is a morning train (we haven't seen the board
// between 1 and 5 AM, so a morning train on it must not read as "tonight").
function noLaterTrains(board, upcoming) {
  if (!Array.isArray(board.ITEMS) || board.ITEMS.length >= BOARD_MAX) return false;
  if (upcoming.length > SHOW) return false;
  return upcoming.every((train) => {
    const hour = new Date(timeValue(train.departs.scheduled)).getUTCHours();
    return hour < MORNING_STARTS || hour >= MORNING_ENDS;
  });
}

// A station's name, from any stop list on the board that includes it.
function stationName(board, code) {
  for (const train of board.ITEMS ?? []) {
    const stop = (train.STOPS ?? []).find((s) => s.STATION_2CHAR === code);
    if (stop?.STATIONNAME) return stop.STATIONNAME;
  }
  return code;
}

function reply(status, body) {
  return { status, body };
}

// The screen's files. Only these names are served, so no request can reach
// anything else on disk.
const PAGES = {
  "/": ["index.html", "text/html"],
  "/app.mjs": ["app.mjs", "text/javascript"],
  "/format.mjs": ["format.mjs", "text/javascript"],
  "/ride.mjs": ["ride.mjs", "text/javascript"],
  "/favorites.mjs": ["favorites.mjs", "text/javascript"],
  "/home.mjs": ["home.mjs", "text/javascript"],
};
async function sendPage(req, res) {
  const page = PAGES[new URL(req.url, "http://localhost").pathname];
  if (!page) return false;
  const [file, type] = page;
  const content = await readFile(new URL(`../public/${file}`, import.meta.url));
  res.writeHead(200, { "Content-Type": `${type}; charset=utf-8` });
  res.end(content);
  return true;
}

// The web wrapper: connects the handler to HTTP. Kept thin on purpose.
// Listens on this computer only (127.0.0.1) until the app needs to reach it
// from a phone.
export function listen(app, port, host = "127.0.0.1") {
  const server = createServer(async (req, res) => {
    let status = 500;
    let body = { error: "Something went wrong" };
    try {
      if (req.method === "GET" && (await sendPage(req, res))) return;
      if (req.method === "GET") ({ status, body } = await app.handle(req.url));
      else ({ status, body } = reply(405, { error: "Only GET is supported" }));
    } catch (err) {
      console.error(err);
    }
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject); // for example, the port is already in use
    server.listen(port, host, () => resolve(server));
  });
}

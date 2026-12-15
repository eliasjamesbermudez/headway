// The server the app talks to. Holds the NJ Transit login; the app never sees it.
// Spec: test/server.test.mjs

import { createServer } from "node:http";
import { myTrains } from "./my-trains.mjs";

const STATION_CODE = /^[A-Z0-9]{2}$/; // NJ Transit's 2-character codes, like HD
const REUSE_MS = 30 * 1000;

// The request handler: all the rules, no networking.
// `fetchBoard` and `now` are passed in so tests can use fakes.
export function createApp({ fetchBoard, now = Date.now }) {
  const boards = new Map(); // station -> { board, fetchedAt }: last good board
  const failedAt = new Map(); // station -> time of the last failed fetch

  // A board for `station`: reused if under 30 seconds old, otherwise fetched.
  // If fetching fails, fall back to the last board we have, with a notice,
  // and wait 30 seconds before trying NJ Transit again, so a bad stretch
  // can't burn through the daily call and login limits.
  async function getBoard(station) {
    const saved = boards.get(station);
    if (saved && now() - saved.fetchedAt < REUSE_MS) return saved;
    if (now() - (failedAt.get(station) ?? -Infinity) < REUSE_MS) return fallback(saved);
    try {
      const board = await fetchBoard(station);
      // Only keep a board that is really for this station (an unknown code or a
      // partial response could come back as something else).
      if (board?.STATION_2CHAR !== station) {
        throw new Error(`got a board for ${board?.STATION_2CHAR ?? "nothing"}`);
      }
      const fresh = { board, fetchedAt: now() };
      boards.set(station, fresh);
      failedAt.delete(station);
      return fresh;
    } catch (err) {
      // Details go to the server log only. The app gets a plain message,
      // because raw errors can carry things it must never see.
      console.error(`Board fetch failed for ${station}: ${err.message}`);
      failedAt.set(station, now());
      return fallback(saved);
    }
  }

  function fallback(saved) {
    if (!saved) return null;
    return { ...saved, notice: "Couldn't refresh from NJ Transit. Showing the last board we have." };
  }

  return {
    async handle(url) {
      const { pathname, searchParams } = new URL(url, "http://localhost");
      if (pathname !== "/api/my-trains") return reply(404, { error: "Not found" });

      const from = searchParams.get("from");
      const to = searchParams.get("to");
      if (!STATION_CODE.test(from ?? "") || !STATION_CODE.test(to ?? "")) {
        return reply(400, { error: "Give two station codes, like ?from=HD&to=HB" });
      }
      if (from === to) return reply(400, { error: "Starting station and destination are the same" });

      const result = await getBoard(from);
      if (!result) return reply(502, { error: "Couldn't reach NJ Transit. Try again in a minute." });

      return reply(200, {
        from,
        to,
        fetchedAt: new Date(result.fetchedAt).toISOString(),
        trains: myTrains(result.board, from, to),
        ...(result.notice && { notice: result.notice }),
      });
    },
  };
}

function reply(status, body) {
  return { status, body };
}

// The web wrapper: connects the handler to HTTP. Kept thin on purpose.
// Listens on this computer only (127.0.0.1) until the app needs to reach it
// from a phone.
export function listen(app, port, host = "127.0.0.1") {
  const server = createServer(async (req, res) => {
    let status = 500;
    let body = { error: "Something went wrong" };
    try {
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

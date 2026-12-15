// Which NJ Transit alerts to show for a trip.
// Spec: test/alerts.test.mjs. Decision 12 explains the matching.

import { servesRoute } from "./route.mjs";

const MAX_AGE_MS = 6 * 60 * 60 * 1000;
// A line tag that isn't one line, like "*All Rail Lines" or "*Hoboken Division".
// A guess (not seen yet); showing an extra alert beats missing a system-wide one.
const SYSTEM_WIDE = /\b(all|rail|division|system)/i;

// Alerts from the starting station's board that matter for this trip:
// they name a line serving the trip, or name no line at all, and are under 6 hours old.
export function routeAlerts(board, from, to, now = Date.now()) {
  const { tagOnly, anywhere } = linePatterns(board, from, to);
  const seen = new Set();
  const shown = [];
  for (const msg of board.STATIONMSGS ?? []) {
    if (!msg?.MSG_TEXT) continue;
    if (msg.MSG_ID) {
      if (seen.has(msg.MSG_ID)) continue;
      seen.add(msg.MSG_ID);
    }
    const posted = postedAt(msg);
    if (posted !== null && now - posted > MAX_AGE_MS) continue; // unknown date: keep it
    const scope = (msg.MSG_LINE_SCOPE ?? "").trim();
    const mentionsMyLine =
      tagOnly.some((p) => p.test(scope)) || anywhere.some((p) => p.test(scope) || p.test(msg.MSG_TEXT));
    const everyone = scope === "" || SYSTEM_WIDE.test(scope);
    if (!mentionsMyLine && !everyone) continue; // only about other lines
    shown.push({ id: msg.MSG_ID, text: msg.MSG_TEXT, posted: msg.MSG_PUBDATE, url: msg.MSG_URL });
  }
  return shown;
}

// Every name NJ Transit uses on the board for the lines that serve this trip,
// as whole-word patterns.
// - Full names ("Pascack Valley Line", "Pascack Valley") ignore case; searched in tag and text.
// - Short names ("PASC", "NEC", "M&E", also "M and E") must be capitals; tag and text.
// - Two-letter codes ("PV", "ME", "AM") must be capitals and are matched in the tag
//   only, because in text they collide with words and times ("8:05 AM").
function linePatterns(board, from, to) {
  const tagOnly = [];
  const anywhere = [];
  for (const train of board.ITEMS ?? []) {
    if (!servesRoute(train, from, to)) continue;
    const name = (train.LINE ?? "").trim();
    for (const full of [name, name.replace(/ Line$/i, "")]) {
      if (full.length > 3) anywhere.push(wholeWord(full, "i"));
    }
    const short = (train.LINEABBREVIATION ?? "").trim();
    if (short) anywhere.push(wholeWord(short, ""));
    if (short.includes("&")) anywhere.push(wholeWord(short.replace("&", " and "), ""));
    const code = (train.LINECODE ?? "").trim();
    if (code) tagOnly.push(wholeWord(code, ""));
  }
  return { tagOnly, anywhere };
}

function wholeWord(text, flags) {
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^A-Za-z0-9])${escaped}($|[^A-Za-z0-9])`, flags);
}

// "12/14/2026 1:21:24 PM" (UTC) -> milliseconds, or null if unreadable.
function postedAt(msg) {
  const m = /^(\d+)\/(\d+)\/(\d{4}) (\d+):(\d+):(\d+) (AM|PM)$/.exec(msg.MSG_PUBDATE_UTC ?? "");
  if (!m) return null;
  const [, month, day, year, hour, min, sec, ampm] = m;
  const hour24 = (Number(hour) % 12) + (ampm === "PM" ? 12 : 0);
  return Date.UTC(year, month - 1, day, hour24, min, sec);
}

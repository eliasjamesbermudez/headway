// The PATH tab: one station's departures from the Port Authority's live feed.
// The feed (ridepath.json) is the one behind PATH's own website; it's
// undocumented, so anything unexpected is skipped or treated as a failure.
// Spec: test/path.test.mjs

export class PathFeedError extends Error {}

const DIRECTIONS = { ToNY: "To New York", ToNJ: "To New Jersey" };
const HEX_COLOR = /^[0-9A-Fa-f]{6}$/;
// "4D92FB", or "FF9900,4D92FB" for a combined line. Anything else gives no colors.
function lineColors(value) {
  const parts = String(value ?? "").split(",").map((p) => p.trim());
  return parts.length && parts.every((p) => HEX_COLOR.test(p)) ? parts.map((p) => `#${p}`) : [];
}

// Returns { directions: [{ label, destinations: [{ name, color, arrivals }] }], updated }.
// `arrivals` are ISO times: the feed's timestamp plus its countdown.
// `colors` is the line's colors (two for a combined line); `color` is the first, or null.
// `updated` is the station's oldest feed timestamp, so the data age never looks fresher than it is.
export function pathBoard(feed, station) {
  if (!Array.isArray(feed?.results)) throw new PathFeedError("PATH feed has no results list");
  const entry = feed.results.find((s) => s?.consideredStation === station);
  if (!entry) return { directions: [], updated: null };

  let oldest = Infinity;
  const directions = (entry.destinations ?? [])
    .map((direction) => {
      const byName = new Map();
      for (const message of direction?.messages ?? []) {
        const stamped = Date.parse(message?.lastUpdated);
        if (!Number.isFinite(stamped)) continue;
        oldest = Math.min(oldest, stamped);
        const seconds = countdown(message.secondsToArrival);
        if (seconds === null) continue; // never show a train at a made-up time
        const name = message.headSign || message.target;
        if (!name) continue;
        if (!byName.has(name)) {
          // Colors go into the page's styling, so only plain hex colors pass.
          const colors = lineColors(message.lineColor);
          byName.set(name, { name, color: colors[0] ?? null, colors, arrivals: [] });
        }
        byName.get(name).arrivals.push(stamped + seconds * 1000);
      }
      const destinations = [...byName.values()]
        .map((d) => ({ ...d, arrivals: d.arrivals.sort((a, b) => a - b) }))
        .sort((a, b) => a.arrivals[0] - b.arrivals[0]) // soonest destination first
        .map((d) => ({ ...d, arrivals: d.arrivals.map((ms) => new Date(ms).toISOString()) }));
      return { label: DIRECTIONS[direction?.label] ?? direction?.label ?? "", destinations };
    })
    .filter((d) => d.destinations.length);

  return { directions, updated: Number.isFinite(oldest) ? new Date(oldest).toISOString() : null };
}

// The feed sends seconds as text ("283"). Anything else is unreadable.
function countdown(value) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  if (String(value).trim() === "") return null;
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
}

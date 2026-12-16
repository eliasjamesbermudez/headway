// How times and data age read on the "My trains" screen.
// Runs in the browser and in tests. Spec: test/format.test.mjs

const OFF_BY_MINUTES = 2; // under this, a train counts as on time
const STALE_MS = 60 * 1000;

// NJ Transit times look like "14-Dec-2026 09:38:30 PM" (Eastern time).
// Returns the parts, or null if the text isn't in that shape.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function parts(text) {
  const m = /^(\d+)-(\w{3})-(\d{4}) (\d+):(\d+):(\d+) (AM|PM)$/.exec(text ?? "");
  if (!m || !MONTHS.includes(m[2])) return null;
  const [, day, mon, year, hour, min, sec, ampm] = m;
  return { day, month: MONTHS.indexOf(mon), year, hour, min, sec, ampm };
}

// A number that orders NJ Transit times correctly, or Infinity if unreadable.
// Treats Eastern time as UTC, so the repeated 1 AM hour when clocks fall back
// could sort out of order. Rare enough to accept for now.
export function timeValue(text) {
  const p = parts(text);
  if (!p) return Infinity;
  const hour24 = (Number(p.hour) % 12) + (p.ampm === "PM" ? 12 : 0);
  return Date.UTC(p.year, p.month, p.day, hour24, p.min, p.sec);
}

// A real moment -> the same scale as timeValue (Eastern wall-clock time read as UTC),
// so it can be compared with NJ Transit's Eastern times.
export function easternValue(ms) {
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

// A time value -> "9:38 PM". Reads the UTC fields because timeValue stores
// Eastern wall-clock time as if it were UTC.
function clock(value) {
  if (!Number.isFinite(value)) return "";
  const d = new Date(value);
  const hour = d.getUTCHours() % 12 || 12;
  const min = String(d.getUTCMinutes()).padStart(2, "0");
  return `${hour}:${min} ${d.getUTCHours() < 12 ? "AM" : "PM"}`;
}

// Whole minutes between two time values, at the minute shown on screen,
// so the label always matches the two times displayed.
function minutesBetween(from, to) {
  return Math.floor(to / 60000) - Math.floor(from / 60000);
}

// Departure: the scheduled time plus NJ Transit's own delay for this station.
// Returns { time: shown time, was: struck-through scheduled time or null, label }.
export function departureStatus({ scheduled, secondsLate }) {
  const planned = timeValue(scheduled);
  if (secondsLate === null || secondsLate === undefined || !Number.isFinite(secondsLate)) {
    return { time: clock(planned), was: null, label: "Delay unknown" };
  }
  // The threshold uses NJ Transit's seconds; the label matches the times shown.
  if (Math.abs(secondsLate) < OFF_BY_MINUTES * 60) {
    return { time: clock(planned), was: null, label: "On time" };
  }
  const expected = planned + secondsLate * 1000;
  const off = minutesBetween(planned, expected);
  return {
    time: clock(expected),
    was: clock(planned),
    label: off > 0 ? `${off} min late` : `${-off} min early`,
  };
}

// Arrival: NJ Transit's estimate. Their stop list has no scheduled arrival, only
// a scheduled departure, which comes after the train's wait at the stop. So an
// on-time train always looks a little early against it. Only strike through when
// the estimate is 2+ minutes past it, which can only mean the train is late.
export function arrivalStatus({ estimated, scheduledDeparture }) {
  const expected = timeValue(estimated);
  if (!Number.isFinite(expected)) return { time: "", was: null };
  const planned = timeValue(scheduledDeparture);
  const late = Number.isFinite(planned) && minutesBetween(planned, expected) >= OFF_BY_MINUTES;
  return { time: clock(expected), was: late ? clock(planned) : null };
}

// "Track 10", or nothing when the track tells the rider nothing: stations with
// one platform report "Single", and some tracks aren't posted yet.
export function trackText(track) {
  const value = (track ?? "").trim();
  return value && value.toLowerCase() !== "single" ? `Track ${value}` : "";
}

// NJ Transit's alert time "12/14/2026 8:21:24 AM" -> "Posted 8:21 AM".
export function postedText(posted) {
  const m = /^\d+\/\d+\/\d{4} (\d+):(\d+):\d+ (AM|PM)$/.exec(posted ?? "");
  return m ? `Posted ${Number(m[1])}:${m[2]} ${m[3]}` : "";
}

// "Updated 20 sec ago", and whether it's over 1 minute old.
export function ageText(fetchedAt, now = Date.now()) {
  const ageMs = Math.max(0, now - Date.parse(fetchedAt));
  const seconds = Math.floor(ageMs / 1000);
  const text = seconds < 60 ? `Updated ${seconds} sec ago` : `Updated ${Math.floor(seconds / 60)} min ago`;
  return { text, stale: ageMs > STALE_MS };
}

// At night, say when NJ Transit lists no later trains for the trip.
// Says "listed", not "last train": that's their data, not our inference.
const NIGHT_STARTS = 20; // 8 PM Eastern
const NIGHT_ENDS = 5; // 5 AM Eastern, before the first morning train

// The note for the My trains list at night, or null. `trainCount` is how many
// trains the list shows; `noLaterTrains` comes from the server, which knows
// whether the board was cut off. `now` is the real time (ms).
export function nightText({ trainCount, noLaterTrains }, now = Date.now()) {
  const hour = new Date(easternValue(now)).getUTCHours();
  const night = hour >= NIGHT_STARTS || hour < NIGHT_ENDS;
  if (!night || noLaterTrains !== true) return null;
  return trainCount === 0
    ? "No more trains on this trip tonight. Check back in the morning."
    : "No later trains listed tonight. Check back in the morning.";
}

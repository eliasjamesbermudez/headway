// The Home tab: compact cards for each favorite. Runs in the browser and in tests.
// Spec: test/favorites.test.mjs

import { countdownText } from "./format.mjs";

const HOME_TRAINS = 2; // each card shows the next 2, so several cards fit a screen

// The app opens on Home, or straight to My ride when a train is pinned.
export function openingScreen({ pinned }) {
  return pinned ? "ride" : "home";
}

// An NJ Transit card's trains: the next 2 from the My trains answer.
export function homeTrains(trains) {
  return (trains ?? []).slice(0, HOME_TRAINS);
}

// "1 NJ Transit alert", or null when there are none. The full text is on the tab.
export function alertLine(alerts) {
  const n = alerts?.length ?? 0;
  if (!n) return null;
  return `${n} NJ Transit alert${n === 1 ? "" : "s"}`;
}

// A PATH card: every destination at the station (both directions), each with
// its next 2 trains still to come, soonest destination first.
export function homePath(directions, now = Date.now()) {
  return (directions ?? [])
    .flatMap((d) => d.destinations)
    .map((d) => {
      const upcoming = d.arrivals.filter((a) => countdownText(a, now));
      return { ...d, first: upcoming[0], times: upcoming.slice(0, HOME_TRAINS).map((a) => countdownText(a, now)) };
    })
    .filter((d) => d.times.length)
    .sort((a, b) => Date.parse(a.first) - Date.parse(b.first))
    .map(({ name, color, colors, times }) => ({ name, color, colors, times }));
}

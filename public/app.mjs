// The "My trains" screen. Asks our server for the trip and draws it.
// Display rules live in format.mjs, which has tests; this file only draws.

import { departureStatus, arrivalStatus, ageText, trackText } from "./format.mjs";

const REFRESH_MS = 30 * 1000;
const ROUTE_KEY = "pascack.route"; // the usual route, saved on this phone
const STATION_CODE = /^[A-Z0-9]{2}$/; // same rule as the server

const app = document.getElementById("app");
let trip = null; // the trip on screen: the usual route, or flipped
let latest = null; // the last good answer from the server
let problem = null; // a message to show if the last request failed

// The usual route is a setting. First visit: open /?from=HD&to=HB once,
// or fill in the form, and it's saved on this phone.
function usualRoute() {
  const params = new URLSearchParams(location.search);
  if (params.has("from") || params.has("to")) {
    saveRoute(params.get("from") ?? "", params.get("to") ?? "");
    history.replaceState(null, "", "/");
  }
  try {
    const route = JSON.parse(localStorage.getItem(ROUTE_KEY));
    return validRoute(route?.from, route?.to) ? route : null;
  } catch {
    return null;
  }
}
function validRoute(from, to) {
  return STATION_CODE.test(from ?? "") && STATION_CODE.test(to ?? "") && from !== to;
}
// Saves only a valid route; returns whether it did.
function saveRoute(from, to) {
  [from, to] = [from.trim().toUpperCase(), to.trim().toUpperCase()];
  if (!validRoute(from, to)) return false;
  localStorage.setItem(ROUTE_KEY, JSON.stringify({ from, to }));
  return true;
}

async function refresh() {
  const asked = trip;
  try {
    const res = await fetch(`/api/my-trains?from=${asked.from}&to=${asked.to}`);
    const body = await res.json();
    if (asked !== trip) return; // flipped while waiting: this answer is for the other trip
    if (!res.ok) throw new Error(body.error ?? "Something went wrong");
    latest = body;
    problem = null;
  } catch (err) {
    if (asked !== trip) return;
    problem = err instanceof TypeError ? "Can't reach the server." : err.message;
  }
  draw();
}

// Small helper: make an element with a class and text.
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function timeWithStrike(status, className) {
  const span = el("span", className);
  if (status.was) span.append(el("s", "was", status.was));
  span.append(status.time);
  return span;
}

function drawTrain(train, toName) {
  const dep = departureStatus(train.departs);
  const arr = arrivalStatus(train.arrives);
  const li = el("li");

  const top = el("div", "row");
  top.append(timeWithStrike(dep, "time"));
  const kind = dep.label.endsWith("late") ? "late" : dep.label.endsWith("early") ? "early" : "";
  top.append(el("span", `status ${kind}`, dep.label));

  const sub = el("div", "row sub");
  const track = trackText(train.track);
  sub.append(el("span", "", track ? `#${train.trainId} · ${track}` : `#${train.trainId}`));
  const arrives = el("span", "", `${toName} `);
  arrives.append(timeWithStrike(arr, ""));
  sub.append(arrives);

  li.append(top, sub);
  return li;
}

function draw() {
  app.replaceChildren();
  // Names only match the trip once an answer for it has arrived.
  const current = latest && latest.from === trip.from && latest.to === trip.to ? latest : null;

  const header = el("header");
  const title = current ? `${current.fromName} → ${current.toName}` : `${trip.from} → ${trip.to}`;
  header.append(el("h1", "", title));
  const flip = el("button", "", "⇄");
  flip.id = "flip";
  flip.setAttribute("aria-label", "Flip direction");
  flip.onclick = () => {
    trip = { from: trip.to, to: trip.from };
    draw();
    refresh();
  };
  header.append(flip);
  app.append(header);

  if (!current) {
    app.append(el("p", "", problem ?? "Loading…"));
    app.append(changeTripLink());
    return;
  }

  const age = ageText(current.fetchedAt);
  const ageLine = el("p", "", age.text);
  ageLine.id = "age";
  app.append(ageLine);
  if (age.stale) app.append(el("div", "notice", "This data may not be real time."));
  if (current.notice) app.append(el("div", "notice", current.notice));
  if (problem) app.append(el("div", "notice", problem));

  if (current.trains.length === 0) {
    app.append(el("p", "empty", "No upcoming trains for this trip."));
  } else {
    const list = el("ol");
    for (const train of current.trains) list.append(drawTrain(train, current.toName));
    app.append(list);
  }
  app.append(changeTripLink());
}

function changeTripLink() {
  const link = el("button", "change", "Change usual trip");
  link.onclick = () => {
    trip = null;
    latest = null;
    drawSetup();
  };
  return link;
}

function drawSetup() {
  app.replaceChildren(el("h1", "", "Set your usual trip"));
  const form = el("form");
  const from = el("input");
  from.placeholder = "Starting station code, like HD";
  const to = el("input");
  to.placeholder = "Destination code, like HB";
  const save = el("button", "", "Save");
  save.type = "submit";
  form.append(from, to, save);
  const error = el("p", "notice", "Use two different 2-character station codes, like HD and HB.");
  error.hidden = true;
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!saveRoute(from.value, to.value)) {
      error.hidden = false;
      return;
    }
    start();
  };
  app.append(form, error);
}

function start() {
  trip = usualRoute();
  if (!trip) return drawSetup();
  draw();
  refresh();
}

start();
setInterval(() => trip && refresh(), REFRESH_MS);
setInterval(() => latest && trip && draw(), 5 * 1000); // keep "Updated X sec ago" current
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && trip) refresh(); // fresh data on return
});

// The "My trains" and "My ride" screens. Asks our server and draws the answer.
// Display rules live in format.mjs and ride.mjs, which have tests; this file only draws.

import { departureStatus, arrivalStatus, ageText, trackText, postedText, nightText } from "./format.mjs";
import { keepPin, arrivalText } from "./ride.mjs";

const REFRESH_MS = 30 * 1000;
const ROUTE_KEY = "pascack.route"; // the usual route, saved on this phone
const RIDE_KEY = "pascack.ride"; // the pinned train, saved on this phone
const STATION_CODE = /^[A-Z0-9]{2}$/; // same rule as the server

const app = document.getElementById("app");
let trip = null; // the trip on screen: the usual route, or flipped
let latest = null; // the last good answer from the server
let problem = null; // a message to show if the last request failed
let pin = null; // the pinned train, while on My ride
let ride = null; // the last good My ride answer
let rideProblem = null;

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

function refresh() {
  if (pin && !keepPin(pin, Date.now())) return endRide(); // aged out with the screen open
  if (pin) return refreshRide();
  if (trip) return refreshTrains();
}

async function refreshTrains() {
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

  const board = el("button", "pin", "I'm on this one");
  board.onclick = () => startRide(train.trainId);

  li.append(top, sub, board);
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
  for (const alert of current.alerts ?? []) app.append(drawAlert(alert));
  if (problem) app.append(el("div", "notice", problem));

  const night = nightText({ trainCount: current.trains.length, noLaterTrains: current.noLaterTrains });
  if (current.trains.length === 0) {
    app.append(el("p", "empty", night ?? "No upcoming trains between these stations. Check that both are on the same line."));
  } else {
    const list = el("ol");
    for (const train of current.trains) list.append(drawTrain(train, current.toName));
    app.append(list);
    if (night) app.append(el("p", "night", night));
  }
  app.append(changeTripLink());
}

// An NJ Transit alert, word for word, labeled as theirs.
function drawAlert(alert) {
  const box = el("div", "alert");
  box.append(el("div", "alert-text", alert.text));
  const posted = postedText(alert.posted);
  box.append(el("div", "alert-meta", posted ? `NJ Transit alert · ${posted}` : "NJ Transit alert"));
  return box;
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

// Pick the usual trip from two dropdowns of NJ Transit station names.
async function drawSetup() {
  app.replaceChildren(el("h1", "", "Set your usual trip"), el("p", "", "Loading stations…"));
  let stations;
  try {
    const res = await fetch("/api/stations");
    ({ stations } = await res.json());
    if (!res.ok || !stations?.length) throw new Error();
  } catch {
    const retry = el("button", "change", "Try again");
    retry.onclick = drawSetup;
    app.replaceChildren(el("h1", "", "Set your usual trip"), el("p", "notice", "Couldn't load the station list."), retry);
    return;
  }

  const current = usualRoute(); // pre-select the trip being changed, if any
  const form = el("form");
  const from = stationPicker("From", stations, current?.from);
  const to = stationPicker("To", stations, current?.to);
  const save = el("button", "", "Save");
  save.type = "submit";
  const error = el("p", "notice", "Pick two different stations.");
  error.hidden = true;
  form.append(from.label, to.label, save);
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!saveRoute(from.select.value, to.select.value)) {
      error.hidden = false;
      return;
    }
    start();
  };
  app.replaceChildren(el("h1", "", "Set your usual trip"), form, error);
}

function stationPicker(labelText, stations, selected) {
  const label = el("label", "picker", labelText);
  const select = el("select");
  select.append(Object.assign(el("option", "", "Choose a station"), { value: "", disabled: true }));
  for (const { code, name } of stations) {
    select.append(Object.assign(el("option", "", name), { value: code }));
  }
  select.value = stations.some((s) => s.code === selected) ? selected : "";
  label.append(select);
  return { label, select };
}

// ---- My ride ----

function savedPin() {
  try {
    const saved = JSON.parse(localStorage.getItem(RIDE_KEY));
    if (keepPin(saved, Date.now())) return saved;
  } catch {}
  localStorage.removeItem(RIDE_KEY); // damaged, or old enough to forget
  return null;
}

// Pin a train for the trip on screen (usual or flipped).
function startRide(trainId) {
  pin = { legs: [{ trainId, from: trip.from, to: trip.to }], pinnedAt: Date.now() };
  localStorage.setItem(RIDE_KEY, JSON.stringify(pin));
  ride = null;
  rideProblem = null;
  drawRide();
  refreshRide();
}

function endRide() {
  localStorage.removeItem(RIDE_KEY);
  pin = null;
  ride = null;
  start();
}

async function refreshRide() {
  const asked = pin;
  const { trainId, from, to } = asked.legs[0]; // one leg for now
  try {
    const res = await fetch(`/api/my-ride?train=${encodeURIComponent(trainId)}&from=${from}&to=${to}`);
    const body = await res.json();
    if (asked !== pin) return; // Done was tapped while waiting
    if (!res.ok) throw new Error(body.error ?? "Something went wrong");
    ride = body;
    rideProblem = null;
    // Remember when we first saw the arrival, so the pin clears an hour later.
    if (body.ride?.arrival.arrived && !pin.arrivedAt) {
      pin.arrivedAt = Date.now();
      localStorage.setItem(RIDE_KEY, JSON.stringify(pin));
    }
  } catch (err) {
    if (asked !== pin) return;
    rideProblem = err instanceof TypeError ? "Can't reach the server." : err.message;
  }
  drawRide();
}

function drawRide() {
  app.replaceChildren();
  const header = el("header");
  header.append(el("h1", "", `Train ${pin.legs[0].trainId}`));
  const done = el("button", "done", "Done");
  done.onclick = endRide;
  header.append(done);
  app.append(header);

  if (!ride) {
    app.append(el("p", "", rideProblem ?? "Loading…"));
    return;
  }

  const age = ageText(ride.fetchedAt);
  const ageLine = el("p", "", age.text);
  ageLine.id = "age";
  app.append(ageLine);
  if (age.stale) app.append(el("div", "notice", "This data may not be real time."));
  if (ride.notice) app.append(el("div", "notice", ride.notice));
  if (rideProblem) app.append(el("div", "notice", rideProblem));

  if (ride.gone) {
    app.append(el("p", "empty", "NJ Transit no longer has this train. Tap Done to go back."));
    return;
  }

  const top = arrivalText(ride.ride.arrival);
  const arrival = el("div", "arrival");
  arrival.append(el("div", "lead", top.lead));
  const line = el("div", "row");
  line.append(timeWithStrike(top, "time"));
  if (top.label) line.append(el("span", `status ${top.label.endsWith("late") ? "late" : ""}`, top.label));
  arrival.append(line);
  app.append(arrival);

  const list = el("ol", "stops");
  for (const stop of ride.ride.stops) list.append(drawStop(stop, ride.ride.next));
  app.append(list);
}

// One stop: passed ones greyed with NJ Transit's recorded time, the next one
// highlighted, stops outside my trip dimmed, my two stops labeled.
function drawStop(stop, next) {
  const classes = [stop.passed && "passed", stop.code === next && "next", !stop.inTrip && "outside"];
  const li = el("li", classes.filter(Boolean).join(" "));
  const name = el("span", "stop-name", stop.name);
  if (stop.role) name.append(el("span", "role", stop.role === "board" ? "Board" : "Get off"));
  const status = arrivalStatus({ estimated: stop.time, scheduledDeparture: stop.scheduledDeparture });
  // A recorded time has nothing to strike through; an inferred one is labeled ours.
  const shown = stop.passed ? { ...status, was: null } : status;
  const time = timeWithStrike(shown, "stop-time");
  if (stop.inferred) time.prepend(el("span", "est", "est. "));
  li.append(name, time);
  return li;
}

function start() {
  pin = savedPin();
  if (pin) {
    drawRide();
    return refreshRide();
  }
  trip = usualRoute();
  if (!trip) return drawSetup();
  draw();
  refresh();
}

start();
setInterval(refresh, REFRESH_MS);
setInterval(() => (pin ? ride && drawRide() : latest && trip && draw()), 5 * 1000); // keep "Updated X sec ago" current
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  if (pin && !keepPin(pin, Date.now())) return endRide(); // the pin aged out while away
  refresh(); // fresh data on return
});

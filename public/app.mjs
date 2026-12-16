// The app's three tabs: Home (favorites at a glance), NJ Transit ("My trains",
// "My ride"), and PATH. Asks our server and draws the answer.
// Display rules live in format.mjs, ride.mjs, favorites.mjs, and home.mjs,
// which have tests; this file only draws.

import { departureStatus, arrivalStatus, ageText, trackText, postedText, nightText, countdownText, PATH_STALE_MS } from "./format.mjs";
import { keepPin, arrivalText } from "./ride.mjs";
import { readFavorites, toggleFavorite, isFavorite, favoritesOfType, favoritesWithLink } from "./favorites.mjs";
import { homeTrains, homePath, alertLine, openingScreen } from "./home.mjs";

const REFRESH_MS = 30 * 1000;
const FAV_KEY = "pascack.favorites"; // favorites, saved on this phone
const ROUTE_KEY = "pascack.route"; // the usual trip from before favorites (read once, see favorites.mjs)
const TRIP_KEY = "pascack.trip"; // the NJ Transit trip last looked at
const RIDE_KEY = "pascack.ride"; // the pinned train
const PATH_KEY = "pascack.path"; // the PATH station last looked at
const STATION_CODE = /^[A-Z0-9]{2}$/; // same rule as the server
const FULL_MESSAGE = "You have 6 favorites. Remove one to add another.";

const app = document.getElementById("app");
let tab = "home";
const link = readLink(); // a setup link like /?from=HD&to=HB, read before favorites
let favorites = loadFavorites();
let message = null; // a short message after a star tap, like the favorites limit
let njtNames = new Map(); // NJ Transit station names, for chips and card titles
let pathStations = null; // PATH's station list, loaded once

// NJ Transit tab
let trip = null; // the trip on screen
let latest = null; // the last good My trains answer
let problem = null; // a message if the last request failed
let pin = null; // the pinned train
let ride = null; // the last good My ride answer
let rideProblem = null;

// PATH tab
let pathStation = localStorage.getItem(PATH_KEY);
let pathLatest = null;
let pathProblem = null;

// Home tab: the last answer (and any problem) for each favorite, by key.
const homeData = new Map();

// ---- Saved settings ----

function readLink() {
  const params = new URLSearchParams(location.search);
  if (!params.has("from") && !params.has("to")) return null;
  history.replaceState(null, "", "/");
  const from = (params.get("from") ?? "").trim().toUpperCase();
  const to = (params.get("to") ?? "").trim().toUpperCase();
  return validTrip(from, to) ? { from, to } : null;
}

function loadFavorites() {
  localStorage.removeItem("pascack.tab"); // from before Home; nothing reads it now
  const saved = readFavorites(localStorage.getItem(FAV_KEY), localStorage.getItem(ROUTE_KEY));
  const list = link ? favoritesWithLink(saved, link) : saved;
  localStorage.setItem(FAV_KEY, JSON.stringify(list)); // saved once, so the old trip carries over only once
  return list;
}

function star(item) {
  const { favorites: next, result } = toggleFavorite(favorites, item);
  favorites = next;
  localStorage.setItem(FAV_KEY, JSON.stringify(favorites));
  showMessage(result === "full" ? FULL_MESSAGE : null);
}

function showMessage(text) {
  message = text;
  redraw();
  if (text) setTimeout(() => message === text && ((message = null), redraw()), 5000);
}

// The NJ Transit trip to show: a setup link, else the last one looked at,
// else the first NJ Transit favorite.
function startingTrip() {
  if (link) setTrip(link.from, link.to);
  try {
    const saved = JSON.parse(localStorage.getItem(TRIP_KEY));
    if (validTrip(saved?.from, saved?.to)) return { from: saved.from, to: saved.to };
  } catch {}
  const fav = favoritesOfType(favorites, "njt")[0];
  return fav ? { from: fav.from, to: fav.to } : null;
}
function validTrip(from, to) {
  return STATION_CODE.test(from ?? "") && STATION_CODE.test(to ?? "") && from !== to;
}
// Saves only a valid trip; returns whether it did.
function setTrip(from, to) {
  [from, to] = [from.trim().toUpperCase(), to.trim().toUpperCase()];
  if (!validTrip(from, to)) return false;
  localStorage.setItem(TRIP_KEY, JSON.stringify({ from, to }));
  return true;
}

async function loadNames() {
  if (njtNames.size) return;
  try {
    const res = await fetch("/api/stations");
    const { stations } = await res.json();
    if (res.ok) njtNames = new Map(stations.map((s) => [s.code, s.name]));
  } catch {} // names are a nicety; codes show until they load
}

async function loadPathStations() {
  if (pathStations) return;
  try {
    const res = await fetch("/api/path-stations");
    ({ stations: pathStations } = await res.json());
    if (!res.ok || !pathStations?.length) throw new Error();
  } catch {
    pathStations = null;
  }
}
const pathName = (code) => pathStations?.find((s) => s.code === code)?.name ?? code;
const tripName = (f) => `${njtNames.get(f.from) ?? f.from} → ${njtNames.get(f.to) ?? f.to}`;

// ---- Small drawing helpers ----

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

function starButton(item) {
  const on = isFavorite(favorites, item);
  const button = el("button", "star", on ? "★" : "☆");
  button.setAttribute("aria-label", on ? "Remove from favorites" : "Add to favorites");
  button.setAttribute("aria-pressed", String(on));
  button.onclick = () => star(item);
  return button;
}

// A row of chips for one tab's favorites; tapping one switches to it.
function chips(list, label, isCurrent, choose) {
  if (list.length < 2 && list.every(isCurrent)) return []; // nothing to switch to
  const row = el("div", "chips");
  for (const fav of list) {
    const chip = el("button", isCurrent(fav) ? "chip on" : "chip", label(fav));
    chip.onclick = () => choose(fav);
    row.append(chip);
  }
  return [row];
}

function ageNodes(stamp, staleMs) {
  const age = ageText(stamp, Date.now(), staleMs);
  const line = el("p", "", age.text);
  line.id = "age";
  return age.stale ? [line, el("div", "notice", "This data may not be real time.")] : [line];
}

function lineDot(colors = []) {
  const dot = el("span", "dot");
  // Colors are checked as plain hex by the server. Two colors (a combined line) split the dot.
  if (colors.length === 1) dot.style.background = colors[0];
  if (colors.length > 1) dot.style.background = `linear-gradient(90deg, ${colors[0]} 50%, ${colors[1]} 50%)`;
  return dot;
}

// ---- Refresh and redraw, for whichever tab is on screen ----

function refresh() {
  if (pin && !keepPin(pin, Date.now())) return endRide(); // aged out
  if (tab === "home") return refreshHome();
  if (tab === "path") return refreshPath();
  if (pin) return refreshRide();
  if (trip) return refreshTrains();
}

function redraw() {
  if (tab === "home") return drawHome();
  if (tab === "path") return drawPath(true);
  if (pin) return drawRide();
  if (trip) return draw();
}

// ---- Home ----

const favKey = (f) => (f.type === "njt" ? `njt:${f.from}-${f.to}` : `path:${f.station}`);

async function refreshHome() {
  const asked = favorites;
  await Promise.all([
    loadNames(),
    loadPathStations(),
    pin ? refreshRide() : null,
    ...favorites.map(async (fav) => {
      const url = fav.type === "njt" ? `/api/my-trains?from=${fav.from}&to=${fav.to}` : `/api/path?station=${fav.station}`;
      const saved = homeData.get(favKey(fav)) ?? {};
      try {
        const res = await fetch(url);
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? "Something went wrong");
        homeData.set(favKey(fav), { body, problem: null });
      } catch (err) {
        const text = err instanceof TypeError ? "Can't reach the server." : err.message;
        homeData.set(favKey(fav), { body: saved.body, problem: text }); // keep the last data
      }
    }),
  ]);
  if (asked === favorites) drawHome();
}

function drawHome() {
  if (tab !== "home") return;
  delete app.dataset.view;
  const header = el("header");
  header.append(el("h1", "", "Home"));
  const nodes = [header];
  if (message) nodes.push(el("div", "notice", message));
  if (pin) nodes.push(rideCard());
  if (!favorites.length) {
    nodes.push(el("p", "empty", "Star a trip on the NJ Transit tab or a station on the PATH tab to see it here."));
  }
  for (const fav of favorites) nodes.push(fav.type === "njt" ? njtCard(fav) : pathCard(fav));
  app.replaceChildren(...nodes);
}

// A tappable card (a region, not a button, since it holds several lines).
function tappable(className, onOpen) {
  const box = el("div", className);
  box.setAttribute("role", "button");
  box.tabIndex = 0;
  box.onclick = onOpen;
  box.onkeydown = (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onOpen());
  return box;
}

function card(title, stamp, staleMs, onOpen) {
  const box = tappable("card", onOpen);
  const head = el("div", "card-head");
  head.append(el("span", "card-title", title));
  if (stamp) {
    const age = ageText(stamp, Date.now(), staleMs);
    head.append(el("span", age.stale ? "card-age stale" : "card-age", age.stale ? `${age.text} · may not be real time` : age.text));
  }
  box.append(head);
  return box;
}

function rideCard() {
  const box = card(`On train ${pin.legs[0].trainId}`, ride?.fetchedAt, undefined, () => showTab("njt"));
  box.classList.add("ride-card");
  if (ride?.notice) box.append(el("div", "card-line muted", ride.notice));
  if (rideProblem) box.append(el("div", "card-line muted", rideProblem));
  if (!ride && !rideProblem) box.append(el("div", "card-line muted", "Loading…"));
  if (ride?.ride) {
    const top = arrivalText(ride.ride.arrival);
    const line = el("div", "card-line");
    line.append(`${top.lead} `, timeWithStrike(top, "card-time"));
    if (top.label) line.append(el("span", `status ${top.label.endsWith("late") ? "late" : ""}`, top.label));
    box.append(line);
  } else if (ride?.gone) {
    box.append(el("div", "card-line", "NJ Transit no longer has this train."));
  }
  return box;
}

function njtCard(fav) {
  const { body, problem: trouble } = homeData.get(favKey(fav)) ?? {};
  const title = body ? `${body.fromName} → ${body.toName}` : tripName(fav);
  const box = card(title, body?.fetchedAt, undefined, () => {
    trip = { from: fav.from, to: fav.to };
    setTrip(fav.from, fav.to);
    latest = null;
    showTab("njt");
  });
  if (!body) {
    box.append(el("div", "card-line muted", trouble ?? "Loading…"));
    return box;
  }
  if (body.notice) box.append(el("div", "card-line muted", body.notice));
  if (trouble) box.append(el("div", "card-line muted", trouble));
  const shown = homeTrains(body.trains);
  for (const train of shown) {
    const dep = departureStatus(train.departs);
    const arr = arrivalStatus(train.arrives);
    const line = el("div", "card-line");
    line.append(timeWithStrike(dep, "card-time"));
    const kind = dep.label.endsWith("late") ? "late" : dep.label.endsWith("early") ? "early" : "";
    line.append(el("span", `status ${kind}`, dep.label));
    const arrives = el("span", "card-arrive", `${body.toName} `);
    arrives.append(timeWithStrike(arr, ""));
    line.append(arrives);
    box.append(line);
  }
  // "No later trains" only holds if the card shows every train on the list.
  const night = nightText({ trainCount: shown.length, noLaterTrains: body.noLaterTrains && shown.length === body.trains.length });
  if (!shown.length) box.append(el("div", "card-line muted", night ?? "No upcoming trains."));
  else if (night) box.append(el("div", "card-line muted", night));
  const alerts = alertLine(body.alerts);
  if (alerts) box.append(el("div", "card-line alert-line", alerts));
  return box;
}

function pathCard(fav) {
  const { body, problem: trouble } = homeData.get(favKey(fav)) ?? {};
  const box = card(`PATH · ${pathName(fav.station)}`, body && (body.updated ?? body.fetchedAt), PATH_STALE_MS, () => {
    pathStation = fav.station;
    localStorage.setItem(PATH_KEY, pathStation);
    pathLatest = null;
    showTab("path");
  });
  if (!body) {
    box.append(el("div", "card-line muted", trouble ?? "Loading…"));
    return box;
  }
  if (body.notice) box.append(el("div", "card-line muted", body.notice));
  if (trouble) box.append(el("div", "card-line muted", trouble));
  const rows = homePath(body.directions);
  if (!rows.length) box.append(el("div", "card-line muted", "No PATH trains listed right now."));
  for (const row of rows) {
    const line = el("div", "card-line");
    const dest = el("span", "dest");
    dest.append(lineDot(row.colors), row.name);
    line.append(dest, el("span", "card-times", row.times.map((t) => t.away).join(" · ")));
    box.append(line);
  }
  return box;
}

// ---- NJ Transit: My trains ----

async function refreshTrains() {
  const asked = trip;
  try {
    const res = await fetch(`/api/my-trains?from=${asked.from}&to=${asked.to}`);
    const body = await res.json();
    if (asked !== trip) return; // flipped or switched while waiting
    if (!res.ok) throw new Error(body.error ?? "Something went wrong");
    latest = body;
    problem = null;
  } catch (err) {
    if (asked !== trip) return;
    problem = err instanceof TypeError ? "Can't reach the server." : err.message;
  }
  draw();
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
  if (tab !== "njt" || pin) return; // an answer that arrived after switching away
  delete app.dataset.view;
  app.replaceChildren();
  // Names only match the trip once an answer for it has arrived.
  const current = latest && latest.from === trip.from && latest.to === trip.to ? latest : null;

  const header = el("header");
  const title = current ? `${current.fromName} → ${current.toName}` : tripName(trip);
  header.append(el("h1", "", title));
  const buttons = el("div", "header-buttons");
  buttons.append(starButton({ type: "njt", from: trip.from, to: trip.to }));
  const flip = el("button", "", "⇄");
  flip.id = "flip";
  flip.setAttribute("aria-label", "Flip direction");
  flip.onclick = () => switchTrip({ from: trip.to, to: trip.from });
  buttons.append(flip);
  header.append(buttons);
  app.append(header);
  app.append(...chips(favoritesOfType(favorites, "njt"), tripName, (f) => f.from === trip.from && f.to === trip.to, switchTrip));
  if (message) app.append(el("div", "notice", message));

  if (!current) {
    app.append(el("p", "", problem ?? "Loading…"));
    app.append(changeTripLink());
    return;
  }

  app.append(...ageNodes(current.fetchedAt));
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

function switchTrip({ from, to }) {
  trip = { from, to };
  setTrip(from, to);
  problem = null;
  draw();
  refresh();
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
  const link = el("button", "change", "Change trip");
  link.onclick = () => drawSetup();
  return link;
}

// Pick a trip from two dropdowns of NJ Transit station names. This only
// changes what the tab shows; the star saves it as a favorite.
async function drawSetup() {
  delete app.dataset.view;
  app.replaceChildren(el("h1", "", "Pick a trip"), el("p", "", "Loading stations…"));
  let stations;
  try {
    const res = await fetch("/api/stations");
    ({ stations } = await res.json());
    if (!res.ok || !stations?.length) throw new Error();
  } catch {
    if (tab !== "njt") return; // switched tabs while loading
    const retry = el("button", "change", "Try again");
    retry.onclick = drawSetup;
    app.replaceChildren(el("h1", "", "Pick a trip"), el("p", "notice", "Couldn't load the station list."), retry);
    return;
  }
  if (tab !== "njt") return;
  njtNames = new Map(stations.map((s) => [s.code, s.name]));

  const form = el("form");
  const from = stationPicker("From", stations, trip?.from);
  const to = stationPicker("To", stations, trip?.to);
  const save = el("button", "", "Show trains");
  save.type = "submit";
  const error = el("p", "notice", "Pick two different stations.");
  error.hidden = true;
  form.append(from.label, to.label, save);
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!setTrip(from.select.value, to.select.value)) {
      error.hidden = false;
      return;
    }
    trip = { from: from.select.value, to: to.select.value };
    latest = null;
    draw();
    refresh();
  };
  const nodes = [el("h1", "", "Pick a trip"), form, error];
  if (trip) {
    const back = el("button", "change", "Cancel");
    back.onclick = () => draw();
    nodes.push(back);
  }
  app.replaceChildren(...nodes);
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

// ---- NJ Transit: My ride ----

function savedPin() {
  try {
    const saved = JSON.parse(localStorage.getItem(RIDE_KEY));
    if (keepPin(saved, Date.now())) return saved;
  } catch {}
  localStorage.removeItem(RIDE_KEY); // damaged, or old enough to forget
  return null;
}

// Pin a train for the trip on screen.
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
  if (tab === "njt") startNjt();
  else redraw();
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
  if (tab !== "njt" || !pin) return;
  delete app.dataset.view;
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

  app.append(...ageNodes(ride.fetchedAt));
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

// The NJ Transit tab: the pinned ride if there is one, otherwise My trains.
function startNjt() {
  if (pin) {
    drawRide();
    return refreshRide();
  }
  trip ??= startingTrip();
  if (!trip) return drawSetup();
  loadNames().then(() => tab === "njt" && !latest && draw()); // names for the title and chips
  draw();
  refresh();
}

// ---- PATH ----

async function startPath() {
  pathStation ??= favoritesOfType(favorites, "path")[0]?.station ?? null; // like NJ Transit: else the first favorite
  drawPath(true);
  if (!pathStations) {
    await loadPathStations();
    if (!pathStations) pathProblem = "Couldn't load PATH's stations.";
    drawPath(true);
  }
  if (pathStation) refreshPath();
}

async function refreshPath() {
  const asked = pathStation;
  if (!asked) return;
  try {
    const res = await fetch(`/api/path?station=${encodeURIComponent(asked)}`);
    const body = await res.json();
    if (asked !== pathStation) return; // picked another station while waiting
    if (res.status === 400) {
      // A saved station the server doesn't know: forget it.
      localStorage.removeItem(PATH_KEY);
      pathStation = null;
    } else if (!res.ok) {
      throw new Error(body.error ?? "Something went wrong");
    } else {
      pathLatest = body;
      pathProblem = null;
    }
  } catch (err) {
    if (asked !== pathStation) return;
    pathProblem = err instanceof TypeError ? "Can't reach the server." : err.message;
  }
  drawPath();
}

function choosePath(code) {
  pathStation = code;
  localStorage.setItem(PATH_KEY, pathStation);
  pathLatest = null;
  pathProblem = null;
  drawPath(true);
  refreshPath();
}

// The header, chips, and station picker are rebuilt only when they change, so
// redrawing the board every few seconds doesn't close the picker mid-choice.
function drawPath(rebuild = false) {
  if (tab !== "path") return;
  if (rebuild || app.dataset.view !== "path") {
    app.dataset.view = "path";
    const header = el("header");
    header.append(el("h1", "", "PATH"));
    if (pathStation) header.append(starButton({ type: "path", station: pathStation }));
    const select = el("select");
    select.id = "path-station";
    select.setAttribute("aria-label", "PATH station");
    select.append(Object.assign(el("option", "", "Choose a station"), { value: "", disabled: true }));
    for (const { code, name } of pathStations ?? []) select.append(Object.assign(el("option", "", name), { value: code }));
    select.value = pathStation ?? "";
    select.onchange = () => choosePath(select.value);
    const board = el("div");
    board.id = "path-board";
    const favs = chips(favoritesOfType(favorites, "path"), (f) => pathName(f.station), (f) => f.station === pathStation, (f) => choosePath(f.station));
    app.replaceChildren(header, ...favs, ...(message ? [el("div", "notice", message)] : []), select, board);
  }
  document.getElementById("path-board").replaceChildren(...pathBoardNodes());
}

function pathBoardNodes() {
  if (!pathStation) return [el("p", "empty", pathProblem ?? "Pick a station to see its departures.")];
  const current = pathLatest?.station === pathStation ? pathLatest : null;
  if (!current) return [el("p", "", pathProblem ?? "Loading…")];

  const nodes = [...ageNodes(current.updated ?? current.fetchedAt, PATH_STALE_MS)];
  if (current.notice) nodes.push(el("div", "notice", current.notice));
  if (pathProblem) nodes.push(el("div", "notice", pathProblem));

  const now = Date.now();
  for (const direction of current.directions) {
    const rows = direction.destinations
      .map((d) => ({ ...d, times: d.arrivals.map((a) => countdownText(a, now)).filter(Boolean).slice(0, 2) }))
      .filter((d) => d.times.length);
    if (!rows.length) continue;
    nodes.push(el("h2", "direction", direction.label));
    const list = el("ol", "path");
    for (const row of rows) list.append(drawDestination(row));
    nodes.push(list);
  }
  if (nodes.every((n) => n.tagName !== "OL")) {
    nodes.push(el("p", "empty", "No PATH trains listed for this station right now."));
  }
  return nodes;
}

function drawDestination({ name, colors, times }) {
  const li = el("li");
  const label = el("span", "dest");
  label.append(lineDot(colors), name);
  const when = el("span", "times");
  for (const t of times) {
    const one = el("span", "when");
    one.append(el("b", "", t.away), el("span", "clock", t.clock));
    when.append(one);
  }
  li.append(label, when);
  return li;
}

// ---- Tabs ----

function showTab(name) {
  tab = name;
  message = null;
  for (const button of document.querySelectorAll("#tabs button")) {
    button.setAttribute("aria-current", button.dataset.tab === name ? "page" : "false");
  }
  if (name === "home") {
    drawHome();
    refreshHome();
  } else if (name === "path") {
    startPath();
  } else {
    startNjt();
  }
}

for (const button of document.querySelectorAll("#tabs button")) {
  button.onclick = () => button.dataset.tab !== tab && showTab(button.dataset.tab);
}
pin = savedPin();
trip = startingTrip(); // also applies a /?from=&to= link
showTab(openingScreen({ pinned: Boolean(pin) }) === "ride" || link ? "njt" : "home");
setInterval(refresh, REFRESH_MS);
// Redraw every 5 seconds: keeps "Updated X sec ago" and PATH countdowns current.
setInterval(() => {
  if (tab === "home") return homeData.size && drawHome();
  if (tab === "path") return pathLatest && drawPath();
  if (pin) return ride && drawRide();
  if (latest && trip) draw();
}, 5 * 1000);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") refresh(); // fresh data on return
});

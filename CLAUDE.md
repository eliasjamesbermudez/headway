# Headway

Public repo: https://github.com/eliasjamesbermudez/headway (local folder is still `pascack`).

A personal train app for EJ's trip on NJ Transit's Pascack Valley Line: Hillsdale to Hoboken and back.

Goals:
1. Something EJ actually uses every day.
2. EJ understands how it works well enough to explain any part of it.
3. A portfolio piece for EJ's resume and LinkedIn: a real problem, a working app, and a clear story of how he built it with AI. It may later open to other riders with their own commutes.

Not a business. But build as if others will read the repo and use the app: clean public history, a good README, decisions written down.

## Portfolio guardrails

- Routes are settings, never hardcoded, so other commutes can be added later.
- Log each real decision in `docs/decisions.md`: what we chose, the alternatives, and why. These double as interview talking points.
- Commit in small, readable steps with clear messages.
- Public-facing name and copy must not use NJ Transit logos or imply the app is official.

## Problems to solve

1. Once a train departs, the NJ Transit app makes it hard to get back to its stop list and arrival estimates.
2. Setting and finding your usual route is buried in the trip planner.
3. Door-to-door planning adds noise. Getting to the station is the rider's business.

## v1

1. **My trains:** opens on the usual route. Next few departures with track and delay. One tap flips direction.
2. **My ride:** tap "I'm on this one" to pin a train. Shows its stops, which have passed, and the estimated arrival at yours. Survives closing and reopening the app.

Not in v1: buses, other lines, accounts, maps, notifications, ticketing.

## Later

- Secaucus transfers to and from NY Penn, including "will I make my connection?" Keep route and ride logic able to hold more than one train leg, but don't build it yet.
- "Leave by" time, from a one-time "minutes to my station" setting.
- First train tomorrow: shelved (decision 16). `getStationSchedule` covers midnight today to about 3 AM tomorrow and has no stop lists, so tomorrow's morning trains aren't available before midnight and arrival times never are. Shipped a "no more trains tonight" note instead.
- Workflow: a hook that enforces checks (tests pass, reviewer ran) before commits, once we know which checks should be rules and which can stay habits.
- Workflow: once there's a second project, move a generic reviewer to `~/.claude/agents/` and keep project rules in each CLAUDE.md.

## Proposed approach (not final)

- Mobile web app added to the home screen, plus a small server that calls NJ Transit and holds the credentials.
- Stack and hosting undecided. Choose after the first live API test.

## NJ Transit API

- Docs: https://developer.njtransit.com/registration/files/NJTRANSIT_RailData_API_V2_1.pdf
- Terms: https://developer.njtransit.com/terms/
- All calls are POST with form data. Use the test environment first.
- Stations: Hillsdale `HD`, Hoboken `HB`, Secaucus Lower Level `TS` (Pascack Valley stops here; NY Penn trains use Upper Level `SE`). Line: `PV`.

| Endpoint | Use | Daily limit |
|---|---|---|
| `getToken` | Log in. Save and reuse the token. | 10 |
| `getTrainSchedule19Rec` | Next 19 trains at a station, optional line filter | 40,000 for live data |
| `getTrainStopList` | One train's stops by train number, with estimated arrival and departed flag | not stated separately |
| `getStationList` | Every rail station's code and name. Saved to `data/stations.json` by hand. | not stated |
| `getStationSchedule` | 27-hour schedule. Fetch once nightly. | 5 |

The board lists trains by station, not by trip. Confirm a train stops at the destination before showing it.

### Rules

- The app must get data from our server, never directly from NJ Transit.
- Show data age. Over 1 minute old needs a "may not be real time" notice.
- Show NJ Transit's data as-is. Label any predictions as ours.
- No NJ Transit logos, and don't imply the app is official or the data is guaranteed accurate.

## Open questions

1. How long does a train stay available by number after it departs, and how fresh are its estimates? (v1 depends on this)
   - 2026-12-15 log: hours. 1607 stayed in `getTrainStopList` about 8 hours after departure; trains that left late morning were still there at 6 PM. Enough for "My ride."
2. When do Hoboken track numbers appear?
   - 2026-12-15 log: about an hour before departure for evening trains (59 to 67 min). Midday trains already had tracks when the log started, 2 to 4+ hours out.
3. How accurate are the delays?
   - 2026-12-15 log, Hillsdale: on the two late trains (1630, 1632), NJ Transit's board time was 4 to 5 min off; ours was within a minute. Their board's countdown text ("in 5 Min") did reflect the delay; the clock time didn't. At Hoboken, the recorded departure always equals the schedule, so the log can't judge Hoboken departures.
4. How quickly do cancellations show up?
   - No cancellations yet. One anomaly: 1607 left Hoboken's board at 9:18 AM, 39 min before its 9:57 departure, with its stop list already marked departed. Unexplained; possibly a cancellation NJ Transit doesn't label.

## Working style

- The learning goal is running an AI software engineering workflow end to end, not writing code by hand. EJ defines behavior (as plain-language tests) and reviews; Claude implements. Name the workflow practice each step shows (spec, tests, review, CI) and how it maps to a real engineering team.
- Small steps, one at a time. Reveal plans and explanations a step at a time, not all at once.
- Explain new concepts briefly in plain language as they come up.
- Never ask for credentials in chat, and never print or read out `.env`.
- No em dashes in copy or docs.
- Don't ask whether to stop or keep going. Keep moving to the next step; EJ will say when he's done.

## Status

- 2026-12-08: Registered for NJ Transit API access.
- 2026-12-14: Test credentials in `.env`. `src/njt.mjs` logs in, saves the token to `.token.json` (gitignored), and retries once if it's rejected. `scripts/check-login.mjs` passes against the test API. Node 24, no dependencies. Run scripts with `node --env-file=.env <file>`.
- 2026-12-14: `scripts/fetch-board.mjs` prints a station's board and saves raw JSON to `samples/`. Hillsdale's live board matched the NJ Transit app exactly, so the test environment serves live data. Findings: Hillsdale's track is always "Single"; destination text is unreliable for filtering ("Hoboken -SEC"); status is free text, so use scheduled time plus `SEC_LATE`.
- 2026-12-14: Route filter done in `src/route.mjs` (`servesRoute`, `trainsForRoute`), 10 tests passing against real Hillsdale trains. First review by a separate agent: no bugs; fixed a repeated-station edge case and logged decision 5. Workflow shift: Claude implements, EJ specs and reviews.
- 2026-12-14: Saved the reviewer as `.claude/agents/reviewer.md` (decision 6). Run it before each commit.
- 2026-12-14: "My trains" logic done in `src/my-trains.mjs` (21 tests). First run of the saved reviewer caught a real bug (wrong arrival stop on a looping route) and one false finding; fixed the bug, logged decision 7.
- 2026-12-14: Server done (`src/server.mjs`, run with `scripts/serve.mjs`), 33 tests, verified against the live API. Hoboken tracks showed 45+ minutes ahead (partial answer to open question 2). Delays can be negative (early). Logged decision 8.
- 2026-12-14: "My trains" screen done (`public/`), served at http://localhost:3000. 50 tests. Reviewer caught a misread of NJ Transit's stop times that showed on-time trains as early at long stops; fixed and logged as decision 9.
- 2026-12-14: Runs on EJ's Mac, reached from his phone over Tailscale (`scripts/serve.mjs --tailscale`, decision 10). Hosting elsewhere deferred.
- 2026-12-14: Trip setup uses station-name dropdowns from a saved NJ Transit station list (`data/stations.json`, decision 11). First phone use worked live.
- 2026-12-14: NJ Transit alerts shown for the trip's lines (`src/alerts.mjs`, decision 12). Live check: NJ Transit's own stop list had 1634 at Hillsdale 9:43 while their board said 9:38 and "On time"; ours showed 9:44, 6 min late (open question 3: their delay figure was right).
- 2026-12-14: Public on GitHub as Headway, history rewritten to EJ's noreply email first. GitHub Actions runs the tests on every push. README (plain, standard) and MIT license added.
- 2026-12-14: Accuracy log built (`--log-accuracy HD-HB`, decision 14). First findings: `getTrainStopList` still had 1634 16 min after it reached Hoboken (question 1, partial); Hoboken track 14 posted 21 min before departure (question 2, one sample); a departed stop's TIME is NJ Transit's recorded time.
- 2026-12-15: Accuracy log ran all day; findings under Open questions. EJ restarted the server once around 7 PM.
- 2026-12-15: "My ride" done (`src/my-ride.mjs`, `public/ride.mjs`, `/api/my-ride`), 126 tests. Full stop list with the rider's stops marked; pin clears 1 hour after arrival or 12 hours after pinning. Live check found NJ Transit never marks Hoboken departed, so the last stop's arrival is inferred and labeled "Our estimate" (decision 15). v1 complete.
- 2026-12-15: "No more trains tonight" note at night when NJ Transit lists no later trains for the trip (decision 16), 141 tests. First train tomorrow shelved: the schedule can't supply it cleanly. Review caught Hoboken's board capping at 19 trains, which would have ended service early.
- 2026-12-15: PATH tab done (`src/path.mjs`, `/api/path`, decision 17), 170 tests. Bottom tab bar (NJ Transit, PATH); a PATH station's departures grouped by direction and destination from the Port Authority's public `ridepath.json`. PATH alerts logged to `samples/path-alerts.jsonl` until we see one. PATH warns on data age past 3 minutes (its timestamps are normally up to 2 minutes old).
- 2026-12-15: Favorites and Home tab done (`public/favorites.mjs`, `public/home.mjs`, decision 18), 191 tests. Tabs are Home, NJ Transit, PATH; the app opens on Home (or My ride if a train is pinned). Up to 6 favorites; the old usual trip carried over as the first.
- Next: journeys, a third favorite type joining an NJ Transit trip and a PATH trip at Hoboken, shown as one card ("9:38 PM, Hoboken 10:32, PATH 10:37, 33rd St"). EJ agreed it's worth building on 2026-12-15. Blocker to solve first: PATH's live feed only looks 20 to 30 minutes ahead, so planning needs PATH's published schedule; the only copy found (Trillium-hosted GTFS) expired 2026-06-01, so find a current source. Also decide a transfer-time setting (our assumption, labeled) and the evening direction (PATH first, needs PATH travel times). Smaller: the accuracy report keys rows by train number only, so multi-day logs mix days; restarts wipe the log's follow-ups. Check `samples/path-alerts.jsonl` after the next PATH disruption.

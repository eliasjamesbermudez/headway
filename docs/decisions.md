# Decisions

Short records of real choices: what we picked, what else we considered, and why. Newest last.

## 1. Station to station, not door to door (2026-12-08)

**Chose:** The app starts and ends at stations. How you get to the station is up to you.
**Alternatives:** Address-based trip planning like the NJ Transit app and Google Maps.
**Why:** Walking directions add steps without helping a commuter who knows their own station. Leaving them out keeps v1 to two screens. A "leave by" time from a one-time "minutes to my station" setting may come later.

## 2. Mobile web app plus a small server (2026-12-08)

**Chose:** A web app you add to your home screen, backed by our own server.
**Alternatives:** A native iOS app; a web page that calls NJ Transit directly.
**Why:** NJ Transit's terms require that apps get data from the developer's server, never NJ Transit's, and the server keeps credentials off the phone. Web skips the App Store. The tradeoff is no Live Activities or true home screen widgets.

## 3. Save and reuse the API token (2026-12-14)

**Chose:** Log in once, save the token to a local file, reuse it for up to 20 hours, and log in again only if NJ Transit rejects it.
**Alternatives:** Log in on every request; check the token with `isValidToken` first.
**Why:** NJ Transit allows only 10 logins a day, and `isValidToken` counts against the same limit. Trying the saved token and retrying once on rejection costs nothing extra.

## 4. Node.js with no dependencies, for now (2026-12-14)

**Chose:** Plain Node 24 using its built-in `fetch`, `FormData`, and `.env` support.
**Alternatives:** Python; Node with libraries such as axios and dotenv.
**Why:** Server and web app can share one language. Node 24 handles everything so far without extra packages, so there's less to install, update, and explain. We'll add libraries when they clearly earn their place.

## 5. The route filter only checks stop order (2026-12-14)

**Chose:** `servesRoute` keeps a train if it stops at your station and later at your destination. Nothing else.
**Alternatives:** Also drop trains that have already left your station, and stops marked drop-off only.
**Why:** Keeping it to one rule makes it easy to test and reuse for any route. Hiding departed trains belongs to the "My trains" board step, which knows the current time. The API's pickup and drop-off fields were empty in every stop sampled so far; recheck once there's more data.

## 6. A saved reviewer agent checks every change (2026-12-14)

**Chose:** A project agent in `.claude/agents/reviewer.md` reviews each change before it's committed. It reads the diff, runs the tests, checks the code against real API data, and reports. It never edits.
**Alternatives:** Ad hoc review prompts each time; Claude reviewing its own code in the same conversation; no review.
**Why:** A reviewer that didn't write the code doesn't share the author's blind spots. Its first run found a real edge case the tests missed. Saving it as a file means every review checks the same rules, and the checklist lives in the repo where anyone can read and change it.

## 7. "My trains" uses the starting station's board, sorted by schedule (2026-12-14)

**Chose:** The list is built from the board of the station you're leaving from, and refuses any other board. Trains are sorted by scheduled departure. A missing delay is shown as unknown, never as on time.
**Alternatives:** Use one board for both directions; sort by estimated departure; treat a missing delay as zero.
**Why:** A board's times, track, and delay are for its own station, so Hillsdale's board can't answer a trip from Hoboken, and quietly trying would show wrong times. Pascack Valley trains can't pass each other, so scheduled order is also actual order, and it doesn't reshuffle as estimates change. That holds for this line only: lines with expresses and locals can have one pass the other, so revisit the sort before adding them. Filling in zero would present our guess as NJ Transit's data.

## 8. The server reuses boards and falls back to the last good one (2026-12-14)

**Chose:** Reuse a station's board for 30 seconds. If NJ Transit fails or sends a board for the wrong station, send the last good board with its real fetch time and a "couldn't refresh" notice, and wait 30 seconds before trying again. The server reports when the data was fetched; the app decides when to show the "may not be real time" notice. No maximum age on the fallback board for now.
**Alternatives:** Call NJ Transit on every request; show an error whenever a refresh fails; have the server judge staleness.
**Why:** Reuse and the wait after a failure cap calls at about 2 a minute per station, which protects the daily limits, including the 10 logins. An older board with an honest age is more useful than an empty screen, and the age notice tells the rider not to trust it blindly. Keeping the staleness rule in the app means one place decides what the rider sees.
**Known gap:** If NJ Transit keeps rejecting fresh tokens, each retry still costs a login. The 30-second wait slows this down but doesn't stop it. Add a login guard in `src/njt.mjs` before others use the app.

## 9. How the screen shows late and early trains (2026-12-14)

**Chose:** Departure: scheduled time plus NJ Transit's own delay for your station (`SEC_LATE`). Under 2 minutes off reads "On time"; 2 or more strikes through the scheduled time and shows the new time with "X min late" or "X min early." Arrival: NJ Transit's estimate, struck through only when it's 2 or more minutes past the scheduled time. The usual trip is saved on the phone; flipping direction is temporary.
**Alternatives:** Compare each stop's two times for departure too; copy the departure delay onto the arrival; show arrival without any strikethrough; sync the route to an account.
**Why:** NJ Transit doesn't document the stop list's two times. From the data, `TIME` is the estimated arrival at a stop and `DEP_TIME` the scheduled departure, so comparing them counts the train's wait at the stop as "early." Our first version did this and showed an on-time train as 2 minutes early at Nanuet; the reviewer caught it. `SEC_LATE` is NJ Transit's own delay figure, the same one behind their app's status. There is no scheduled arrival, so arrival is only marked when the estimate is clearly late, which a wait at the stop can't fake. Delays also change along the line (1641 was 1 minute late at Secaucus and 11 at Spring Valley), so copying the departure delay would be our guess, not their data. A phone setting fits v1, which has no accounts.

## 10. v1 runs on EJ's Mac, reached over Tailscale (2026-12-14)

**Chose:** The server runs on EJ's Mac and listens only on its Tailscale address. EJ's phone reaches it over Tailscale, a free private network linking his own devices.
**Alternatives:** A paid always-on host such as Railway or Fly.io (about $5 a month); a free host that sleeps when idle; serverless such as Cloudflare Workers; a Claude artifact.
**Why:** It costs nothing and needs no code changes beyond choosing where to listen, so the screen gets tested on real commutes first. Only EJ's devices can reach it, so it needs no login of its own. An artifact can't work: it runs only on the phone, so it would have to call NJ Transit directly with the credentials in the page, which breaks their terms. Sleeping hosts take up to a minute to wake, too slow on a platform. The catch is that the Mac must be on and awake. Cloudflare Workers is the free next step if the app sticks; only the server's thin web wrapper and token storage would change.

## 11. Station names from a saved list, picked from dropdowns (2026-12-14)

**Chose:** NJ Transit's station list (173 stations) is fetched once by `scripts/fetch-stations.mjs` and saved in `data/stations.json`. The trip setup uses two dropdowns of station names, and the server rejects codes not on the list.
**Alternatives:** Typing station codes; fetching the list from NJ Transit on every server start or request.
**Why:** Codes like HD are a bad experience for riders. Stations almost never change, so a saved list costs no daily API calls, works when NJ Transit is down, and is in the repo for anyone to see. Names are NJ Transit's as-is, abbreviations included ("Secaucus Lower Lvl").

## 12. Alerts matched to the trip by every name NJ Transit uses for its lines (2026-12-14)

**Chose:** Show NJ Transit's station alerts word for word. Keep an alert if its line tag or text names a line that serves the trip, using every name the board's trains give that line (full name, name without "Line", code, short name, so "Pascack Valley", "PV", "PASC"); also keep alerts with no line tag; hide alerts more than 6 hours old. Every new alert the server sees is saved to `samples/alerts.jsonl` to check the matching.
**Alternatives:** Show every alert at the station; match only the alert's line tag against the train's line name; collect a week of alerts before building anything.
**Why:** NJ Transit names lines inconsistently: trains say "Northeast Corrdr Line", alerts say "*Northeast Corridor Line" in the tag and "NEC train" in the text, and the public feed also uses "M and E". No single name matches, but together they do, and they come from the board, so nothing is hardcoded and any route works. Untagged alerts are kept because missing a system-wide problem costs more than an extra alert. Penn Station's board still carried 8 AM alerts at 10 PM, hence the age limit; 6 hours is a guess to tune. **Known gaps:** two-letter codes like "PV" only match the alert's line tag, since in text they collide with words and times (review caught Amtrak's "AM" matching "8:05 AM"). A tag like "*All Rail Lines" is treated as system-wide, a guess not yet seen in data. A branch with its own code, such as Gladstone (GS), misses alerts tagged only with its parent line ("*ME Line") unless the text names it. We first considered waiting a week for data; checking the docs, the public feed, and the boards we already had was faster and enough to build on, with the log as a safety net.

## 13. Public as Headway, MIT licensed, plain README (2026-12-14)

**Chose:** A public GitHub repo named Headway, with commit history switched to a GitHub noreply email before the first push, an MIT license, and a standard README about the project only.
**Alternatives:** Names like Dwell, Trackside, or Better Transit; no license; a README that tells the build story.
**Why:** Headway is a real transit term (the time between trains), short, and not tied to NJ Transit's name, so it stays clear of implying the app is official and works if other lines are added. The noreply email keeps a personal address out of permanent public history. MIT is the common license for small public projects. A README is the project's front door, not a portfolio pitch; the build story belongs on a resume and in conversation.

## 14. An accuracy log that runs inside the server (2026-12-14)

**Chose:** With `--log-accuracy HD-HB`, the server checks both directions every 2 minutes from 5 AM to 1 AM and records, per train, what NJ Transit's board shows (scheduled time and status text), what our screen shows, and NJ Transit's own estimate. When a train leaves the board, it checks that train's stop list every 5 minutes until NJ Transit drops it, which gives the recorded departure time and how long a train stays trackable. Lines are written only on change, to `samples/accuracy.jsonl`; `scripts/accuracy-report.mjs` prints one row per train.
**Alternatives:** Manual spot checks against NJ Transit's app; checking every 30 seconds; a separate logging program.
**Why:** EJ isn't commuting yet, so the app has to test itself. Inside the server, the log shares the 30-second board cache with the phone, so it costs no extra calls when both want the same board. Every 2 minutes is about 1,400 board calls a day, well under limits we know, though the stop-list board's limit isn't published, so we didn't go faster. A stop's time turns into NJ Transit's recorded time once it's marked departed (1634 at Hillsdale read 9:43:44 afterward), so "when it left" comes from their record, not our 2-minute checks. The report compares against exact seconds and says so: our 9:44 estimate for 1634 was 46 seconds late, not "exactly right."

## 15. My ride: the whole train, cleared by time, end of line inferred (2026-12-15)

**Chose:** "I'm on this one" pins a train on the phone. My ride shows NJ Transit's full stop list for it, with the rider's two stops labeled and stops outside the trip dimmed, passed stops greyed with NJ Transit's recorded times, and the next stop highlighted. The top line reads "Arrives Hoboken 10:32 PM" with the same 2-minute late rule as My trains, then "Arrived" once the train is past the rider's stop. The pin clears itself an hour after arrival or 12 hours after pinning. A saved ride holds a list of legs, one for now.
**Alternatives:** Only the stops on the rider's trip; clearing the pin on a new calendar day or right at arrival; a "you are here" marker between stations.
**Why:** The full list costs nothing and answers "where is it now?" even before boarding. A calendar-day rule would clear an 11:50 PM ride at midnight, mid-trip; a time rule doesn't. Clearing at arrival would hide "Arrived" right when the rider looks. A between-stations marker would be our guess, and riders already know they're between the last passed stop and the next. If NJ Transit leaves a stop unmarked but marks later ones, the train is treated as past it. **Inference we make:** NJ Transit never marks Hoboken departed (1630's Hoboken stop was still unmarked three hours after it got in), while Spring Valley does get marked. So a train's last stop counts as reached once the stop before it has departed and NJ Transit's own estimate for it has passed. Found in the live check after tests passed, which had assumed the opposite. Because it's ours, the screen labels it "Our estimate" (review caught it shown as NJ Transit's record). **Known limit:** a stop mid-line turns "Arrived" only once NJ Transit marks the train departed from it, so while the train sits at the platform it still reads "Arrives."

## 16. "No more trains tonight" instead of tomorrow's first trains (2026-12-15)

**Chose:** Between 8 PM and 5 AM Eastern, when NJ Transit lists no later trains for the trip, the list gets "No later trains listed tonight. Check back in the morning." An empty list in that case says "No more trains on this trip tonight" instead of the setup-error message. The server decides "no later trains": the board has fewer than 19 trains (so it wasn't cut off) and every trip train on it is on screen. Daytime is unchanged.
**Alternatives:** Show tomorrow's first trains from NJ Transit's daily schedule (`getStationSchedule`), only when the list is empty or whenever it runs short.
**Why:** The schedule can't do it cleanly. It covers midnight today to about 3 AM tomorrow, so between the last train home (11:12 PM from Hoboken) and midnight it has no morning trains at all; filling that gap means assuming tomorrow matches today, which is wrong on Friday nights and holidays. It also has no stop lists, so no arrival times and no check that a train reaches the destination. Late at night a board that isn't full appears to run to the end of service (Hillsdale through 12:29 AM, Hoboken through 1:32 AM, nothing after). Hoboken's board carries every line and stops at 19 trains: at 7:44 PM it ended at 11:56 PM, so the first version, which went by list length alone, would have told a rider at 8 PM to come back in the morning while the 9:43 and 11:12 still ran. Review caught it. The note says "listed," not "last train," because that's NJ Transit's data and the end-of-service pattern is ours. Nobody has seen the board between 1 and 5 AM (the accuracy log sleeps then), so a list with a morning train on it never gets the note. **Known limits:** at Hoboken the note shows up only late in the evening, once the board drops under 19 trains. At night, a trip set up across two lines reads "no more trains tonight" instead of the setup hint; setup uses dropdowns, so this should be rare.

## 17. PATH as a second tab, from the Port Authority's public feed (2026-12-15)

**Chose:** A PATH tab next to NJ Transit. Pick a station and see every departure, grouped by direction and destination, as countdowns with clock times. Data comes from `ridepath.json`, the feed behind PATH's own website, fetched by our server at most every 30 seconds for all stations at once. Two Port Authority alert endpoints are checked every 5 minutes and logged to `samples/path-alerts.jsonl`; nothing shows on screen until we see a real alert. PATH's data-age warning starts at 3 minutes, not 1.
**Alternatives:** Secaucus transfers next; PATH as a card under My trains; a PATH trip from one station to another; community feeds built on the same data.
**Why:** EJ's commute ends at Hoboken, where PATH is the connection, and NJ Transit's app doesn't show PATH at all, so one app across both fills a real gap. A separate tab keeps each system's screen simple; a Home tab of favorites comes next. PATH is a station board, not a trip: riders know which train they need, there are few lines, and the feed has no train numbers or stop lists, so there's nothing to pin or follow (and no signal underground anyway). **The feed is undocumented.** The Port Authority offers no developer program; its site disclaimer only says content may change and shouldn't be relied on without verification, and its robots file doesn't restrict the feed. For personal use we follow NJ Transit-style rules: our server only, low volume, labeled as Port Authority data, no logos, failures handled like NJ Transit's. If Headway opens to other riders, ask the Port Authority first. **Data age:** each station's timestamp is normally 20 seconds to 2 minutes old when fetched (measured over a minute on 2026-12-15), because stations refresh on their own cycle. A 1-minute warning would almost always be on, so PATH warns past 3 minutes; the true age is always shown. Arrival times are the feed's timestamp plus its countdown, so they stay right as the data ages. Station names come from PATH's published schedule; the feed's codes (HOB, 33S) are paired with them by hand in `data/path-stations.json`. Community parsers report that the combined night and weekend line (Journal Square to 33rd Street via Hoboken) sends two colors; we draw a split dot, but haven't seen it in our own data yet.

## 18. Favorites and a Home tab (2026-12-15)

**Chose:** A star on the NJ Transit and PATH tabs saves the trip or station on screen as a favorite, up to 6, kept on the phone. Home, the first tab and where the app opens, shows every favorite as a compact card: an NJ Transit trip's next 2 trains, or a PATH station's destinations with their next 2 countdowns. A pinned train opens straight to My ride, and Home shows it as a card on top. Each tab has a row of its own favorites as chips, to switch with one tap. "Change usual trip" became "Change trip," which only changes what the tab shows. The old usual trip becomes the first favorite, once.
**Alternatives:** One usual trip per system; one card per trip with a flip button; a swipe carousel on Home; dropping the oldest favorite at the limit; drag to reorder.
**Why:** EJ wanted NJ Transit and PATH on one landing screen without merging the two systems' tabs. A favorite is one direction because morning and evening are different trips, and seeing both beats flipping. Cards show 2 trains, not 4, so 3 or 4 fit on a phone screen; a carousel would hide favorites, which defeats a glance screen, so thumbing through lives in each tab's chips instead. At 6 the star is refused with a message: silently dropping one would surprise the rider. The usual trip carries over only when favorites have never been saved, so unstarring everything doesn't bring it back. A setup link like `/?from=HD&to=HB` opens that trip on the NJ Transit tab, and on a phone with no favorites it becomes the first one (review caught the first version saving nothing and opening an empty Home). The Home ride card shows its data age like every other card (also caught in review). A card's "no later trains" note only shows if the card holds every listed train. No new server endpoints: Home reuses the tabs' requests, and the server's shared boards and single PATH feed keep 6 cards cheap.

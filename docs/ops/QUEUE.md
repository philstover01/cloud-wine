# QUEUE — Cloud Wine

Pick rules are in AGENT_OPS.md. Statuses: ready · in-progress · in-review · done · blocked:human · needs-human · needs-keys.

## Phase 0 — Foundations

### CW-01 — Scaffold the app
- status: done (PR #1)
- depends_on: —
- goal: Next.js (App Router) + TypeScript + Tailwind project at the repo root; Tailwind theme tokens and fonts (Parisienne, DM Sans) from DESIGN.md; a home page showing the wordmark; app icons (stacked icon, CW fallback) and web manifest; ESLint, Vitest, `typecheck` script; GitHub Actions workflow running the AGENT_OPS verification commands on PRs and `main`, with `paths-ignore` for `docs/**` and `*.md`, and `cancel-in-progress` for PR runs only; `.gitignore` covering `data/` and env files; `CLAUDE.md` pointing to DESIGN.md and docs/ops.
- acceptance: all five verification commands pass locally and in CI; home page renders the wordmark in Parisienne on Canvas; one smoke test exists.

### CW-02 — Database layer
- status: done (PR #2)
- depends_on: CW-01
- goal: `lib/db/` with better-sqlite3 + Drizzle; `DATA_DIR` config; migrations in `drizzle/` applied at start; tables: `wines` (producer, name, vintage nullable for non-vintage, appellation, region, country, grapes, colour, style, lat, lng), `bottles` (wine_id, status in_cellar/consumed, added_at, consumed_at, rating, note), `research` (wine_id, ready_from, peak, drink_by, rung 1–4, confidence, reason, sources JSON, overridden flag, created_at, created_by), `photos` (bottle_id, path), `events` and `event_bottles`.
- acceptance: migration creates the schema in a temp DATA_DIR in tests; repository functions for create/list/update covered by tests; nothing outside `lib/db/` imports the driver.

### CW-03 — AI provider seam and stub
- status: done (PR #3)
- depends_on: CW-01
- goal: `lib/ai/` interface with three operations: `readLabel(image)`, `researchWine(wine)`, `recommend(cellar, occasion)`; typed results (research result includes rung, confidence, reason, sources); `lib/ai/stub/` deterministic provider with original fixtures for at least 12 varied wines across all four rungs; provider chosen by `AI_PROVIDER` env (default `stub`).
- acceptance: unit tests for each operation on the stub; no network in tests.

### CW-04 — API-key provider
- status: done (PR #4)
- depends_on: CW-03
- goal: an OpenAI Responses API provider behind the seam using `OPENAI_API_KEY`, with image input for `readLabel` and web search for `researchWine`; prompts that require the confidence ladder from docs/ROADMAP.md and return strict JSON; request/response mapping fully unit-tested with mocked HTTP.
- acceptance: mocked tests pass; missing key yields a clear configuration error, not a crash.

### CW-05 — Sign in with ChatGPT provider (code)
- status: done (PR #8)
- depends_on: CW-04
- goal: implement Sign in with ChatGPT plan usage exactly as described in `docs/reference/siwc/README.md` (do not fetch the live docs; that file is the source). Host ID created once under DATA_DIR; loopback sign-in on the host via `npm run signin` and a page served only to 127.0.0.1; dynamic registration then reuse of the issued client ID; ID token and scope validation; per-member credential files (0600, atomic) under DATA_DIR/credentials; serialized rotating refresh; sign-out with revocation; a plan-usage Responses request builder of its own (stream true, store false, input array, instructions not system role, none of the rejected fields, model chosen from GET /v1/models, image input for `readLabel`, web search tool for `researchWine`); structured error handling per the reference.
- acceptance: every step unit-tested with mocked endpoints, including refresh race, `invalid_grant`, missing `chatgpt.tokens.use.direct`, and each structured error; provider selectable with `AI_PROVIDER=chatgpt`; no token ever logged; `docs/SIWC_TEST.md` checklist for CW-06 covering first sign-in, a text request, a label photo, a web-search research request, refresh, and sign-out.

### CW-06 — Live Sign in with ChatGPT test
- status: done (live test passed 2026-12-03 PT; see docs/SIWC_TEST.md)
- depends_on: CW-05
- goal: Phil signs in once in a browser and runs the checklist: does plan usage accept image input, and web search? Record the result in `docs/SIWC_TEST.md`; if either is refused, set the default provider split accordingly (API key for the refused operation).

### CW-07 — Household members and phone pairing
- status: done (PR #9)
- depends_on: CW-05
- goal: per "Design for Cloud Wine" in `docs/reference/siwc/README.md`. A household member is created by a completed host sign-in (or, with `AI_PROVIDER=stub` or an API key, by a local command). Phones cannot do OAuth, so they pair: the host generates a one-time, short-lived pairing code or link for a member; opening it on a phone sets a long-lived http-only session cookie tied to that member. Every page and API route requires a paired session, except the pairing route and host-only pages bound to 127.0.0.1. One shared cellar. Each AI request uses the tokens of the member whose device made it; background research runs as the member who queued it; never another member's tokens. `research.created_by` records the member. Members can be listed and devices unpaired from a host-only page.
- acceptance: tests for unpaired access refused, pairing code single-use and expiry, per-member token selection, unpairing, and host-only routes refusing non-loopback requests.

### CW-08 — Run on the owner's machine
- status: done (PR #5)
- depends_on: CW-01
- goal: `docs/SELF_HOST.md`: install, configure, `npm run build && npm start`, a launchd plist template to start on boot on macOS, backup of DATA_DIR (a dated copy script), and reaching the app from phones over Tailscale including HTTPS via `tailscale serve` so the camera and home-screen install work.
- acceptance: document is complete and commands are copy-pasteable; backup script has a test.

### CW-09 — Set up the Mac mini
- status: done (2026-12-02 PT: installed at ~/cloud-wine on the Mac mini, launchd, nightly backup, tailscale serve, paired from an iPhone)
- depends_on: CW-08
- goal: Phil (or Code on the mini) follows SELF_HOST.md: clone, start on boot, Tailscale on the mini and both phones, add to home screens.

## Phase 1 — Capture

### CW-10 — Photo capture
- status: done (PR #6)
- depends_on: CW-02
- goal: "Add a bottle" from home in one tap; opens the phone camera via file input capture; photo downscaled client-side, uploaded, stored under DATA_DIR/photos; works one-handed per DESIGN.md.
- acceptance: upload route tested; image size capped; photo served back only to signed-in users.

### CW-11 — Label read and confirm
- status: done (PR #7)
- depends_on: CW-03, CW-10
- goal: after capture, `readLabel` runs; confirm screen shows every field editable with the vintage visually flagged for a double-check; "non-vintage" toggle; saving creates the wine (or matches an existing one) and a bottle.
- acceptance: tests for match-existing vs create-new; confirm flow works end to end on the stub.

### CW-12 — Rapid add
- status: done (PR #10)
- depends_on: CW-11
- goal: shoot several bottles in a row, then confirm them as a batch; label reads run in the background; the same wine photographed twice becomes two bottles of one wine.
- acceptance: batch of five fixtures results in the right wines and bottle counts.

### CW-13 — Manual add and edit
- status: done (PR #11)
- depends_on: CW-11
- goal: add a bottle by typing; edit any wine field later; change quantity.
- acceptance: form validation tests.

## Phase 2 — Research

### CW-20 — Research pipeline
- status: done (PR #12)
- depends_on: CW-03, CW-02
- goal: saving a new wine queues `researchWine`; result stored in `research` with ready-from, peak, drink-by, rung, confidence, reason and sources; status (Hold, Ready, Peak, Drink up, Past) derived from the dates and today's date in one pure function.
- acceptance: status function tested at every boundary; research stored and retrievable; latest research wins.

### CW-21 — Research anytime and override
- status: done (PR #13)
- depends_on: CW-20
- goal: re-run research for one wine or the whole cellar; history kept; any date can be overridden by hand and is marked as the user's own; overrides survive re-runs until cleared.
- acceptance: tests for history, override precedence and clearing.

### CW-22 — Research queue
- status: done (PR #14)
- depends_on: CW-20
- goal: background queue persisted in SQLite; configurable pacing; pauses on auth expiry or rate limit and resumes; progress visible ("12 of 87 researched").
- acceptance: tests for pause, resume and retry with a fake clock.

## Phase 3 — Cellar

### CW-30 — Cellar home
- status: done (PR #15)
- depends_on: CW-20
- goal: inventory sorted by urgency (Past and Drink up first, then Peak, Ready, Hold); status chips per DESIGN.md; a "drink soon" strip; search; filters for colour, country/region and status; bottle counts.
- acceptance: sort order tested; page usable at 375px width.

### CW-31 — Wine page
- status: done (PR #16)
- depends_on: CW-30
- goal: label photo, window shown as a simple timeline with today marked, confidence dots, the one-line reason, source links, bottles and notes.
- acceptance: renders all four rungs from fixtures; missing research handled.

### CW-32 — Mark consumed
- status: done (PR #17)
- depends_on: CW-30
- goal: one tap marks a bottle consumed with today's date; optional date change, rating (1–5) and note; undo for ten seconds and from the log.
- acceptance: tests for consume, undo and counts.

### CW-33 — Full log and export
- status: done (PR #18)
- depends_on: CW-32
- goal: every wine ever logged, in cellar and consumed, with origin, vintage, dates and rating; sortable and filterable; export to CSV and JSON.
- acceptance: export round-trips in tests.

## Phase 4 — Map

### CW-40 — Origins
- status: done (PR #19)
- depends_on: CW-02
- goal: appellation-level coordinates for each wine: a bundled table of at least 150 common appellations and regions worldwide, with `researchWine` supplying coordinates as a fallback; coordinates stored on the wine.
- acceptance: lookup tests including aliases (for example "Sta. Rita Hills").

### CW-41 — Map view
- status: done (PR #20)
- depends_on: CW-40, CW-30
- goal: MapLibre map with OpenStreetMap tiles and attribution; pins clustered by appellation with bottle counts; tap through to the wines; toggle between in cellar and everything ever logged.
- acceptance: pin data function tested; map renders with fixtures.

## Phase 5 — Sommelier

### CW-50 — What should we open?
- status: done (PR #21)
- depends_on: CW-30, CW-03
- goal: enter the occasion, number of guests and menu in free text; `recommend` returns picks from the cellar with a short reason each, preferring Peak and Drink up and avoiding Hold unless asked; only bottles actually in the cellar can be returned.
- acceptance: test that recommendations never include consumed or non-existent bottles.

### CW-51 — Events
- status: done (PR #22)
- depends_on: CW-50, CW-32
- goal: save an event with its date and the bottles opened; events appear in the log and on each wine page.
- acceptance: CRUD tests.

## Phase 6 — Open-source polish

### CW-60 — README and screenshots
- status: done (PR #24)
- depends_on: CW-30, CW-61 (added 2026-12-02 by a worker: the screenshots are "from demo data", which CW-61 makes)
- goal: README with what it is, screenshots from demo data, quick start, and how Sign in with ChatGPT is used; CONTRIBUTING.md.

### CW-61 — Demo mode
- status: done (PR #23)
- depends_on: CW-30
- goal: `npm run demo` starts the app on the stub provider with an original sample cellar of about 30 bottles.
- acceptance: demo seed is deterministic and tested.

### CW-62 — Import from other apps
- status: done (PR #25)
- depends_on: CW-33
- goal: import CellarTracker and InVintory CSV exports; column mapping documented; duplicates detected.
- acceptance: tests with small original sample files.

## Follow-ups

### CW-63 — Import: member check and origins
- status: done (PR #26)
- depends_on: CW-07, CW-40, CW-62
- goal: two loose ends the CW-62 run reported. (1) The `/import` page and its routes require a paired member session like every other route added before CW-07 landed; audit all routes merged after PR #9 was opened and add a test that fails if any non-exempt route is reachable unpaired. (2) Imported wines get their place set from the origins table, the same way wines added by photo or by hand do.
- acceptance: route-audit test passes and would catch a new unprotected route; import of the sample files sets coordinates where the appellation is in the table.

### CW-64 — Self-host guide fixes from the first real install
- status: done (PR #27)
- depends_on: —
- goal: update docs/SELF_HOST.md from the first end-to-end run on a real Mac (remove the "not yet run" note). (1) Section 4: an unpaired browser lands on "Pair this device", so say that, and move the household and pairing steps so they are followed before opening the app. (2) Section 5: the launchd agent starts at login, not at boot; say so plainly and make automatic login a numbered step. (3) Section 6: a second backup on the same day gets a time suffix; document it. (4) Data and backup folders and files must be owner-only: create `DATA_DIR`, its contents and the backup folder with 0700 / 0600 and add a test. (5) Section 2: explain or silence the npm `allowScripts` warning for the five packages with install scripts. (6) Section 7: if the Mac already has a `tailscale serve` or Funnel configuration, show how to check (`tailscale funnel status`) and clear it first, and state that the result must read "tailnet only". (7) Section 8: on iPhone with iCloud Private Relay, Safari shows a notice with "Show IP Address"; explain that it is expected for a private address and safe to accept. (8) Add `tailscale serve status` and a `curl -I` check for the certificate.
- acceptance: guide reads correctly start to finish for a new Mac; permission test passes.

### CW-65 — Confirm screen: more than one way forward
- status: done (PR #28)
- depends_on: —
- goal: first-use feedback from Phil: after photographing a label, the confirm screen offers only "Add to cellar". Add a clear "Retake photo" and a "Cancel" (discarding the uploaded photo), sized and placed per DESIGN.md for one-handed use, without weakening the primary action.
- acceptance: tests for retake and cancel, including that a cancelled photo is removed from DATA_DIR/photos.

### CW-66 — Research: origin and sources tidy-up
- status: done (PR #29)
- depends_on: —
- goal: from the live test. (1) `sources` must list only pages about the wine, producer, vintage or region; pages used only to find map coordinates are not sources. (2) When the appellation is a whole state or country (for example "California"), prefer the origins table entry for that area; if research supplies coordinates, they must come from the producer's or region's location, never a geographic centre found by search. (3) The prompt should say so, and the result mapping should drop an origin that came with no wine-related basis.
- acceptance: unit tests on the stub and on mocked provider responses for both rules.

### CW-67 — Getting around: navigation and the after-add screen
- status: done (PR #30)
- depends_on: —
- goal: first-use feedback from Phil's phone. (1) After "Added to the cellar" there is no way to reach the cellar or see the research: add "See it in the cellar" (to the wine page) beside "Add another bottle", and show research progress on that screen ("Researching… about a minute", then the window, confidence and reason when it lands, without a manual reload). (2) Every screen needs a way home: a small, consistent header or bottom bar per DESIGN.md with Cellar, Add, and More (map, log, events, what to open). (3) On the wine page and cellar row, show "Researching…" while a wine's research is queued or running, and a plain message if it failed, with "Try again".
- acceptance: tests for the links, the progress states (queued, running, done, failed) and that the after-add screen updates when research completes.

### CW-68 — Research fills in what the label does not say
- status: done (PR #31)
- depends_on: —
- goal: a front label often omits appellation, region, country and grapes (Phil's first bottle came back with all four blank). When research runs, let it return these details; fill only fields that are empty, never overwrite what a person typed or confirmed, mark them as "from research" on the wine page, and re-run the origins lookup when a place is filled in.
- acceptance: tests that empty fields are filled, typed fields are kept, and the map point updates.

### CW-69 — American English throughout
- status: done (PR #32)
- depends_on: —
- goal: the app's audience is in the US. Use American spelling in every user-facing string, document and export header ("Color", not "Colour"; "gray"; "favorite") and American date order ("December 3, 2026", not "3 December 2026"), and add a test that fails on the common British spellings in `app/`, `components/` and `docs/`. Internal identifiers and database columns may stay as they are.
- acceptance: spelling test passes; no user-facing British spellings remain.

### CW-70 — Clearer errors and member housekeeping
- status: done (PR #33)
- depends_on: —
- goal: from the first real use. (1) When label reading or research fails because the member has not signed in with ChatGPT, say so on the phone ("Label reading is off for you until you sign in with ChatGPT on the computer that runs Cloud Wine"), not "We could not read this label". (2) Show the read-failure message at the top of the confirm screen, above the empty fields, not only above the button. (3) `npm run member -- remove <name>` and a Remove control on the host page, refused while the member has paired devices unless confirmed. (4) When a person signs in with ChatGPT and a hand-added member has the same name or was just used on this host, offer to move that member's devices to the signed-in member.
- acceptance: tests for each message and for remove and move.

### CW-71 — One-command update for a self-hosted install
- status: done (PR #34)
- depends_on: —
- goal: the first real install has no way to pick up merged fixes. Add `npm run update` (a script under `scripts/`): refuse if the working tree has local changes, take a backup first, `git pull --ff-only`, `npm ci`, `npm run build`, then restart the launchd service if it is installed (otherwise print how to restart); print the old and new commit and whether the app answered on 127.0.0.1 afterwards; leave the running app untouched if the build fails. Document it in docs/SELF_HOST.md section 9, including an optional nightly launchd agent that runs it.
- acceptance: script logic unit-tested with the shell-outs mocked (clean tree, dirty tree, build failure, no service installed).

### CW-72 — The demo and the quick start open without pairing
- status: done (PR #35)
- depends_on: —
- goal: added 2026-12-03 by the check-in from the CW-67 run's open point, confirmed in the code: `npm run demo` sends the browser to "Pair this device", while the README says the demo needs "no sign-in", and "Quick start with your own cellar" says "open http://localhost:3000 and add a bottle" with no pairing step. (1) In demo mode only (`CLOUD_WINE_DEMO=1`), a browser on the machine itself (`isLoopbackRequest`) is let in as a demo member that the demo seed creates; any other device still has to pair, and nothing changes when demo mode is off. (2) In the README's own-cellar quick start, add the household member and pairing steps (or point to the section of docs/SELF_HOST.md that has them) before "add a bottle". Do not loosen `decideAccess` outside demo mode and do not add to `OPEN_TO_UNPAIRED`.
- acceptance: tests that in demo mode a loopback request reaches the cellar and a request from elsewhere is sent to pair; that with demo mode off a loopback request is still sent to pair; the route audit still passes; the README matches what a new person sees.

## From Phil's screen review, 2026-12-03

### CW-73 — Cellar home built for a hundred bottles
- status: done (PR #36)
- depends_on: —
- goal: on a phone the first wine starts halfway down the screen and each row is about a third of the screen tall, so 100 bottles is a long scroll. (1) Move the wordmark into the top bar at a small size (still Parisienne, at least 20px tall) and drop the large one from the cellar page. (2) Make rows compact: small thumbnail, producer and wine on one or two lines, status chip, confidence dots, bottle count; aim for at least five rows visible on a 375 by 812 screen below the search and filters. (3) Shrink the fixed bottom bar: the top bar already has Add, so keep one slim "Add a bottle" button and move "Add several in a row" and "Type one in" onto the Add screen. (4) "What should we open?" becomes a slim button or moves under More. (5) Group the list under status headings in urgency order (Past, Drink up, Peak, Ready, Hold) with counts.
- acceptance: layout test or screenshot check at 375 by 812 showing five rows; grouping and order tested; tap targets stay at least 44px.

### CW-74 — The map opens on your wines
- status: done (PR #37)
- depends_on: —
- goal: the map opens zoomed out to the whole world with one small cluster. Fit the view to the pins on load and when the toggle changes (a sensible maximum zoom for a single place, padding so pins are not at the edge). Two wines that are both simply "California" show as two places: when a wine's place is a whole state or country, pin it at one shared point for that area so they group, and name the place in the Places list.
- acceptance: tests for the bounds calculation (one pin, several pins, none) and for whole-area grouping.

### CW-75 — Wording and consistency pass
- status: done (PR #38)
- depends_on: —
- goal: from the screen review. (1) As a label or status, "drunk" reads badly ("0 drunk", "Cellar and drunk", "in the cellar and drunk"): use "opened" for the state and counts everywhere; the action button stays plain ("Opened a bottle"). (2) Page headings are centered on some screens and left-aligned on others; left-align all of them. (3) With the top bar on every screen, remove the "Back to the cellar" links. (4) Placeholder "1 to 99, if you like" becomes "Optional". (5) Check every screen for the top bar overlapping content when scrolled.
- acceptance: copy test that fails on "drunk" in user-facing strings; headings share one component or class.

### CW-76 — About this wine
- status: done (PR #39)
- depends_on: —
- goal: the wine page shows when to drink a wine but nothing about the wine itself. Have research also return a short profile written in the app's own words, never copied from a source: what style of wine it is, what it tends to taste like, a line about the producer, and two or three foods it suits. Store it with the research row, show it as an "About this wine" card above the drinking window, keep the same sources list, and let "research again" refresh it. Empty when research found nothing reliable; never invented.
- acceptance: stub fixtures include profiles; mapping and display tested; a prompt rule and a test that the profile is not a verbatim copy of any source text supplied in fixtures.

### CW-77 — Drinking window screen: a way out after research
- status: done (PR #40)
- depends_on: —
- goal: from Phil's use. On `/wines/:id/window`, after "Research again" finishes the only button is "Save dates", which is the wrong action when nothing was typed. (1) The fixed bar's main button is "Back to the wine" whenever the date fields are unchanged; it becomes "Save dates" only once a date is edited, with "Back to the wine" still available as a secondary link. (2) When new research lands, show what changed in one line ("Drink by moved from 2028 to 2029") and update the fields without a reload. (3) Saving or going back returns to the wine page, scrolled to the drinking window card.
- acceptance: tests for the button state (unchanged, edited, after research) and the what-changed line.

## From Phil, 2026-12-03 late: places, where bottles sit, what they are worth

### CW-78 — Places with real depth
- status: done (PR #41)
- depends_on: CW-74
- goal: Phil's feedback: "California" says little; Napa, Santa Ynez and Paso Robles are different wines, and the same holds within Italy and France. (1) Model a wine's place as a ladder: country, region, sub-region, appellation, and vineyard or cru when named (for example United States › California › Central Coast › Santa Ynez Valley › Sta. Rita Hills; Italy › Tuscany › Montalcino › Brunello di Montalcino DOCG › Vigna Piaggia). Add the missing rungs to the schema with a migration, fill them from the label read and from research (empty fields only, as CW-68 does), and show the ladder on the wine page. (2) Many wines are honestly labeled with a broad appellation because they blend several areas (both of Phil's California wines are). Never invent a narrower appellation for them. Instead let research return "where the grapes come from" (a short list of areas with their source), shown as its own line and used for the map when the label's place is a whole state or country. (3) Grow the bundled table of places to cover sub-appellations in depth: all California AVAs including nested ones (Napa Valley and its districts, Sonoma's, Paso Robles and its districts, Santa Ynez Valley with Sta. Rita Hills, Ballard Canyon, Los Olivos District and Happy Canyon, Santa Maria Valley, and so on), Oregon and Washington AVAs, French regions down to village and cru level where commonly labeled, Italian DOC and DOCG zones, and the main Spanish, German, Australian, New Zealand, Argentine, Chilean and South African appellations. Each entry knows its parents. (4) A short "About this place" line per appellation in the table, written in the app's own words (climate, the grapes it is known for, what that tends to mean in the glass), shown on the wine page. (5) Filters, the Places list and the map work at any rung: browse United States › California › Santa Ynez Valley, with counts at each level; the map pins at the most specific rung known.
- acceptance: migration tested; lookup tests for nesting and parents; a broad-appellation wine is never given a narrower appellation; filter and count tests at each rung; the table's entries each have a parent chain that resolves to a country.

### CW-79 — Where each bottle sits
- status: done (PR #42)
- depends_on: CW-73
- goal: a map of the cabinet. (1) A cabinet layout the household sets up once on a settings screen: one or more cabinets, each with named sections (for example shelves or racks) and a number of rows and columns per section; a slot can hold one bottle, or be marked as a bulk bin holding several. (2) When adding a bottle, an optional "Where is it?" step: tap a slot on a simple grid; skippable, and settable later from the wine page. Rapid add offers "same shelf, next slot". (3) A cabinet view under More: the grid with each occupied slot tinted by drinking status (word plus color in the legend, per DESIGN.md), tap a slot to see the bottle; tap a wine anywhere to highlight its slots ("find this bottle"). (4) Marking a bottle opened frees its slot. (5) The cellar list and "What should we open?" show the slot beside each bottle.
- layout notes from Phil's cabinet (2026-12-03), to design for but not to hard-code (the repo is public; ship this shape only as one of the setup examples): three floor-to-ceiling peg racks side by side (left, middle, right). Each rack has 21 rows: 19 rows that hold 6 bottles and 2 rows that hold 3, so 120 per rack and 360 in all. Bottles lie on pegs and sit up to three deep front to back, so only the front bottle's label can be seen and the same wine is often stored behind itself. So: (a) rows in one rack can have different capacities; setup must allow "19 rows of 6 and 2 rows of 3" in a couple of taps, and which rows are the short ones; (b) a row can be split into sides and depth (for example 2 sides by 3 deep); model a position as rack, row, side, depth, with side and depth optional so a simple grid cabinet still works; (c) the address shown to a person is plain words: "Middle rack, row 7, left side, second back"; (d) "find this bottle" must say when a bottle is behind others, and which wines are in front of it; (e) adding a bottle to a row that already holds the same wine offers "behind the others" as the default; (f) the cabinet view shows each rack as a tall column of rows, one rack per screen width with swipe or tabs between racks, each row showing how many of its positions are filled and tinted by the most urgent status in it; tap a row to see its bottles in order front to back.
- confirmed by Phil: a row of 6 is two sides of the center post, three bottles deep on each side.
- guided loading ("Walk the rack"), so nobody has to work out a position by hand: (a) pick a rack and a starting row; the app names the position in large type ("Left rack · row 1 · left side · front") and opens the camera; (b) after each photo it moves to the next position by itself, in the order a person empties a row: front, second, third on one side, then the other side, then the next row down; (c) big one-tap buttons for "Empty", "Same wine as the last one" (no new photo or label read needed, just another bottle of that wine in this position) and "Back one"; (d) label reads and research run in the background as in rapid add, with a single confirm pass at the end of each row or rack; (e) a thin strip shows where you are in the rack (row 7 of 21) and the session can be paused and resumed later at the same position; (f) positions are numbered the same way everywhere: racks left to right, rows from the top down starting at 1, sides left and right as you face the rack, depth front, second, third.
- row markers: a printable page under the cabinet settings with small row-number labels (1 to 21 per rack, sized to fit a rack post) so a person can mark every row, or every fifth, once; the app must work without them.
- acceptance: layout, assign, move, free-on-open and find tested; grid usable one-handed at 375px; no slot ever holds two bottles unless it is a bin.

### CW-81 — Walk the rack: guided loading
- status: done (PR #43)
- depends_on: CW-79
- goal: split out of CW-79 (its "guided loading" notes, unchanged). So nobody has to work out a position by hand: (a) pick a rack and a starting row; the app names the position in large type ("Left rack · row 1 · left side · front") and opens the camera; (b) after each photo it moves to the next position by itself, in loading order (`rowSlots` / `nextFreePlace` in `lib/cabinet/layout.ts`): front, second, third on one side, then the other side, then the next row down; (c) big one-tap buttons for "Empty", "Same wine as the last one" (no new photo or label read, just another bottle of that wine in this position) and "Back one"; (d) label reads and research run in the background as in rapid add, with a single confirm pass at the end of each row or rack; (e) a thin strip shows where you are in the rack (row 7 of 21) and the session can be paused and resumed later at the same position; (f) positions are numbered as everywhere else.
- acceptance: the walk order, "Same wine as the last one", "Empty", "Back one" and resume tested; saving puts each bottle in its position and never puts two bottles in one slot; usable one-handed at 375px.

### CW-80 — What the cellar is worth
- status: done (PR #44)
- depends_on: —
- goal: (1) Optional "what you paid" per bottle, entered when adding or later. (2) Research also returns an estimated current retail price range per bottle in US dollars for the wine and vintage, with the sources it came from and the date; shown on the wine page as an estimate with its own confidence, never as an appraisal. (3) A "Cellar value" line on the cellar home and a value screen under More: estimated total, total paid where known, the most valuable bottles, and value by status (so "worth the most and past its best" stands out). (4) Estimates refresh when research is run again, and a wine with no reliable price shows "No price found", never a guess. (5) Include paid and estimated value in the CSV and JSON export.
- acceptance: totals tested with missing prices; mapping tests for the price range and sources; wording test that the page says "estimate".

## From Phil, 2026-12-04

### CW-82 — Several bottles from one photo
- status: done (PR #45)
- depends_on: —
- goal: Phil's request: with three of the same bottle, take one photo and say "3". (1) On the confirm screen ("Check the label") add "How many bottles?" with a stepper: minus, the number, plus; default 1, 1 to 99, at least 44px targets, placed just above "Add to the cellar" so it is seen without scrolling. Saving creates that many bottles of the wine, all sharing the one label photo, with one label read and one research run. (2) The same control on "Type one in" (reuse what CW-13 built) and on each item in "Add several in a row" before the batch is confirmed. (3) The "Added to the cellar" screen says how many were added ("3 bottles added"), and when the wine was already on the list, the new total ("now 5 in the cellar"). (4) On the wine page, "Add more of this wine" with the same stepper, no photo needed. (5) Where bottles have positions (CW-79, CW-81): after choosing a count, the bottles take consecutive positions starting at the chosen one in the usual order (front, second, third, then the other side), stopping with a clear message if a position is taken or the row runs out, so the rest can be placed by hand; in "Walk the rack", "Same wine as the last one" stays the one-tap way and a count there advances the walk by that many positions. (6) Deleting or canceling the photo is still refused once any bottle owns it; removing one of the bottles leaves the photo with the others.
- acceptance: tests that a count of 3 makes three bottles, one photo, one label read and one research job; totals wording; position assignment across a side and a full row; photo kept until its last bottle is gone.

## From Phil's first real load of the cabinet, 2026-12-25

Phil set up his three racks and tried to load them. Three things stopped him, and behind them one larger gap: the cellar list, the cabinet and the ways of adding do not feel like one thing. Build these in order. CW-83 to CW-85 are the blockers; CW-86 is the joining-up. Reproduced in demo mode at 393 by 852 on 2026-12-25: "Empty" does move the walk on one place, but only two words of the heading change, so it reads as nothing happening, and there is no way to pass several empty places at once.

### CW-83 — A label that will not read: say why, retake, remove
- status: done (PR #46)
- depends_on: —
- goal: in "Add several bottles", two of Phil's photos would not read; the only way on was typing the details, with no way to take the photo again or drop it, and no reason given. (1) Wherever a label read can fail (the confirm screen, "Add several bottles", "Walk the rack"), a photo that did not read offers three things beside it: "Retake" (replaces the photo in the same position in the list or the walk and reads again), "Read again" (same photo), and "Remove" (drops it and deletes the stored photo); typing the details in stays possible but is never the only way on. In "Add several bottles" these are offered while still shooting, not only at the check step, and on every photo, read or not. (2) Say why in plain words, from what the server knows: not signed in with ChatGPT; the plan's usage limit is reached (with "try again later", never a guessed time); the request timed out; the photo could not be opened; or the label could not be made out. `POST /api/labels/read` returns a `reason` for each, and the screens choose the words. (3) One automatic retry for a timeout or a 5xx before a read is called failed. (4) The server log line for a failed read names the reason and the provider's error code and request ID, never a token. (5) A photo that is removed, or replaced by a retake, is deleted from DATA_DIR/photos.
- acceptance: tests for each reason's words on all three screens; retake keeps the position; remove deletes the photo; one retry then failure; the log line has a code and no token.

### CW-84 — Walk the rack: see where you are, and skip what is empty
- status: done (PR #47)
- depends_on: —
- goal: most of Phil's racks are part empty, and passing empty places one tap at a time is unworkable (a rack has 120 places). (1) A place nobody recorded is simply empty: the walk never needs "Empty" to be pressed for the cabinet to be right. Rename "Empty" to "Skip this place". (2) Add "Skip to the other side" (when the row has sides and the walk is on the first), "Skip to the next row", and "Go to a row…" (a row picker); each moves the walk without recording anything, and "Back one" undoes a skip as it does a bottle. (3) Show the rack: a small picture of the current row (its sides and depths as dots: filled, the current one ringed, skipped ones hollow) directly under the heading, and the rack's rows as a thin column with the current row marked; tapping a dot or a row moves the walk there. (4) When the walk moves, make it plain: the heading's changed words animate or flash once (respecting reduced motion), and a one-line status reads "Moved to left side, second back". (5) Put the heading in two lines so the place is read at a glance: "Left rack · row 1" then "Left side · second back". (6) The walk can be started from any place, not only the first free place of a row.
- acceptance: tests for each skip, for back after a skip, for tapping a dot, and that nothing is saved for skipped places; layout check at 375 by 812 that the row picture, the heading and all controls fit without scrolling.

### CW-85 — Bottles already in the cellar get a place
- status: done (PR #48)
- depends_on: —
- goal: Phil's three earlier bottles are in the cellar with no place, and nothing in the cabinet shows or fixes that; walking the rack would add them a second time. (1) "Not placed yet": a count on the Cabinet screen and on the cellar home ("3 bottles not placed yet"), opening a list of those bottles by wine. (2) Place one in two taps: tap a bottle in that list, then tap a free place in the rack picture (or the other way round: tap a free place in the Cabinet view, then "A bottle already in the cellar" and pick it). (3) No duplicates when loading: in "Walk the rack", on the confirm screen and in "Add several bottles", when the label read or typed details match a wine that has bottles without a place, default to "One of the 2 already in your cellar" and place that bottle, with "No, a new bottle" as the other choice; with a count above 1, existing unplaced bottles are used first and the rest are added new. The matching is `lib/wines/identity.ts`; the choice is shown and can be changed before saving. (4) The wine page's bottle list shows each bottle's place or "Not placed yet" with "Choose a place" beside it, visible without opening anything. (5) The export includes the place.
- acceptance: tests that a walked bottle of a wine with an unplaced bottle places that bottle and adds none; that a count of 3 with 1 unplaced places 1 and adds 2; two-tap placing both ways; counts on both screens.

### CW-86 — One cellar: the cabinet, the list and adding joined up
- status: hold
- note: waiting for Phil to try CW-83..85 at the cabinet
- depends_on: CW-83, CW-84, CW-85
- goal: make the parts feel like one thing. (1) The Cabinet view is where loading happens: tap any place for a short sheet with "Photograph a bottle here", "A bottle already in the cellar", and "Walk on from here" (which starts the guided walk at that place); tap an occupied place for the bottle, with "Open the wine", "Move", "Opened it" and what is in front of it. (2) One "Add" screen with the three ways side by side and one sentence each: one bottle, several in a row, walk the rack; all three use the same confirm step (details, how many, where), the same failed-read choices (CW-83) and the same already-in-the-cellar check (CW-85). (3) Every bottle shown anywhere carries its place: cellar rows ("Left rack, row 3"), the wine page, "What should we open?", events and the log; tapping a place opens the Cabinet view with that bottle ringed. (4) Cabinet moves under "Cellar" in the top bar as a second view of the same thing: a List / Cabinet switch at the top of the cellar home, each remembering its filters; status colors mean the same in both. (5) After any add, the screen that follows offers the natural next step for that path: the next place for a walk, "Add another" for a single bottle, and always "See it in the cabinet" when it has a place. (6) First-time help: when a cabinet exists and no bottle has a place, the cellar home shows one card, "Load your cabinet", leading to the Cabinet view.
- acceptance: route and component tests for the sheet actions, the List / Cabinet switch and its remembered filters, the place shown on every bottle, and the first-time card; no screen is left without a way to the cellar and the cabinet.

### CW-87 — Provider calls that do not depend on global fetch (urgent)
- status: done (PR #49)
- depends_on: —
- goal: on the production Mac mini (Node v26.10.0) global `fetch()` to https://api.openai.com times out every time (`UND_ERR_CONNECT_TIMEOUT` at about 10.5 s, or `UND_ERR_HEADERS_TIMEOUT`), while `https.get` to the same address answers in about 150 ms and curl works. IPv6, MTU, Tailscale and address-family autoselection are ruled out; the cause inside fetch is unknown. So every label read and research call fails with "Could not reach ChatGPT". (1) `lib/ai/http.ts` exports `aiFetch(url, init)`: a standard `Response`, on `node:https` (HTTP/1.1), with method, headers, string or Buffer body, AbortSignal and a streamed body; 10 s to connect; no redirects followed. (2) Every outbound call in `lib/ai/openai`, `lib/ai/chatgpt`, `scripts/signin.ts` and `siwc:check` uses it; providers stay injectable. (3) Connection failures and timeouts from it map to the "could not reach" reason of CW-83; a token is never logged. (4) `npm run siwc:check -- net` compares it with global fetch. Also: "Add by hand" asks the same "already in your cellar" question as a photo does ("Add more of this wine" always means new bottles), and the American English test gets a longer time limit.
- acceptance: tests for `aiFetch` with no network; a test that fails if anything under `lib/ai` or `scripts` calls global fetch directly; add by hand uses the bottles that have no place first.

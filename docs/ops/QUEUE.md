# QUEUE — Cloud Wine

Pick rules are in AGENT_OPS.md. Statuses: ready · in-progress · in-review · done · blocked:human · needs-human · needs-keys.

## Phase 0 — Foundations

### CW-01 — Scaffold the app
- status: done (PR #1)
- depends_on: —
- goal: Next.js (App Router) + TypeScript + Tailwind project at the repo root; Tailwind theme tokens and fonts (Parisienne, DM Sans) from DESIGN.md; a home page showing the wordmark; app icons (stacked icon, CW fallback) and web manifest; ESLint, Vitest, `typecheck` script; GitHub Actions workflow running the AGENT_OPS verification commands on PRs and `main`, with `paths-ignore` for `docs/**` and `*.md`, and `cancel-in-progress` for PR runs only; `.gitignore` covering `data/` and env files; `CLAUDE.md` pointing to DESIGN.md and docs/ops.
- acceptance: all five verification commands pass locally and in CI; home page renders the wordmark in Parisienne on Canvas; one smoke test exists.

### CW-02 — Database layer
- status: in-review (PR #2, stacked on PR #1, opened 2026-11-30 PT)
- depends_on: CW-01
- goal: `lib/db/` with better-sqlite3 + Drizzle; `DATA_DIR` config; migrations in `drizzle/` applied at start; tables: `wines` (producer, name, vintage nullable for non-vintage, appellation, region, country, grapes, colour, style, lat, lng), `bottles` (wine_id, status in_cellar/consumed, added_at, consumed_at, rating, note), `research` (wine_id, ready_from, peak, drink_by, rung 1–4, confidence, reason, sources JSON, overridden flag, created_at, created_by), `photos` (bottle_id, path), `events` and `event_bottles`.
- acceptance: migration creates the schema in a temp DATA_DIR in tests; repository functions for create/list/update covered by tests; nothing outside `lib/db/` imports the driver.

### CW-03 — AI provider seam and stub
- status: in-review (PR #3, from main, opened 2026-12-01 PT)
- depends_on: CW-01
- goal: `lib/ai/` interface with three operations: `readLabel(image)`, `researchWine(wine)`, `recommend(cellar, occasion)`; typed results (research result includes rung, confidence, reason, sources); `lib/ai/stub/` deterministic provider with original fixtures for at least 12 varied wines across all four rungs; provider chosen by `AI_PROVIDER` env (default `stub`).
- acceptance: unit tests for each operation on the stub; no network in tests.

### CW-04 — API-key provider
- status: in-review (PR #4, stacked on PR #3, opened 2026-12-01 PT)
- depends_on: CW-03
- goal: an OpenAI Responses API provider behind the seam using `OPENAI_API_KEY`, with image input for `readLabel` and web search for `researchWine`; prompts that require the confidence ladder from docs/ROADMAP.md and return strict JSON; request/response mapping fully unit-tested with mocked HTTP.
- acceptance: mocked tests pass; missing key yields a clear configuration error, not a crash.

### CW-05 — Sign in with ChatGPT provider (code)
- status: blocked:human (2026-12-01 PT: Sign in with ChatGPT docs not reachable from the worker; see INBOX)
- depends_on: CW-04
- goal: implement OpenAI's Sign in with ChatGPT for open-source, locally hosted apps per https://developers.openai.com/siwc/token-sharing-open-source : OAuth flow with client registration, stable host ID saved before first sign-in, token storage under DATA_DIR (never in the repo), plan-usage Responses requests through the same mapping as CW-04; sign-in and sign-out UI. If the docs cannot be fetched from the worker's network, mark `blocked:human` with the exact pages needed.
- acceptance: flow unit-tested with mocked endpoints; provider selectable with `AI_PROVIDER=chatgpt`; a written checklist in `docs/SIWC_TEST.md` for the live test in CW-06.

### CW-06 — Live Sign in with ChatGPT test
- status: needs-human
- depends_on: CW-05
- goal: Phil signs in once in a browser and runs the checklist: does plan usage accept image input, and web search? Record the result in `docs/SIWC_TEST.md`; if either is refused, set the default provider split accordingly (API key for the refused operation).

### CW-07 — Household access
- status: ready
- depends_on: CW-05
- goal: sign-in required to use the app; allow-list of account identifiers from env (`ALLOWED_ACCOUNTS`); one shared cellar; each AI request uses the signed-in person's own token; `research.created_by` records who ran it. With `AI_PROVIDER=stub`, a local demo login.
- acceptance: tests for allow-list accept/reject and per-user token selection.

### CW-08 — Run on the owner's machine
- status: in-review (PR #5, from main, opened 2026-12-01 PT)
- depends_on: CW-01
- goal: `docs/SELF_HOST.md`: install, configure, `npm run build && npm start`, a launchd plist template to start on boot on macOS, backup of DATA_DIR (a dated copy script), and reaching the app from phones over Tailscale including HTTPS via `tailscale serve` so the camera and home-screen install work.
- acceptance: document is complete and commands are copy-pasteable; backup script has a test.

### CW-09 — Set up the Mac mini
- status: needs-human
- depends_on: CW-08
- goal: Phil (or Code on the mini) follows SELF_HOST.md: clone, start on boot, Tailscale on the mini and both phones, add to home screens.

## Phase 1 — Capture

### CW-10 — Photo capture
- status: in-review (PR #6, stacked on PR #2, opened 2026-12-01 PT)
- depends_on: CW-02
- goal: "Add a bottle" from home in one tap; opens the phone camera via file input capture; photo downscaled client-side, uploaded, stored under DATA_DIR/photos; works one-handed per DESIGN.md.
- acceptance: upload route tested; image size capped; photo served back only to signed-in users.

### CW-11 — Label read and confirm
- status: ready
- depends_on: CW-03, CW-10
- goal: after capture, `readLabel` runs; confirm screen shows every field editable with the vintage visually flagged for a double-check; "non-vintage" toggle; saving creates the wine (or matches an existing one) and a bottle.
- acceptance: tests for match-existing vs create-new; confirm flow works end to end on the stub.

### CW-12 — Rapid add
- status: ready
- depends_on: CW-11
- goal: shoot several bottles in a row, then confirm them as a batch; label reads run in the background; the same wine photographed twice becomes two bottles of one wine.
- acceptance: batch of five fixtures results in the right wines and bottle counts.

### CW-13 — Manual add and edit
- status: ready
- depends_on: CW-11
- goal: add a bottle by typing; edit any wine field later; change quantity.
- acceptance: form validation tests.

## Phase 2 — Research

### CW-20 — Research pipeline
- status: ready
- depends_on: CW-03, CW-02
- goal: saving a new wine queues `researchWine`; result stored in `research` with ready-from, peak, drink-by, rung, confidence, reason and sources; status (Hold, Ready, Peak, Drink up, Past) derived from the dates and today's date in one pure function.
- acceptance: status function tested at every boundary; research stored and retrievable; latest research wins.

### CW-21 — Research anytime and override
- status: ready
- depends_on: CW-20
- goal: re-run research for one wine or the whole cellar; history kept; any date can be overridden by hand and is marked as the user's own; overrides survive re-runs until cleared.
- acceptance: tests for history, override precedence and clearing.

### CW-22 — Research queue
- status: ready
- depends_on: CW-20
- goal: background queue persisted in SQLite; configurable pacing; pauses on auth expiry or rate limit and resumes; progress visible ("12 of 87 researched").
- acceptance: tests for pause, resume and retry with a fake clock.

## Phase 3 — Cellar

### CW-30 — Cellar home
- status: ready
- depends_on: CW-20
- goal: inventory sorted by urgency (Past and Drink up first, then Peak, Ready, Hold); status chips per DESIGN.md; a "drink soon" strip; search; filters for colour, country/region and status; bottle counts.
- acceptance: sort order tested; page usable at 375px width.

### CW-31 — Wine page
- status: ready
- depends_on: CW-30
- goal: label photo, window shown as a simple timeline with today marked, confidence dots, the one-line reason, source links, bottles and notes.
- acceptance: renders all four rungs from fixtures; missing research handled.

### CW-32 — Mark consumed
- status: ready
- depends_on: CW-30
- goal: one tap marks a bottle consumed with today's date; optional date change, rating (1–5) and note; undo for ten seconds and from the log.
- acceptance: tests for consume, undo and counts.

### CW-33 — Full log and export
- status: ready
- depends_on: CW-32
- goal: every wine ever logged, in cellar and consumed, with origin, vintage, dates and rating; sortable and filterable; export to CSV and JSON.
- acceptance: export round-trips in tests.

## Phase 4 — Map

### CW-40 — Origins
- status: ready
- depends_on: CW-02
- goal: appellation-level coordinates for each wine: a bundled table of at least 150 common appellations and regions worldwide, with `researchWine` supplying coordinates as a fallback; coordinates stored on the wine.
- acceptance: lookup tests including aliases (for example "Sta. Rita Hills").

### CW-41 — Map view
- status: ready
- depends_on: CW-40, CW-30
- goal: MapLibre map with OpenStreetMap tiles and attribution; pins clustered by appellation with bottle counts; tap through to the wines; toggle between in cellar and everything ever logged.
- acceptance: pin data function tested; map renders with fixtures.

## Phase 5 — Sommelier

### CW-50 — What should we open?
- status: ready
- depends_on: CW-30, CW-03
- goal: enter the occasion, number of guests and menu in free text; `recommend` returns picks from the cellar with a short reason each, preferring Peak and Drink up and avoiding Hold unless asked; only bottles actually in the cellar can be returned.
- acceptance: test that recommendations never include consumed or non-existent bottles.

### CW-51 — Events
- status: ready
- depends_on: CW-50, CW-32
- goal: save an event with its date and the bottles opened; events appear in the log and on each wine page.
- acceptance: CRUD tests.

## Phase 6 — Open-source polish

### CW-60 — README and screenshots
- status: ready
- depends_on: CW-30
- goal: README with what it is, screenshots from demo data, quick start, and how Sign in with ChatGPT is used; CONTRIBUTING.md.

### CW-61 — Demo mode
- status: ready
- depends_on: CW-30
- goal: `npm run demo` starts the app on the stub provider with an original sample cellar of about 30 bottles.
- acceptance: demo seed is deterministic and tested.

### CW-62 — Import from other apps
- status: ready
- depends_on: CW-33
- goal: import CellarTracker and InVintory CSV exports; column mapping documented; duplicates detected.
- acceptance: tests with small original sample files.

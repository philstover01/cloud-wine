# RUNLOG — one entry per run, newest at the bottom. Dates in Pacific Time.

## 2026-11-30 — setup (Cowork)
- Repo seeded with README, DESIGN.md, ROADMAP, and docs/ops. No application code yet. Database is SQLite on the owner's machine (Supabase free limit reached).
- First eligible ticket: CW-01.

## 2026-11-30 — CW-01 Scaffold the app → in-review (PR #1)
- Branch `cw-01-scaffold`. Next.js 16 + TypeScript 6 + Tailwind 4, DESIGN.md tokens, wordmark home page, app icons and manifest, ESLint, Vitest, CI workflow, CLAUDE.md.
- Verified locally from a clean `npm ci`: lint, typecheck, test (3), build all pass; home page checked in a browser at 375px.
- Decisions (details in the PR): fonts bundled from `@fontsource` instead of fetched from Google; TypeScript held at 6.x because typescript-eslint does not support 7 yet; icons are committed PNGs; no dark mode in this ticket.
- Nothing added to INBOX. Next eligible once CI is green on PR #1: CW-02 (stacked on `cw-01-scaffold`).

## 2026-11-30 — CW-02 Database layer → in-review (PR #2)
- CW-01 was in-review with green CI, so CW-02 was eligible. Branch `cw-02-database`, stacked on `cw-01-scaffold`; PR base is `main`, so merge PR #1 first.
- `lib/db/` (config, schema, client, repositories), first migration in `drizzle/`, migrations applied at server start, 22 tests.
- Verified locally from a clean `npm ci`: lint, typecheck, test, build all pass; started the built app against an empty temp DATA_DIR and the database file was created.
- Decisions (details in the PR): better-sqlite3 12.x because 13.x tries to compile from source under `npm ci`; window fields stored as calendar years; ISO timestamps; colour constrained, style free text.
- Nothing added to INBOX. Next eligible once CI is green on PR #2: CW-03 (depends only on CW-01).

## 2026-12-01 — CW-03 AI provider seam and stub → in-review (PR #3)
- PR #2 (CW-02) had no conflict with `main`, so no repair. CW-03 was the first eligible ticket (depends only on CW-01, done). Branch `cw-03-ai-seam` from `main`; independent of PR #2.
- `lib/ai/` (provider interface, typed results, `getAiProvider()` reading `AI_PROVIDER`, default `stub`) and `lib/ai/stub/` (deterministic provider, 15 original sample wines across all four rungs). 28 new tests, 31 in total.
- Verified locally from a clean `npm ci`: lint, typecheck, test, build all pass.
- Decisions (details in the PR): sample producers are invented and sources point at example.com; seam types are declared in `lib/ai/` to match PR #2's schema rather than imported from it; research results carry optional map coordinates for CW-40; `recommend` takes each bottle's drink status as input; `CLAUDE.md` left alone because PR #2 edits the same line.
- Nothing added to INBOX. Next eligible: CW-04 (stacked on `cw-03-ai-seam` once CI is green on PR #3), then CW-08.

## 2026-12-01 — CW-04 API-key provider → in-review (PR #4)
- PRs #2 and #3 had no conflict with `main`, so no repair. CW-03 was in-review with green CI, so CW-04 was the first eligible ticket. Branch `cw-04-api-key-provider`, stacked on `cw-03-ai-seam`; PR base is `main`, so merge PR #3 first.
- `lib/ai/openai/`: OpenAI Responses API provider chosen with `AI_PROVIDER=openai` and `OPENAI_API_KEY`; image input for `readLabel`, web search for `researchWine`, strict JSON schemas, prompts carrying the confidence ladder; reply mapping that enforces the ladder and returns only bottles in the cellar. 35 new tests with mocked HTTP, 66 in total.
- Verified locally from a clean `npm ci`: lint, typecheck, test, build all pass. Not verified: a live call to OpenAI (no key, by design); the request and reply shapes were not checked against the live API or its current docs in this run.
- Decisions (details in the PR): no SDK, plain `fetch`; default model `gpt-5` with `OPENAI_MODEL` override; `store: false`; rung wins when the model's confidence disagrees with the ladder; out-of-order windows rejected; missing key fails per operation with a configuration error rather than at start-up; new `AiRateLimitError` and `AiResponseError` on the seam.
- Nothing added to INBOX. Next eligible: CW-05 (stacked on `cw-04-api-key-provider` once CI is green on PR #4; needs the Sign in with ChatGPT docs to be reachable), then CW-08.

## 2026-12-01 — CW-05 → blocked:human; CW-08 Run on the owner's machine → in-review (PR #5)
- PRs #2, #3 and #4 had no conflict with `main`, so no repair. CW-05 was first in line (CW-04 in-review, CI green), but the Sign in with ChatGPT docs could not be read: the web fetch needed an approval nobody was there to give, and the container's network refuses developers.openai.com. As the ticket instructs, CW-05 is `blocked:human` with the pages needed listed in INBOX. CW-07 waits on it.
- Next eligible was CW-08 (depends only on CW-01, done). Branch `cw-08-self-host` from `main`; independent of the other open PRs.
- `docs/SELF_HOST.md` (install, configure, start on boot, backup and restore, Tailscale Serve for HTTPS, home-screen install, updating), launchd templates in `deploy/macos/`, and `scripts/backup-data.mjs` (`npm run backup`: dated copy of DATA_DIR, newest 14 kept). 24 new tests, 27 in total on this branch.
- Verified locally from a clean `npm ci`: lint, typecheck, test, build all pass. Not verified: nothing was run on macOS (launchctl, pmset, tailscale serve are untested here), and the real `sqlite3 .backup` call was not exercised because the container has no sqlite3; the script falls back to a plain copy if it fails. CW-09 is the live run.
- Decisions (details in the PR): LaunchAgent with automatic login rather than a LaunchDaemon; the app listens on 127.0.0.1 behind Tailscale Serve; settings stay in `.env.local`; backups default to `~/cloud-wine-backups` nightly at 3:30; backup script is plain `.mjs` with no new dependencies.
- Added to INBOX: CW-05 (docs needed). Next eligible: CW-10 (stacked on `cw-02-database`, CI green), then CW-20, CW-40.

## 2026-12-01 — CW-10 Photo capture → in-review (PR #6)
- PRs #2, #3, #4 and #5 had no conflict with `main`, so no repair. CW-07 waits on CW-05 (still `blocked:human`, INBOX unanswered). CW-02 was in-review with green CI, so CW-10 was the first eligible ticket. Branch `cw-10-photo-capture`, stacked on `cw-02-database`; PR base is `main`, so merge PR #2 first.
- "Add a bottle" button on the home page (one tap opens the rear camera), browser-side downscale to 1600px JPEG, `POST /api/photos` (8 MB cap, JPEG/PNG/WebP by content), storage under `DATA_DIR/photos/<year>/`, `GET /api/photos/<year>/<name>`, and a sign-in seam in `lib/auth/`. 26 new tests, 48 in total on this branch.
- Verified locally from a clean `npm ci`: lint, typecheck, test, build all pass; the built app was run in a browser at 375px and a 3024×4032 test image was uploaded as 1200×1600, stored and shown back. Not verified: a real phone (camera opening in one tap, iOS HEIC and rotation); that is for CW-09.
- Open point for Phil: sign-in does not exist yet (CW-07, behind CW-05), so the "signed-in users only" check is wired and tested on both routes but the guard itself lets every request through for now. Until CW-07, anyone who can reach the app can upload and view photos.
- Decisions (details in the PR): no `photos` row at capture because the bottle does not exist until CW-11 (the upload returns the path for CW-11 to record; no schema change); no server-side image processing or new dependency; HEIC not accepted on the fallback path; `CLAUDE.md` left alone.
- Nothing added to INBOX. Next eligible: CW-11 needs CW-03 and CW-10 on one branch, which are on separate stacks (`cw-03-ai-seam` from main, `cw-10-photo-capture` on `cw-02-database`); it becomes straightforward once PRs #2 and #3 are merged. CW-20 has the same shape (CW-03 + CW-02). CW-40 (depends only on CW-02) can go now.

## 2026-12-01 — CW-11 Label read and confirm → in-review (PR #7)
- PRs #2 to #6 are merged and no worker PR was open, so no repair. CW-05 is still `blocked:human` (INBOX unanswered) and CW-07 waits on it. CW-11 was the first eligible ticket (CW-03 and CW-10 done). Branch `cw-11-label-confirm` from `main`.
- After a photo is taken the confirm screen (`/add?photo=…`) opens, the label is read through the AI seam (`POST /api/labels/read`), every field is editable with the vintage flagged for a double-check and a non-vintage checkbox, and saving (`POST /api/bottles`) matches an existing wine or creates one and adds a bottle with its photo, in one transaction. 184 tests in total, 49 more than `main`.
- Verified locally from a clean `npm ci`: lint, typecheck, test, build all pass; the built app was run on the stub in a browser at 375px and the same label was added twice, giving one wine, two bottles and two photo rows. Not verified: a real phone, and a real provider reading a real label.
- Open points for Phil: leaving the confirm screen with "Not now" leaves the photo file on disk with no bottle (nothing cleans these up yet); sign-in is still the CW-10 placeholder, so the new routes check for an account but let everyone through until CW-07.
- Decisions (details in the PR): a wine is producer + name + vintage, compared without case, accents or punctuation; a match leaves the existing wine's details untouched; producer and name are required and a blank year is refused unless non-vintage is ticked; saving the same photo twice returns the first bottle; the home page no longer shows a grid of photos just taken (several in a row is CW-12); no research is queued on save (CW-20); no schema change or new dependency.
- Nothing added to INBOX. Next eligible: CW-12 and CW-13 (stacked on `cw-11-label-confirm` once CI is green on PR #7), or CW-20 and CW-40 from `main`.

## 2026-12-01 — CW-05 Sign in with ChatGPT provider → in-review (PR #8)
- PR #7 (CW-11) had no conflict with `main`, so no repair. CW-05 was the first eligible ticket: back to `ready` with the reference at `docs/reference/siwc/README.md`, and CW-04 is done. Branch `cw-05-siwc-provider` from `main`.
- `lib/ai/chatgpt/` (host ID, loopback sign-in, dynamic registration then the issued client ID, ID token and scope checks, credential files under `DATA_DIR/credentials`, serialized rotating refresh, sign-out with revocation, a plan-usage request builder, model from `GET /v1/models`, structured errors), selectable with `AI_PROVIDER=chatgpt`. Sign-in is `npm run signin` or the host-only page `/host/signin`. `docs/SIWC_TEST.md` is the CW-06 checklist, with `npm run siwc:check` for its three requests. 252 tests in total, 117 more than `main`.
- Verified locally from a clean `npm ci`: lint, typecheck, test, build all pass; the built app was run and the host page, the start of a sign-in and the loopback listener were exercised, and the page checked at 375px. Not verified: anything against OpenAI (no real sign-in, token exchange, model list or request; that is CW-06), the host-only check behind a real Tailscale Serve, and the browser opening on macOS.
- Open points for Phil: the host-only check relies on the app listening on `127.0.0.1` (Next.js keeps a client's `X-Forwarded-For`, so on a network address the headers can be forged; confirmed here on `0.0.0.0`), so `npm start` now binds `127.0.0.1` like the launchd service; until CW-07, with one person signed in, every device uses that person's plan.
- Decisions (details in the PR): no SDK or JWT library, one new dev dependency (`tsx`); the provider never chooses between two signed-in people; first listed model unless `CHATGPT_MODEL` names a listed one; a refused JSON-schema format is dropped and retried once, a refused image or web search fails by name; 503s get two more tries; a refused token gets one refresh; `id_token_hint` is not sent; the API-key fallback is left to CW-06.
- Nothing added to INBOX. Next eligible: CW-07 (stacked on `cw-05-siwc-provider` once CI is green on PR #8), CW-12 and CW-13 (on `cw-11-label-confirm`), or CW-20 and CW-40 from `main`.

## 2026-12-01 — CW-07 Household members and phone pairing → in-review (PR #9)
- PRs #7 (CW-11) and #8 (CW-05) had no conflict with `main`, so no repair. CW-07 was the first eligible ticket (CW-05 in-review, CI green). Branch `cw-07-members-pairing`, stacked on `cw-05-siwc-provider`; PR base is `main`, so merge PR #8 first.
- A device sees nothing until it is paired with a household member. Members come from a completed Sign in with ChatGPT, or `npm run member -- add "Name"` on the stub or an API key. The host makes a one-time, ten-minute code (`/host/members` or `npm run member -- pair "Name"`); entering it at `/pair` sets a long-lived http-only session cookie tied to that member. `proxy.ts` applies one rule to every page and route: host-only paths only on the machine itself, the pairing page open, everything else needs a paired device. `getAiProvider(env, member)` uses that member's ChatGPT plan only. Devices can be unpaired from the host page. New migration `0001_members`. 288 tests in total, 36 more than the CW-05 branch.
- Verified locally from a clean `npm ci`: lint, typecheck, test, build all pass; the built app was run on the stub and the whole flow driven in a headless browser at 375px (unpaired lands on `/pair`, wrong and reused codes refused, pairing, host page 404 from the phone, unpair). Not verified: a real phone through Tailscale Serve, a real ChatGPT sign-in creating a member (CW-06), and iOS keeping the cookie for a home-screen app.
- Open points for Phil: after this merges every device, including the Mac's own browser, is asked for a pairing code on its first visit; PR #7's `/api/labels/read` calls `getAiProvider()` with no member, which keeps working on the stub but with `AI_PROVIDER=chatgpt` fails by design until it passes the member (a one-line follow-up once both are merged; the line is in `CLAUDE.md`).
- Decisions (details in the PR): pairing is a form post, so a link preview cannot spend a code; typed code, no QR (no new dependency); only hashes of codes and session tokens are stored; no rate limit on attempts (eight characters, ten minutes); sessions last 400 days and do not slide; signing out of ChatGPT keeps the member and their devices; no rename or remove-member yet; no `ALLOWED_ACCOUNTS` allow-list.
- Nothing added to INBOX. Next eligible: CW-12 and CW-13 (stacked on `cw-11-label-confirm`), or CW-20 and CW-40 from `main`.

## 2026-12-01 — CW-12 Rapid add → in-review (PR #10)
- PRs #7 (CW-11), #8 (CW-05) and #9 (CW-07) had no conflict with `main`, so no repair. CW-12 was the first eligible ticket (CW-11 in-review, CI green). Branch `cw-12-rapid-add`, stacked on `cw-11-label-confirm`; PR base is `main`, so merge PR #7 first.
- Rapid add at `/add/several`, one tap from home: one photo per bottle, each label read in the background (one at a time) while the next photo is taken, then a single check screen with a card per bottle and one "Add N bottles to the cellar". `POST /api/bottles/batch` checks every bottle, then saves them in one transaction; the same wine photographed twice becomes two bottles of one wine. The wine form fields moved to `components/WineFields.tsx`, shared with the single-bottle confirm screen. 210 tests in total, 26 more than the CW-11 branch.
- Verified locally from a clean `npm ci`: lint, typecheck, test, build all pass; the built app was run on the stub and driven in a headless browser at 375px (five photos, a reload mid-round, batch checked and saved: four wines, five bottles). Not verified: a real phone (camera reopening between shots, iOS reloading the page while the camera is open) and a real provider reading labels in the background.
- Open points for Phil: a bottle removed from a round, or a round left with "Not now", leaves its photo file on disk with no bottle (same as PR #7; nothing cleans these up yet); the label read still calls `getAiProvider()` with no member, so it needs the same one-line follow-up as PR #7 once PR #9 is merged.
- Decisions (details in the PR): up to 24 bottles a round; the batch saves all or nothing; the round is kept in the browser's session storage so a reload does not lose it, and nothing is stored on the server until the batch is added; typed details win over a label read that arrives late; an unreadable label stays in the batch to be typed in; no schema change or new dependency.
- Nothing added to INBOX. Next eligible: CW-13 (stacked on `cw-11-label-confirm`), then CW-20 and CW-40 from `main`.

## 2026-12-01 — CW-13 Manual add and edit → in-review (PR #11)
- PRs #7 (CW-11), #8 (CW-05), #9 (CW-07) and #10 (CW-12) had no conflict with `main`, so no repair. CW-13 was the first eligible ticket (CW-11 in-review, CI green). Branch `cw-13-manual-add`, stacked on `cw-12-rapid-add` (which contains CW-11); PR base is `main`, so merge PR #7, then #10, first.
- Add a bottle by typing at `/add/by-hand`, one tap from home, with a bottle count (`POST /api/wines`); edit every wine field and the number of bottles in the cellar at `/wines/:id/edit` (`PATCH /api/wines/:id`), reached from "Change this wine" after adding a bottle. Quantity checks are in `lib/wines/quantity.ts`, shared by the forms and the routes. 308 tests in total, 98 more than the CW-12 branch.
- Verified locally from a clean `npm ci`: lint, typecheck, test, build all pass; the built app was run on the stub and driven in a headless browser at 375px (empty form refused, two bottles typed in, wine edited and count lowered, still there after a reload). Not verified: a real phone.
- Open points for Phil: there is no cellar list yet (CW-30), so the edit screen is only reachable straight after adding a bottle or by its address; lowering the count on a photographed bottle leaves its image file on disk (same gap as PRs #7 and #10).
- Decisions (details in the PR): stacked on CW-12 rather than CW-11 to reuse the shared wine form and avoid a conflict; lowering the count removes bottles without logging them as drunk (the screen says so; consuming is CW-32), unphotographed and newest first; an edit that would duplicate another wine is refused, not merged; a count of zero keeps the wine; no research queued on edit; no schema change or new dependency.
- Nothing added to INBOX. Next eligible: CW-20 and CW-40 from `main`.

## 2026-12-01 — CW-20 Research pipeline → in-review (PR #12)
- PRs #7 to #11 had no conflict with `main`, so no repair. CW-20 was the first eligible ticket (CW-02 and CW-03 done). Branch `cw-20-research-pipeline`, stacked on `cw-13-manual-add` (which contains CW-11 and CW-12); PR base is `main`, so merge PR #7, then #10, then #11, first.
- Saving a new wine (confirmed label, rapid-add batch, or typed in) queues `researchWine` in the background; the result is stored as a new `research` row with who saved the wine, and the latest row is the one in force. `drinkStatus(window, today)` in `lib/research/status.ts` is the one pure function for Hold / Ready / Peak / Drink up / Past. `GET /api/wines/:id/research` returns the research, today's status and whether research is under way. 372 tests in total, 64 more than the CW-13 branch.
- Verified locally from a clean `npm ci`: lint, typecheck, test, build all pass; the built app was run on the stub and a typed-in wine had its research within a second (a known wine on rung 1, an unknown one on rung 4). Not verified: research through a real provider, and how long a real web-search request takes.
- Open points for Phil: the status thresholds are the worker's (Peak is the peak year plus or minus one; Drink up is the last year of the window, or the last two once the peak has passed; the table is in the PR); the queue lives in memory, so a wine whose research fails or that is waiting when the server stops stays unresearched until CW-21 or CW-22; the queue calls `getAiProvider()` with no member, so with `AI_PROVIDER=chatgpt` it needs the same one-line follow-up as PR #7 once PR #9 is merged.
- Decisions (details in the PR): stacked on CW-13 because nothing on `main` saves a wine; one wine researched at a time; no retry on start-up (no repeat spend on a paid provider); editing a wine does not re-research it (CW-21); coordinates from research are not stored yet (CW-40); nothing on screen yet (CW-30, CW-31); no schema change or new dependency.
- Nothing added to INBOX. Next eligible: CW-21, CW-22 and CW-30 (stacked on `cw-20-research-pipeline` once CI is green on PR #12), or CW-40 from `main`.

## 2026-12-01 — CW-21 Research anytime and override → in-review (PR #13)
- PRs #7 to #12 had no conflict with `main`, so no repair. CW-21 was the first eligible ticket (CW-20 in-review, CI green). Branch `cw-21-research-anytime`, stacked on `cw-20-research-pipeline` (which contains CW-11, CW-12 and CW-13); PR base is `main`, so merge PR #7, #10, #11, then #12, first.
- Research one wine again (`POST /api/wines/:id/research`) or the whole cellar (`POST /api/research`: every wine with a bottle in the cellar); every result is kept and the report lists them newest first. Any of the three dates can be set by hand (`PUT` / `DELETE /api/wines/:id/research/override`): it stands in for the researched date, is marked as the person's own, decides the status, and stays through later research until cleared. New screen `/wines/:id/window`, reached from the edit-wine screen: status, confidence, reason, "Research again", and the three dates. 429 tests in total, 57 more than the CW-20 branch.
- Verified locally from a clean `npm ci`: lint, typecheck, test, build all pass; the built app was run on the stub and driven in a headless browser at 375px (date set by hand, researched again and the date stayed, a date on the wrong side refused, back to the research, cellar re-run). Not verified: a real phone, and a real provider (time and cost of a whole-cellar re-run).
- Open points for Phil: the whole-cellar re-run has no button yet (no cellar screen until CW-30; API only); the re-run queue calls `getAiProvider()` with no member, so with `AI_PROVIDER=chatgpt` it needs the same one-line follow-up as PR #7 once PR #9 is merged; the queue is still in memory, so a re-run waiting when the server stops is dropped (CW-22).
- Decisions (details in the PR): no migration (a person's dates are separate rows in `research` with the existing `overridden` flag, one row per change, which also avoids a second `0001` migration colliding with PR #9); each date is the person's own or not on its own; a date being set is checked against the other dates in force, clearing is always allowed; years 1800 to 2200; "whole cellar" means wines with a bottle in the cellar; the status is a colour dot plus the word in Ink, because Amber as text on white falls short of AA (CW-30 can settle the chip); no new dependency.
- Nothing added to INBOX. Next eligible: CW-22 and CW-30 (stacked on `cw-20-research-pipeline` or on this branch), or CW-40 from `main`.

## 2026-12-01 — CW-22 Research queue → in-review (PR #14)
- PRs #7 to #13 had no conflict with `main`, so no repair. CW-22 was the first eligible ticket (CW-20 in-review, CI green). Branch `cw-22-research-queue`, stacked on `cw-21-research-anytime` (which contains CW-11, CW-12, CW-13 and CW-20); PR base is `main`, so merge PR #7, #10, #11, #12, then #13, first.
- The line of wines waiting for research is now in SQLite (`research_jobs`), so it survives a restart and carries on at server start. The worker leaves `RESEARCH_PACE_SECONDS` (default 2) between wines; pauses the whole queue on a rate limit, a spent plan, a lapsed sign-in or a provider that is not set up, then tries again by itself (or at once via `POST /api/research/resume`, or when someone asks for a wine again); and retries any other failure after 30 then 60 seconds before giving up at three tries. `GET /api/research` gives the progress, and the home screen shows "12 of 87 researched" while anything is waiting, with the reason when paused. New migration `0001_research_queue`. 455 tests in total, 26 more than the CW-21 branch.
- Verified locally from a clean `npm ci`: lint, typecheck, test, build all pass; pause, resume, retry and pacing are tested with a fake clock; the built app was run on the stub with a 3-second pace, stopped with four wines waiting and started again, and finished the round by itself (home screen checked at 375px). Not verified: a real provider (real rate-limit and sign-in errors, whether 2 seconds suits a ChatGPT plan) and a real phone.
- Open points for Phil: this migration and PR #9's are both numbered `0001`; whichever PR merges second will conflict in `drizzle/meta/_journal.json` and must have its migration generated again, not renumbered by hand (Drizzle applies by timestamp and would skip an older one). The count is per round, so wines typed in one at a time can show a smaller total than the number added. The worker still calls `getAiProvider()` with no member; each job stores who queued it, so it is a one-line follow-up once PR #9 is merged.
- Decisions (details in the PR): stacked on CW-21 because it changed the same file; failure kinds told by the error's name, so PR #8's sign-in errors are handled without depending on it; first wine after a restart runs at once; a paused wine's own screen says research is not under way; finished jobs are cleared when the next round starts; progress sits on the home screen until CW-30; no new dependency.
- Nothing added to INBOX. Next eligible: CW-30 (stacked on `cw-20-research-pipeline` or later), or CW-40 from `main`.

## 2026-12-02 — CW-30 Cellar home → in-review (PR #15)
- PRs #7 to #14 had no conflict with `main`, so no repair. CW-30 was the first eligible ticket (CW-20 in-review, CI green). Branch `cw-30-cellar-home`, stacked on `cw-22-research-queue` (which contains CW-11, CW-12, CW-13, CW-20 and CW-21); PR base is `main`, so merge PR #7, #10, #11, #12, #13, then #14, first.
- Home is now the cellar: every wine with a bottle in the cellar, most urgent first (Past, Drink up, Peak, Ready, Hold, then wines with no window yet), each with its label photo, place, bottle count, status chip, the one date that matters and the research's confidence. A "drink soon" strip of photo cards sits above the list; search as you type; filters for colour, country or region, and status; a count of the bottles and wines shown. An empty cellar keeps the welcome screen. `cellarInventory` in `lib/cellar/inventory.ts` reads the list; the order, search and filters are in `lib/cellar/list.ts`. 505 tests in total, 50 more than the CW-22 branch.
- Verified locally from a clean `npm ci`: lint, typecheck, test, build all pass; the built app was run on the stub with a 16-wine sample cellar and driven in a headless browser at 375px (no sideways page scroll, nothing to tap under 44px tall, search plus a status filter, a wine opened and the filters still there on the way back). Not verified: a real phone (the keyboard over the list, the sideways strip under a thumb), and a cellar of several hundred wines.
- Open points for Phil: "research the whole cellar again" still has no button (not in this ticket's goal; a small addition to this screen); the "Add a bottle" bar now has a Canvas background and takes about 150px at the bottom of a phone; rows run to four or five lines, so about four wines fit on a screen.
- Decisions (details in the PR): within a status the earlier drink-by year first (ready-from for Hold); "drink soon" is Past and Drink up, up to 12, hidden while searching; the chip is a colour dot on a tint with the word in Ink (Amber text on white is below AA); a row opens the edit screen until CW-31; filtering is done in the browser and kept in the page address; country and region share one select; three older tests now render the home page over an empty throwaway cellar; no schema change or new dependency.
- Nothing added to INBOX. Next eligible: CW-31 and CW-32 (stacked on `cw-30-cellar-home` once CI is green on PR #15), or CW-40 from `main`.

## 2026-12-02 — CW-31 Wine page → in-review (PR #16)
- PRs #7 to #15 had no conflict with `main`, so no repair. CW-31 was the first eligible ticket (CW-30 in-review, CI green). Branch `cw-31-wine-page`, stacked on `cw-30-cellar-home` (which contains CW-11, CW-12, CW-13, CW-20, CW-21 and CW-22); PR base is `main`, so merge PR #7, #10, #11, #12, #13, #14, then #15, first.
- A page for one wine at `/wines/:id`, opened from a cellar row: the label photo, the status chip and the one date that matters, the window as a timeline with today marked and the three dates in words under it, confidence as a word with dots, the one-line reason, a line saying what the window rests on (one per rung), source links, the bottles in the cellar and drunk, and bottle notes. A wine with no research says so and leads to the dates screen. `winePage` in `lib/wines/page.ts` reads the data; the timeline's layout is `lib/research/timeline.ts`. 537 tests in total, 32 more than the CW-30 branch.
- Verified locally from a clean `npm ci`: lint, typecheck, test, build all pass; all four rungs render from the stub fixtures and missing research is handled (component and route tests); the built app was run on the stub and driven in a headless browser at 375px (three wines researched, no sideways scroll, nothing to tap under 44px tall, a cellar row opens the page, the dates screen comes back to it). Not verified: a real phone, a real label photo on the page, and research from a real provider.
- Open points for Phil: the notes shown are the notes on bottles, and nothing writes one until CW-32, so the section reads "No notes yet" for now (the schema has no wine-level note); the page does not refresh by itself while research is under way; a wine long past its window squeezes the bar to the left of the timeline.
- Decisions (details in the PR): read-only page, with changes left to the edit and dates screens; only the two end years are labelled on the timeline, the dates are in words beneath; bar in Sky, peak dot in Burgundy, today as an Ink line with the word; the rung is said in plain words, not as a number; only http and https sources become links, opened in a new tab; dates written "2 December 2026" in the server's time zone; no schema change or new dependency.
- Nothing added to INBOX. Next eligible: CW-32 (stacked on `cw-30-cellar-home` or on this branch), or CW-40 from `main`.

## 2026-12-02 — CW-32 Mark consumed → in-review (PR #17)
- PRs #7 to #16 had no conflict with `main`, so no repair. CW-32 was the first eligible ticket (CW-30 in-review, CI green). Branch `cw-32-mark-consumed`, stacked on `cw-31-wine-page` (which contains CW-11, CW-12, CW-13, CW-20, CW-21, CW-22 and CW-30); PR base is `main`, so merge PR #7, #10, #11, #12, #13, #14, #15, then #16, first.
- The Bottles card on the wine page has "Drank a bottle": one tap marks the bottle that has been in the cellar longest as drunk, dated now, and the counts on the page and the cellar list follow. A small form then offers the day, a rating (1 to 5) and a note, all optional. "Undo" stays for ten seconds; after that each bottle in the page's "Drunk" list has "Change", which opens the same form with "Put it back in the cellar". `POST /api/wines/:id/consume` and `PATCH /api/bottles/:id`; the logic is `lib/cellar/consume.ts`. 592 tests in total, 55 more than the CW-31 branch.
- Verified locally from a clean `npm ci`: lint, typecheck, test, build all pass; consume, undo and counts are tested at the library, route and component level (the ten-second undo with a fake clock); the built app was run on the stub and driven in a headless browser at 375px (tap, undo, tap, Undo gone after ten seconds, rating and note saved, put back from the list, cellar count followed; no sideways scroll, nothing to tap under 44px tall). Not verified: a real phone (the native date picker, the keyboard over the note field).
- Open points for Phil: drinking a bottle is two taps from home (open the wine, then "Drank a bottle"), because a cellar row is already one large link; "undo from the log" is the wine page's Drunk list until the full log arrives in CW-33; undo clears the rating and note along with the date.
- Decisions (details in the PR): stacked on CW-31 because both change the wine page; the oldest bottle goes first; the day is a calendar day where the server runs, stored as midday, and saving without changing it keeps the exact time; a day later than tomorrow is refused; notes capped at 2,000 characters; no schema change, migration or new dependency.
- Nothing added to INBOX. Next eligible: CW-33 (stacked on `cw-32-mark-consumed` once CI is green on PR #17), or CW-40 from `main`.

## 2026-12-02 — CW-33 Full log and export → in-review (PR #18)
- PRs #7 to #17 had no conflict with `main`, so no repair. CW-33 was the first eligible ticket (CW-32 in-review, CI green). Branch `cw-33-full-log`, stacked on `cw-32-mark-consumed` (which contains CW-11, CW-12, CW-13, CW-20, CW-21, CW-22, CW-30 and CW-31); PR base is `main`, so merge PR #7, #10, #11, #12, #13, #14, #15, #16, then #17, first.
- A new screen `/log`, one tap from the cellar home: every bottle ever logged, in the cellar and drunk, with where the wine is from, its vintage, the days it was added and drunk, its rating and its note. Eight orders (newest first by default; by date drunk, producer, vintage, rating or place), search, and filters for cellar or drunk, colour, and country or region. "Export CSV" and "Export JSON" save the whole log as a dated file through `GET /api/log/export`; both files can be read back by `lib/log/export.ts`. 649 tests in total, 57 more than the CW-32 branch.
- Verified locally from a clean `npm ci`: lint, typecheck, test, build all pass; the export round-trips in tests for both formats (sample data, awkward text with commas, quotes and line breaks, an empty log, a real temporary database, and through the route); the built app was run on the stub and driven in a headless browser at 375px (home to the log, no sideways scroll, nothing to tap under 44px tall, narrowed and re-ordered, a wine opened and the view still there on the way back, both files downloaded). Not verified: a real phone (the download from a home-screen app on iOS), the CSV opened in Excel or Numbers, and a log of several hundred bottles.
- Open points for Phil: "undo from the log" is a log line opening the wine page, where "Change" puts a bottle back (no button on the line itself); "Back to the cellar" on a wine page goes home even when the wine was opened from the log; cells starting with `=`, `+`, `-` or `@` are written as typed, which a spreadsheet may read as a formula (the text comes only from the household; say if they should be escaped).
- Decisions (details in the PR): one line per bottle, with bottles of one wine added to the cellar on the same day sharing a line on screen; the export is always the whole log, whatever the screen is narrowed to; times in the files are ISO 8601 in UTC as stored; CSV is RFC 4180 with a byte order mark, grapes in one field; JSON uses the same column names with a format name and version; the drinking window is not in the log or the export; no label photos on the log; no schema change, migration or new dependency.
- Nothing added to INBOX. Next eligible: CW-40 from `main`, or CW-50, CW-60, CW-61 (stacked on `cw-30-cellar-home` or later) and CW-62 (stacked on `cw-33-full-log` once CI is green on PR #18).

## 2026-12-02 — Repair: PR #8 (CW-05) merged with `main`
- PR #7 (CW-11) was merged and PR #8 then conflicted with `main` in `CLAUDE.md` only (both edited the `lib/ai/` line). Merged `main` into `cw-05-siwc-provider`, kept both sides, and pushed.
- Verified locally from a clean `npm ci` on the merged branch: lint, typecheck, test (301 tests), build all pass. No ticket picked; nothing added to INBOX.

## 2026-12-02 — repair: PR #9 (CW-07) merged with `main`
- PR #7 (CW-11) merged and left PR #9 in conflict in `CLAUDE.md`. Merged `main` into `cw-07-members-pairing` (merge commit), keeping both sets of notes.
- CW-11's `/api/labels/read` now passes the member to `getAiProvider`, so with Sign in with ChatGPT a label is read on the plan of the member whose device asked; one new test. This closes the open point from the CW-07 entry.
- Verified locally from a clean `npm ci`: lint, typecheck, test (338), build all pass. PR #9 still needs PR #8 (CW-05) merged first.

## 2026-12-02 — Repair: PR #8 (CW-05) merged with `main` again
- After PRs #12, #13 and #14 were merged, PR #8 conflicted in `docs/SELF_HOST.md` only (the settings table). Merged `main` into `cw-05-siwc-provider`, kept both rows, and pushed.
- Verified locally from a clean `npm ci` on the merged branch: lint, typecheck, test (572 tests), build all pass. The research queue already sorts failures by the error names this PR adds to the seam, so nothing else needed changing. No ticket picked; nothing added to INBOX.
- Later the same day PRs #12 to #16 merged and PR #9 conflicted again (`drizzle/`, `docs/SELF_HOST.md`, the migrations test). Merged `main` again: the members migration is regenerated after main's as `0002_members`, and the research queue now asks for a provider as the member who queued the job (`created_by`); a job that names nobody gets no ChatGPT plan and the queue pauses. Verified from a clean `npm ci`: lint, typecheck, test (693), build pass, and the built app was smoke-tested (unpaired refused, pairing, paired access). Open point for Phil: jobs queued before CW-07 carry `created_by = "local"` and, with `AI_PROVIDER=chatgpt`, pause the queue until queued again by a paired member. Any other PR that adds a migration and merges first will make PR #9 conflict in `drizzle/` again.

## 2026-12-02 — CW-40 Origins → in-review (PR #19)
- PRs #8 and #9 had no conflict with `main`, so no repair. CW-40 was the first eligible ticket (CW-02 done). Branch `cw-40-origins` from `main`; nothing to merge first.
- A bundled table of 276 appellations and regions in 23 countries (`lib/origins/table.ts`) and a lookup that tries the appellation, then the region, and sees through spelling, "Sta." / "St.", other names, "AOC" / "DOCG" / "AVA" and tiers such as "1er Cru". A wine's point (`wines.lat`, `wines.lng`) is set from the table when it is saved or its place is edited; from the research's `origin` only when the table does not have the place; and wines saved earlier are filled in from the table when the server starts. No screen (CW-41 draws the map). 717 tests in total, 68 new.
- Verified locally: lint, typecheck, test, build all pass; lookup tests cover aliases including "Sta. Rita Hills" four ways; the built app was run on the stub (a wine typed as "Santa Rita Hills AVA" stored at the table's point, a region-only wine at its region, an invented place left empty, and the start-up fill after a restart). Not verified: the coordinates against a gazetteer (written from general knowledge; tests check hemisphere and agreement with the stub's 12 wines only), and research as the fallback with a real provider.
- Open points for Phil: a wine saved before this PR whose place is not in the table gets a point only when it is next researched (earlier research did not keep its coordinates); a wine with only a country gets no point from the table.
- Decisions (details in the PR): the table wins over research, so all wines of one appellation share one point for CW-41's clusters; a known country narrows the lookup ("Champagne" from the United States is not pinned to France); editing the place to one the table lacks clears the point until the next research; research never overwrites a point; "Oregon", "Washington", "Marche" and "Salta" are pinned at their best-known area; no schema change, migration or new dependency.
- Nothing added to INBOX. Next eligible: CW-41 (stacked on `cw-40-origins` once CI is green on PR #19), or CW-50, CW-60, CW-61, CW-62 from `main`.

## 2026-12-02 — CW-41 Map view → in-review (PR #20)
- PRs #8, #9 and #19 had no conflict with `main`, so no repair. CW-41 was the first eligible ticket (CW-30 done; CW-40 in-review, CI green). Branch `cw-41-map-view`, stacked on `cw-40-origins`; PR base is `main`, so merge PR #19 first.
- A new screen `/map`, one tap from the cellar home: a MapLibre map on OpenStreetMap tiles with the credit always shown; one mark per place with its bottle count, merged where marks would overlap and coming apart on a tap; tapping a place lists its wines, each opening its wine page; a switch between "In the cellar" and "Everything logged", kept in the address (`/map?show=all`). The places are also listed under the map, and wines with no point under "Not on the map yet". Pin logic is `lib/map/pins.ts`. 750 tests in total, 33 new. New dependency: `maplibre-gl` 6 (the library AGENT_OPS names); no key, schema change or migration.
- Verified locally from a clean `npm ci`: lint, typecheck, test, build all pass; the pin data function is tested, and the map renders with fixtures against a stand-in for MapLibre; the built app was run on the stub and driven in a headless browser at 375px with the real MapLibre (marks and counts, a merged mark zoomed apart, tap-through to a wine and back with the switch kept, no sideways scroll, nothing to tap under 44px, `tile.openstreetmap.org` the only outside host asked for). Not verified: real OpenStreetMap tiles (the worker's network cannot reach them; a blank stand-in tile was used, so the background has not been seen), a real phone, and the home-screen app.
- Open points for Phil: opening the map makes each phone ask OpenStreetMap for tiles directly, which shows it that phone's internet address and the area viewed, nothing about the wines (now said in `docs/SELF_HOST.md`); OpenStreetMap's tile servers are for light use, fine for a household but not for a busy public demo; an emptied cellar's home page links to the log but not the map.
- Decisions (details in the PR): marks are plain buttons, not a drawn layer (readable aloud, no fonts or sprites fetched); marks are Sky and the chosen one Burgundy; one mark per stored point, with nearby marks merged when zoomed out; the map stops at zoom 11; MapLibre's worker file is served by the app, not a CDN.
- Nothing added to INBOX. Next eligible: CW-50, CW-60, CW-61, CW-62 from `main`.

## 2026-12-02 — CW-50 What should we open? → in-review (PR #21)
- PRs #8, #9, #19 and #20 had no conflict with `main`, so no repair. CW-50 was the first eligible ticket (CW-30 and CW-03 done). Branch `cw-50-what-to-open` from `main`; nothing stacked.
- A new screen `/open`, one tap from the cellar home: the occasion, how many people and the menu in free text, then up to three wines from the cellar with a short reason each, each opening its wine page. `POST /api/recommend` asks the provider; `lib/sommelier/suggest.ts` offers it one bottle of each wine in the cellar and keeps only picks that were offered and are still there. 677 tests in total on this branch, 34 new. No schema change, migration or new dependency.
- Verified locally from a clean `npm ci`: lint, typecheck, test, build all pass; tests cover a provider that answers with consumed, invented, not-offered and repeated bottles, and a bottle opened while it was thinking; the built app was run on the stub and driven in a headless browser at 375px (home to the screen, the missing occasion named, three picks with reasons, a pick opened; no sideways scroll, nothing to tap under 44px, no outside requests). Not verified: a real AI provider, a real phone, dark mode.
- Open point for Phil: the new route calls `getAiProvider()` as on `main`; when PR #9 (CW-07) and this PR are both merged, the second one needs a one-line change so suggestions run on the plan of the member who asked.
- Decisions (details in the PR): the provider sees one bottle per wine; three picks at most whatever the guest count; preferring Peak and Drink up and leaving Hold out unless asked stays with the provider, while the app enforces that every pick is a real bottle in the cellar; the home link shows only when the cellar has bottles.
- Nothing added to INBOX. Next eligible: CW-51 (stacked on `cw-50-what-to-open` once CI is green on PR #21), or CW-60, CW-61, CW-62 from `main`.

## 2026-12-02 — CW-51 Events → in-review (PR #22)
- PRs #8, #9, #19, #20 and #21 had no conflict with `main`, so no repair. CW-51 was the first eligible ticket (CW-32 done; CW-50 in-review, CI green). Branch `cw-51-events`, stacked on `cw-50-what-to-open`; PR base is `main`, so merge PR #21 first.
- Events can be saved, changed and deleted: a name, a day, a note and the bottles opened. Screens `/events`, `/events/new`, `/events/:id`, `/events/:id/edit`, with "Events" beside "The full log" on the cellar home; routes `GET` / `POST /api/events` and `GET` / `PUT` / `DELETE /api/events/:id`; logic in `lib/events/`. Bottles are picked from the cellar (marked as drunk on the event's day when it is saved) or from those already drunk. In the log a bottle names its event and the search finds it by that name; the wine page lists the events the wine was opened at. 761 tests in total on this branch, 84 new. No schema change, migration or new dependency (the tables came with CW-02).
- Verified locally from a clean `npm ci`: lint, typecheck, test, build all pass; CRUD is tested in the logic, the routes and the screens; the built app was run on the stub with throwaway data and driven in a headless browser at 375px (save an event with bottles from the cellar and one already drunk, the event, a wine page, the log, change it, delete it; no sideways scroll, nothing to tap under 44px, no outside requests, no console errors). Not verified: a real phone, dark mode, a large cellar (the picker for wines in the cellar is a plain list of every wine).
- Open point for Phil: the CSV / JSON export does not hold events; adding them means new columns and a new format version.
- Decisions (details in the PR): an event holds drunk bottles only and a bottle belongs to one event at most; an event's day cannot be in the future (planning a dinner ahead is not this ticket); bottles taken from the cellar are the ones longest there, drunk at midday on the event's day; changing the event's day does not move its bottles' day; taking a bottle out or deleting the event leaves the bottle drunk; a bottle put back in the cellar leaves its event; the form offers the 50 most recently drunk bottles that are in no event; an event may have no bottles.
- Nothing added to INBOX. Next eligible: CW-60, CW-61, CW-62 from `main`.

## 2026-12-02 — CW-61 Demo mode → in-review (PR #23)
- PRs #8, #9, #19, #20, #21 and #22 had no conflict with `main`, so no repair. CW-60 was first in the queue, but its screenshots are "from demo data", which CW-61 makes; CW-61 was taken instead and added to CW-60's `depends_on`. Branch `cw-61-demo-mode` from `main`; nothing stacked.
- `npm run demo` starts the app on the stub provider with a sample cellar: 19 invented wines, 30 bottles in the cellar and 6 already drunk, each wine researched and one with a drink-by year set by hand. The sample is `lib/demo/cellar.ts` (years and days counted from today, so the same spread of statuses whenever it is started); `seedDemoCellar` in `lib/demo/seed.ts` writes it when the server starts with `CLOUD_WINE_DEMO=1`, and only into an empty database. The command (`scripts/demo.mjs`) uses a database of its own in the system's temporary folder, emptied at each start, whatever `DATA_DIR` and `AI_PROVIDER` say. 667 tests in total, 18 new. No schema change, migration or new dependency.
- Verified locally from a clean `npm ci`: lint, typecheck, test, build all pass; the seed is tested for the same rows on the same day in two fresh databases and for leaving an existing cellar alone; `npm run demo` was run and driven in a headless browser at 375px (cellar home, a wine page, the full log; no outside requests, no console errors). Not verified: macOS or Windows, a real phone, and that none of the invented producer names belongs to a real winery.
- Open points for Phil: the sample has no label photos and no on-screen "demo" notice; anything added during a demo is lost at the next start; when PR #19 (CW-40) is merged the seed should run before its start-up fill so the sample wines get their places, and when PR #22 (CW-51) is merged a sample event can be added.
- Decisions (details in the PR): CW-61 before CW-60; 30 bottles in the cellar plus 6 drunk so the log is not empty; the demo's data lives outside `data/` and is reset at each start; the research is written in with the sample, not queued; the sample's wines are not the stub's twelve; `next dev` rather than a build.
- Nothing added to INBOX. Next eligible: CW-60 (stacked on `cw-61-demo-mode` once CI is green on PR #23), or CW-62 from `main`.

## 2026-12-02 — CW-60 README and screenshots → in-review (PR #24)
- PRs #8, #9, #19, #20, #21, #22 and #23 had no conflict with `main`, so no repair. CW-60 was the first eligible ticket (CW-30 done; CW-61 in-review, CI green). Branch `cw-60-readme`, stacked on `cw-61-demo-mode`; PR base is `main`, so merge PR #23 first.
- README rewritten: what it is, three screenshots from the demo (cellar home, a wine's page, the full log, in `docs/screenshots/`), "Try it", a quick start with your own cellar and the three providers, how Sign in with ChatGPT is used, what works today and what is still in review. New `CONTRIBUTING.md`. `tests/readme.test.ts` checks that both documents only point at files and npm scripts that exist. 677 tests in total on this branch, 10 new. No app code, schema, migration or dependency changed.
- Verified locally from a clean `npm ci`: lint, typecheck, test, build all pass; the screenshots were taken in a headless browser at 390 by 844 against the running demo (no outside requests) and each was looked at. Not verified: how the three images sit side by side on github.com.
- Open points for Phil: the Sign in with ChatGPT section describes the design in `docs/reference/siwc/README.md` and says it is in review and untried against a real account, so it wants a pass after CW-06; the screenshots have no label photos (the sample has none); `next dev` writes an untracked `AGENTS.md` at the repository root, not committed, which could be git-ignored.
- Decisions (details in the PR): `npm run signin` and `AI_PROVIDER=chatgpt` appear only as described, never as a quick-start step, because they are not on `main`; the map, suggestions and events are listed as on their way; three phone-size screenshots in light mode, taken by hand with no screenshot script or new dependency; no code of conduct, issue templates or CLA.
- Nothing added to INBOX. Next eligible: CW-62 from `main`.

## 2026-12-02 — CW-62 Import from other apps → in-review (PR #25)
- PRs #8, #9, #19, #20, #21, #22, #23 and #24 had no conflict with `main`, so no repair. CW-62 was the only eligible ticket (CW-33 done). Branch `cw-62-import` from `main`; nothing stacked.
- A new screen `/import` ("Bring in a cellar"), linked from "Add a bottle by hand" and from under the full log: choose a CSV exported from CellarTracker or InVintory, look over what was read, then add it. `POST /api/import` reports without saving, or saves all or nothing and queues research for the new wines; `lib/import/read.ts` maps the columns and `lib/import/save.ts` finds wines already on the list and saves. The column mapping is in `docs/IMPORT.md`. 678 tests in total, 29 new, with three small sample files of invented wines. No schema change, migration or new dependency.
- Verified locally from a clean `npm ci`: lint, typecheck, test, build all pass; the built app was run on the stub with throwaway data and driven in a headless browser at 375px (the CellarTracker sample looked over and saved, the cellar home, the same file again found wholly on the list; no sideways scroll, nothing to tap under 44px, no outside requests, no console errors). Not verified: a real export from either app (CellarTracker's headings are from general knowledge; InVintory does not publish its headings, so they are matched loosely from its help page's description), a real phone, dark mode, a very large file.
- Open points for Phil: the heading line of a real export from each app would settle the mapping; after PR #9 (CW-07) the new route needs the member check, and after PR #19 (CW-40) `saveImport` should set each new wine's place from the table; a big import queues research for every new wine on whichever provider is set.
- Decisions (details in the PR): only bottles in the cellar come in (no prices, sizes, locations, notes, the other app's windows or drunk bottles); rows of the same wine in a file are added up; a wine already on the list is left alone unless a box is ticked, so a repeat import adds nothing; the producer is taken off the front of the wine's name; any other CSV with producer, wine and vintage columns is read, but a Cloud Wine log is refused; 5,000 bottles and about 2 MB a file; README left to PR #24.
- Nothing added to INBOX. Next eligible: none; every remaining ticket is in review or waits on Phil (CW-06, CW-09).

## 2026-12-02 — CW-63 Import: member check and origins → in-review (PR #26)
- PRs #8, #9, #19, #20, #21, #22, #23, #24 and #25 had no conflict with `main`, so no repair. CW-63 was the only eligible ticket (CW-07, CW-40 and CW-62 all in-review, CI green on each). Branch `cw-63-import-member-origins` is `cw-62-import` with `cw-07-members-pairing` and `cw-40-origins` merged in; PR base is `main`, so merge PRs #9, #19 and #25 first. The one conflict between them was a line each in `CLAUDE.md`; both kept.
- Audit: with CW-07's sign-in in place every page and route merged after PR #9 was opened is already behind the proxy and every route handler already asks who is calling, `/import` and `POST /api/import` included; nothing needed a fix. New `tests/auth/route-audit.test.ts` walks `app/` and `public/` and fails if an unpaired device gets anything past the proxy outside a short written-out list (pairing page and route, manifest, icons), or if a route handler called directly does not refuse one itself. `saveImport` now sets a new wine's place from the origins table. 966 tests in total on this branch, 64 new. No schema change, migration or dependency.
- Verified locally from a clean `npm ci`: lint, typecheck, test, build all pass; the audit was shown to fail for a new route with no check, for the check removed from the import route, and for the import route added to the open list (each reverted); the built app on throwaway data sent an unpaired device from `/import` and `/log` to `/pair` and answered 401 on `/api/import` and `/api/log/export`. Not verified: a real phone, a real Sign in with ChatGPT member.
- Decisions (details in the PR): stacked on all three dependencies by merging their branches; unpaired access is checked at the proxy and at each handler; pages rely on the proxy alone, as on PR #9; wines already on the list are not moved by an import.
- Nothing added to INBOX. Next eligible: none; every remaining ticket is in review or waits on Phil (CW-06, CW-09).

## 2026-12-02 — repair: PR #9 (CW-07) merged with `main` after CW-05 merged
- PR #8 (CW-05) merged and left PR #9 in conflict in `CLAUDE.md` only. Merged `main` into `cw-07-members-pairing` (merge commit), keeping the CW-07 notes. No code change.
- Verified locally from a clean `npm ci`: lint, typecheck, test (805), build all pass. PR #9 no longer waits on any other PR; its diff is now CW-07 alone.

## 2026-12-03 — CW-64 Self-host guide fixes from the first real install → in-review (PR #27)
- No worker PR was open, so no repair and nothing to stack on. CW-64 was the first `ready` ticket (no dependencies). Branch `cw-64-self-host-fixes` from `main`.
- `docs/SELF_HOST.md` rewritten for the eight points: pair before opening the app and what "Pair this device" means; the app starts at login, not when the Mac is switched on, with automatic login a numbered step; the time added to a second backup on the same day; owner-only data and backups; npm's install-scripts warning; checking and clearing an existing `tailscale serve` or Funnel configuration, and "(tailnet only)"; the iCloud Private Relay notice; `tailscale serve status` and a `curl -I` certificate check. New `lib/private-files.ts`: `DATA_DIR`, the database, photos and sign-ins are 0700 / 0600, and an older install is put right each time the database opens; the backup script does the same for its copies. 1165 tests in total, 14 new. No schema change, migration or new dependency.
- Found on the way: with npm 12, `npm ci` blocks install scripts the project does not name, and `better-sqlite3` then cannot load (reproduced with `npx npm@12 ci`). `package.json` now has an `allowScripts` block for `better-sqlite3` and `esbuild`, pinned by version, with a test that fails when a dependency bump leaves an entry behind.
- Verified locally from a clean `npm ci`: lint, typecheck, test, build all pass; the built app on a throwaway data folder made it `drwx------` with `-rw-------` files and answered `curl -I` with a redirect to `/pair`; the five permission tests fail without the change. Not verified: anything on a Mac. The Tailscale output and Private Relay wording in the guide, and the `fsevents` entry in `allowScripts` (Mac-only), are from knowledge of those tools, not a run.
- Open points for Phil: after merging, the mini's `data/` is closed by the app at its next start, but backups made before this need `chmod -R go-rwx ~/cloud-wine-backups` once (the guide says so); the first `npm ci` on the mini should print no install-scripts warning, and if it names `fsevents`, say so.
- Decisions (details in the PR): the app fixes an older install itself, touching only the folder, the database files, `photos/` and `credentials/`; an existing backup folder is left as it is and only the copies inside are closed; a drive with no permissions does not stop the app or a backup; the npm warning is silenced, not only explained; section 9 left for CW-71.
- Nothing added to INBOX. Next eligible: CW-65, stacked on `cw-64-self-host-fixes`.

## 2026-12-03 — CW-65 Confirm screen: more than one way forward → in-review (PR #28)
- PR #27 (CW-64) was open, green and clean against `main`, so no repair. CW-65 was the first `ready` ticket (no dependencies). Branch `cw-65-confirm-retake-cancel` from `cw-64-self-host-fixes`.
- The confirm screen now has "Retake photo" and "Cancel" side by side under "Add to the cellar", in the bar that stays at the bottom of the screen, and while the label is being read. Retake uploads the new photo, removes the old one and opens the confirm screen for the new one; Cancel removes the photo and goes back to the cellar. New `DELETE /api/photos/:year/:name` (paired members only, refuses a photo that belongs to a bottle) and `deletePhoto` in `lib/photos/storage.ts`; the browser's upload and discard calls are shared in `lib/photos/upload.ts`. 1182 tests in total, 17 new. No schema change, migration or new dependency.
- Verified locally from a clean `npm ci`: lint, typecheck, test, build all pass; in the demo at phone size, uploaded a label, saw the three buttons, pressed Cancel and the photo folder was empty. Not verified: on a real phone.
- Decisions (details in the PR): the new buttons use the existing quiet button look; "Not now" is removed in favour of Cancel; Cancel does not ask "are you sure"; on retake the old photo goes only after the new one is stored, and a failure to remove it does not stop the retake; photos abandoned by closing the tab are still left behind (not in this ticket).
- Nothing added to INBOX. Next eligible: CW-66, stacked on `cw-65-confirm-retake-cancel`.

## 2026-12-03 — CW-66 Research: origin and sources tidy-up → in-review (PR #29)
- PRs #27 (CW-64) and #28 (CW-65) were open, green and clean against `main`, so no repair. CW-66 was the first `ready` ticket (no dependencies). Branch `cw-66-research-origin-sources` from `cw-65-confirm-retake-cancel`.
- Sources: the model now says what each listed page is about (wine, producer, vintage, region, or location only); the mapping keeps only the first four, and a location-only page stays out even when the search cited it too. Map point: a researched point comes with its basis (producer, appellation, region) and is dropped without one; for a wine whose place is a whole state or country (`isWholeArea`) the table's entry wins, and without one only the producer's or a smaller region's point is taken. The prompt states both rules. 1216 tests in total, 34 new. No database change, migration or new dependency.
- Verified locally: lint, typecheck, test, build all pass. Not verified: against the real model; whether it fills in "about" and "basis" truthfully needs a live research run.
- Decisions (details in the PR): pages the search cited but the model did not list are kept unless plainly a coordinates page; a wine naming only a country counts as a whole area, one naming no place does not; research already stored is not rewritten, and a point already set is not moved (the "California" wine from the live test keeps its pin until its place is edited); the table's own California point is unchanged.
- Nothing added to INBOX. Next eligible: CW-67, stacked on `cw-66-research-origin-sources`.

## 2026-12-03 — CW-67 Getting around: navigation and the after-add screen → in-review (PR #30)
- PRs #27 (CW-64), #28 (CW-65) and #29 (CW-66) were open, green and clean against `main`, so no repair. CW-67 was the first `ready` ticket (no dependencies). Branch `cw-67-getting-around` from `cw-66-research-origin-sources`.
- A bar at the top of every screen: Cellar, Add, and More (what to open, the map, the log, events); left off the pairing screen and the host-only pages. `/add` with no photo is now where "Add" leads. The "Added to the cellar" screens have "See it in the cellar" beside "Add another bottle" and show the research as it lands, with no reload. The wine page and the cellar rows say "Researching…" while research is queued or running, and "The research did not work." with "Try again" when it failed. `ResearchReport.state` / `CellarWine.research` say where research stands (`lib/research/state.ts`). 1245 tests in total, 29 new. No schema change, migration or new dependency.
- Verified locally: lint, typecheck, test, build all pass; the built app on the stub with the demo cellar was driven in a headless browser at 375px (the bar on each kind of screen, More, adding a wine by hand, its window on the after-add screen, on to its page; no sideways scroll, nothing in the bar under 44px). Not verified: a real phone; a real provider, where research is slow enough for "Researching…" to be seen (the stub answers at once, so the waiting states are covered by tests only); dark mode.
- Decisions (details in the PR): the bar is at the top, because the bottom already holds the add and save buttons; words, not the wordmark; "Add" opens `/add`, one tap from the camera; the links screens already had are left, so the cellar offers the map, log and events twice; a "paused" state beside the ticket's four; "failed" lasts until the next round of research starts (keeping it longer needs a schema change).
- Open point for Phil: the built app with `CLOUD_WINE_DEMO=1` sent an unpaired browser to "Pair this device"; if `npm run demo` does the same, the README's quick look needs a pairing step or the demo needs to pair itself. Not looked into; not in this ticket.
- CI was red on the first push: a new test asked twice where it expected once on the slower runner, because the after-add card could ask once more after the answer was already in. Fixed in the component (it stops asking as soon as the answer is in), one attempt; CI is green on the second push.
- Nothing added to INBOX. Next eligible: CW-68, stacked on `cw-67-getting-around`.

## 2026-12-03 — CW-68 Research fills in what the label does not say → in-review (PR #31)
- No worker PR was open (#27 to #30 are merged), so no repair, and the branch `cw-68-research-fills-details` is from `main`. CW-68 was the first `ready` ticket (no dependencies).
- Research now reports the wine's appellation, region, country and grapes (`ResearchResult.details`). After each research they are written to the wine, only into details that are empty; what a person typed, and what an earlier research filled, is never changed. A new column, `wines.from_research` (migration `0003_wine_from_research`, additive), lists the details filled this way, and the wine page says so in one line. When a place is filled in, the table of places is asked again and its point becomes the wine's.
- Verified locally: lint, typecheck, test (82 files, 1272 tests), build all pass. Not verified: against a real model (whether it fills in the details well needs a live research run); the new line on the wine page in a browser, on a phone or in dark mode.
- Decisions (details in the PR): a detail keeps its "from research" mark until a person changes it, and saving the edit form untouched does not remove it; research never corrects a detail it filled earlier (empty the field and research again); a point already on the wine moves only when the table has the fuller place; one line for the wine on the wine page, not a tag per field; wines already researched are filled only when researched again.
- Nothing added to INBOX. Next eligible: CW-69, stacked on `cw-68-research-fills-details` while PR #31 is open.

## 2026-12-03 — daily check-in
- Queue: nothing stuck, nothing bounced; INBOX has no open question. `main` CI green. PR #31 (CW-68) open since this morning, green and clean against `main`.
- Added CW-72 (`ready`): the demo and the README quick start land on "Pair this device" although the README says no sign-in is needed (the CW-67 run's open point, confirmed in `lib/auth/access.ts`: demo mode is not looked at there). Inside roadmap phase 6; no new scope.
- Eligible now: CW-69, CW-70, CW-71, CW-72.

## 2026-12-03 — CW-69 American English throughout → in-review (PR #32)
- PR #31 (CW-68) was open, green and clean against `main`, so no repair. CW-69 was the first `ready` ticket (no dependencies). Branch `cw-69-american-english` from `cw-68-research-fills-details`.
- Every string a person can be shown, and the documents, now use American spelling ("Color", "Canceling…", "License", "Gray"), and dates read "December 3, 2026". The log export's column is `color` in the CSV and the JSON; a file with the older `colour` is still read. `tests/american-english.test.ts` fails on the common British spellings, a day-first date or `en-GB` in the strings of `app/`, `components/`, `lib/` and `scripts/` and in the prose of `docs/`, README, CONTRIBUTING and DESIGN. The three README screenshots showed "Any colour" and day-first dates, so they are retaken from the demo. 1280 tests in total, 8 new. No schema change, migration or new dependency.
- Verified locally: lint, typecheck, test, build all pass; CI is green on the PR. Not verified: a real phone.
- Decisions (details in the PR): `docs/ops/` (this log, the queue, the inbox, the standing orders) is left as it is and the test skips it, because it is written on `main` every run and still holds British spellings; names in the code and the database stay (`colour`, `WINE_COLOURS`, the `cancelled` reason code); a quoted text that is one lower-case name, and a field's name at the start of a prompt line, count as names; comments are not checked; the test covers `lib/` and `scripts/` beyond the folders the ticket names.
- Open point for Phil: the ops documents themselves (AGENT_OPS, QUEUE, RUNLOG) are still in British spelling. Say the word and a docs-only commit on `main` changes them; workers writing here from now on should use American spelling either way.
- Nothing added to INBOX. Next eligible: CW-70, stacked on `cw-69-american-english` while PR #32 is open.

## 2026-12-03 — CW-70 Clearer errors and member housekeeping → in-review (PR #33)
- PRs #31 (CW-68) and #32 (CW-69) were open, green and clean against `main`, so no repair. CW-70 was the first `ready` ticket (no dependencies). Branch `cw-70-errors-and-members` from `cw-69-american-english`.
- (1) A member with no ChatGPT sign-in is told so on the phone: label reading answers "Label reading is off for you until you sign in with ChatGPT on the computer that runs Cloud Wine", and where research is waiting on a sign-in that member reads "Research is off for you until you sign in…" (the report and the queue's progress carry `signIn: true` for them). (2) On the confirm screen a failed read is shown at the top, above the empty fields. (3) `npm run member -- remove "Name"` (`--yes` to unpair their devices too) and a Remove control on the household page that asks first while devices are paired. (4) After a ChatGPT sign-in the host pages offer "Move devices here" for a hand-added member with the same name, or the one the host's browser is paired as; `npm run member -- move "From" "To"` does the same. 1327 tests in total, 47 new. No schema change, migration or new dependency.
- Verified locally: lint, typecheck, test, build all pass; the built app on the stub was driven in the terminal and a headless browser (remove refused, then asked and removed; devices moved). Not verified: a real ChatGPT sign-in, a real phone, dark mode.
- Decisions (details in the PR): a person whose ChatGPT sign-in is still saved here cannot be removed yet (they would be added back at once), so no Remove control is shown for them; removing a person leaves the cellar and their research alone; a move goes only to a signed-in member and leaves the hand-added one to be removed separately; "just used on this host" is the member the host's browser is paired as, offered only to a signed-in member with no devices yet; `signIn` is left out of replies unless true.
- Open point for Phil: `POST /api/recommend` asks for the AI provider without saying which member is asking, so with Sign in with ChatGPT "What should we open?" answers "Suggestions are not set up on this server" for everyone. Not in this ticket; worth a small follow-up ticket. Removing a signed-in person fully (forgetting their saved sign-in) is the other candidate.
- Nothing added to INBOX. Next eligible: CW-71, stacked on `cw-70-errors-and-members` while PR #33 is open.

## 2026-12-03 — CW-71 One-command update for a self-hosted install → in-review (PR #34)
- No worker PR was open (#31 to #33 are merged), so no repair, and the branch `cw-71-update-command` is from `main`. CW-71 was the first `ready` ticket (no dependencies).
- `npm run update` (`scripts/update.mjs`): refuses when files of the app were changed, asks GitHub whether there is anything new, backs up, `git pull --ff-only`, `npm ci`, builds, restarts the launchd service if it is installed (otherwise says how), and prints the old and new commit and whether the app answered on 127.0.0.1. `docs/SELF_HOST.md` section 9 is rewritten around it, with an optional nightly agent (`deploy/macos/com.cloudwine.update.plist`, 4:15).
- Verified locally: lint, typecheck, test (87 files, 1343 tests), build all pass. The real script was also run end to end in a throwaway clone on Linux: a good update, nothing new, a version that does not build, a changed file. Not verified: anything with launchd (the restart and the nightly agent) on a Mac.
- Decisions (details in the PR): the new version is built into `.next-update` first and in place only if that works, because `next build` clears `.next` as it starts (so it builds twice); a failed install or trial build puts the code and packages back at the old commit; nothing new means no backup and no restart, so the nightly agent does not halve the backup history; untracked files do not count as local changes; a failed backup stops the update; the port asked afterwards is `PORT` or 3000.
- Open point for Phil: the restart and the nightly agent need one run on the Mac mini. After merging, `npm run update` there will not work the first time (the script arrives with this PR): do the old five lines once more, then use the command.
- Nothing added to INBOX. Next eligible: CW-72, stacked on `cw-71-update-command` while PR #34 is open.

## 2026-12-03 — CW-72 The demo and the quick start open without pairing → in-review (PR #35)
- PR #34 was open, clean against `main` and green, so no repair. CW-72 was the first `ready` ticket (no dependencies); the branch `cw-72-demo-without-pairing` is from `cw-71-update-command`, so #34 merges first.
- In demo mode only, a request from the machine itself with no session of its own is the demo's member ("Demo", with one device, "This computer"), which the demo seed writes (`lib/auth/demo.ts`). Any other device still pairs; with demo mode off nothing is different. `decideAccess` and `OPEN_TO_UNPAIRED` are untouched. The README's own-cellar quick start now adds a person and pairs before "add a bottle", and "What works today" no longer calls members, pairing, the map, events and Sign in with ChatGPT pull requests under review.
- Verified locally: lint, typecheck, test (88 files, 1367 tests), build all pass. `npm run demo` was run and asked with `curl`: the cellar and routes answer on localhost; another Host header, a forwarded address and a Tailscale header are sent to pair (401 for a route); `next start` with demo mode off still sends localhost to pair. Not verified: a real phone against a running demo, or a desktop browser.
- Decisions (details in the PR): no cookie is set, the demo's device is found by a marker no cookie can match; it also has to be in the database, which only the seed writes and only into an empty one, so a real cellar started with `CLOUD_WINE_DEMO=1` by mistake still pairs; a session paired as someone else wins; the demo member is an ordinary member on the household page.
- Open point for Phil: in demo mode another site open in the same browser could send a simple request to localhost and be taken as the demo member. It reaches sample data in a temporary folder only. Left as it is; a `Sec-Fetch-Site` check is the fix if wanted.
- Nothing added to INBOX. No `ready` ticket is left in the queue after this one.

## 2026-12-03 — no ready work
- Synced `main`. PRs #34 (CW-71) and #35 (CW-72) are open, both clean against `main`, so no repair.
- All 37 tickets are `done` except CW-71 and CW-72, which are `in-review`. No `ready` ticket; nothing claimed, nothing built, nothing added to INBOX.

## 2026-12-03 — no ready work
- Synced `main`. PRs #34 (CW-71) and #35 (CW-72) are still open, both clean against `main`, so no repair.
- No `ready` ticket: every ticket is `done` except CW-71 and CW-72, which are `in-review`. Nothing claimed, nothing built, nothing added to INBOX.

## 2026-12-03 — no ready work
- Synced `main`. PRs #34 (CW-71) and #35 (CW-72) are still open, both clean against `main`, so no repair.
- No `ready` ticket: every ticket is `done` except CW-71 and CW-72, which are `in-review`. Nothing claimed, nothing built, nothing added to INBOX.

## 2026-12-04 — CW-73 Cellar home built for a hundred bottles → in-review (PR #36)
- PRs #34 and #35 were open and clean against `main`, so no repair. CW-73 was the first `ready` ticket (no dependencies); the branch `cw-73-compact-cellar` is from `cw-72-demo-without-pairing`, so #34 and #35 merge first.
- The wordmark is in the top bar at 28px; rows are two compact lines (small photo, producer and wine with the count, then the chip, the date line and confidence) grouped under status headings with counts (`groupByStatus`); the "Drink soon" strip is about a third of its old height; the bottom bar is one 48px "Add a bottle" button, with "Add several in a row", "Type one in" and import listed on `/add`; "What should we open?" is only under More.
- Verified: lint, typecheck, test (88 files, 1374 tests), build all pass. A Playwright check at 375 by 812 against `npm run demo` found 5 full rows between the filters and the bottom bar, rows of 62–63px, every target outside the strip at least 44px, and no sideways scroll.
- Decisions (details in the PR): the place line is off the rows (still searchable); the date line can truncate on long date-and-confidence pairs; "Drink soon" kept but compact. Open point for Phil: whether to drop the strip now that Past and Drink up head the list.
- Nothing added to INBOX.

## 2026-12-04 — CW-74 The map opens on your wines → in-review (PR #37)
- PRs #34, #35 and #36 were open and clean against `main`, so there was nothing to repair. CW-74 was the first `ready` ticket (no dependencies). The branch `cw-74-map-fit` is from `cw-73-compact-cellar`, so #34–#36 merge first.
- `mapView(pins)` sets the opening view and the view after the toggle: the world, one place at zoom 6, or the box of every pin (56px padding, max zoom 6). The box crosses the date line when that is smaller. The map fits again when its tiles load or its box resizes, until a person moves it. Wines that are a whole state or country share one point per area (`wholeAreaOrigin`, `AREA_POINTS`) and are named for it in the Places list. This is for the map only and is never stored on the wine.
- Verified: lint, typecheck, test (88 files, 1389 tests) and build all pass. Playwright at 375 by 812 against the demo: US-only wines fit California, two "California" wines are one mark, and Sonoma plus Marlborough fits across the Pacific.
- Decisions (details in the PR): a wine that names only a country now gets a pin at that country's point.
- Open point for Phil: the original "whole world" view did not reproduce in the demo. If it still happens on the Mac mini, look in the Places list for a stray place.
- Nothing added to INBOX.

## 2026-12-03 — CW-75 Wording and consistency pass → in-review (PR #38)
- PRs #34 to #37 were open, green and clean against `main`, so there was nothing to repair. CW-75 was the first `ready` ticket (no dependencies). Branch `cw-75-wording` is from `cw-74-map-fit`.
- (1) Labels, counts and messages say "opened", never "drunk". The button reads "Opened a bottle", and the log's first filter is "All bottles". (2) Every screen heading is the new `components/PageHeading.tsx`, left-aligned. (3) The "Back to the cellar" links are gone. (4) The guests placeholder reads "Optional". (5) Every screen was checked scrolled at 375×812: the bar stays on top. A field or anchor scrolled into view used to stop under the sticky bar; `scroll-padding-top` fixes that. README screenshots retaken. `tests/wording.test.ts` is new. 1396 tests in total. No schema change, migration or new dependency.
- Verified locally: lint, typecheck, test and build all pass, plus a headless browser run on the demo. Not verified: a real phone, dark mode.
- Decisions (details in the PR): code names and the log's address values (`show=drunk`) stay as they are; the research prompt to the model is left alone; "Back to the start" stays; lines under a heading are left-aligned along with it.
- Nothing added to INBOX. Next eligible: CW-76, stacked on `cw-75-wording` while PR #38 is open.

## 2026-12-03 — CW-76 About this wine → in-review (PR #39)
- PRs #34 to #38 were open and clean against `main`, so there was nothing to repair. CW-76 was the first `ready` ticket (no dependencies). Branch `cw-76-about-wine` is from `cw-75-wording`.
- Research now also returns a profile written in the app's own words: style, taste, a line on the producer, and two or three foods. Each part is null when the research found nothing reliable. The prompt and the strict schema ask for it, and `profileFrom` (`lib/ai/profile.ts`) checks it. It is stored as `research.profile` (migration 0004), so researching again refreshes it. It is shown as an "About this wine" card above the drinking window and left out when there is none. Stub fixtures carry profiles and sample `sourceText`, and a test checks that no profile shares 6 words in a row with its source text. The demo cellar has profiles on 10 wines.
- Verified: lint, typecheck, test (91 files, 1425 tests) and build all pass. Playwright at 375×812 against the demo shows the card above the window with no sideways scroll. Not verified: a live model.
- Decisions (details in the PR): one sources list, kept under the drinking window; the card is hidden when there is no profile; the copy check runs in tests only, since the app never has the source pages' text.
- Nothing added to INBOX. Next eligible: CW-77, stacked on `cw-76-about-wine` while PR #39 is open.

## 2026-12-04 — CW-77 Drinking window screen: a way out after research → in-review (PR #40)
- No worker PRs were open, so there was nothing to repair. `main` had PRs #34 to #39 merged. CW-77 was the first `ready` ticket (no dependencies). Branch `cw-77-window-way-out` is from `main`.
- The fixed bar's main button on `/wines/:id/window` is "Back to the wine" while the date fields match the window in force. It becomes "Save dates" once a date is edited, with "Back to the wine" kept as a link under it. When research lands, the status line says what moved in one line ("Drink by moved from 2028 to 2029.") and the fields update in place (`windowChangeLine` in `lib/research/window-change.ts`). Saving and going back lead to `/wines/:id#drinking-window`, which is the card's new anchor on the wine page.
- Verified: lint, typecheck, test (92 files, 1435 tests) and build all pass. Playwright at 375×812 against the demo: after saving, the page lands with the card just below the top bar.
- Decisions (details in the PR): the line compares researched dates and notes when a person's own date stays; a first research still says "The research is in."; per-date "Go back to the research" stays on the screen.
- Nothing added to INBOX. Next eligible: CW-78 (CW-74 done), stacked on `cw-77-window-way-out` while PR #40 is open.

## 2026-12-04 — CW-78 Places with real depth → in-review (PR #41)
- PR #40 was open and clean against `main`, so there was nothing to repair. CW-78 was the first `ready` ticket (CW-74 is done). Branch `cw-78-place-depth` is from `cw-77-window-way-out`, so #40 merges first.
- A wine's place is now a ladder: country › region › sub-region › appellation › vineyard. Migration 0005 adds `wines.sub_region`, `wines.vineyard` and `research.grape_sources`. The table (`lib/origins/table.ts`) has 736 places, each with its parent, and 194 have an "About this place" line. The rungs a wine does not name come from the table (`lib/origins/ladder.ts`). The wine page has a "Where it comes from" card. The cellar and log filters and the map's Places list work at any rung, with counts.
- A wine labeled "California" or with another whole state or country is never given a narrower place by research. Research lists where its grapes come from instead; the list is shown on the wine page and used for the map pin.
- Verified: lint, typecheck, test (94 files, 1475 tests) and build all pass. Playwright at 375×812 against the demo: no sideways scroll, and the filter, card and map list all work. Not verified: a live model returning grape sources.
- Decisions (details in the PR): the ladder is worked out from the table, not stored; about lines cover the main places and the rest fall back to a parent's line; the log export and CellarTracker's SubRegion column are unchanged.
- Nothing added to INBOX. Next eligible: CW-79, stacked on `cw-78-place-depth` while PR #41 is open.

## 2026-12-04 — CW-79 Where each bottle sits → in-review (PR #42)
- PRs #40 and #41 were open, green and clean against `main`, so there was nothing to repair. CW-79 was the first `ready` ticket (CW-73 is done). Branch `cw-79-cabinet` is from `cw-78-place-depth`, so #40 and #41 merge first.
- Migration 0006 adds cabinets, racks (sections), rows (`across` by `depth` slots, or a bin) and `bottle_places`. Its unique index means one bottle to a slot, and a bottle that is opened loses its place. The setup screen does "19 rows of 6 and 2 of 3" in two taps, from an example or by tapping the short rows. Places read as "Middle rack, row 7, left side, second back". `/cabinet` shows one rack per screen with a tall column of rows, each tinted by status with the word. Find this bottle says what is in front. There is an optional "Where is it?" step after every way of adding ("Same shelf, next slot"), a "Where they are" card on the wine page, places on the cellar list and in What should we open?, and printable row markers.
- Verified: lint, typecheck, test (98 files, 1546 tests) and build all pass. Playwright at 375×812 against the demo: no sideways scroll, and five cellar rows are visible with place lines. Not verified: a real phone, printing.
- Decisions (details in the PR): "Walk the rack" is split out as CW-81 (`ready`, depends on CW-79); a bin is a whole row; a layout change that would leave a bottle without its place is refused, and removing a rack with bottles in it asks twice; "Opened a bottle" takes the front bottle first.
- Nothing added to INBOX. Next eligible: CW-80, stacked on `cw-79-cabinet` while PR #42 is open.

## 2026-12-04 — CW-81 Walk the rack: guided loading → in-review (PR #43)
- PRs #40 to #42 were open, green and clean against `main`, so there was nothing to repair. CW-81 was the first eligible ticket: it depends on CW-79, which is in review with green CI. Branch `cw-81-walk-rack` is from `cw-79-cabinet`, so #40 to #42 merge first.
- `/cabinet/walk` (`components/WalkTheRack.tsx`): pick a rack and a starting row, and the screen names each place in large type. It moves on by itself in loading order (`lib/cabinet/walk.ts`) and skips places that already hold a bottle. The buttons are "Take the photo", "Same wine as the last one" (no new photo or read), "Empty" and "Back one". Labels are read in the background. When a row is done the screen offers "Check row N", or "Keep going, check at the end". A thin bar shows "Row 7 of 21". The walk is kept on the phone, so it can be paused and picked up at the same place. `POST /api/cabinet/walk` (`saveWalkBottles`) saves all the bottles in their places or none of them, and refuses a taken slot, the same slot twice, or a full bin.
- Verified: lint, typecheck, test (101 files, 1580 tests) and build all pass. Playwright at 375×812 against the demo: no sideways scroll, and every button is in the fixed bar at the bottom. Not verified: a real phone camera.
- Decisions (details in the PR): a paused walk is kept on the phone, not in the database; places that already hold a bottle are skipped (re-walking a recorded rack is not covered); a bin is one stop until it is full or "Empty"; up to 150 bottles per save.
- Nothing added to INBOX. Next eligible: CW-80, stacked on `cw-81-walk-rack` while PR #43 is open.

## 2026-12-04 — CW-80 What the cellar is worth → in-review (PR #44)
- PRs #40 to #43 were open, green and clean against `main`, so there was nothing to repair. CW-80 was the first `ready` ticket (no dependencies). Branch `cw-80-cellar-value` is from `cw-81-walk-rack`, so #40 to #43 merge first.
- Migration 0007 adds `bottles.paid_cents` and `research.price` as plain added columns. Drizzle first wanted to rebuild `bottles`, which would have taken photos and places with it; a test now guards this. The confirm screen and Add by hand have an optional "What you paid". On the wine page, a "What it is worth" card shows the estimate with its confidence and sources ("Not an appraisal"), says "No price found" when research found none, and lets a person note what they paid for all bottles or one. A "Cellar value" line on the home screen leads to `/value` under More: the total, what was paid, "Worth opening soon", the most valuable wines and value by status. The export has `paid`, `estimate_low` and `estimate_high`, and older files still read.
- Verified: lint, typecheck, test (106 files, 1628 tests) and build all pass. Playwright at 375×812 against the demo: no sideways scroll on `/value`, the home screen or the wine page. Not verified: a live model returning prices.
- Decisions (details in the PR): research keeps a price only with a real source page; paid is not asked in rapid add, Walk the rack or import yet; the export gives a wine's current estimate on every one of its bottles.
- Nothing added to INBOX. Next eligible: none `ready`; workers wait on reviews of #40 to #44.

## 2026-12-04 — no ready work
- PRs #40 to #44 are open and clean against `main`, so there was nothing to repair. Every ticket in QUEUE.md is `done` or `in-review`; none is `ready`. Stopped.

## 2026-12-04 — CW-82 Several bottles from one photo → in-review (PR #45)
- PRs #40 to #44 were open and clean against `main`, so there was nothing to repair. CW-82, added by Phil today, was the first `ready` ticket (no dependencies). Branch `cw-82-several-bottles` is from `cw-80-cellar-value`, so #40 to #44 merge first.
- "How many bottles?" stepper (1 to 99, default 1) above "Add to the cellar" on the confirm screen, on each item in Add several in a row, and on Type one in. One photo with a count makes that many bottles, each with its own record of the one file, with one label read and one research job. The added screen says "3 bottles added", plus "now 5 in the cellar" when the wine was already on the list. The wine page has "Add more of this wine" (`POST /api/wines/:id/bottles`). Bottles added together go in consecutive places from the one chosen (`POST /api/bottles/places`), stopping at a taken place or the end of the row with a plain message. In Walk the rack a count moves the walk on that many places within the row. A photo can't be deleted until its last bottle is gone.
- Verified: lint, typecheck, test (109 files, 1662 tests) and build all pass. Playwright at 375×812 against the demo: the stepper shows without scrolling, both added messages are right, and there is no sideways scroll. Not verified: a real phone.
- Decisions (details in the PR): one `photos` row per bottle for a shared file (no schema change); a count stops at the end of a row; the extra bottles from a Walk the rack count are "Same wine" entries; Add more neither researches again nor copies what was paid.
- Nothing added to INBOX. Next eligible: none `ready`; workers wait on reviews of #40 to #45.

## 2026-12-04 — no ready work
- PRs #40 to #45 are open and clean against `main`, so there was nothing to repair. Every ticket in QUEUE.md is `done` or `in-review`; none is `ready`. Stopped.

## 2026-12-05 — no ready work
- PRs #40 to #45 are open and clean against `main`, so there was nothing to repair. Every ticket in QUEUE.md is `done` or `in-review`; none is `ready`. Stopped.

## 2026-12-05 — no ready work
- PRs #40 to #45 are open and clean against `main`, so there was nothing to repair. Every ticket in QUEUE.md is `done` or `in-review`; none is `ready`. Stopped.

## 2026-12-05 — no ready work
- PRs #40 to #45 are open and clean against `main`, so there was nothing to repair. Every ticket in QUEUE.md is `done` or `in-review`; none is `ready`. Stopped.

## 2026-12-05 — no ready work
- PRs #40 to #45 are open and clean against `main`, so there was nothing to repair. Every ticket in QUEUE.md is `done` or `in-review`; none is `ready`. Stopped.

## 2026-12-05 — no ready work
- No worker PRs are open (#40 to #45 are merged), so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-05 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-05 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-05 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-05 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-05 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-05 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-05 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-06 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-06 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-06 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-06 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-06 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-06 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-06 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-06 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-06 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-06 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-06 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-06 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-07 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-07 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-07 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-07 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-07 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-07 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-07 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-07 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-07 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-07 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-07 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-07 — no ready work
- No worker PRs are open, so there was nothing to repair. Every ticket in QUEUE.md is `done`; none is `ready`. Stopped.

## 2026-12-25 — CW-83 A label that will not read → done (PR #46, attended run)
- Phil asked for CW-83 to CW-85 in an attended session, merged one by one as CI goes green. Branch `cw-83-failed-reads`; merged with a merge commit.
- Retake, Read again and Remove on the confirm screen, in "Add several bottles" and in "Walk the rack"; a `reason` from `POST /api/labels/read` with plain words for each; one automatic retry, made by the phone; a log line with the provider's code and request ID and never its message; removed and replaced photos deleted. 71 new tests, 1733 in total.
- Verified locally: `npm ci`, lint, typecheck, test, build all pass; the three screens checked in demo mode at 393 by 852 with forced failures. Not verified: a real provider's failures.
- Decisions (details in the PR): 45 seconds per label read instead of 180; four reasons beyond the ticket's five; removing a photo in the walk also removes the bottles marked "Same wine" from it.

## 2026-12-25 — CW-84 Walk the rack: see where you are, and skip what is empty → done (PR #47, attended run)
- Branch `cw-84-walk-skips`, from CW-83. "Skip this place", "Skip to the other side", "Skip to the next row" and "Go to a row…", none of which records anything; the row as dots and the rack's rows as a column, both tappable; a two-line heading whose changed words flash once; a walk can start at any free place. 13 new tests, 1746 in total.
- Verified locally: `npm ci`, lint, typecheck, test, build all pass; walked a rack of 19 rows of 2 by 3 and 2 rows of 1 by 3 in demo mode at 393 by 852, and measured the layout at 375 by 812 (fits with 77px to spare).
- Decisions (details in the PR): leaving a row with unsaved bottles offers its check first; skipped places are shown by the dots, not listed; a "1 photo needs a look" link keeps a failed read in reach.

## 2026-12-25 — CW-85 Bottles already in the cellar that have no place yet → done (PR #48, attended run)
- Branch `cw-85-already-in-cellar`, from CW-84. "3 bottles not placed yet" on the home and the Cabinet screen opens `/cabinet/unplaced`; a bottle is placed in two taps from either side, with Undo; the confirm screen, "Add several bottles" and the walk ask "Which bottle is this?" and default to the one already here; the wine page says "Not placed yet"; the export has a `place` column. 22 new tests, 1768 in total.
- Verified locally: `npm ci`, lint, typecheck, test, build all pass; in demo mode at 393 by 852, placed both ways, saved a count of 3 with 1 not placed (2 added), and walked a bottle of the same wine (38 bottles before and after).
- Decisions (details in the PR): all of this applies only once a cabinet has a rack; two photos never claim the same bottle; "Add by hand" and "Add more of this wine" still always add.
- Seen: `tests/american-english.test.ts` can pass its 5-second limit when the build runs beside the tests on a busy machine; it passes alone and in CI.

## 2026-12-25 — CW-87 Provider calls that do not depend on global fetch → done (PR #49, attended run)
- Branch `cw-87-ai-fetch`, from main. `lib/ai/http.ts` (`aiFetch`, on `node:https`) carries every outbound call in `lib/ai`, sign-in and token refresh included; `tests/ai-http/guard.test.ts` keeps the global `fetch` out of `lib/ai` and `scripts`; `npm run siwc:check -- net` compares the two. "Add by hand" asks "Which bottle is this?"; the American English test has 60 seconds. 24 new tests, 1792 in total.
- Verified locally: `npm ci`, lint, typecheck, test, build all pass; `siwc:check -- net` answers HTTP 401 through both on a development Mac (Node 24); add by hand checked in demo mode at 393 by 852.
- Open: not yet run on the production Mac (Node 26), where the fault is. After `npm run update` there, `npm run siwc:check -- net` should say HTTP 401 for `aiFetch`.
- Decisions (details in the PR): a request that connects but is not answered in its own time is still "took too long"; no shared connection pool; `npm run update` asks whether the app is back over `node:http`.

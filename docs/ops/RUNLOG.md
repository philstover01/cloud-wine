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

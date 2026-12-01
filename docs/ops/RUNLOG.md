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

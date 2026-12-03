# Cloud Wine — notes for Claude Code

An open-source, self-hosted household wine cellar app. This repo is public.

Read before working:
1. [DESIGN.md](DESIGN.md) — brand and interface rules. Binding for anything visual.
2. [docs/ops/AGENT_OPS.md](docs/ops/AGENT_OPS.md) — standing orders for unattended workers: stack, run loop, decision rule, hard lines.
3. [docs/ops/QUEUE.md](docs/ops/QUEUE.md) — the ticket queue. [docs/ROADMAP.md](docs/ROADMAP.md) is the shape of the product.

## Commands
```
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```
All five must pass before a PR. `npm run dev` starts the app locally.

## Layout
- `app/` — Next.js App Router pages, layout, web manifest and icons.
- `components/` — shared UI.
- `app/globals.css` — Tailwind theme tokens copied from DESIGN.md (`bg-canvas`, `text-burgundy`, `font-display`, `text-status-ready`, …).
- `tests/` — Vitest. Tests never touch the network or a real AI provider.
- `scripts/generate-icons.mjs` — regenerates the app icons (see the header comment).
- `lib/db/` — the only place that may import `better-sqlite3` or `drizzle-orm` (enforced by `tests/db/boundary.test.ts`). Import from `@/lib/db`: `getDb()` plus repository functions that take the database as their first argument. Schema is `lib/db/schema.ts`; after changing it run `npm run db:generate` and commit the new file in `drizzle/`. Migrations apply automatically when the database is opened (at server start via `instrumentation.ts`).
- `lib/ai/` is the only place that may import an AI SDK. Get a provider with `getAiProvider()`; client components import types from `@/lib/ai/types` only.
- Adding a bottle: `components/AddBottle.tsx` (photo) → `/add?photo=…` (`components/ConfirmBottle.tsx`) → `POST /api/labels/read` → `POST /api/bottles`. Matching a label to a wine already on the list is `lib/wines/identity.ts` and `lib/cellar/confirm.ts`; field checks are `lib/wines/details.ts`, shared by the form and the route.
- Research: `lib/research/`. `drinkStatus(window, today)` in `status.ts` is the only place Hold / Ready / Peak / Drink up / Past is decided. The three save routes call `queueResearchForNewWines` (`queue.ts`: in this process, one wine at a time; CW-22 makes it durable); `pipeline.ts` runs `researchWine` and stores a new `research` row each time, and the latest row is the one in force (`getCurrentResearch`). `GET /api/wines/:id/research` returns it. In route tests, `await whenResearchIdle()` before closing the database.
- Dates set by hand: `lib/research/override.ts` (client components import the database-free half, `own-dates.ts`). A person's own dates are separate rows in `research` with `overridden` true; `listResearch` / `getLatestResearch` never return them. Read a wine's dates from `getCurrentResearch(...).window` (own dates over researched ones, with `own` saying which), not from the research row; `researchReport` in `report.ts` is the same for a screen or route. Research again with `queueResearch(db, ids, { again: true })` or `queueResearchForCellar`. Routes: `POST /api/wines/:id/research`, `PUT` / `DELETE /api/wines/:id/research/override`, `POST /api/research`; the screen is `/wines/:id/window` (`components/DrinkingWindow.tsx`).
- Cellar home: `/` (`app/page.tsx`) lists every wine with a bottle in the cellar. `cellarInventory(db, today)` in `lib/cellar/inventory.ts` reads it (one query set in `lib/db/repositories/cellar.ts`) and returns it most urgent first; the order, search, filters, "drink soon" and the filters-in-the-address helpers are in `lib/cellar/list.ts`, which has no database in it so `components/Cellar.tsx` can import it. Status chips are `components/StatusChip.tsx` (a colour dot plus the word in Ink). A row opens `/wines/:id/edit` until the wine page (CW-31) exists: change `wineAddress` in `components/Cellar.tsx`.
- Demo: `npm run demo` (`scripts/demo.mjs`) starts `next dev` with `CLOUD_WINE_DEMO=1`, the stub provider and a database of its own in the system's temporary folder, emptied at each start. `instrumentation.ts` then calls `seedDemoCellar` (`lib/demo/seed.ts`), which writes the sample cellar (`lib/demo/cellar.ts`: years and days counted from today, never fixed) and only ever into an empty database. A new screen that needs sample data gets it there.

## Rules worth repeating
- Never commit secrets, personal data, or anything under `data/`.
- Fonts are bundled from `@fontsource` packages so the app makes no requests to Google at build or run time.
- Parisienne is for the wordmark and at most one display heading per screen.

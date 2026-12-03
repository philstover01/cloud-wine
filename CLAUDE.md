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
- `lib/ai/` is the only place that may import an AI SDK (none is used: providers call `fetch`). Providers: `stub/`, `openai/` (API key), `chatgpt/` (Sign in with ChatGPT, built from `docs/reference/siwc/README.md`; credentials live under `DATA_DIR/credentials`, and nothing there may log a token). Client components import types from `@/lib/ai/types` only.
- `lib/auth/` — household members, pairing and sessions. `proxy.ts` runs `decideAccess` (in `lib/auth/access.ts`) before every page and route: host-only paths (`/host/…`, `/api/host/…`) are served only on the machine itself, the pairing page is open, everything else needs a paired device. New pages and routes are covered automatically; every route also asks who is calling with `getSignedInAccount(request)` and answers `notSignedInResponse()` to nobody. `tests/auth/route-audit.test.ts` walks `app/` and `public/` and fails if an unpaired device can reach anything outside its short `OPEN_TO_UNPAIRED` list, or if a route does not refuse one itself.
- AI requests from the app pass the member: `getAiProvider(process.env, { name: account.name, accountId: account.aiAccountId })`. With Sign in with ChatGPT, one member's plan is never used for another's request.
- `lib/auth/host.ts` — `isLoopbackRequest` for host-only pages and routes (`/host/*`, `/api/host/*`). The app sits behind a local proxy, so "from 127.0.0.1" alone is not enough; use this helper.
- `scripts/signin.ts` — `npm run signin`, the terminal sign-in (run with `tsx`).
- Adding a bottle: `components/AddBottle.tsx` (photo) → `/add?photo=…` (`components/ConfirmBottle.tsx`) → `POST /api/labels/read` → `POST /api/bottles`. Matching a label to a wine already on the list is `lib/wines/identity.ts` and `lib/cellar/confirm.ts`; field checks are `lib/wines/details.ts`, shared by the form and the route.
- Research: `lib/research/`. `drinkStatus(window, today)` in `status.ts` is the only place Hold / Ready / Peak / Drink up / Past is decided. The three save routes call `queueResearchForNewWines` (`queue.ts`: in this process, one wine at a time; CW-22 makes it durable); `pipeline.ts` runs `researchWine` and stores a new `research` row each time, and the latest row is the one in force (`getCurrentResearch`). `GET /api/wines/:id/research` returns it. In route tests, `await whenResearchIdle()` before closing the database.
- Dates set by hand: `lib/research/override.ts` (client components import the database-free half, `own-dates.ts`). A person's own dates are separate rows in `research` with `overridden` true; `listResearch` / `getLatestResearch` never return them. Read a wine's dates from `getCurrentResearch(...).window` (own dates over researched ones, with `own` saying which), not from the research row; `researchReport` in `report.ts` is the same for a screen or route. Research again with `queueResearch(db, ids, { again: true })` or `queueResearchForCellar`. Routes: `POST /api/wines/:id/research`, `PUT` / `DELETE /api/wines/:id/research/override`, `POST /api/research`; the screen is `/wines/:id/window` (`components/DrinkingWindow.tsx`).
- Cellar home: `/` (`app/page.tsx`) lists every wine with a bottle in the cellar. `cellarInventory(db, today)` in `lib/cellar/inventory.ts` reads it (one query set in `lib/db/repositories/cellar.ts`) and returns it most urgent first; the order, search, filters, "drink soon" and the filters-in-the-address helpers are in `lib/cellar/list.ts`, which has no database in it so `components/Cellar.tsx` can import it. Status chips are `components/StatusChip.tsx` (a colour dot plus the word in Ink). A row opens `/wines/:id/edit` until the wine page (CW-31) exists: change `wineAddress` in `components/Cellar.tsx`.
- Import from other apps: `/import` (`components/ImportBottles.tsx`) → `POST /api/import`. `readImport` in `lib/import/read.ts` (no database) turns a CellarTracker or InVintory CSV into wines and bottle counts; `checkImport` / `saveImport` in `lib/import/save.ts` find wines already on the list and save. A new wine gets its point on the map from the table of places, as one added by photo or by hand does. The column mapping is documented in `docs/IMPORT.md`; change both together.
- Places on the map: `lib/origins/`. `table.ts` is the bundled table of appellations and regions (no network, no key); `lookupOrigin({ appellation, region, country })` in `lookup.ts` finds the point, seeing through spelling, "St." / "Sta.", "AOC" / "DOCG" and tiers such as "1er Cru" (it has no database in it). A wine's point is `wines.lat` / `wines.lng`: set from the table when a wine is saved or its place is edited (`place.ts`), and from `researchWine`'s `origin` only when the table does not have the place. `placeWinesFromTable` fills in older wines at server start.
- Import from other apps: `/import` (`components/ImportBottles.tsx`) → `POST /api/import`. `readImport` in `lib/import/read.ts` (no database) turns a CellarTracker or InVintory CSV into wines and bottle counts; `checkImport` / `saveImport` in `lib/import/save.ts` find wines already on the list and save. The column mapping is documented in `docs/IMPORT.md`; change both together.
- Demo: `npm run demo` (`scripts/demo.mjs`) starts `next dev` with `CLOUD_WINE_DEMO=1`, the stub provider and a database of its own in the system's temporary folder, emptied at each start. `instrumentation.ts` then calls `seedDemoCellar` (`lib/demo/seed.ts`), which writes the sample cellar (`lib/demo/cellar.ts`: years and days counted from today, never fixed) and only ever into an empty database. A new screen that needs sample data gets it there.
- What should we open: `/open` (`components/WhatToOpen.tsx`) → `POST /api/recommend`. `suggestBottles` in `lib/sommelier/suggest.ts` offers the provider one bottle of each wine in the cellar and keeps only picks that were offered and are still there; the occasion is checked in `lib/sommelier/occasion.ts` (no database), shared by the form and the route.
- Events: `lib/events/`. `details.ts` checks what is typed (no database; shared by `components/EventForm.tsx` and the routes); `events.ts` saves, changes, deletes and reads them. An event holds drunk bottles only, and a bottle belongs to one event at most: bottles named from the cellar (`open`) are marked as drunk on the event's day when it is saved, and a bottle put back in the cellar leaves its event. Routes: `GET` / `POST /api/events`, `GET` / `PUT` / `DELETE /api/events/:id`; screens: `/events`, `/events/new`, `/events/:id`, `/events/:id/edit`. The log (`logBottles`) and the wine page (`winePage`) read each bottle's event through `listEventLinks`; the export does not hold events.
- Places on the map: `lib/origins/`. `table.ts` is the bundled table of appellations and regions (no network, no key); `lookupOrigin({ appellation, region, country })` in `lookup.ts` finds the point, seeing through spelling, "St." / "Sta.", "AOC" / "DOCG" and tiers such as "1er Cru" (it has no database in it). A wine's point is `wines.lat` / `wines.lng`: set from the table when a wine is saved or its place is edited (`place.ts`), and from `researchWine`'s `origin` only when the table does not have the place. `placeWinesFromTable` fills in older wines at server start.
- Map: `/map` (`app/map/page.tsx`, `components/CellarMap.tsx`). `lib/map/pins.ts` (no database, no map library) turns bottles into pins: `mapPins(bottles, "cellar" | "all")` gives one pin per point with its bottle count and wines, and `groupPins(pins, zoom)` merges pins that would overlap. `lib/map/read.ts` reads the bottles. MapLibre is imported only inside `CellarMap`'s effect, with OpenStreetMap raster tiles and DOM buttons as marks (no glyphs or sprites to fetch); its worker file is served by this app (`setWorkerUrl`). Tests replace `maplibre-gl` with a stand-in (`tests/map.test.tsx`).

## Rules worth repeating
- Never commit secrets, personal data, or anything under `data/`.
- Fonts are bundled from `@fontsource` packages so the app makes no requests to Google at build or run time.
- Parisienne is for the wordmark and at most one display heading per screen.

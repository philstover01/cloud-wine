# AGENT_OPS — standing orders for unattended workers

Cloud Wine is built by scheduled Claude Code sessions. Nobody is watching a run. This file is binding. Read it, then `DESIGN.md`, then `docs/ops/QUEUE.md`.

## The product in one paragraph
A self-hosted household wine cellar app. Photograph a bottle, AI reads the label, web research produces a drinking window with a confidence level and reasons, bottles are marked consumed, and the cellar can be browsed as a list, a log, and a map. AI runs on the signed-in user's ChatGPT plan (Sign in with ChatGPT) behind a provider seam. Public, MIT-licensed repo.

## Stack (do not change without a `blocked:human` question)
- Next.js (App Router) + TypeScript + Tailwind, npm.
- SQLite via better-sqlite3 + Drizzle ORM. Database file and label photos live under `DATA_DIR` (default `./data`, git-ignored). Migrations are files in `drizzle/` and run automatically at app start.
- All database access goes through `lib/db/` and all AI access through `lib/ai/`. Nothing else imports a database driver or an AI SDK.
- Tests: Vitest. Every ticket adds or updates tests.
- Maps: MapLibre GL with OpenStreetMap raster tiles. No API keys.
- The app is served from the owner's Mac mini, not Vercel. Do not add Vercel, Supabase, or any hosted-service dependency.

## Verification commands (all must pass before a PR)
```
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

## Run loop — one ticket per run
1. **Sync** `main`.
2. **Repair**: if you have an open PR that conflicts with `main`, merge `main` into its branch, re-verify, push. That is the whole run.
3. **Pick** the first `ready` ticket in QUEUE.md whose `depends_on` are all `done`, or `in-review` with green CI. Never pick `needs-human` or `needs-keys`.
4. **Claim**: set it to `in-progress` on `main`, commit, push.
5. **Branch**: `cw-xx-short-name`. If any worker PR is open, branch from the newest open worker PR's branch, whether or not your ticket depends on it, so open PRs always form one chain that merges in number order without conflicts. Only branch from `main` when no worker PR is open.
6. **Build** to the acceptance criteria only. Honour DESIGN.md for anything visual.
7. **Verify** with the commands above.
8. **PR**: push the branch and open a PR with `gh api repos/philstover01/cloud-wine/pulls` (title `CW-xx: …`, body: what changed, how verified, decisions made).
9. **Log**: on `main`, set the ticket to `in-review` with the PR number, append an entry to RUNLOG.md, push.
10. Stop.

Red after two fix attempts: reset the ticket to `ready` with a one-line note, log it, stop.
No eligible ticket: log "no ready work" and stop quickly.

## Decision rule
- Reversible and inside the ticket's scope: decide, and record the decision in the PR body.
- Anything else: set the ticket to `blocked:human`, write a specific question with your recommended answer in INBOX.md, commit to `main`, and take the next eligible ticket.

Always `blocked:human`: spend, new external services or accounts, secrets, anything touching real cellar data, licence changes, a product or design judgment that DESIGN.md and the ticket do not settle.

## Hard lines
- Workers never merge PRs.
- No secrets, tokens, or personal data in the repo, in logs, or in fixtures. This repo is public.
- Never commit anything under `data/`.
- Never call a real AI provider or the network in tests. Use the stub provider and fixtures in `lib/ai/stub/`.
- Sign in with ChatGPT cannot be exercised unattended. Build and test against the stub provider; leave live verification to a `needs-human` ticket.
- Do not quote or copy text from wine critics or other sources into fixtures; write original sample data.

## Git mechanics for cloud sessions
- Commit as `Claude <noreply@anthropic.com>`.
- Merge commits only (`--merge`), never squash or rebase shared branches.
- Docs-only commits to `main` (QUEUE, RUNLOG, INBOX) must not trigger full CI: keep the `paths-ignore` for `docs/**` and `*.md` in the workflow.
- Dates in QUEUE and RUNLOG are Pacific Time (the container clock is UTC).

## Statuses
`ready` · `in-progress` · `in-review` · `done` · `blocked:human` · `needs-human` · `needs-keys`

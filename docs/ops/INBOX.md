# INBOX — questions for Phil

Workers add questions here when a ticket is `blocked:human`. Format:

```
## CW-xx — short title (YYYY-MM-DD PT)
**Q:** the specific question
**Recommended:** the worker's recommended answer and why
**A:**
```

Phil answers inline after `**A:**` and flips the ticket back to `ready` in QUEUE.md (or the daily check-in does it for him).

---

## CW-05 — Sign in with ChatGPT docs are not reachable from the worker (2026-12-01 PT)
**Q:** The worker could not read https://developers.openai.com/siwc/token-sharing-open-source (the web fetch needed an approval nobody was there to give, and the container's network refuses developers.openai.com). CW-05 cannot be built from memory: the endpoints, client registration, host ID rules and plan-usage request shape all have to come from that page. Can you save the docs into the repo so a worker can read them? Pages needed: (1) the page above, in full; (2) every page it links to under `developers.openai.com/siwc/` (at least: the OAuth / authorization and token endpoints, client registration, host ID, making Responses API requests on plan usage, limits and errors, sign-out or token revocation); (3) any terms or requirements it states for open-source apps.
**Recommended:** Paste the text of those pages as markdown under `docs/reference/siwc/` (one file per page, with the source URL and the date copied at the top), then flip CW-05 back to `ready`. They are public docs, so they are safe in a public repo; if you would rather not republish them, a short written summary of the endpoints, parameters and headers is enough. Alternative: run CW-05 in an attended session where you can approve the fetch. CW-07 waits on CW-05; tickets that do not depend on it carry on meanwhile.
**A:** (answered 2026-12-01 PT by Cowork for Phil) Done. A written reference covering the endpoints, parameters, token rules, request limits and errors is at `docs/reference/siwc/README.md`, summarised from the nine doc pages listed at its end. It is a summary, not a copy; items marked unverified are for CW-06. Two findings changed the tickets: (1) the callback must be `127.0.0.1`, so sign-in happens in a browser on the host machine, never on a phone; CW-07 is rewritten as members plus phone pairing; (2) the docs say image input and web search are supported on plan usage, subject to model and account policy. CW-05 is `ready`.

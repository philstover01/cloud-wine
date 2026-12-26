# Sign in with ChatGPT — live test checklist (CW-06)

CW-05 built Sign in with ChatGPT from `docs/reference/siwc/README.md` and tested every step against mocked endpoints. Nothing has been run against OpenAI. This checklist is the live run: Phil does it once, on the Mac that runs Cloud Wine, with a browser on that same Mac.

Fill in **Result** for each step (pass / fail, and what you saw). Where live behavior differs from the reference, live behavior wins: note the difference here and in the reference.

**Never paste a token, a code or the contents of `data/credentials/` into this file or anywhere in the repo.** Request IDs and error codes are fine.

## Before you start

1. `.env.local` has `AI_PROVIDER=chatgpt`. Leave `CHATGPT_MODEL` unset.
2. `npm run build && npm start` (or the launchd service) is running.
3. Have one label photo on the Mac (a JPEG of any bottle).

Date of the test: ______  ChatGPT plan used (Plus, Pro, …): ______

## 1. First sign-in

1. Run `npm run signin`. A browser opens on ChatGPT's sign-in page.
2. Approve. The browser lands on a "Signed in" page at `http://127.0.0.1:1455/auth/callback`.
3. The terminal prints "Cloud Wine can now use the ChatGPT plan of …".
4. `npm run signin -- --list` shows your email as `signed in`.
5. `ls -l data/credentials/` shows one `.json` file with permissions `-rw-------`; `data/siwc/` holds `host-id` and `client.json`.

Check and record:

| Item | Result |
|---|---|
| The consent screen names the app "Cloud Wine" | |
| The callback returned an issued client ID (sign-in succeeded at all) | |
| The code exchange worked with `grant_type=authorization_code` (unverified in the reference) | |
| The terminal says plan usage is on (the `chatgpt.tokens.use.direct` scope was granted) | |
| Nothing that looks like a token was printed in the terminal | |

If the terminal says plan usage was **not** allowed, note it, then run `npm run signin -- --again you@example.com` and look for a plan-usage choice on the consent screen.

## 2. Host page

1. On the Mac, open http://127.0.0.1:3000/host/signin. It lists your account as signed in.
2. On a phone, open `https://<your-mac>.<tailnet>.ts.net/host/signin`. It must show "not found".

| Item | Result |
|---|---|
| Page opens on the Mac | |
| Page is "not found" from a phone over Tailscale | |

## 3. A text request

There is no screen for this yet, so use the check command from the repo folder:

```sh
npm run siwc:check -- text
```

Expected: `Provider: chatgpt.` and one pick for bottle 1 with a short reason.

If it says it could not reach ChatGPT, check the way out first. This needs no sign-in, and prints a status and the milliseconds for the app's own requests (`aiFetch`) and for Node's built-in `fetch`. The `aiFetch` line should say HTTP 401; the other is only there to compare.

```sh
npm run siwc:check -- net
```

| Item | Result |
|---|---|
| The request completed (the stream ended with `response.completed`) | |
| The first model in the account's list worked. If not: the error shown, and which `CHATGPT_MODEL` did work | |
| Strict JSON output (`text.format` json_schema) was accepted. If the request only worked on a second attempt, note it | |

## 4. A label photo (image input)

```sh
npm run siwc:check -- label /path/to/label.jpg
```

| Item | Result |
|---|---|
| Plan usage accepted the image | |
| The fields read match the label (producer, name, vintage) | |
| If refused: the exact message (look for "does not support part of this request" and the part named) | |

## 5. A research request (web search)

Use a real wine and vintage you know:

```sh
npm run siwc:check -- research "Producer" "Wine name" 2019
```

| Item | Result |
|---|---|
| Plan usage accepted the web search tool | |
| The result has a window, a rung, a confidence and a one-line reason | |
| `sources` lists real pages | |
| How long it took (the limit is three minutes) | |
| If refused: the exact message and the part named | |

## 6. Refresh

Access tokens last an hour. Either wait an hour, or force it:

1. Stop the app. Open the file in `data/credentials/` in a text editor and change `expiresAt` to a time in the past (and set `earliestRefreshAt` to `null`). Save. Do not copy anything out of the file.
2. Run `npm run siwc:check -- text` again.

| Item | Result |
|---|---|
| The request succeeded after the edit (so the refresh worked) | |
| `savedAt` and `expiresAt` in the file have moved forward | |
| What `earliestRefreshAt` looks like after a refresh: a number, a date string, or absent (its format is unverified; do not record the tokens) | |

## 7. Sign-out

1. `npm run signin -- --sign-out you@example.com`.
2. `npm run signin -- --list` shows `signed out`.
3. Run `npm run siwc:check -- text`: it must fail with a message that says to sign in again.
4. In ChatGPT settings, check whether Cloud Wine is still listed as a connected app.

| Item | Result |
|---|---|
| The terminal said ChatGPT confirmed the sign-out | |
| Requests fail afterwards with a clear "sign in again" message | |
| Cloud Wine is gone from ChatGPT's connected apps (or note that it stays listed) | |

Then sign in again (`npm run signin -- --again you@example.com`) so the app is ready to use.

| Item | Result |
|---|---|
| Signing in again reused the registration (no second "Cloud Wine" entry in ChatGPT settings) | |

## Outcome for CW-06

Live run 2026-12-03 (PT) on a Mac mini, ChatGPT Plus, Node 26.

- Sign-in (section 1): **works**. Dynamic registration, code exchange and plan-usage scope all succeeded on the first attempt.
- Text request (section 3): **works**, 3.3 seconds, first model in the account's list, strict JSON accepted.
- Image input on plan usage (section 4): **works**, 9.0 seconds. A phone photo of a label was read correctly (producer, name, vintage, color, style).
- Web search on plan usage (section 5): **works**, 41.9 seconds. Returned a window, rung 2, medium confidence, a one-line reason and four source links.
- No API-key fallback is needed for either operation.
- Not yet run by hand: host page from a phone (section 2), forced refresh (section 6), sign-out and sign-in again (section 7). Refresh will be exercised by normal use after the first hour.
- Seen in the research result, for follow-up (CW-66): for a wine whose appellation is just "California", `origin` was the geographic center of the state, and the page used to find that point was listed in `sources` beside the wine sources.
- Placeholder input ("Producer", "Wine name") was recognized as such and returned no window at rung 4, low confidence.

## What the unit tests already cover (no need to repeat by hand)

The authorize URL and its parameters, state and nonce checks, ID token signature and claims, a missing plan-usage scope, `invalid_grant` on the code exchange, two requests racing one refresh, every refresh error that means "sign in again", revocation retries, the request body rules (stream, store, no rejected fields, no system role), the model list, and each structured error in the reference.

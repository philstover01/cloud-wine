# Sign in with ChatGPT — implementation reference for Cloud Wine

A working summary, in our own words, of OpenAI's docs for ChatGPT plan usage in open-source, locally hosted apps. Written 2026-12-01 from the pages listed at the bottom. It is not a copy of those pages and may be out of date: where this file and live behaviour disagree, live behaviour wins, and CW-06 (the live test) records the difference.

Items marked **unverified** were not stated in the docs as read and must be confirmed in CW-06.

## What it is
- An OAuth 2.0 / OpenID Connect sign-in that can also grant permission to run Responses API requests on the user's ChatGPT plan.
- No client secret and no partner API key. The client is public and uses PKCE.
- Scoped by OpenAI to open-source and locally hosted apps. Paid or remotely hosted apps go through an interest form instead.
- It does not give access to the user's ChatGPT conversations.
- One user's plan must not be used for another user's requests.

## Endpoints
| Purpose | Value |
|---|---|
| Issuer | `https://auth.openai.com` |
| Discovery | `https://auth.openai.com/.well-known/openid-configuration` (read `jwks_uri` and `revocation_endpoint` from here; do not hard-code them) |
| Authorize | `https://auth.openai.com/api/accounts/authorize` (opened in the system browser) |
| Token | `POST https://auth.openai.com/api/accounts/oauth/token` (form-encoded) |
| Revocation | `POST` to the discovery document's `revocation_endpoint` (form-encoded) |
| Models | `GET https://api.openai.com/v1/models` |
| Inference | `POST https://api.openai.com/v1/responses` |

Use the public API endpoints only. Never call ChatGPT `backend-api` routes.

## Host ID (`ext_agent_host_id`)
- Required on every authorize request. Create and persist it **before** the first sign-in, one per host (for us: one for the Mac mini install).
- Stable and opaque; never an email or user ID. It is an identifier, not a credential.
- Accepted forms: `urn:ietf:params:oauth:jwk-thumbprint:…` (recommended), `urn:uuid:<uuid-v4>`, or `did:key:<key>`.
- Cloud Wine: generate a UUIDv4 once, store `urn:uuid:…` under `DATA_DIR`, reuse forever. Restarting or signing in again must not create a new one.

## First sign-in (dynamic registration)
1. Persist the host ID. Start a loopback listener. Generate fresh `state`, `nonce` and a PKCE verifier.
2. Open the authorize URL with these query parameters (URL-encode each value):
   - `client_id=dynamic_agent_client`
   - `agent_name_hint=Cloud Wine` (first registration only)
   - `ext_agent_host_id=<host id>`
   - `response_type=code`
   - `redirect_uri=http://127.0.0.1:<port>/auth/callback`
   - `scope=openid profile email offline_access resource.invoke chatgpt.tokens.use.direct`
   - `resource=https://api.openai.com/v1`
   - `state`, `nonce`
   - `code_challenge=<base64url(SHA-256(verifier)), no padding>`, `code_challenge_method=S256`
3. Callback returns `code`, `state`, the issued `client_id` (looks like `oaiapp_…`), and optionally `scope`. Validate `state`. If `error=access_denied`, stop. A first-registration callback without an issued `client_id` is a failure.
4. Exchange the code: `POST` the token endpoint, form-encoded, authorization-code grant, with `client_id` (the **issued** one), `code`, `code_verifier`, the identical `redirect_uri`, and `resource=https://api.openai.com/v1`. The literal `grant_type=authorization_code` is standard OAuth but was not shown explicitly — **unverified**. On `invalid_grant`, discard the code and restart with the retained issued client ID.
5. Token response fields: `access_token`, `refresh_token`, `id_token`, `token_type` (`Bearer`), `expires_in` (3600), `scope`, `earliest_refresh_at`.
6. Validate the ID token: signature against the JWKS, issuer, audience equals the issued client ID, expiry, `nonce` matches. Use `sub` as the account identity.
7. Confirm `chatgpt.tokens.use.direct` is in the granted scopes. Without it the person is signed in but plan usage is off: keep the sign-in, mark plan usage disabled, and offer the API-key path or a retry.
8. Store credentials.

### Redirect URI rules
- HTTP loopback on `127.0.0.1` only, never `localhost`. Example: `http://127.0.0.1:1455/auth/callback`.
- Only the port may differ between sign-ins; scheme, host and path must match exactly, and the same URI is used in the code exchange.
- Start the listener before opening the browser.

**Consequence for Cloud Wine:** the callback lands on the computer running the browser. Sign-in therefore happens in a browser **on the machine that runs the app** (the Mac mini), not on a phone. See "Design for Cloud Wine" below.

## Signing in again
Same authorize endpoint, with the saved issued `client_id`, the same host ID, fresh `state` / `nonce` / PKCE, and **without** `agent_name_hint`. Optionally `id_token_hint=<retained id token>` (may be expired) and `login_hint=<saved email>`; if both are sent they must refer to the same account. The callback may omit `client_id`; if it returns a different one, reject. Confirm the verified identity matches the selected account before replacing its credentials.

## Tokens
- Access token: 3600 seconds. Audience `https://api.openai.com/v1`. Treat its contents as opaque.
- Refresh token: 30 days, rotating. Each successful refresh returns a replacement with a fresh 30 days.
- Refresh: `POST` the token endpoint, form-encoded: `grant_type=refresh_token`, `client_id` (issued, never `dynamic_agent_client`), `refresh_token`, `resource=https://api.openai.com/v1`. Omit `scope`.
- Replace access token, expiry, scopes and refresh token together. **Serialize refreshes** per account so two requests never race a rotating token.
- If nobody uses the app for 30 days, the refresh token lapses and that person signs in again on the host.

## Storage
- One record per issued client ID and identity: issued `client_id`, `sub`, email, tokens, expiry, scopes, issuer, saved-at time.
- A local file with owner-only permissions (`0600`), written atomically. For us: under `DATA_DIR/credentials/`, git-ignored.
- Never in browser storage, source control, logs, analytics or URLs. Redact `id_token_hint` in logs.
- Never mix one registration's client ID with another's tokens.

## Sign-out
1. Stop requests for that account.
2. `POST` the revocation endpoint, form-encoded: `token=<refresh token>`, `token_type_hint=refresh_token`, `client_id=<issued>`. Success is an empty `200`, even if already invalid. Retry network errors and `5xx` with backoff.
3. Clear that account's access, refresh and ID tokens. Keep the account-to-client mapping and the host ID.
4. If revocation could not be confirmed, clear locally anyway and tell the user to disconnect the app in ChatGPT settings.

## Inference
- `POST https://api.openai.com/v1/responses` with `Authorization: Bearer <access token>` and `Content-Type: application/json`.
- `store` must be `false` and `stream` must be `true` on every request. Success means a `response.completed` event; a stream that ends without it failed. Text arrives in `response.output_text.delta`. Also handle `response.failed` and `response.incomplete`.
- With the OpenAI SDK: `apiKey` = access token, `baseURL` = `https://api.openai.com/v1`, `maxRetries: 0`.
- `input` must be an array. Use `instructions` or developer messages; system-role items are rejected.
- **Do not send:** `background`, `conversation`, `max_output_tokens`, `max_tool_calls`, `metadata`, `moderation`, `multi_agent`, `prompt`, `prompt_cache_retention`, `safety_identifier`, `temperature`, `top_logprobs`, `top_p`, `truncation`, `user`, `previous_response_id`.
- **Models:** `GET /v1/models` with the bearer token; response has a `models` array; keep entries whose `visibility` is `"list"`; use `slug` and `display_name`; keep server order; refresh when the account changes. Do not hard-code a model name. The list is not proof of access; a completed request is.
- **Images:** image and file inputs work when the selected model accepts them. This covers label reading. Confirm in CW-06.
- **Web search:** supported, subject to model and account or workspace policy. This covers research. Confirm in CW-06.
- **Supported tools:** function and custom tools.
- **Not supported:** image generation, file search, Code Interpreter, computer use, hosted MCP or connectors, `tool_search`, audio or video input, the Files upload API, transcription.

So the plan-usage provider needs its own request builder: the API-key provider's requests may include fields that are rejected here.

## Errors
Structured errors on Responses (check `error.code`):
| Code | Status | Do this |
|---|---|---|
| `subscription_sharing_user_not_eligible` | 403 | Explain; do not retry or loop through sign-in |
| `subscription_sharing_usage_limit_exceeded` | 429 | Pause plan requests; point to ChatGPT settings → Usage; do not guess a reset time |
| `subscription_sharing_usage_unavailable` | 503 | Keep credentials; retry later with bounded backoff |
| `subscription_sharing_unsupported_capability` | 400 | Read `error.param`, remove the unsupported item; do not resend the same body |
| `subscription_sharing_route_not_supported` | 403 | Wrong method or endpoint |
| `subscription_sharing_invalid_user` | 401 | Log the request ID; only ask for sign-in again after a terminal refresh error |
| `chatpass_v2_scope_not_authorized`, `chatpass_v2_invalid_authorization_context` | 403 | Grant or client configuration problem; do not retry |
| `subscription_sharing_user_unavailable` | 503 | Keep credentials; bounded backoff |

- Usage-limit failures can also arrive mid-stream as `response.failed` with the two `usage_` codes above.
- Before a stream opens, plain `401` / `403` / `503` may come with a `{"detail": "…"}` body that is diagnostic text only, with no stable code.
- Refresh errors that mean "sign in again on the host": `invalid_grant`, `invalid_refresh_token`, `token_expired`, `refresh_token_expired`, `refresh_token_invalidated`, `refresh_token_reused`. Clear the unusable tokens and repeat OAuth with the saved issued client ID. `invalid_client` means the client configuration is wrong.
- OpenAI does not notify the app when a user disconnects it in ChatGPT settings; discover it from a failed request or refresh. Never delete credentials for a temporary network failure.

The research queue (CW-22) must treat `429` usage-limit as "pause and show why", not as a retryable error.

## Design for Cloud Wine
1. **Sign-in is a host action.** Provide `npm run signin` (and an equivalent page served only to `127.0.0.1`) that runs the loopback flow in a browser on the machine running the app. Each household member does this once on the Mac mini. Phones never perform OAuth.
2. **Members.** Each completed sign-in creates or updates a household member (keyed by issued client ID and `sub`), with their own credential file.
3. **Phone access is a separate, app-level login.** Because OAuth cannot complete on a phone, phones pair to a member: the host shows a one-time pairing code or link for a member; opening it on a phone sets a long-lived, http-only session cookie tied to that member. No pairing, no access.
4. **Whose plan.** Every AI request uses the tokens of the member whose device made the request. Background research runs under the member who queued it. Never fall back to another member's tokens; if that member's plan is unavailable, pause and say so.
5. **Fallback.** If plan usage is disabled or refused for an operation, the API-key provider may be used when a key is configured; otherwise show a clear message.

## Source pages (read 2026-12-01)
- https://developers.openai.com/siwc/token-sharing-open-source
- https://developers.openai.com/siwc/token-sharing-open-source/sign-in
- https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions
- https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference
- https://developers.openai.com/siwc/token-sharing-open-source/token-reference
- https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery
- https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations
- https://developers.openai.com/siwc/token-sharing-open-source/self-hosted-vms
- https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server
- Terms: https://openai.com/policies/sign-in-with-chatgpt-terms/

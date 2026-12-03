/**
 * Sign in with ChatGPT: fixed values from docs/reference/siwc/README.md.
 * The JWKS and revocation addresses are not here on purpose: they are read
 * from the discovery document.
 */
export const ISSUER = "https://auth.openai.com";
export const DISCOVERY_URL = `${ISSUER}/.well-known/openid-configuration`;
export const AUTHORIZE_URL = `${ISSUER}/api/accounts/authorize`;
export const TOKEN_URL = `${ISSUER}/api/accounts/oauth/token`;
export const API_BASE_URL = "https://api.openai.com/v1";
/** The `resource` parameter, and the audience of the access token. */
export const RESOURCE = API_BASE_URL;

/** The client ID used once, for dynamic registration. Never for token requests. */
export const DYNAMIC_CLIENT_ID = "dynamic_agent_client";
export const AGENT_NAME_HINT = "Cloud Wine";

export const PLAN_USAGE_SCOPE = "chatgpt.tokens.use.direct";
export const SCOPES = ["openid", "profile", "email", "offline_access", "resource.invoke", PLAN_USAGE_SCOPE] as const;

/** Loopback on 127.0.0.1 only, never "localhost". Only the port may vary. */
export const REDIRECT_HOST = "127.0.0.1";
export const REDIRECT_PATH = "/auth/callback";
export const DEFAULT_REDIRECT_PORT = 1455;

export function redirectUri(port: number): string {
  return `http://${REDIRECT_HOST}:${port}${REDIRECT_PATH}`;
}

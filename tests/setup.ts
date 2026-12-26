import "@testing-library/jest-dom/vitest";
import https from "node:https";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// The research queue paces itself in real use; tests do not wait between wines.
process.env.RESEARCH_PACE_SECONDS ??= "0";

// Provider calls go out through node:https (lib/ai/http.ts), so stubbing the global
// fetch does not catch them. A test that forgets its stand-in fails here, not on the network.
const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);
const realRequest = https.request;
https.request = ((...args: Parameters<typeof https.request>) => {
  const [to] = args as unknown[];
  const host = to instanceof URL ? to.hostname : typeof to === "string" ? new URL(to).hostname : ((to as https.RequestOptions).hostname ?? (to as https.RequestOptions).host ?? "localhost");
  if (!LOOPBACK.has(host ?? "")) throw new Error(`Tests never touch the network: ${host}`);
  return realRequest(...args);
}) as typeof https.request;

afterEach(() => {
  cleanup();
});

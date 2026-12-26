import type { AiFetch } from "@/lib/ai/http";

/** Longer than either way's own time to connect (about 10 seconds), so each can say what went wrong itself. */
const LIMIT_MS = 20_000;

/** A short code for a failure. `fetch` hides its own one level down, in `cause`. */
function failureCode(error: unknown): string {
  for (let at = error, depth = 0; at instanceof Error && depth < 3; at = at.cause, depth += 1) {
    const { code } = at as { code?: unknown };
    if (typeof code === "string") return code;
  }
  return error instanceof Error ? error.name : "failed";
}

/**
 * One GET with no credentials through each way of sending it, one after the
 * other, printing the status (or what went wrong) and the milliseconds.
 * Answers whether each one got a reply; any status counts.
 */
export async function netCheck(
  url: string,
  ways: { name: string; send: AiFetch }[],
  { log = console.log, limitMs = LIMIT_MS }: { log?: (line: string) => void; limitMs?: number } = {},
): Promise<boolean[]> {
  log(`GET ${url}, with no sign-in (HTTP 401 is a good answer), on Node ${process.version}:`);
  const answered: boolean[] = [];
  for (const { name, send } of ways) {
    const started = performance.now();
    const took = () => `${Math.round(performance.now() - started)} ms`;
    try {
      const response = await send(url, { signal: AbortSignal.timeout(limitMs) });
      log(`  ${name}: HTTP ${response.status} in ${took()}`);
      await response.body?.cancel();
      answered.push(true);
    } catch (error) {
      log(`  ${name}: no answer (${failureCode(error)}) after ${took()}`);
      answered.push(false);
    }
  }
  return answered;
}

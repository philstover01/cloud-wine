/**
 * The one way out to an AI provider: `aiFetch`, a small stand-in for `fetch`
 * built on `node:https`.
 *
 * On the Mac mini that runs Cloud Wine (Node 26), the global `fetch` timed out
 * connecting to api.openai.com every time, while `https.get` to the same
 * address answered at once (CW-87). So nothing under `lib/ai` or `scripts`
 * calls the global one; `tests/ai-http/guard.test.ts` keeps it that way, and
 * `npm run siwc:check -- net` compares the two on a given machine.
 *
 * What it does: HTTP/1.1, a new connection for each request, a string or
 * bytes as the body, an AbortSignal, and a reply that can be read as it
 * arrives. What it leaves out: redirects are handed back, never followed (a
 * token is not carried to another address), and replies are not decompressed
 * (none are asked for compressed).
 *
 * Nothing here logs, and no error carries a header, a body or an address.
 */
import http from "node:http";
import https from "node:https";

export const CONNECT_TIMEOUT_MS = 10_000;

export type AiFetchInit = {
  method?: string;
  headers?: HeadersInit;
  body?: BodyInit | null;
  signal?: AbortSignal | null;
};

/** What the providers need of a fetch. The global one fits it too, and so do the stand-ins in tests. */
export type AiFetch = (url: string | URL, init?: AiFetchInit) => Promise<Response>;

/**
 * The provider could not be reached, did not accept a connection in time, or
 * the connection broke. An abort is not one of these: as with `fetch`, that
 * rejects with the signal's own reason (a `TimeoutError` for a time limit).
 */
export class AiConnectionError extends Error {
  constructor(
    message: string,
    /** "connect_timeout", "connection_lost", or the system's own code ("ECONNREFUSED"). */
    readonly code: string,
  ) {
    super(message);
    this.name = "AiConnectionError";
  }
}

const systemCode = (error: unknown): string => {
  const code = error instanceof Error ? (error as NodeJS.ErrnoException).code : undefined;
  return typeof code === "string" && /^\w{1,60}$/.test(code) ? code : "failed";
};

function bodyBytes(body: BodyInit | null | undefined): string | Uint8Array | null {
  if (body === null || body === undefined) return null;
  if (typeof body === "string" || body instanceof Uint8Array) return body;
  throw new TypeError("aiFetch sends a string or bytes only.");
}

/** Statuses whose reply has no body; `Response` refuses to be given one. */
const NO_BODY = new Set([204, 205, 304]);

export function createAiFetch({ connectTimeoutMs = CONNECT_TIMEOUT_MS }: { connectTimeoutMs?: number } = {}): AiFetch {
  return async (input, init = {}) => {
    const url = new URL(input);
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new TypeError("aiFetch needs an https or http address.");
    const secure = url.protocol === "https:";
    const { signal } = init;
    signal?.throwIfAborted();

    const body = bodyBytes(init.body);
    const headers = new Headers(init.headers);
    if (!headers.has("accept")) headers.set("accept", "*/*");
    headers.set("accept-encoding", "identity");
    if (body !== null) headers.set("content-length", String(Buffer.byteLength(body)));

    return new Promise<Response>((resolve, reject) => {
      const request = (secure ? https : http).request(url, {
        method: init.method ?? "GET",
        headers: Object.fromEntries(headers),
        // No shared pool: a connection that has gone stale is never used again.
        agent: false,
      });

      const timer = setTimeout(
        () => request.destroy(new AiConnectionError("No connection was made in time.", "connect_timeout")),
        connectTimeoutMs,
      );
      const connected = () => clearTimeout(timer);
      request.once("socket", (socket) => socket.once(secure ? "secureConnect" : "connect", connected));

      // Set once the reply has started, when an abort has to reach whoever is reading it.
      let failBody: ((reason: unknown) => void) | null = null;
      const abort = () => {
        reject(signal?.reason);
        failBody?.(signal?.reason);
        request.destroy();
      };
      signal?.addEventListener("abort", abort, { once: true });

      request.once("close", () => {
        connected();
        signal?.removeEventListener("abort", abort);
      });
      // Stays for the life of the request, so a late error is never an uncaught one.
      request.on("error", (error) =>
        reject(error instanceof AiConnectionError ? error : new AiConnectionError("The connection failed.", systemCode(error))),
      );

      request.once("response", (reply) => {
        connected();
        const status = reply.statusCode ?? 0;
        try {
          const replyHeaders = new Headers();
          for (let i = 0; i < reply.rawHeaders.length; i += 2) replyHeaders.append(reply.rawHeaders[i], reply.rawHeaders[i + 1]);
          let stream: ReadableStream<Uint8Array> | null = null;
          if (NO_BODY.has(status)) reply.resume();
          else [stream, failBody] = streamOf(reply);
          resolve(new Response(stream, { status, statusText: reply.statusMessage, headers: replyHeaders }));
        } catch {
          // A status or header no `Response` can hold.
          reject(new AiConnectionError("The reply could not be read.", "bad_reply"));
          request.destroy();
        }
      });

      request.end(body ?? undefined);
    });
  };
}

/** The reply as a web stream, read no faster than it is taken, and a way to fail it from outside. */
function streamOf(reply: http.IncomingMessage): [ReadableStream<Uint8Array>, (reason: unknown) => void] {
  let settled = false;
  let fail: (reason: unknown) => void = () => undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      fail = (reason) => {
        if (settled) return;
        settled = true;
        controller.error(reason);
      };
      const lost = () => fail(new AiConnectionError("The connection was lost before the reply finished.", "connection_lost"));
      reply.on("data", (chunk: Buffer) => {
        if (settled) return;
        controller.enqueue(new Uint8Array(chunk));
        if ((controller.desiredSize ?? 0) <= 0) reply.pause();
      });
      reply.once("end", () => {
        if (settled) return;
        settled = true;
        controller.close();
      });
      reply.on("error", lost);
      // Closed without an end: the other side went away part-way through.
      reply.once("close", lost);
    },
    pull() {
      reply.resume();
    },
    cancel() {
      settled = true;
      reply.destroy();
    },
  });
  return [stream, (reason) => fail(reason)];
}

/** `fetch` for provider calls. See the top of this file. */
export const aiFetch: AiFetch = createAiFetch();

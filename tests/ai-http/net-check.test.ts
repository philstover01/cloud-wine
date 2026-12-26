// @vitest-environment node
import http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { netCheck } from "../../scripts/net-check";
import { appAnswers } from "../../scripts/update.mjs";

const URL_ = "https://api.example.com/v1/models";

describe("npm run siwc:check -- net", () => {
  it("prints a status and the milliseconds for each way, and sends no credentials", async () => {
    const lines: string[] = [];
    const sent: unknown[] = [];
    const answered = await netCheck(
      URL_,
      [
        { name: "aiFetch", send: async (url, init) => (sent.push([url, init?.headers, init?.body]), new Response("{}", { status: 401 })) },
        {
          name: "global fetch",
          send: async () => {
            throw new TypeError("fetch failed", { cause: Object.assign(new Error("Connect Timeout Error"), { code: "UND_ERR_CONNECT_TIMEOUT" }) });
          },
        },
      ],
      { log: (line) => lines.push(line) },
    );
    expect(answered).toEqual([true, false]);
    expect(sent).toEqual([[URL_, undefined, undefined]]);
    expect(lines[1]).toMatch(/^ {2}aiFetch: HTTP 401 in \d+ ms$/);
    expect(lines[2]).toMatch(/^ {2}global fetch: no answer \(UND_ERR_CONNECT_TIMEOUT\) after \d+ ms$/);
  });

  it("does not wait for ever", async () => {
    const lines: string[] = [];
    const never = (_url: string | URL, init?: { signal?: AbortSignal | null }) =>
      new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)));
    // Something to keep the process alive: a signal's own timer does not.
    const alive = setInterval(() => undefined, 10);
    expect(await netCheck(URL_, [{ name: "aiFetch", send: never }], { log: (line) => lines.push(line), limitMs: 30 })).toEqual([false]);
    clearInterval(alive);
    expect(lines[1]).toContain("no answer (TimeoutError)");
  });
});

describe("npm run update asking whether the app is back", () => {
  it("counts any reply, a redirect included, and nothing listening as no", async () => {
    const server = http.createServer((_request, reply) => void reply.writeHead(307, { location: "/pair" }).end());
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    const { port } = server.address() as AddressInfo;
    expect(await appAnswers(port)).toBe(true);
    await new Promise((done) => server.close(done));
    expect(await appAnswers(port)).toBe(false);
  });
});

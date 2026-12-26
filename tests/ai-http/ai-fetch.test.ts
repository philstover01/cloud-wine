// @vitest-environment node
import http from "node:http";
import https from "node:https";
import net, { type AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AiError, AiTimeoutError } from "@/lib/ai";
import { createChatGptProvider } from "@/lib/ai/chatgpt";
import { listModels } from "@/lib/ai/chatgpt/models";
import { AiConnectionError, type AiFetch, aiFetch, createAiFetch } from "@/lib/ai/http";
import { createOpenAiProvider } from "@/lib/ai/openai";
import { readFailLogLine, readFailReason } from "@/lib/labels/failure";
import { completed, saveAccount, tempDataDir } from "../ai-chatgpt/helpers";

// Every server here is on this machine's loopback address: nothing reaches the network.

const open: (http.Server | net.Server)[] = [];
const sockets = new Set<net.Socket>();
afterEach(async () => {
  vi.restoreAllMocks();
  const closed = open.splice(0).map((server) => new Promise((done) => server.close(done)));
  for (const socket of sockets) socket.destroy();
  sockets.clear();
  await Promise.all(closed);
});

const listen = async (server: http.Server | net.Server) => {
  open.push(server);
  server.on("connection", (socket: net.Socket) => sockets.add(socket.on("error", () => undefined)));
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  return `127.0.0.1:${(server.address() as AddressInfo).port}`;
};
const serve = async (handler: http.RequestListener) => `http://${await listen(http.createServer(handler))}`;
/** An address nothing listens on. */
const closedAddress = async () => {
  const server = net.createServer();
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const { port } = server.address() as AddressInfo;
  await new Promise((done) => server.close(done));
  return `http://127.0.0.1:${port}`;
};
const caught = (work: Promise<unknown>) => work.then(() => null, (error: unknown) => error);
const readAll = async (request: http.IncomingMessage) => {
  const parts: Buffer[] = [];
  for await (const part of request) parts.push(part as Buffer);
  return Buffer.concat(parts);
};

const TOKEN = "sample-token-1";
const jpeg = { data: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), mediaType: "image/jpeg" };
const LABEL = JSON.stringify({ producer: "Hollow Oak", name: "Estate Red", vintage: 2020, appellation: null, region: null, country: null, grapes: [], colour: "red", style: "still" });

describe("aiFetch", () => {
  it("sends the method, headers and body, and answers with a standard Response", async () => {
    const seen: { method?: string; version: string; headers: http.IncomingHttpHeaders; body: Buffer }[] = [];
    const base = await serve(async (request, reply) => {
      seen.push({ method: request.method, version: request.httpVersion, headers: request.headers, body: await readAll(request) });
      reply.writeHead(201, "Made", { "content-type": "application/json", "set-cookie": ["a=1", "b=2"] });
      reply.end(JSON.stringify({ made: "é" }));
    });

    const response = await aiFetch(`${base}/v1/things?x=1`, { method: "POST", headers: { Authorization: `Bearer ${TOKEN}` }, body: "Rosé" });
    expect(response).toBeInstanceOf(Response);
    expect([response.status, response.statusText, response.ok]).toEqual([201, "Made", true]);
    expect(response.headers.getSetCookie()).toEqual(["a=1", "b=2"]);
    expect(await response.json()).toEqual({ made: "é" });
    expect(seen[0]).toMatchObject({ method: "POST", version: "1.1", headers: { authorization: `Bearer ${TOKEN}`, "content-length": "5" } });
    expect(seen[0].body.toString()).toBe("Rosé");

    await aiFetch(new URL(base), { method: "PUT", body: Buffer.from([0, 255, 7]) });
    expect([...seen[1].body]).toEqual([0, 255, 7]);
    await aiFetch(base);
    expect(seen[2]).toMatchObject({ method: "GET" });
    expect(seen[2].headers).not.toHaveProperty("content-length");
  });

  it("hands over the reply as it arrives", async () => {
    let finish = () => {};
    const base = await serve((_request, reply) => {
      reply.write("first");
      finish = () => reply.end("second");
    });
    const reader = (await aiFetch(base)).body!.getReader();
    const text = new TextDecoder();
    // The server has not finished, and will not until the first part has been read.
    expect(text.decode((await reader.read()).value)).toBe("first");
    finish();
    expect(text.decode((await reader.read()).value)).toBe("second");
    expect((await reader.read()).done).toBe(true);
  });

  it("reads a long reply whole", async () => {
    const long = Buffer.alloc(3_000_000, "wine ");
    const base = await serve((_request, reply) => void reply.end(long));
    expect(Buffer.from(await (await aiFetch(base)).arrayBuffer()).equals(long)).toBe(true);
  });

  it("does not follow a redirect", async () => {
    const paths: (string | undefined)[] = [];
    const base = await serve((request, reply) => {
      paths.push(request.url);
      reply.writeHead(302, { location: "/elsewhere" }).end();
    });
    const response = await aiFetch(`${base}/start`, { headers: { authorization: `Bearer ${TOKEN}` } });
    expect([response.status, response.headers.get("location")]).toEqual([302, "/elsewhere"]);
    expect(paths).toEqual(["/start"]);
  });

  it("copes with a reply that has no body", async () => {
    const base = await serve((_request, reply) => void reply.writeHead(204).end());
    const response = await aiFetch(base);
    expect([response.status, response.body]).toEqual([204, null]);
  });

  it("stops when the signal says so: before, while waiting, and part-way through the reply", async () => {
    const base = await serve((request, reply) => {
      if (request.url === "/slow-body") reply.write("some");
    });
    expect(await caught(aiFetch(base, { signal: AbortSignal.abort(new Error("Never mind")) }))).toMatchObject({ message: "Never mind" });
    expect(await caught(aiFetch(base, { signal: AbortSignal.timeout(40) }))).toMatchObject({ name: "TimeoutError" });
    const response = await aiFetch(`${base}/slow-body`, { signal: AbortSignal.timeout(150) });
    expect(await caught(response.text())).toMatchObject({ name: "TimeoutError" });
  });

  it("says when nothing can be reached, without the address or a token", async () => {
    const base = await closedAddress();
    const error = await caught(aiFetch(base, { headers: { authorization: `Bearer ${TOKEN}` } }));
    expect(error).toBeInstanceOf(AiConnectionError);
    expect(error).toMatchObject({ code: "ECONNREFUSED" });
    expect(JSON.stringify([String(error), (error as Error).stack, error])).not.toMatch(/127\.0\.0\.1|sample-token/);
  });

  it("gives up connecting after its own time limit, 10 seconds unless told otherwise", async () => {
    // It accepts the connection and then never answers the TLS greeting.
    const address = await listen(net.createServer());
    const error = await caught(createAiFetch({ connectTimeoutMs: 60 })(`https://${address}/`));
    expect(error).toBeInstanceOf(AiConnectionError);
    expect(error).toMatchObject({ code: "connect_timeout" });
    // Once connected, that limit no longer counts.
    const base = await serve((_request, reply) => void setTimeout(() => reply.end("late"), 150));
    expect(await (await createAiFetch({ connectTimeoutMs: 60 })(base)).text()).toBe("late");
  });

  it("says when the connection breaks part-way through the reply", async () => {
    const base = await serve((_request, reply) => {
      reply.writeHead(200, { "content-length": "100" });
      reply.write("part", () => reply.destroy());
    });
    const response = await aiFetch(base);
    expect(await caught(response.text())).toMatchObject({ name: "AiConnectionError", code: "connection_lost" });
  });

  it("uses node:https for an https address, with a connection of its own", async () => {
    const sent = vi.spyOn(https, "request").mockImplementation(() => {
      throw new Error("stop here");
    });
    await caught(aiFetch("https://api.example.com/v1/models"));
    expect(sent.mock.calls[0].slice(0, 2)).toMatchObject([new URL("https://api.example.com/v1/models"), { method: "GET", agent: false }]);
  });

  it("refuses a body or an address it cannot send", async () => {
    expect(await caught(aiFetch("http://127.0.0.1:1/", { method: "POST", body: new FormData() }))).toBeInstanceOf(TypeError);
    expect(await caught(aiFetch("file:///etc/hosts"))).toBeInstanceOf(TypeError);
  });
});

describe("the providers on aiFetch", () => {
  const openAi = (base: string, fetch?: AiFetch) => createOpenAiProvider({ env: { OPENAI_API_KEY: TOKEN, OPENAI_BASE_URL: base }, fetch });
  /** The ChatGPT provider signed in, with every request sent to `base` instead of OpenAI. */
  async function chatGpt(base: string, send: AiFetch = aiFetch) {
    const dataDir = tempDataDir();
    await saveAccount(dataDir, { accessToken: TOKEN, expiresAt: "2099-01-01T00:00:00.000Z" });
    return createChatGptProvider({ dataDir, env: {}, fetch: (url, init) => send(base + new URL(url).pathname, init), log: () => undefined });
  }
  const models = JSON.stringify({ models: [{ slug: "model-alpha", visibility: "list" }] });

  it("reads a label with an API key, with nothing passed in", async () => {
    const base = await serve(async (request, reply) => {
      expect(request.headers.authorization).toBe(`Bearer ${TOKEN}`);
      expect(JSON.parse((await readAll(request)).toString())).toHaveProperty("model");
      reply.setHeader("content-type", "application/json");
      reply.end(JSON.stringify({ status: "completed", output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: LABEL }] }] }));
    });
    expect(await openAi(base).readLabel(jpeg)).toMatchObject({ producer: "Hollow Oak" });
  });

  it("reads a streamed answer with ChatGPT, and lets go of the connection", async () => {
    let closed: Promise<void> | null = null;
    const base = await serve((request, reply) => {
      if (request.url === "/v1/models") return void reply.end(models);
      closed = new Promise((done) => reply.once("close", done));
      reply.setHeader("content-type", "text/event-stream");
      for (const event of completed(LABEL)) reply.write(`data: ${JSON.stringify(event)}\n\n`);
      // Never ended by the server.
    });
    expect(await (await chatGpt(base)).readLabel(jpeg)).toMatchObject({ producer: "Hollow Oak" });
    await closed;
  });

  it("call every kind of connection trouble \"could not reach\", and log no token", async () => {
    const refused = await closedAddress();
    const silent = `https://${await listen(net.createServer())}`;
    const impatient = createAiFetch({ connectTimeoutMs: 60 });
    const breaks = await serve((request, reply) => {
      if (request.url === "/v1/models") return void reply.end(models);
      reply.writeHead(200, { "content-length": "100" });
      reply.write("{", () => reply.destroy());
    });
    for (const ai of [openAi(refused), openAi(silent, impatient), openAi(breaks), await chatGpt(refused), await chatGpt(silent, impatient), await chatGpt(breaks)]) {
      const error = await caught(ai.readLabel(jpeg));
      expect(error).toBeInstanceOf(AiError);
      expect(readFailReason(error)).toBe("unavailable");
      expect(readFailLogLine("unavailable", error) + String(error)).not.toContain(TOKEN);
    }
  });

  it("does not take a broken or slow model list for an account with no models", async () => {
    const breaks = await serve((_request, reply) => {
      reply.writeHead(200, { "content-length": "100" });
      reply.write("{", () => reply.destroy());
    });
    expect(await caught(listModels((_url, init) => aiFetch(breaks, init), TOKEN))).toMatchObject({ code: "unreachable" });
    const stalls = await serve((_request, reply) => void reply.write("{"));
    expect(await caught(listModels((_url, init) => aiFetch(stalls, { ...init, signal: AbortSignal.timeout(80) }), TOKEN))).toBeInstanceOf(AiTimeoutError);
  });
});

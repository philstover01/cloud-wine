/**
 * Reading a streamed Responses API reply (server-sent events).
 * Success means a `response.completed` event; a stream that ends without one failed.
 */
import { AiError, AiResponseError, AiTimeoutError } from "../types";
import { readResponsesOutput, type ResponsesOutput } from "../openai/mapping";
import { errorFromFailedEvent, structuredError } from "./errors";

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Each event's JSON payload, in order. */
async function* events(body: ReadableStream<Uint8Array>): AsyncGenerator<Record<string, unknown>> {
  const decoder = new TextDecoder();
  const reader = body.getReader();
  let buffer = "";

  function* drain(final: boolean): Generator<Record<string, unknown>> {
    const blocks = buffer.split(/\r?\n\r?\n/);
    buffer = final ? "" : (blocks.pop() ?? "");
    for (const block of blocks) {
      const data = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).replace(/^ /, ""))
        .join("\n");
      if (!data || data === "[DONE]") continue;
      try {
        const parsed: unknown = JSON.parse(data);
        if (isObject(parsed)) yield parsed;
      } catch {
        // Not JSON: nothing we act on.
      }
    }
  }

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      yield* drain(false);
    }
    buffer += decoder.decode();
    yield* drain(true);
  } finally {
    // The answer is in, or never will be: let the connection go rather than hold it open unread.
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

/** The finished answer of a streamed reply. Throws a seam error for anything short of `response.completed`. */
export async function readResponseStream(response: Response): Promise<ResponsesOutput> {
  if (!response.body) throw new AiResponseError("ChatGPT sent an empty reply.");
  let deltas = "";

  let stream: AsyncGenerator<Record<string, unknown>>;
  try {
    stream = events(response.body);
    for await (const event of stream) {
      switch (event.type) {
        case "response.output_text.delta":
          if (typeof event.delta === "string") deltas += event.delta;
          break;
        case "response.completed":
          try {
            return readResponsesOutput(event.response);
          } catch (error) {
            // The final object normally carries the text; if it does not, the deltas do.
            if (error instanceof AiResponseError && deltas.trim()) return { text: deltas, citations: [] };
            throw error;
          }
        case "response.failed":
          throw errorFromFailedEvent(event.response);
        case "response.incomplete": {
          const details = isObject(event.response) ? event.response.incomplete_details : null;
          const reason = isObject(details) && typeof details.reason === "string" ? details.reason.slice(0, 80) : "";
          throw new AiResponseError(`ChatGPT did not finish the answer${reason ? ` (${reason})` : ""}.`);
        }
        case "error": {
          const error = structuredError({ error: event }) ?? structuredError(event);
          throw errorFromFailedEvent({ error: error ?? {} });
        }
        default:
          break;
      }
    }
  } catch (error) {
    if (error instanceof AiError) throw error;
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    if (timedOut) throw new AiTimeoutError("ChatGPT took too long to answer.");
    throw new AiError("The connection to ChatGPT was lost before the answer finished.", { code: "connection_lost" });
  }
  throw new AiResponseError("ChatGPT's answer stopped before it was finished.");
}

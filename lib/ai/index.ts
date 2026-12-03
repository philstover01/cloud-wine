import { createChatGptProvider } from "./chatgpt";
import { createOpenAiProvider } from "./openai";
import { createStubProvider } from "./stub";
import { getDataDir } from "@/lib/db";
import { AiConfigurationError, type AiProvider } from "./types";

export * from "./types";

/** Providers that can be selected with `AI_PROVIDER`. */
type Env = Record<string, string | undefined>;

const PROVIDERS: Record<string, (env: Env) => AiProvider> = {
  stub: () => createStubProvider(),
  // The OpenAI Responses API with the key in OPENAI_API_KEY.
  openai: (env) => createOpenAiProvider({ env }),
  // Sign in with ChatGPT: the signed-in person's ChatGPT plan. Sign in on the host with `npm run signin`.
  chatgpt: (env) => createChatGptProvider({ env, dataDir: env.DATA_DIR?.trim() ? getDataDir(env) : undefined }),
};

export const DEFAULT_AI_PROVIDER = "stub";

export function availableAiProviders(): string[] {
  return Object.keys(PROVIDERS);
}

/**
 * The provider chosen by the `AI_PROVIDER` environment variable.
 * Defaults to the stub, so the app runs without signing in to anything.
 */
export function getAiProvider(env: Env = process.env): AiProvider {
  const name = (env.AI_PROVIDER ?? "").trim().toLowerCase() || DEFAULT_AI_PROVIDER;
  if (!Object.hasOwn(PROVIDERS, name)) {
    throw new AiConfigurationError(
      `Unknown AI_PROVIDER "${name}". Available: ${availableAiProviders().join(", ")}.`,
    );
  }
  return PROVIDERS[name](env);
}

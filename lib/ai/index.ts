import { createStubProvider } from "./stub";
import { AiConfigurationError, type AiProvider } from "./types";

export * from "./types";

/** Providers that can be selected with `AI_PROVIDER`. */
const PROVIDERS: Record<string, () => AiProvider> = {
  stub: () => createStubProvider(),
};

export const DEFAULT_AI_PROVIDER = "stub";

export function availableAiProviders(): string[] {
  return Object.keys(PROVIDERS);
}

/**
 * The provider chosen by the `AI_PROVIDER` environment variable.
 * Defaults to the stub, so the app runs without signing in to anything.
 */
export function getAiProvider(env: Record<string, string | undefined> = process.env): AiProvider {
  const name = (env.AI_PROVIDER ?? "").trim().toLowerCase() || DEFAULT_AI_PROVIDER;
  if (!Object.hasOwn(PROVIDERS, name)) {
    throw new AiConfigurationError(
      `Unknown AI_PROVIDER "${name}". Available: ${availableAiProviders().join(", ")}.`,
    );
  }
  return PROVIDERS[name]();
}

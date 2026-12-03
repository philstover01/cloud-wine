import { createChatGptProvider } from "./chatgpt";
import { createOpenAiProvider } from "./openai";
import { createStubProvider } from "./stub";
import { getDataDir } from "@/lib/db";
import { AiConfigurationError, AiSignInRequiredError, type AiProvider } from "./types";

export * from "./types";

type Env = Record<string, string | undefined>;

/**
 * The household member a request is for, as far as AI is concerned. With
 * Sign in with ChatGPT, a member's requests run on their own plan and never
 * on anyone else's.
 */
export type AiMember = {
  name: string;
  /** The member's Sign in with ChatGPT account on this install, or null if they have none. */
  accountId: string | null;
};

export const NO_MEMBER_MESSAGE =
  "This request does not say which household member it is for, so no ChatGPT plan can be used for it. One person's plan is never used for another person's request.";

export const memberNotSignedInMessage = (name: string) =>
  `${name} has not signed in with ChatGPT, so label reading and research are off for them. Sign in on the computer that runs Cloud Wine (npm run signin). Nobody else's plan is used instead.`;

/** A provider that answers every operation with the same error. Chosen instead of ever guessing whose plan to use. */
function refusing(name: string, error: () => Error): AiProvider {
  const refuse = async (): Promise<never> => {
    throw error();
  };
  return { name, readLabel: refuse, researchWine: refuse, recommend: refuse };
}

const chatGptOptions = (env: Env) => ({ env, dataDir: env.DATA_DIR?.trim() ? getDataDir(env) : undefined });

/** Providers that can be selected with `AI_PROVIDER`. */
const PROVIDERS: Record<string, (env: Env, member: AiMember | undefined) => AiProvider> = {
  stub: () => createStubProvider(),
  // The OpenAI Responses API with the key in OPENAI_API_KEY.
  openai: (env) => createOpenAiProvider({ env }),
  // Sign in with ChatGPT: the plan of the member the request is for, and only theirs.
  chatgpt: (env, member) => {
    if (!member) return refusing("chatgpt", () => new AiConfigurationError(NO_MEMBER_MESSAGE));
    const { name, accountId } = member;
    if (!accountId) return refusing("chatgpt", () => new AiSignInRequiredError(memberNotSignedInMessage(name)));
    return createChatGptProvider({ ...chatGptOptions(env), accountId });
  },
};

export const DEFAULT_AI_PROVIDER = "stub";

export function availableAiProviders(): string[] {
  return Object.keys(PROVIDERS);
}

function providerName(env: Env): string {
  const name = (env.AI_PROVIDER ?? "").trim().toLowerCase() || DEFAULT_AI_PROVIDER;
  if (!Object.hasOwn(PROVIDERS, name)) {
    throw new AiConfigurationError(
      `Unknown AI_PROVIDER "${name}". Available: ${availableAiProviders().join(", ")}.`,
    );
  }
  return name;
}

/**
 * True when AI is off for this member until they sign in with ChatGPT on the
 * host: the provider is Sign in with ChatGPT and they have no account on this
 * install. False with the stub or an API key, which need no sign-in.
 */
export function needsChatGptSignIn(env: Env, member: AiMember): boolean {
  const name = (env.AI_PROVIDER ?? "").trim().toLowerCase() || DEFAULT_AI_PROVIDER;
  return name === "chatgpt" && !member.accountId;
}

/**
 * The provider chosen by the `AI_PROVIDER` environment variable, for one
 * household member's request. Defaults to the stub, so the app runs without
 * signing in to anything.
 *
 * Pass the member whose device made the request (or, for background work,
 * the member who queued it). The stub and the API-key provider do not care
 * who is asking. Sign in with ChatGPT does: it uses that member's plan, and
 * with no member, or a member who has not signed in, every operation fails
 * with a clear error rather than falling back to someone else's plan.
 */
export function getAiProvider(env: Env = process.env, member?: AiMember): AiProvider {
  return PROVIDERS[providerName(env)](env, member);
}

/**
 * For commands run by hand on the host (`npm run siwc:check`), where there is
 * no paired device to say who is asking. With Sign in with ChatGPT it works
 * only when exactly one person is signed in; it never picks between people.
 * Not for requests from the app.
 */
export function getHostAiProvider(env: Env = process.env): AiProvider {
  const name = providerName(env);
  return name === "chatgpt" ? createChatGptProvider(chatGptOptions(env)) : PROVIDERS[name](env, undefined);
}

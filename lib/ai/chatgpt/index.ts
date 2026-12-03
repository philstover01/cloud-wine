/**
 * Sign in with ChatGPT: plan usage behind the AI seam, plus the host-side
 * sign-in and sign-out. Built from docs/reference/siwc/README.md.
 */
export { createChatGptProvider, SEVERAL_ACCOUNTS_MESSAGE, type ChatGptProviderOptions } from "./provider";
export { listAccounts, type AccountSummary } from "./credentials";
export { getOrCreateHostId } from "./host";
export { SignInError } from "./oauth";
export { getAccessToken, signOut, type SignOutResult } from "./session";
export {
  beginSignIn,
  startHostSignIn,
  startLoopbackSignIn,
  successMessage,
  type LoopbackSignIn,
  type SignInResult,
} from "./signin";

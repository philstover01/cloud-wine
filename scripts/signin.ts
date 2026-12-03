/**
 * Sign in with ChatGPT from the terminal, on the machine that runs Cloud Wine.
 *
 *   npm run signin                        sign a person in (the first sign-in also registers this install)
 *   npm run signin -- --list              who is signed in
 *   npm run signin -- --again <email>     sign a saved account in again
 *   npm run signin -- --sign-out <email>  sign an account out and revoke its access
 *   npm run signin -- --no-browser        print the address instead of opening a browser
 *
 * The browser must be on this machine: ChatGPT sends it back to 127.0.0.1.
 * Uses the same DATA_DIR as the app (.env.local is read). Never prints a token.
 */
import { spawn } from "node:child_process";
import { loadEnvConfig } from "@next/env";
import { moveOffers, syncMembersFromSignIns } from "@/lib/auth/members";
import { getDb } from "@/lib/db";
import { SignInError, listAccounts, signOut, startLoopbackSignIn, successMessage } from "@/lib/ai/chatgpt";

function openBrowser(url: string): void {
  const [command, args] =
    process.platform === "darwin"
      ? ["open", [url]]
      : process.platform === "win32"
        ? ["cmd", ["/c", "start", "", url]]
        : ["xdg-open", [url]];
  try {
    const child = spawn(command as string, args as string[], { stdio: "ignore", detached: true });
    child.on("error", () => undefined);
    child.unref();
  } catch {
    // The address is printed as well, so it can be opened by hand.
  }
}

async function findAccount(email: string) {
  const wanted = email.trim().toLowerCase();
  const matches = (await listAccounts()).filter((account) => (account.email ?? "").toLowerCase() === wanted);
  if (matches.length !== 1) {
    console.error(matches.length === 0 ? `No saved account for ${email}. See: npm run signin -- --list` : `More than one saved account for ${email}.`);
    return null;
  }
  return matches[0];
}

async function main(argv: string[]): Promise<number> {
  loadEnvConfig(process.cwd(), false, { info: () => undefined, error: console.error });

  const flag = (name: string) => argv.includes(name);
  const valueOf = (name: string) => {
    const index = argv.indexOf(name);
    return index >= 0 ? argv[index + 1] : undefined;
  };

  if (flag("--list")) {
    const accounts = await listAccounts();
    if (accounts.length === 0) console.log("Nobody has signed in yet.");
    for (const account of accounts) {
      const state = !account.signedIn ? "signed out" : account.planUsage ? "signed in" : "signed in, plan usage off";
      console.log(`${account.email ?? "ChatGPT account"}: ${state}`);
    }
    return 0;
  }

  if (flag("--sign-out")) {
    const account = await findAccount(valueOf("--sign-out") ?? "");
    if (!account) return 1;
    const result = await signOut(account.id);
    console.log(
      result?.revoked
        ? "Signed out. Cloud Wine no longer has access to that ChatGPT plan."
        : "Signed out here, but ChatGPT did not confirm it. To be sure, also disconnect Cloud Wine in ChatGPT settings.",
    );
    return 0;
  }

  let accountId: string | undefined;
  if (flag("--again")) {
    const account = await findAccount(valueOf("--again") ?? "");
    if (!account) return 1;
    accountId = account.id;
  }

  const started = await startLoopbackSignIn({ accountId });
  console.log("Open this address in a browser on this computer to sign in with ChatGPT:\n");
  console.log(`  ${started.authorizeUrl}\n`);
  if (!flag("--no-browser")) openBrowser(started.authorizeUrl);
  console.log(`Waiting for the browser to come back to ${started.redirectUri} (Control-C to cancel).`);

  process.once("SIGINT", () => started.cancel());
  try {
    console.log(successMessage(await started.result));
    // A completed sign-in makes the person a household member.
    const db = getDb();
    for (const member of await syncMembersFromSignIns(db)) {
      console.log(`${member.name} is now in the household. To pair their phone: npm run member -- pair "${member.name}"`);
    }
    // Someone added by hand who looks like the same person, with devices already paired.
    for (const { from, to } of moveOffers(db)) {
      console.log(`${from.name} was added by hand and has paired devices. To move them to ${to.name}: npm run member -- move "${from.name}" "${to.name}"`);
    }
    return 0;
  } catch (error) {
    console.error(error instanceof SignInError ? error.message : "The sign-in did not complete. Start it again.");
    return 1;
  }
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : "The sign-in did not complete.");
    process.exit(1);
  },
);

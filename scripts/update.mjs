#!/usr/bin/env node
// Brings a self-hosted install up to the newest version, in one command.
//
//   npm run update
//
// In order: refuse if files of the app were changed here; ask GitHub whether
// there is anything new (if not, stop: nothing is touched); back up the data
// folder; `git pull --ff-only`; `npm ci`; build; restart the launchd service
// when it is installed (otherwise say how to restart); then say which version
// it went from and to, and whether the app answers on 127.0.0.1.
//
// The app that is running is left alone unless the new version builds. The
// new version is first built into a folder of its own (.next-update), which
// the running app does not read. Only when that works is the real build made
// and the app restarted. If the install or the trial build fails, the code and
// its packages are put back to the version that was running.
//
// PORT (default 3000) is the port the app is asked on afterwards. The backup
// reads DATA_DIR and BACKUP_DIR as `npm run backup` does. See docs/SELF_HOST.md.
import { spawn } from "node:child_process";
import http from "node:http";
import { rm } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { backupDataDir, parseArgs as backupOptions } from "./backup-data.mjs";

export const SERVICE_LABEL = "com.cloudwine.app";
/** Where the trial build goes: next.config.ts reads CLOUD_WINE_BUILD_DIR. */
export const TRIAL_BUILD_DIR = ".next-update";
export const DEFAULT_PORT = 3000;

const short = (commit) => commit.slice(0, 7);

/** The launchd name of the app's service for this macOS account. */
export function serviceTarget(uid) {
  return `gui/${uid}/${SERVICE_LABEL}`;
}

/** The port the app is asked on afterwards: PORT, or 3000. */
export function portFrom(env = process.env) {
  const port = Number(env.PORT);
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : DEFAULT_PORT;
}

/**
 * The update itself. Everything that touches the machine comes in through
 * `tools`, so the order and the decisions can be tested without git, npm,
 * launchd or a network:
 *
 *   run(command, args, { capture?, env? }) → { ok, stdout }
 *   backup() → the folder the backup was written to
 *   remove(folder) → deletes the trial build
 *   answers(port) → whether the app answered on 127.0.0.1
 *   wait(ms), log(line), uid, port, tries
 */
export async function updateInstall(tools) {
  const { run, backup, remove, answers, wait, log, uid, port = DEFAULT_PORT, tries = 30 } = tools;
  const git = (...args) => run("git", args, { capture: true });
  const stopped = (outcome, step, extra = {}) => ({ outcome, step, restarted: false, ...extra });

  // 1. Nothing of the app may have been changed here.
  const status = await git("status", "--porcelain", "--untracked-files=no");
  if (!status.ok) {
    log("This folder is not a git copy of Cloud Wine, so it cannot be updated this way.");
    return stopped("failed", "status");
  }
  const changed = status.stdout.split("\n").filter((line) => line.trim() !== "");
  if (changed.length > 0) {
    log("Not updated: files of the app were changed in this folder.");
    for (const line of changed) log(`  ${line}`);
    log("Put them back with `git stash` (or commit them), then run the update again.");
    return stopped("refused", "status");
  }

  // 2. Is there anything new?
  const head = await git("rev-parse", "HEAD");
  if (!head.ok) {
    log("Not updated: git could not say which version this is.");
    return stopped("failed", "status");
  }
  const from = head.stdout.trim();
  if (!(await run("git", ["fetch"])).ok) {
    log("Not updated: could not reach the place this copy was cloned from. Nothing was changed.");
    return stopped("failed", "fetch", { from });
  }
  const upstream = await git("rev-parse", "@{upstream}");
  if (!upstream.ok) {
    log("Not updated: this copy is not on a branch that follows GitHub (try `git checkout main`).");
    return stopped("failed", "fetch", { from });
  }
  if (upstream.stdout.trim() === from) {
    log(`Already up to date (${short(from)}). Nothing was changed.`);
    return stopped("up-to-date", "fetch", { from, to: from });
  }

  // 3. Back up first.
  let backedUpTo;
  try {
    backedUpTo = await backup();
    log(`Backed up to ${backedUpTo}.`);
  } catch (error) {
    log(`Not updated: the backup failed (${error instanceof Error ? error.message : error}).`);
    log("Nothing was changed. `npm run backup` shows the same problem by itself.");
    return stopped("failed", "backup", { from });
  }

  // 4. Fetch the new version.
  if (!(await run("git", ["pull", "--ff-only"])).ok) {
    log("Not updated: `git pull --ff-only` failed. Nothing was changed.");
    return stopped("failed", "pull", { from });
  }
  const now = await git("rev-parse", "HEAD");
  const to = now.ok ? now.stdout.trim() : from;
  if (to === from) {
    log(`Already up to date (${short(from)}). Nothing was changed.`);
    return stopped("up-to-date", "pull", { from, to });
  }

  // Back to the version that was running: the code, then its packages.
  const putBack = async () => {
    const back = (await run("git", ["reset", "--hard", from])).ok && (await run("npm", ["ci"])).ok;
    log(
      back
        ? `The code and its packages are back at ${short(from)}.`
        : `Could not go back to ${short(from)} by itself: run \`git reset --hard ${short(from)}\` and \`npm ci\`.`,
    );
    return back;
  };

  // 5. Install its packages.
  if (!(await run("npm", ["ci"])).ok) {
    log(`Not updated: \`npm ci\` failed for ${short(to)}. The running app was not restarted.`);
    return stopped("failed", "install", { from, to, rolledBack: await putBack() });
  }

  // 6. Trial build, in a folder the running app does not read.
  await remove(TRIAL_BUILD_DIR);
  const trial = await run("npm", ["run", "build"], { env: { CLOUD_WINE_BUILD_DIR: TRIAL_BUILD_DIR } });
  await remove(TRIAL_BUILD_DIR);
  if (!trial.ok) {
    log(`Not updated: ${short(to)} does not build. The running app was not touched.`);
    return stopped("failed", "build", { from, to, rolledBack: await putBack() });
  }

  // 7. The real build.
  if (!(await run("npm", ["run", "build"])).ok) {
    log(`The build of ${short(to)} failed the second time, after working once.`);
    log("The app was not restarted and may not be working: run `npm run build` and read what it prints.");
    return stopped("failed", "rebuild", { from, to, rolledBack: false });
  }

  // 8. Restart.
  const target = serviceTarget(uid);
  const installed = uid !== undefined && (await run("launchctl", ["print", target], { capture: true })).ok;
  let restarted = false;
  if (installed) {
    restarted = (await run("launchctl", ["kickstart", "-k", target])).ok;
    if (!restarted) log(`Could not restart the app: run \`launchctl kickstart -k ${target}\`.`);
  } else {
    log("The app is not installed as a service on this machine, so it was not restarted.");
    log("Restart it yourself: stop it (Control-C in its Terminal window) and run `npm start`.");
  }

  // 9. Does it answer?
  let answered = false;
  for (let attempt = 0; attempt < (restarted ? tries : 1) && !answered; attempt += 1) {
    if (attempt > 0) await wait(1000);
    answered = await answers(port);
  }

  log(`Updated from ${short(from)} to ${short(to)}.`);
  const address = `http://127.0.0.1:${port}`;
  if (restarted) {
    log(
      answered
        ? `The app was restarted and answers on ${address}.`
        : `The app was restarted but did not answer on ${address}. See ~/Library/Logs/cloud-wine.log.`,
    );
  } else {
    log(
      answered
        ? `An app answers on ${address}; it is the new version only once it has been restarted.`
        : `Nothing answers on ${address} until the app is started.`,
    );
  }
  return { outcome: "updated", step: "done", from, to, restarted, answered, backedUpTo };
}

/** Runs a command in the repository. Output is shown as it comes unless `capture` is set. */
export function runCommand(command, args, { capture = false, env } = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      stdio: ["ignore", capture ? "pipe" : "inherit", capture ? "ignore" : "inherit"],
      env: env ? { ...process.env, ...env } : process.env,
    });
    let stdout = "";
    child.stdout?.on("data", (chunk) => (stdout += chunk));
    // A command that is not installed (launchctl away from a Mac) simply did not work.
    child.on("error", () => resolve({ ok: false, stdout }));
    child.on("close", (code) => resolve({ ok: code === 0, stdout }));
  });
}

/** Whether anything answers on this machine's port. A redirect to the pairing page counts. */
export async function appAnswers(port) {
  return new Promise((resolve) => {
    const request = http.get({ host: "127.0.0.1", port, path: "/", agent: false, signal: AbortSignal.timeout(3000) }, (reply) => {
      reply.destroy();
      resolve(true);
    });
    request.on("error", () => resolve(false));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length > 2) {
    console.error("Usage: npm run update");
    process.exit(1);
  }
  const result = await updateInstall({
    run: runCommand,
    backup: async () => (await backupDataDir(backupOptions([]))).path,
    remove: (folder) => rm(path.resolve(folder), { recursive: true, force: true }),
    answers: appAnswers,
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    log: (line) => console.log(line),
    uid: process.getuid?.(),
    port: portFrom(),
  });
  process.exitCode = result.outcome === "updated" || result.outcome === "up-to-date" ? 0 : 1;
}

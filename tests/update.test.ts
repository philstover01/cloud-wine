// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  portFrom,
  serviceTarget,
  TRIAL_BUILD_DIR,
  updateInstall,
  type CommandResult,
  type UpdateTools,
} from "../scripts/update.mjs";

const OLD = "1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const NEW = "2222222bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

interface Machine {
  /** What `git status --porcelain` prints. */
  changed?: string;
  /** The newest version on GitHub. */
  upstream?: string;
  /** Whether the app's launchd service is installed. */
  service?: boolean;
  /** Commands that fail, as they appear in `calls` (the trial build is "npm run build (trial)"). */
  failing?: string[];
  backupFails?: boolean;
  /** How many times the app is asked before it answers (0: never). */
  answersAfter?: number;
}

/** A stand-in for the machine: no git, npm, launchd or network is touched. */
function machine({
  changed = "",
  upstream = NEW,
  service = true,
  failing = [],
  backupFails = false,
  answersAfter = 1,
}: Machine = {}) {
  const calls: string[] = [];
  const lines: string[] = [];
  let head = OLD;
  let asked = 0;

  const run: UpdateTools["run"] = async (command, args, options) => {
    const trial = options?.env?.CLOUD_WINE_BUILD_DIR ? " (trial)" : "";
    const call = `${command} ${args.join(" ")}${trial}`;
    calls.push(call);
    const result = (ok: boolean, stdout = ""): CommandResult => ({ ok, stdout });
    if (failing.includes(call)) return result(false);
    if (call.startsWith("git status")) return result(true, changed);
    if (call === "git rev-parse HEAD") return result(true, `${head}\n`);
    if (call === "git rev-parse @{upstream}") return result(true, `${upstream}\n`);
    if (call === "git pull --ff-only") head = upstream;
    if (call === `git reset --hard ${OLD}`) head = OLD;
    if (call.startsWith("launchctl print")) return result(service);
    return result(true);
  };

  const tools: UpdateTools = {
    run,
    backup: async () => {
      calls.push("backup");
      if (backupFails) throw new Error("Nothing to back up: ./data is not a folder. Check DATA_DIR.");
      return "/backups/cloud-wine-2026-12-03";
    },
    remove: async (folder) => {
      calls.push(`remove ${folder}`);
    },
    answers: async (port) => {
      calls.push(`ask ${port}`);
      asked += 1;
      return answersAfter > 0 && asked >= answersAfter;
    },
    wait: async () => {},
    log: (line) => lines.push(line),
    uid: 501,
    port: 3000,
    tries: 5,
  };
  return { tools, calls, lines, said: () => lines.join("\n"), head: () => head };
}

const SERVICE = "gui/501/com.cloudwine.app";

describe("npm run update", () => {
  it("with a clean tree and the service installed: backs up, pulls, installs, builds, restarts and reports", async () => {
    const mac = machine();
    const result = await updateInstall(mac.tools);

    expect(mac.calls).toEqual([
      "git status --porcelain --untracked-files=no",
      "git rev-parse HEAD",
      "git fetch",
      "git rev-parse @{upstream}",
      "backup",
      "git pull --ff-only",
      "git rev-parse HEAD",
      "npm ci",
      `remove ${TRIAL_BUILD_DIR}`,
      "npm run build (trial)",
      `remove ${TRIAL_BUILD_DIR}`,
      "npm run build",
      `launchctl print ${SERVICE}`,
      `launchctl kickstart -k ${SERVICE}`,
      "ask 3000",
    ]);
    expect(result).toMatchObject({ outcome: "updated", from: OLD, to: NEW, restarted: true, answered: true });
    expect(mac.said()).toContain("Backed up to /backups/cloud-wine-2026-12-03.");
    expect(mac.said()).toContain("Updated from 1111111 to 2222222.");
    expect(mac.said()).toContain("The app was restarted and answers on http://127.0.0.1:3000.");
  });

  it("refuses when files of the app were changed, and touches nothing", async () => {
    const mac = machine({ changed: " M app/page.tsx\n M package.json\n" });
    const result = await updateInstall(mac.tools);

    expect(result).toMatchObject({ outcome: "refused", restarted: false });
    expect(mac.calls).toEqual(["git status --porcelain --untracked-files=no"]);
    expect(mac.said()).toContain("Not updated");
    expect(mac.said()).toContain("app/page.tsx");
    expect(mac.said()).toContain("package.json");
  });

  it("leaves the running app untouched when the new version does not build, and goes back to the old one", async () => {
    const mac = machine({ failing: ["npm run build (trial)"] });
    const result = await updateInstall(mac.tools);

    expect(result).toMatchObject({ outcome: "failed", step: "build", from: OLD, to: NEW, restarted: false, rolledBack: true });
    // The build that the running app reads is never made, and nothing is restarted.
    expect(mac.calls).not.toContain("npm run build");
    expect(mac.calls.some((call) => call.startsWith("launchctl"))).toBe(false);
    // The trial build is cleared away, and the code and packages are put back.
    const after = mac.calls.slice(mac.calls.indexOf("npm run build (trial)") + 1);
    expect(after).toEqual([`remove ${TRIAL_BUILD_DIR}`, `git reset --hard ${OLD}`, "npm ci"]);
    expect(mac.head()).toBe(OLD);
    expect(mac.said()).toContain("2222222 does not build. The running app was not touched.");
    expect(mac.said()).toContain("back at 1111111");
  });

  it("with no service installed: builds, does not restart, and says how to", async () => {
    const mac = machine({ service: false, answersAfter: 0 });
    const result = await updateInstall(mac.tools);

    expect(result).toMatchObject({ outcome: "updated", from: OLD, to: NEW, restarted: false, answered: false });
    expect(mac.calls).toContain("npm run build");
    expect(mac.calls).not.toContain(`launchctl kickstart -k ${SERVICE}`);
    // Asked once only: nothing was restarted, so there is nothing to wait for.
    expect(mac.calls.filter((call) => call.startsWith("ask"))).toHaveLength(1);
    expect(mac.said()).toContain("not installed as a service");
    expect(mac.said()).toContain("npm start");
    expect(mac.said()).toContain("Updated from 1111111 to 2222222.");
    expect(mac.said()).toContain("Nothing answers on http://127.0.0.1:3000");
  });

  it("does nothing, not even a backup, when there is no newer version", async () => {
    const mac = machine({ upstream: OLD });
    const result = await updateInstall(mac.tools);

    expect(result).toMatchObject({ outcome: "up-to-date", restarted: false });
    expect(mac.calls).not.toContain("backup");
    expect(mac.calls).not.toContain("git pull --ff-only");
    expect(mac.said()).toContain("Already up to date (1111111)");
  });

  it("stops before fetching the new version when the backup fails", async () => {
    const mac = machine({ backupFails: true });
    const result = await updateInstall(mac.tools);

    expect(result).toMatchObject({ outcome: "failed", step: "backup" });
    expect(mac.calls.at(-1)).toBe("backup");
    expect(mac.said()).toContain("the backup failed");
    expect(mac.said()).toContain("Check DATA_DIR");
  });

  it("stops with nothing changed when the pull cannot fast-forward", async () => {
    const mac = machine({ failing: ["git pull --ff-only"] });
    const result = await updateInstall(mac.tools);

    expect(result).toMatchObject({ outcome: "failed", step: "pull" });
    expect(mac.calls).not.toContain("npm ci");
  });

  it("goes back to the old version when the packages cannot be installed", async () => {
    let installs = 0;
    const mac = machine();
    const run = mac.tools.run;
    // The first `npm ci` (the new version's) fails; the one after going back works.
    mac.tools.run = async (command, args, options) => {
      const result = await run(command, args, options);
      if (command === "npm" && args[0] === "ci" && (installs += 1) === 1) return { ok: false, stdout: "" };
      return result;
    };
    const result = await updateInstall(mac.tools);

    expect(result).toMatchObject({ outcome: "failed", step: "install", rolledBack: true });
    expect(mac.calls).not.toContain("npm run build (trial)");
    expect(mac.head()).toBe(OLD);
  });

  it("waits for the restarted app, and says so when it never answers", async () => {
    const slow = machine({ answersAfter: 3 });
    expect(await updateInstall(slow.tools)).toMatchObject({ answered: true });
    expect(slow.calls.filter((call) => call.startsWith("ask"))).toHaveLength(3);

    const silent = machine({ answersAfter: 0 });
    expect(await updateInstall(silent.tools)).toMatchObject({ outcome: "updated", restarted: true, answered: false });
    expect(silent.calls.filter((call) => call.startsWith("ask"))).toHaveLength(5);
    expect(silent.said()).toContain("did not answer on http://127.0.0.1:3000");
  });

  it("names the service for the account it runs as, and asks on PORT or 3000", () => {
    expect(serviceTarget(501)).toBe(SERVICE);
    expect(portFrom({})).toBe(3000);
    expect(portFrom({ PORT: "3100" })).toBe(3100);
    expect(portFrom({ PORT: "wine" })).toBe(3000);
  });
});

describe("how the update is wired in", () => {
  const root = path.resolve(__dirname, "..");
  const read = (file: string) => readFileSync(path.join(root, file), "utf8");

  it("is `npm run update`", () => {
    expect(JSON.parse(read("package.json")).scripts.update).toBe("node scripts/update.mjs");
  });

  it("has a trial build folder that git, the linter and the type-checker know, so a build leaves the tree clean", () => {
    expect(read("next.config.ts")).toContain("CLOUD_WINE_BUILD_DIR");
    expect(read(".gitignore")).toContain(`${TRIAL_BUILD_DIR}/`);
    expect(read("eslint.config.mjs")).toContain(`${TRIAL_BUILD_DIR}/**`);
    expect(JSON.parse(read("tsconfig.json")).include).toContain(`${TRIAL_BUILD_DIR}/types/**/*.ts`);
  });

  it("is documented in section 9 of the guide, with the nightly agent", () => {
    const guide = read("docs/SELF_HOST.md");
    const section = guide.slice(guide.indexOf("## 9. "), guide.indexOf("## If something is not working"));
    expect(section).toContain("npm run update");
    expect(section).toContain("com.cloudwine.update.plist");
    expect(section).toContain("Already up to date");
    expect(read("deploy/macos/com.cloudwine.update.plist")).toContain("scripts/update.mjs");
  });
});

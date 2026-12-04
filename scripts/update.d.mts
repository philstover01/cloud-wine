// Types for update.mjs (the project does not type-check plain JavaScript).

export const SERVICE_LABEL: string;
export const TRIAL_BUILD_DIR: string;
export const DEFAULT_PORT: number;

export interface CommandResult {
  ok: boolean;
  stdout: string;
}

export type RunCommand = (
  command: string,
  args: string[],
  options?: { capture?: boolean; env?: Record<string, string> },
) => Promise<CommandResult>;

export interface UpdateTools {
  run: RunCommand;
  /** Resolves to the folder the backup was written to. */
  backup: () => Promise<string>;
  remove: (folder: string) => Promise<void>;
  answers: (port: number) => Promise<boolean>;
  wait: (ms: number) => Promise<void>;
  log: (line: string) => void;
  uid?: number;
  port?: number;
  tries?: number;
}

export interface UpdateResult {
  outcome: "updated" | "up-to-date" | "refused" | "failed";
  /** Where it stopped: status, fetch, backup, pull, install, build, rebuild or done. */
  step: string;
  from?: string;
  to?: string;
  restarted: boolean;
  answered?: boolean;
  rolledBack?: boolean;
  backedUpTo?: string;
}

export function serviceTarget(uid: number | undefined): string;
export function portFrom(env?: Record<string, string | undefined>): number;
export function updateInstall(tools: UpdateTools): Promise<UpdateResult>;
export const runCommand: RunCommand;
export function appAnswers(port: number): Promise<boolean>;

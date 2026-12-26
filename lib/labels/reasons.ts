// Why a label did not read, and what a person is told about it. Shared by the
// route (which knows the reason) and the screens (which show it). No Node imports.

/** What `POST /api/labels/read` answers in `reason` when a label did not read. */
export const READ_FAIL_REASONS = [
  /** This member has no ChatGPT sign-in on the host, or it has lapsed. */
  "sign_in",
  /** The member's ChatGPT plan has reached its usage limit. */
  "usage_limit",
  /** The label reader did not answer in time. */
  "timeout",
  /** The stored photo is gone, or could not be opened. */
  "photo",
  /** The photo opened, but there was nothing on it to make out. */
  "label",
  /** The label reader asked us to slow down. */
  "busy",
  /** The label reader could not be reached or answered with a fault of its own. */
  "unavailable",
  /** The host has no label reader set up. */
  "not_set_up",
  /** This ChatGPT account or plan may not be used for this. Trying again will not help. */
  "not_allowed",
] as const;
export type ReadFailReason = (typeof READ_FAIL_REASONS)[number];

/** What a screen knows about a read that failed. `offline`: the phone could not reach Cloud Wine at all. */
export type ReadFailure = {
  reason: ReadFailReason | "offline";
  /** For "sign_in": they were signed in before, so it is "again". */
  again?: boolean;
};

export const isReadFailReason = (value: unknown): value is ReadFailReason =>
  (READ_FAIL_REASONS as readonly unknown[]).includes(value);

/** The plain words for a failed read. Never a guess at how long a wait will be. */
export function readFailedWords({ reason, again }: ReadFailure): string {
  switch (reason) {
    case "sign_in":
      return `Label reading is off for you until you sign in with ChatGPT${again ? " again" : ""} on the computer that runs Cloud Wine.`;
    case "usage_limit":
      return "Your ChatGPT plan has reached its usage limit, so labels cannot be read. Try again later.";
    case "timeout":
      return "Reading this label took too long.";
    case "photo":
      return "This photo could not be opened. Take it again.";
    case "label":
      return "This label could not be made out. Try a closer photo, straight on and in better light.";
    case "busy":
      return "Label reading is busy right now. Try again in a little while.";
    case "unavailable":
      return "Label reading is not answering right now. Try again in a little while.";
    case "not_set_up":
      return "Label reading is not set up on this server.";
    case "not_allowed":
      return "Your ChatGPT account cannot be used to read labels here.";
    case "offline":
      return "Cloud Wine did not answer. Check the connection, then read it again.";
  }
}

/** Always possible, never the only way on. */
export const TYPE_IT_IN = "You can also type the details in.";

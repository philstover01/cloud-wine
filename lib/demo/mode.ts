/** Demo mode is on when `CLOUD_WINE_DEMO` is 1 (`npm run demo` sets it). */
export function isDemoMode(env: Record<string, string | undefined> = process.env): boolean {
  return env.CLOUD_WINE_DEMO?.trim() === "1";
}

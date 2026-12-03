// Types for demo.mjs (the project does not type-check plain JavaScript).

export function demoDataDir(tmp?: string): string;
export function demoEnv(
  env?: Record<string, string | undefined>,
  dataDir?: string,
): Record<string, string | undefined> & { CLOUD_WINE_DEMO: "1"; AI_PROVIDER: "stub"; DATA_DIR: string };
export function resetDemoData(dataDir?: string): Promise<void>;

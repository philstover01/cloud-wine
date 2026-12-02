/**
 * Runs once when the server starts. Opening the database here applies any
 * pending migrations before the first request, rather than during it; then the
 * research queue carries on with whatever was waiting when the server stopped.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NEXT_PHASE !== "phase-production-build") {
    const { getDb } = await import("@/lib/db");
    const { startResearchQueue } = await import("@/lib/research/queue");
    startResearchQueue(getDb());
  }
}

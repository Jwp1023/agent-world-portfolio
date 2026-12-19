/** Runs once when the Agent World server starts: turns on the scheduler. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startScheduler } = await import("./lib/server/scheduler");
    startScheduler();
    // Shared memory for all agents, and agent-to-agent handoffs.
    const { ensureHive, refreshIndex } = await import("./lib/server/hive");
    ensureHive();
    refreshIndex();
    const { startHandoffs } = await import("./lib/server/handoffs");
    startHandoffs();
    // The headline side tab: free feeds hourly, ranked by Haiku on the API key.
    const { startHeadlines } = await import("./lib/server/headlines");
    startHeadlines();
  }
}

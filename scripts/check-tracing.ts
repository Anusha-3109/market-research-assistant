/**
 * Checks that LangSmith tracing works: sends one small traced step, then
 * lists the latest runs in the project. Uses no model and no credits.
 * Run with: npm run check:tracing
 */
import { Client } from "langsmith";
import { traceable } from "langsmith/traceable";
import { awaitAllCallbacks } from "@langchain/core/callbacks/promises";
import { getConfig, prepareTracing } from "@/backend/config";

async function main() {
  const config = getConfig();
  if (!prepareTracing(config)) {
    console.log("Tracing is off: set LANGSMITH_API_KEY and LANGSMITH_TRACING=true in .env.local.");
    process.exitCode = 1;
    return;
  }
  const marker = `tracing-check-${Date.now()}`;
  await traceable(async () => "ok", { name: marker, run_type: "tool" })();
  await awaitAllCallbacks();
  const client = new Client();
  await client.awaitPendingTraceBatches();

  // The trace can take a few seconds to appear. client.runs.query replaces listRuns
  // (removed after January 2027); it needs the project's ID and a start time.
  const project = await client.readProject({ projectName: config.LANGSMITH_PROJECT });
  const since = new Date(Date.now() - 10 * 60_000).toISOString();
  for (let attempt = 1; attempt <= 6; attempt++) {
    const page = await client.runs.query({ project_ids: [project.id], min_start_time: since, page_size: 10, selects: ["NAME"] });
    const found = page.items.map((run) => run.name);
    if (found.includes(marker)) {
      console.log(`Tracing works: "${marker}" arrived in project "${config.LANGSMITH_PROJECT}".`);
      console.log(`Latest runs: ${found.slice(0, 6).join(", ")}`);
      return;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  console.log(`The check trace did not arrive in project "${config.LANGSMITH_PROJECT}" within 12 seconds.`);
  process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

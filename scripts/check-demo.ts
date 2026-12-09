/**
 * Shows the report checker at work: saves the two sample reports to the local
 * database, loads them back, then tries to save a deliberately broken copy.
 * Run with: npm run demo:check
 */
import { getDatabase } from "@/backend/db";
import { cerenceDeepDive, sampleMarketReport } from "@/backend/report/fixtures";
import { ReportCheckError, ReportStore } from "@/backend/report/store";

async function main() {
  const store = new ReportStore(await getDatabase());

  for (const report of [cerenceDeepDive(), sampleMarketReport()]) {
    const runId = `${report.runId}-${Date.now()}`;
    await store.createRun(runId, report.mode, report.input);
    await store.saveReport({ ...report, runId });
    const loaded = await store.loadReport(runId);
    const same = JSON.stringify(loaded) === JSON.stringify(await store.loadReport(runId));
    console.log(`Saved and loaded ${report.mode} report "${report.title}" as ${runId} (${loaded?.sources.length} sources, stable: ${same})`);
  }

  const broken = cerenceDeepDive();
  broken.runId = `run-broken-${Date.now()}`;
  await store.createRun(broken.runId, broken.mode, broken.input);
  broken.body.customerWins[1].customerName = "Toyota"; // guessed name
  broken.body.revenue[0].fact.sourceIds = []; // fact without a source
  broken.body.relationships[0].fact.sourceIds = ["S9"]; // source not in the list
  broken.body.risks[0].basedOn = []; // analysis resting on nothing

  try {
    await store.saveReport(broken);
    console.log("Unexpected: the broken report was saved.");
    process.exitCode = 1;
  } catch (error) {
    if (!(error instanceof ReportCheckError)) throw error;
    console.log(`\n${error.message}`);
    console.log(`\nSaved anyway? ${(await store.loadReport(broken.runId)) === null ? "no" : "yes"}`);
  }
}

main();

/**
 * Live check of the source layer with real requests (uses a few Firecrawl
 * credits). Run with: npm run demo:sources
 *
 * 1. Web and news search
 * 2. Read a company press release
 * 3. SEC: ticker → CIK, latest 10-K and its Competition section, latest
 *    earnings press release, reported revenue
 * 4. A JavaScript-heavy pricing page, read by Firecrawl and by direct download
 * 5. The same news search with Firecrawl switched off (backups only)
 */
import { getConfig } from "@/backend/config";
import { getDatabase, openDatabase } from "@/backend/db";
import { createSourceTools, describeSourceUsed, extractSection } from "@/backend/sources";
import { FetchCache } from "@/backend/sources/cache";
import { SecClient } from "@/backend/sources/sec";
import { TavilyClient } from "@/backend/sources/tavily";
import { SourceTools } from "@/backend/sources/tools";
import { UsageRecorder } from "@/backend/usage/recorder";

const line = (s = "") => console.log(s);
const short = (s: string, n = 300) => (s.length > n ? `${s.slice(0, n).replace(/\s+/g, " ")}…` : s.replace(/\s+/g, " "));

async function step<T>(title: string, run: () => Promise<T>): Promise<T | null> {
  line(`\n=== ${title}`);
  try {
    return await run();
  } catch (error) {
    line(`FAILED: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

async function main() {
  const config = getConfig();
  const runId = `demo-sources-${Date.now()}`;
  const tools = await createSourceTools(runId, config);
  line(`Firecrawl key: ${config.FIRECRAWL_API_KEY ? "set" : "NOT set (backups only)"}; SEC contact line: ${config.SEC_EDGAR_USER_AGENT ? "set" : "NOT set"}`);

  await step("1a. Web search: in-car voice assistant suppliers", async () => {
    const r = await tools.search("in-car voice assistant suppliers automakers", { kind: "web", limit: 3 });
    line(describeSourceUsed(r));
    r.value.forEach((x) => line(`- ${x.title} — ${x.url}`));
  });

  await step("1b. News search: Cerence xUI", async () => {
    const r = await tools.search("Cerence xUI automaker", { kind: "news", limit: 3 });
    line(describeSourceUsed(r));
    r.value.forEach((x) => line(`- ${x.title} (${x.published ?? "no date"}) — ${x.url}`));
  });

  await step("2. Read the BYD press release", async () => {
    const r = await tools.readPage(
      "https://investors.cerence.com/news-events/press-releases/detail/374/cerence-ai-to-power-intelligent-llm-powered-in-car-experiences-for-byd",
    );
    line(describeSourceUsed(r));
    line(`Title: ${r.value.title}`);
    line(`Mentions BYD: ${/BYD/.test(r.value.text)}; ${r.value.text.length} characters`);
    line(`Start: ${short(r.value.text, 250)}`);
  });

  const company = await step("3a. SEC: ticker CRNC → company", async () => {
    const r = await tools.secCompany("CRNC");
    line(`${describeSourceUsed(r)}: ${r.value.name}, CIK ${r.value.cik}`);
    return r.value;
  });

  if (company) {
    await step("3b. SEC: latest 10-K and its Competition section", async () => {
      const [tenK] = (await tools.secFilings(company.cik, ["10-K"], 1)).value;
      line(`10-K filed ${tenK.filingDate} for period ${tenK.reportDate} (${tenK.accessionNumber})`);
      line(tenK.url);
      const doc = await tools.secDocument(tenK.url);
      const section = extractSection(doc.value.text, "Competition");
      line(section ? `Competition section (${section.length} chars): ${short(section, 500)}` : "Competition heading not found in the text");
    });

    await step("3c. SEC: latest earnings press release (8-K exhibit 99)", async () => {
      const eightKs = (await tools.secFilings(company.cik, ["8-K"], 6)).value;
      for (const filing of eightKs) {
        const releases = (await tools.secPressReleases(filing)).value;
        if (releases.length === 0) continue;
        const doc = await tools.secDocument(releases[0]);
        line(`8-K filed ${filing.filingDate}: ${releases[0]}`);
        line(`Title: ${doc.value.title}; start: ${short(doc.value.text, 250)}`);
        return;
      }
      line("No press release exhibit found in the last 6 8-K filings.");
    });

    await step("3d. SEC: reported revenue (XBRL)", async () => {
      const figures = (await tools.secRevenue(company.cik)).value.slice(0, 5);
      for (const f of figures) {
        line(`- ${f.start ?? "?"} to ${f.end}: $${(f.value / 1e6).toFixed(1)}M (${f.concept}, ${f.form} filed ${f.filed}, ${f.accessionNumber})`);
      }
    });
  }

  await step("4. JavaScript-heavy pricing page (Otter.ai pricing)", async () => {
    const url = "https://otter.ai/pricing";
    const price = /\d+[,.]\d{2}\s?€|€\s?\d+[,.]\d{2}/;
    const viaTools = await tools.readPage(url).catch((e: Error) => e);
    if (viaTools instanceof Error) line(`Main path failed: ${viaTools.message}`);
    else {
      line(describeSourceUsed(viaTools));
      const found = viaTools.value.text.match(price);
      line(`Price found: ${found ? found[0] : "no"} (${viaTools.value.text.length} characters read)`);
    }
    const plain = await (await import("@/backend/sources/free")).plainRead(url).catch((e: Error) => e);
    if (plain instanceof Error) line(`Direct download only: ${plain.message}`);
    else line(`Direct download only: price found: ${plain.text.match(price)?.[0] ?? "no"} (${plain.text.length} characters)`);
  });

  await step(`5. Backups only (Firecrawl switched off, empty cache; Tavily ${config.TAVILY_API_KEY ? "on" : "not set"})`, async () => {
    const db = await openDatabase(":memory:");
    const backups = new SourceTools({
      runId: `${runId}-backups`,
      recorder: new UsageRecorder(db),
      cache: new FetchCache(db),
      firecrawl: null,
      tavily: config.TAVILY_API_KEY ? new TavilyClient({ apiKey: config.TAVILY_API_KEY }) : null,
      sec: config.SEC_EDGAR_USER_AGENT ? new SecClient({ userAgent: config.SEC_EDGAR_USER_AGENT }) : null,
    });
    const news = await backups.search("Cerence xUI automaker", { kind: "news", limit: 3 });
    line(describeSourceUsed(news));
    news.value.forEach((x) => line(`- ${x.title} (${x.published ?? "no date"})`));
    const web = await backups.search("in-car voice assistant suppliers", { kind: "web", limit: 3 }).catch((e: Error) => e);
    if (web instanceof Error) line(`Web search backup: ${web.message}`);
    else {
      line(describeSourceUsed(web));
      web.value.forEach((x) => line(`- ${x.title} — ${x.url}`));
    }
    const page = await backups.readPage("https://www.cerence.com/").catch((e: Error) => e);
    line(page instanceof Error ? `Page backup: ${page.message}` : `${describeSourceUsed(page)}: "${page.value.title}", ${page.value.text.length} characters`);
  });

  const totals = await new UsageRecorder(await getDatabase()).totals(runId);
  line(`\n=== Usage for this run (${runId})`);
  line(`${totals.steps} steps, ${totals.failedSteps} failed, Firecrawl credits: ${totals.credits}, time: ${(totals.latencyMs / 1000).toFixed(1)} s`);
}

main();

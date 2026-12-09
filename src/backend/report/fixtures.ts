import type { DeepDiveReport, Fact, MarketReport, Source } from "@/backend/report/schema";

/**
 * TEST DATA. Two sample reports, one per mode, used by the tests.
 *
 * The Cerence report uses claims found in public sources while planning
 * (SEC 8-K earnings releases, company press releases, a call transcript).
 * The quotes are short paraphrases written for the tests, not checked
 * wording; do not cite them as quotations.
 *
 * The market report is fictional: its companies and websites use the
 * reserved .test domain so no real company's prices are invented.
 */

const RETRIEVED = "2026-11-27T10:00:00Z";

function fact(id: string, claim: string, sourceIds: string[], quote: string, asOf: string | null = null): Fact {
  return { kind: "fact", id, claim, sourceIds, quote, asOf };
}

function source(partial: Partial<Source> & Pick<Source, "id" | "url" | "title" | "site" | "type">): Source {
  return { publishedAt: null, retrievedAt: RETRIEVED, official: false, contentHash: null, sec: null, ...partial };
}

export function cerenceDeepDive(): DeepDiveReport {
  return {
    schemaVersion: 1,
    mode: "deep_dive",
    runId: "run-cerence",
    title: "Cerence (CRNC) in in-car voice AI",
    createdAt: "2026-11-27T10:05:00Z",
    input: { company: "Cerence (CRNC)", market: "In-car voice AI" },
    sources: [
      source({
        id: "S1",
        url: "https://www.sec.gov/Archives/edgar/data/1768267/000162828026005491/q1fy26cerenceaipressrele.htm",
        title: "Cerence Q1 FY2026 results (8-K exhibit)",
        site: "sec.gov",
        type: "earnings_release",
        official: true,
        sec: { form: "8-K", accessionNumber: "0001628280-26-005491", fiscalPeriod: "Q1 FY2026" },
      }),
      source({
        id: "S2",
        url: "https://www.sec.gov/Archives/edgar/data/0001768267/000162828026032114/q2fy26cerenceaipressrele.htm",
        title: "Cerence Q2 FY2026 results (8-K exhibit)",
        site: "sec.gov",
        type: "earnings_release",
        official: true,
        sec: { form: "8-K", accessionNumber: "0001628280-26-032114", fiscalPeriod: "Q2 FY2026" },
      }),
      source({
        id: "S3",
        url: "https://investors.cerence.com/news-events/press-releases/detail/374/cerence-ai-to-power-intelligent-llm-powered-in-car-experiences-for-byd",
        title: "Cerence AI to Power Intelligent, LLM-Powered In-Car Experiences for BYD",
        site: "investors.cerence.com",
        type: "company_site",
        official: true,
        publishedAt: "2026-04-08",
      }),
      source({
        id: "S4",
        url: "https://www.investing.com/news/transcripts/earnings-call-transcript-cerence-q2-2026-revenue-beats-expectations-eps-misses-93CH-4670722",
        title: "Earnings call transcript: Cerence Q2 2026",
        site: "investing.com",
        type: "news",
      }),
      source({
        id: "S5",
        url: "https://www.mihup.ai/blog/best-in-car-voice-assistants-compared-2026",
        title: "The Best In-Car Voice Assistants Compared (2026)",
        site: "mihup.ai",
        type: "web_page",
      }),
    ],
    body: {
      company: { name: "Cerence Inc.", ticker: "CRNC", cik: "1768267", market: "In-car voice AI" },
      revenue: [
        {
          period: "Q1 FY2026",
          label: "Total revenue",
          type: "unknown",
          amount: 115.1,
          unit: "USD million",
          fact: fact("F1", "Q1 FY2026 revenue was $115.1M", ["S1"], "revenue of $115.1 million", "2025-12-31"),
        },
        {
          period: "Q1 FY2026",
          label: "Patent license payment",
          type: "one_off",
          amount: 49.5,
          unit: "USD million",
          fact: fact("F2", "Q1 FY2026 revenue included a $49.5M patent license payment", ["S1"], "including $49.5 million from a patent license", "2025-12-31"),
        },
        {
          period: "Q2 FY2026",
          label: "Total revenue",
          type: "unknown",
          amount: 64.2,
          unit: "USD million",
          fact: fact("F3", "Q2 FY2026 revenue was $64.2M", ["S2"], "revenue of $64.2 million", "2026-03-31"),
        },
      ],
      derived: [
        {
          kind: "derived",
          id: "D1",
          claim: "Q1 FY2026 revenue without the one-off license payment",
          amount: 65.6,
          unit: "USD million",
          formula: "F1 − F2 = 115.1 − 49.5",
          inputs: ["F1", "F2"],
        },
      ],
      relationships: [
        {
          company: "SoundHound",
          type: "competitor",
          note: "Sells an LLM in-car assistant (Chat AI)",
          fact: fact("F4", "SoundHound Chat AI is an LLM assistant stack shipped in cars", ["S5"], "SoundHound Chat AI"),
        },
        {
          company: "Volkswagen",
          type: "customer",
          note: "IDA assistant runs on Cerence with ChatGPT on top",
          fact: fact("F5", "Volkswagen's IDA runs on Cerence with ChatGPT on top", ["S5"], "Volkswagen's IDA runs on Cerence with ChatGPT on top"),
        },
      ],
      customerWins: [
        {
          customerName: "BYD",
          customerDescription: "BYD",
          product: "Cerence xUI (cars sold outside China)",
          date: "2026-04-08",
          fact: fact("F6", "BYD will use Cerence xUI for its conversational in-car assistant", ["S3"], "BYD will use Cerence xUI to power its conversational in-car AI assistant", "2026-04-08"),
        },
        {
          customerName: null,
          customerDescription: "A major Japanese automaker (not named by the source)",
          product: "Cerence xUI",
          date: null,
          fact: fact("F7", "A major Japanese automaker chose Cerence xUI", ["S4"], "a major Japanese automaker as a new xUI customer"),
        },
      ],
      events: [
        {
          date: "2026-04-08",
          type: "customer_win",
          fact: fact("F8", "BYD xUI win announced", ["S3"], "Cerence AI to power LLM-powered in-car experiences for BYD", "2026-04-08"),
        },
      ],
      openings: {
        smallCompany: [
          {
            kind: "analysis",
            id: "A1",
            text: "Evaluation tools for LLM in-car assistants: automakers now buy from several assistant suppliers and need a neutral way to compare them.",
            basedOn: ["F4", "F5", "F6"],
          },
        ],
        largeCompanyOnly: [
          {
            kind: "analysis",
            id: "A2",
            text: "A full in-car assistant across many automaker programs: multi-year design-win cycles and supplier qualification.",
            basedOn: ["F6", "F7"],
          },
        ],
      },
      risks: [
        {
          kind: "analysis",
          id: "A3",
          text: "Quarterly revenue swings with one-off license payments, so recurring revenue is lower than the Q1 total suggests.",
          basedOn: ["F1", "F2", "D1", "F3"],
        },
      ],
    },
  };
}

export function sampleMarketReport(): MarketReport {
  return {
    schemaVersion: 1,
    mode: "market",
    runId: "run-market",
    title: "AI meeting assistant in Germany (sample)",
    createdAt: "2026-11-27T10:05:00Z",
    input: { product: "AI meeting assistant", country: "Germany" },
    sources: [
      source({ id: "S1", url: "https://protokolla.test/de/preise", title: "Preise", site: "protokolla.test", type: "company_site", official: true }),
      source({ id: "S2", url: "https://news.test/ai-meeting-tools-2026", title: "AI meeting tools in 2026", site: "news.test", type: "news", publishedAt: "2026-10-01" }),
      source({ id: "S3", url: "https://research.test/ai-meeting-assistant-market", title: "AI meeting assistant market summary", site: "research.test", type: "web_page" }),
    ],
    body: {
      overview: [fact("F1", "AI meeting assistants are sold by subscription in Germany", ["S2"], "sold by monthly subscription across Germany")],
      competitors: [
        {
          id: "C1",
          name: "Protokolla",
          website: "https://protokolla.test/",
          included: true,
          droppedReason: null,
          sellsProduct: fact("F2", "Protokolla sells an AI meeting assistant", ["S1"], "KI-Meeting-Assistent für Ihre Besprechungen"),
          sellsInCountry: fact("F3", "Protokolla serves customers in Germany", ["S1"], "Für Teams in ganz Deutschland"),
        },
        {
          id: "C2",
          name: "ChatHelper",
          website: null,
          included: false,
          droppedReason: "Sells a general chatbot, not a meeting assistant.",
          sellsProduct: null,
          sellsInCountry: null,
        },
      ],
      prices: [
        {
          competitorId: "C1",
          plan: "Team plan",
          status: "found",
          amount: 49.99,
          currency: "EUR",
          period: "per_month",
          fact: fact("F4", "Protokolla charges €49.99 a month for its team plan", ["S1"], "Team-Tarif: 49,99 € pro Monat"),
        },
      ],
      marketFigures: [
        {
          label: "German AI meeting assistant market size",
          amount: 1.2,
          unit: "EUR billion",
          year: 2025,
          estimate: true,
          fact: fact("F5", "The German AI meeting assistant market was estimated at €1.2B in 2025", ["S3"], "estimated at EUR 1.2 billion in 2025"),
        },
      ],
      trends: [fact("F6", "Interest in AI meeting assistants rose in 2026", ["S2"], "interest rose in 2026")],
      swot: {
        strengths: [{ kind: "analysis", id: "A1", text: "Subscription pricing is easy to compare.", basedOn: ["F4"] }],
        weaknesses: [{ kind: "analysis", id: "A2", text: "Only one verified competitor publishes prices.", basedOn: ["F4"] }],
        opportunities: [{ kind: "analysis", id: "A3", text: "Rising interest may support a new entrant.", basedOn: ["F6", "F5"] }],
        threats: [{ kind: "analysis", id: "A4", text: "An established subscription player already covers the country.", basedOn: ["F3"] }],
      },
    },
  };
}

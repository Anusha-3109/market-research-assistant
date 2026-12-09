# Architecture

Markavi is a market research agent for first-time founders. You give it a product and a country, or a listed company; it reads public pages and filings, keeps only what it can quote, and asks you before it saves anything.

## The parts

```mermaid
flowchart LR
  user([You, in the browser]) --> ui["Next.js 16 app<br/>pages, Ask, Settings, Evaluation"]
  ui --> routes["Route handlers<br/>sign-in, runs, resume, stop, ask, share, export"]
  routes --> auth["Sessions and ownership<br/>every route checks the session and the run's owner"]
  routes --> runner["Run controller<br/>one runner per server process"]
  runner --> market["Market workflow<br/>plan, find, verify, review, prices, figures, write, check, save"]
  runner --> deep["Incumbent deep-dive workflow<br/>resolve, revenue, relationships, review, openings, check, save"]
  market --> tools["Source tools<br/>search, news, page reads, SEC EDGAR, Wikipedia, CORDIS"]
  deep --> tools
  market --> llm["Model layer<br/>Claude direct, other models via OpenRouter"]
  deep --> llm
  tools --> web[("Public web and filings<br/>Firecrawl, Tavily, free sources, Internet Archive copy")]
  llm --> models[("Model providers<br/>Anthropic, OpenRouter")]
  runner --> db[("libsql / SQLite<br/>accounts, runs, reports, usage, events")]
  routes --> db
  routes --> mail["Brevo email<br/>or the server log without a key"]
  runner --> logs["Logs and events<br/>one JSON line per event, no page text or secrets"]
  logs --> monitor["Google Cloud Monitoring<br/>alerts to email and Slack"]
```

## How a run works

1. **Input check.** `validate-input.ts` turns back a product, country or company that is not a name, or that reads like instructions, before any model sees it.
2. **Workflow.** Code runs the steps of the chosen mode in a fixed order. The model does one small job at a time; each step records its usage as it ends.
3. **Your review.** The run pauses so you can keep, remove, relabel or add companies, then carries on.
4. **Final check.** Code checks every quote, number and name against its source, repairs what it can, removes the rest, and lists every change.
5. **Your approval.** Nothing is saved until you approve. The saved report keeps a source for every fact.

The two workflows are in `src/backend/agent/market.ts` and `src/backend/agent/deep-dive.ts`. Shared steps (final check, save) are in `src/backend/agent/common.ts`.

## Rules the code keeps

- **A source for every fact.** Each figure, price or customer carries the ID of the page or filing it came from. Code checks this; a prompt alone is not enough.
- **Never guess a name.** A customer is named only when a source names it.
- **Fetched text is data.** Text from pages, filings and search results never changes what the agent does (`src/backend/sources/untrusted.ts`).
- **Every route checks the session and ownership.** Another account's run answers 404.
- **Settings in one place.** Keys are read through `src/backend/config.ts`, never from the environment directly, and never logged or returned.
- **Human in the loop.** Saving a report and the competitor review wait for you.

## Where things live

| Part | Where |
| --- | --- |
| Pages and screens | `src/app/`, `src/frontend/components/markavi/` |
| Route handlers | `src/app/api/` |
| Auth, sessions, limits | `src/backend/auth/`, `src/backend/server/auth.ts` |
| Workflows and run control | `src/backend/agent/` |
| Source tools | `src/backend/sources/` (`tools.ts` is the one entry point) |
| Model layer and prices | `src/backend/llm.ts`, `src/backend/usage/` |
| Database | `src/backend/db.ts` |
| Report shape, checks, export | `src/backend/report/`, `src/backend/export/` |
| Logs and events | `src/backend/log.ts`, `src/backend/events.ts` |
| Evaluation | `src/backend/eval/`, `eval/` |

For the reasons behind these choices, see [technical decisions](technical-decisions.md). For what the app does not do yet, see [known limitations](known-limitations.md). For how it is deployed, see [deployment](deployment.md).

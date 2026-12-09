<p align="center">
  <img src="docs/images/markavi-logo.svg" width="320" alt="Markavi logo" />
</p>

<p align="center"><strong>Market knowledge for founders who know how to build, with a source for every fact.</strong></p>

<p align="center">
  <img src="https://img.shields.io/badge/LangGraph-1.7-1C3C3C?logo=langchain&logoColor=white" alt="LangGraph 1.7" />
  <img src="https://img.shields.io/badge/python-3.12-3776AB?logo=python&logoColor=white" alt="Python 3.12" />
  <img src="https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white" alt="Next.js 16" />
</p>

<p align="center">
  <a href="https://github.com/Anusha-3109/market-research-assistant/actions/workflows/tests.yml"><img src="https://github.com/Anusha-3109/market-research-assistant/actions/workflows/tests.yml/badge.svg" alt="Tests passing" /></a>
  <a href="https://github.com/Anusha-3109/market-research-assistant/actions/workflows/deploy.yml"><img src="https://github.com/Anusha-3109/market-research-assistant/actions/workflows/deploy.yml/badge.svg" alt="Deploy passing" /></a>
</p>

Markavi is a market research agent for first-time founders. You give it a product and a country, or a listed company that leads a market. It reads the companies' own pages and filings, keeps only what it can quote, and asks you before it adds anything to your report. Every fact in the report carries the number of its source. It is built with LangGraph, Claude and OpenRouter, and a Next.js web app.

The AI Engineering Capstone brief is in [`docs/capstone-brief.md`](docs/capstone-brief.md).

<p align="center">
  <video src="public/markavi-demo.mp4" controls width="100%"></video>
</p>

## Contents

- [Purpose](#purpose)
- [Quick start](#quick-start)
- [How to use it](#how-to-use-it)
- [Example use cases](#example-use-cases)
- [How it works](#how-it-works)
- [Observability](#observability)
- [Error handling and safety](#error-handling-and-safety)
- [Tests](#tests)
- [Deployment](#deployment)
- [Project structure](#project-structure)
- [Uses and cost](#uses-and-cost)
- [Evaluation](#evaluation)
- [Accounts and security](#accounts-and-security)
- [Capstone](#capstone)

## Purpose

### Target user

First-time founders who have expertise in building a product, such as AI products, but not in the market they want to enter. They cannot afford an analyst or paid research reports. Also useful for small business owners considering a new product or a new region.

Example: an AI engineer knows how to build an LLM assistant and is looking at in-car voice AI. They don't know who leads that market (Cerence, a large listed company), how strong it is, or where a small company could fit.

### Problem

Before launching, a founder needs to understand the competitors, pricing, customer needs and market trends. Today this means searching many websites by hand, copying notes into a document, and trying to make sense of them. It takes days, the result is unstructured, and it is often unclear where each number came from.

It is harder when large listed companies lead the market. The facts are spread across annual reports, earnings releases and news. One-off payments can make revenue look stronger than it is, press releases mix facts with marketing, and it is unclear who is a competitor and who is only a partner or supplier.

### Solution

An AI agent that gives the founder the market knowledge they lack, with a source for every fact. It has two modes:

* Market for a product: the founder enters a product and a target country. The agent searches live web and news sources and verifies which companies really compete in that country. It reads their prices first-hand from their own websites and produces a structured report.
* Incumbent deep-dive: the founder enters a listed company that leads the market, for example Cerence (CRNC). The agent reads its SEC filings, earnings releases and news. It:
   * sorts the other companies into competitors, partners and suppliers;
   * shows one-off revenue separately;
   * lists customer wins, naming a customer only when a source names it;
   * ends with the gaps a small company could realistically fill, and the areas only large companies can enter.

**Why an agent**

Market research is a chain of decisions, not one question: which companies to look at, which pages to read, whether a price really belongs to the product, and when to stop. A single prompt cannot search, read, check and come back with a verified answer. An agent can plan the searches, call the search and page tools, check each quote against the text it came from, and pause for the founder where a judgement is needed. The checks stay in code, so the agent cannot skip them.

## Quick start

Requirements: Node.js 20 or newer (developed on Node 24) and an OpenRouter key.

```powershell
npm install
copy .env.example .env.local   # then add OPENROUTER_API_KEY
npm run dev                    # http://localhost:3000
```

Settings are read once when the server starts, so restart `npm run dev` after changing `.env.local`.

## How to use it

Run `npm run dev`, then open **http://localhost:3000**. Sign in (the first account becomes the owner), choose a mode, and start a run. The run shows its progress and pauses so you can review the companies it found before it reads prices. After your approval it saves a report with numbered sources. You can then ask follow-up questions, rate the answers and download the report.

The twelve steps, with every screen and setting, are in [docs/using-the-app.md](docs/using-the-app.md).

## Example use cases

- **"Who would I compete with, and what do they charge?"** A market for an AI meeting assistant in Germany, with verified competitors and their prices.
- **"Where could a small company compete with the market leader?"** A deep-dive on a listed company, with the gaps a small player could fill.
- **"Is there room in a narrow, specialised market?"** A market run on a niche product, showing how many real competitors there are.

All three, each from a real run, are in [docs/example-use-cases.md](docs/example-use-cases.md).

## How it works

Markavi runs each mode as a fixed LangGraph workflow. Code decides the order of the steps and checks every result, and the model does one small job at a time. A market run plans its searches, finds the candidate companies, checks each one on its own website, and pauses for your review. It then reads their prices, writes the analysis and runs the final check before you approve the save. A deep-dive follows the same pattern with filings and news in place of the market search.

```mermaid
flowchart LR
  subgraph Market["Market for a product"]
    direction LR
    m1[Plan searches] --> m2[Find candidates] --> m3[Check each company's site] --> m4{Your review}
    m4 --> m5[Read prices] --> m6[Market figures] --> m7[Write analysis] --> m8[Final check] --> m9{Your approval}
  end
  subgraph Deep["Incumbent deep-dive"]
    direction LR
    d1[Company by ticker] --> d2[Revenue from SEC] --> d3[Competitors and partners] --> d4{Your review}
    d4 --> d5[Openings and risks] --> d6[Final check] --> d7{Your approval}
  end
```

The step-by-step detail and the limits are in [docs/how-a-run-works.md](docs/how-a-run-works.md).

## Observability

Markavi records what it does in four places. Each model call, search and page read is saved as a row with its tokens, credits, cost and time, so a run's cost can be checked step by step. The app writes one JSON line per event, with no page text, typed questions, keys or email addresses. Refused input, reached limits and errors are also saved in the `app_events` table. With a LangSmith key set, each run is traced in LangSmith, and Google Cloud Monitoring alerts the owner when the app is down or costs spike. The owner's Monitoring page and two health checks, `/api/health` and `/api/status`, show the same state. The details are in [docs/observability.md](docs/observability.md).

## Error handling and safety

Failures are shown as plain messages rather than raw errors, and a source that fails is replaced by a backup. Text fetched from the web is treated as data, never as instructions to the agent, and every quote and number is checked in code before it reaches a report. Nothing is saved without your approval. The safety measures and what they guard against are in [docs/accounts-and-security.md](docs/accounts-and-security.md) and [docs/ethics-and-privacy.md](docs/ethics-and-privacy.md).

## Tests

950 tests in 73 files (Vitest). They replace the model and every outside service with fakes, so they need no API keys, credit or internet. Each piece of logic has a test for what it should do and for the case where it must refuse or fail.

```powershell
npm test
```

```powershell
npm run lint
```

```powershell
npm run typecheck
```

GitHub runs all three on every push to `main` and `nextjs-rebuild` (`.github/workflows/tests.yml`).

What each test file covers is in [docs/tests.md](docs/tests.md).

## Deployment

Markavi runs on **Google Cloud Run** (`markavi-next`, `europe-west1`), behind a sign-in screen. The data lives in Turso, the keys in Secret Manager, and the image is built from the Dockerfile. How it is set up and how to deploy a new version is in [docs/deployment.md](docs/deployment.md).

## Project structure

```
MARKAVI-NEXT
│
├── FRONTEND             src/frontend/
│   ├── components       start, research screens, reports, Ask, settings, sign-in
│   └── lib              the browser helpers and the theme
│
├── BACKEND              src/backend/
│   ├── agent            the two LangGraph workflows, checks, run controller
│   ├── sources          search, news, page reading, SEC EDGAR, CORDIS, Wikipedia
│   ├── auth             accounts, sessions, passwords
│   ├── report           report shape, rule checker, storage, charts
│   └── usage · feedback · eval · i18n · server · db · config · log
│
├── APP                  src/app/
│   └── pages and API routes (Next.js app router)
│
├── DATA AND TOOLS       eval/ · scripts/ · deploy/ · public/
│
└── docs/ · tests · Dockerfile · .github/workflows/
```

The words in capitals are groups; the real folders are `src/frontend/`, `src/backend/` and `src/app/`.

How the parts work together:

```mermaid
flowchart TD
  browser([Browser]) --> app["APP · src/app<br/>pages and API routes"]
  app --> ui["FRONTEND · src/frontend<br/>screens, sidebar, Ask"]
  app --> auth["BACKEND · auth<br/>session and ownership checks"]
  app --> runner["BACKEND · agent<br/>run controller"]
  runner --> wf["market and deep-dive workflows"]
  wf --> tools["BACKEND · sources<br/>search, pages, SEC EDGAR, CORDIS"]
  wf --> llm["BACKEND · llm<br/>Claude direct, others via OpenRouter"]
  runner --> db[("BACKEND · db<br/>Turso / libsql")]
  runner --> logs["BACKEND · log and events"]
```

The parts in detail, with the file map, are in [docs/architecture.md](docs/architecture.md).

## Uses and cost

Every step of a run (a model call, a search, a page read) is saved as one row as soon as it ends, with tokens, search credits, cost in USD and time taken. A run that is stopped or fails keeps the rows of the steps that finished. The cost of a model call is the one OpenRouter reports; if that is missing, it is estimated from OpenRouter's listed token prices and marked as an estimate. A market run costs about $0.06–0.08 of model calls and 30–45 Firecrawl credits; a deep-dive about $0.01.

## Evaluation

Markavi is measured on five cases, each with an answer key that a person checked against the companies' own pages and SEC filings. The results are compared round by round, and the measures for each round are in [docs/evaluation.md](docs/evaluation.md). The same results are on the Evaluation page in the app.

### Ask checked with DeepEval

Ask's answers are scored with [DeepEval](https://github.com/confident-ai/deepeval) 4.3.7, an open-source evaluation library, with Gemini 3.8 Flash as the judge. Faithfulness (whether an answer sticks to the report) averages 0.98, and answer relevancy averages 0.92. When a report does not cover a question, Ask says so. The measures and how to run the scorer are in [docs/ask-deepeval.md](docs/ask-deepeval.md).

### Regression checks

A change must not break a task that passed before. `npm run eval:compare` compares the newest evaluation round with the accepted one, case by case, using only saved files. It runs in CI on every push. Hard checks (the evidence rules) fail the build; soft checks (companies and prices found) are reported for review. The rules are in [docs/regression-checks.md](docs/regression-checks.md).

### Agent models compared

Four models were run on the same five cases and judges: gpt-4.1-mini, gpt-5.4-mini, gpt-4o-mini and gemini-3.8-flash. They find the same companies, because the searches and checks are code. They differ in Ask quality, cost and speed. All four can be chosen in Settings. The table and the rounds are in [docs/agent-models.md](docs/agent-models.md).

## Accounts and security

Each person signs in to their own account, with their own runs, saved reports and settings. Passwords are stored only as salted hashes, sign-in attempts are limited, and there are daily run and cost limits. Every API route checks the session and that the run belongs to the signed-in user. The details are in [docs/accounts-and-security.md](docs/accounts-and-security.md).

## Capstone

This project is the AI Engineering Capstone. It follows [Case 2: AI agent for task automation](docs/capstone-brief.md#case-2-ai-agent-for-task-automation), with evaluations, observability, safeguards and deployment added. The full brief is in [docs/capstone-brief.md](docs/capstone-brief.md).

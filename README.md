# Markavi

**Market knowledge for founders who know how to build, with a source for every fact.**

> Status: rebuild in progress (Next.js). Steps 1–3 of the build plan are done.
> The Sprint 3 version (Python, Streamlit) is in `../market-research-assistant`.

## Why I built it

I build AI products, but I don't always know the markets they could be used in.
When I looked at in-car voice AI, I knew how to build an LLM assistant, but not
who leads the market, how strong Cerence is, or where a small company like mine
could fit. This agent gives founders like me that market knowledge, with a
source for every fact.

## Target user

First-time founders who have expertise in building a product, such as AI
products, but not in the market they want to enter. They cannot afford an
analyst or paid research reports. Also useful for small business owners
considering a new product or a new region.

Example: an AI engineer knows how to build an LLM assistant and is looking at
in-car voice AI. They don't know who leads that market (Cerence, a large listed
company), how strong it is, or where a small company could fit.

## Problem

A founder may be strong at building, but before launching they need to
understand the market:

- the competitors
- pricing
- customer needs
- market trends

Today this means searching many websites by hand, copying notes into a
document, and trying to make sense of them. It takes days, the result is
unstructured, and it is often unclear where each number came from.

It is harder when large listed companies lead the market. The facts are spread
across annual reports, earnings releases and news. One-off payments can make
revenue look stronger than it is, press releases mix facts with marketing, and
it is unclear who is a competitor and who is only a partner or supplier.

## Solution

An AI agent that gives the founder the market knowledge they lack, with a
source for every fact. It has two modes:

- **Market for a product:** the founder enters a product and a target country.
  The agent searches live web and news sources and verifies which companies
  really compete in that country. It reads their prices first-hand from their
  own websites and produces a structured report.
- **Incumbent deep-dive:** the founder enters a listed company that leads the
  market, for example Cerence (CRNC). The agent reads its SEC filings, earnings
  releases and news. It:
  - sorts the other companies into competitors, partners and suppliers;
  - shows one-off revenue separately;
  - lists customer wins, naming a customer only when a source names it;
  - ends with the gaps a small company could realistically fill, and the areas
    only large companies can enter.

## Run it locally

Requirements: Node.js 20 or newer (developed on Node 24) and an OpenRouter key.

```powershell
npm install
copy .env.example .env.local   # then add OPENROUTER_API_KEY
npm run dev                    # http://localhost:3000
```

Settings are read once when the server starts, so restart `npm run dev` after
changing `.env.local`.

Check that the model, database and usage record work:
http://localhost:3000/api/health returns a short model reply with its tokens and cost.

```powershell
npm test            # unit tests
npm run lint
npm run typecheck
```

## Usage and cost

Every step of a run (a model call, a search, a page read) is saved as one row
as soon as it ends, with tokens, search credits, cost in USD and time taken.
A run that is stopped or fails keeps the rows of the steps that finished.
The cost of a model call is the one OpenRouter reports; if it is missing, it is
estimated from OpenRouter's listed token prices and marked as an estimate; if
neither is available it is marked unknown and the run's total is shown as a
minimum.

## Build plan

1. Scaffold, settings check, OpenRouter, usage record, health check — **done**
2. Data model: report as structured data, a source ID on every fact — **done**
3. Source layer: Firecrawl search and page reading, free fallbacks, SEC EDGAR — **done**
4. Workflows: market report and incumbent deep-dive (LangGraph), with review pauses
5. Validation: reject unsourced figures and guessed customer names
6. Chat and UI: the two modes, streaming answers, review cards
7. Accounts and sessions
8. Evaluation set (including Cerence and SoundHound cases)
9. Exports: Markdown, PDF, slides
10. Deployment
11. Documentation: security, evaluation results, known limitations
12. Final review against the Sprint 3 baseline

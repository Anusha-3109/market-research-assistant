# Final review: the rebuild next to Sprint 3

Step 12 of the build plan. The Sprint 3 version (Python, Streamlit, in
`../market-research-assistant`) was read, not changed, and compared feature by feature
with this rebuild (Next.js) on 3 December 2026.

## In short

The rebuild does one job, a checked market report, much better: every fact carries the
quote it came from, code checks those quotes and numbers, a second mode reads a listed
company's SEC filings, and an evaluation measures the result. To get there it dropped
Sprint 3's open chat agent and several of its extras (demand trends, currency
conversion, memory across sessions, the side assistant). Those are listed below with the
reason, so a reader does not expect them.

## Better in the rebuild

| Area | Sprint 3 | Rebuild |
|---|---|---|
| Evidence | Numbered sources; a check that lists problems | Every fact has its source ID and quote; each quote is found again in the text read and each number in its quote; the final check repairs what it can, removes the rest and lists every change at the save |
| Competitors | Checked, then a review pause | Also reads country sections and the legal notice (Impressum), shows each company with its quote; 0 wrong companies in every evaluation round |
| Prices | The number must appear on the page | Also in its quote, no discounts, a price behind a form looked for elsewhere on the site |
| Listed companies | Yahoo Finance and Wikidata figures | A whole mode: revenue from SEC XBRL, one-off items kept apart, competitors, partners and suppliers labelled, unnamed customers never given a guessed name |
| Input safety | Length limit, a country required | Names only, instructions refused in six languages, hidden characters removed from fetched text, a live prompt-injection check |
| Page reading | Tavily, then a direct fetch | Firecrawl, Tavily, a safe direct fetch, then an Internet Archive copy; a 24-hour cache |
| Accounts and limits | Invite code, salted passwords, reset email | Also sessions, sign-in limits, daily run and cost limits, delete account, a same-site check on every change |
| Cost | Per answer | Per step (every model call, search and page read), a Usage tab, run limits |
| Owner's view | Each account's own use | Dashboard, Analytics, Monitoring with Google Cloud alerts |
| Models | 3, one setting for everyone | 4 evaluated models, each account chooses, with its evaluation results shown |
| Languages | English and German | Six; a report is written in its language from the start |
| Measured quality | 1040 unit tests | 687 unit tests plus an evaluation: five checked cases, scored in code, a three-judge panel checked against a person, and Ask's answers scored by DeepEval, shown on an Evaluation page |
| Deployment | Cloud Run, tests then deploy | Also Turso, Secret Manager, a status check and alerts |

## The same, or changed on purpose

- **Stop, reopening a past run, numbered citations with an "official" badge, Markdown /
  PDF / slides downloads, the review and save pauses, tool switches, ratings with
  reasons and fixed tips, LangSmith tracing, the terminal runner:** kept, most of them
  extended.
- **Start screen:** nine example cards became a two-mode form, with *Try* examples on the
  Help page.
- **Answer style:** one global setting became tone and length per account for Ask.
- **Translating a finished report** was replaced by writing it in its language from the
  start (see [technical decisions](technical-decisions.md)).

## Dropped, and why

| Sprint 3 feature | Why it is not in the rebuild |
|---|---|
| Open chat agent with single-question tools (search, news, page reader, trend, financials) and next-question suggestions | Ask answers only from the saved report's checked facts (and its analysis, cited by those facts), so every answer can be traced to a quote. A free agent could not be held to that rule |
| Demand trend (Google Trends, Wikipedia page views) | A trend line is not a fact with a quote; the report keeps market figures that a page states, judged for fit |
| Currency conversion (ECB rates) | Prices stay as the company states them, in its own currency, so they match their quote |
| Company figures from Yahoo Finance and Wikidata | Replaced by SEC filings for listed companies; the Wikipedia lookup is still in the code but not used |
| Metasearch (Bing, Yahoo, Google) | Search results come from Firecrawl or Tavily, with DuckDuckGo as the free backup, which was enough in every evaluation round |
| Memory across sessions ("What I remember") | Memory is per run (checkpoints) and per report (Ask history); account settings hold the lasting choices |
| Side assistant on every screen | The Help page and the Ask panel on each report cover it |
| Snapshot view and investor one-pager | The report page and its three downloads replace them |
| Ratings sent to LangSmith traces | Ratings are kept in the app's database and used there (Feedback numbers, learned tips) |
| Smaller ones: a switch to skip the competitor review, a backup model, editing the system prompt in Admin, downloading single chat answers | The review is the main human check and stays on; models are a fixed, evaluated list; prompts are code, covered by the evaluation |

Worth adding later: the demand trend and currency conversion could return as labelled
extras (never as facts), and the unused Wikipedia lookup could fill company basics in a
market report.

## Docs checked

Every doc was checked against the code on 3 December: about 90 file paths, every npm
script, the run and daily limits, the model list, the routes, the account rules, the
alert thresholds, the evaluation numbers and the deployment files. Eleven statements were
out of date and are corrected in the same change (three fixed searches, up to three
comparison articles, 14 candidates checked, two rounds per model, Gemini's run limits,
the theme tests in the test table, three alert policies, and a few more).

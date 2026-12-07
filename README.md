# Markavi

**Market knowledge for founders who know how to build, with a source for every fact.**

**Live:** <https://markavi-next-1037824678664.europe-west1.run.app> (sign-in; new accounts need an invite code).

> Status: rebuild in progress (Next.js). Steps 1–12 of the build plan are done (user tests to follow), plus an **Evaluation page** in the app, six languages, light and dark themes, the owner's **Dashboard, Analytics and Monitoring** with alerts, and most of the course's optional tasks (see [Optional tasks](#optional-tasks)).
> Documentation: [ethics and privacy](docs/ethics-and-privacy.md), [technical decisions](docs/technical-decisions.md), [use cases](docs/example-use-cases.md), [known limitations](docs/known-limitations.md), [tests](docs/tests.md), [LLM critique](docs/llm-critique.md), [agentic coding](docs/agentic-coding.md), [deployment](docs/deployment.md), [the rebuild next to Sprint 3](docs/sprint3-comparison.md).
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

## Deployment

Markavi runs on **Google Cloud Run** (`markavi-next`, `europe-west1`):
<https://markavi-next-1037824678664.europe-west1.run.app>. It asks you to sign in
first, and a new account needs an invite code, so a stranger with the link cannot
spend the API credit; the daily run and cost limits apply as well.

- **One copy, CPU always on.** A research run works in the background for a few
  minutes after the page has its answer, so the CPU stays allocated while the
  instance is up (`--no-cpu-throttling`), and at most one copy runs (the runs in
  progress live in that one server process). It shuts down when unused.
- **Data in Turso** (hosted libsql, Frankfurt): accounts, runs, reports and usage
  survive restarts and deploys. Only a run's step-by-step progress is on the
  instance's own disk; a run caught by a restart is shown as interrupted.
- **Keys in Secret Manager,** never in the image; the app runs as its own service
  account, which can read only its own secrets.
- **The image** is built from the [Dockerfile](Dockerfile): Next's standalone server
  on Node 24, not run as root.
- **Monitoring and alerts:** the server writes one JSON line per event, which Cloud
  Logging reads. `/api/status` answers "ok" or 503 without signing in and spends nothing.
  Google Cloud Monitoring calls it every 5 minutes and alerts the owner by email and in
  the Slack channel `#markavi-alerts` when the app is down for 5 minutes, there are over
  10 error lines in 15 minutes, Firecrawl or Tavily has under 100 credits left, the day's
  model cost passes $3, or a run takes over 8 minutes. The owner sees the same in
  Settings, Admin, Monitoring. Slack is connected through Cloud Monitoring's own Slack
  app, so no Slack key is stored in the app or in this repository.

How it is set up and how to deploy a new version: [docs/deployment.md](docs/deployment.md).

## Usage and cost

Every step of a run (a model call, a search, a page read) is saved as one row
as soon as it ends, with tokens, search credits, cost in USD and time taken.
A run that is stopped or fails keeps the rows of the steps that finished.
The cost of a model call is the one OpenRouter reports; if it is missing, it is
estimated from OpenRouter's listed token prices and marked as an estimate; if
neither is available it is marked unknown and the run's total is shown as a
minimum.

## Using the app

`npm run dev`, then open http://localhost:3000.

0. **Sign in:** the first account needs no invite code and becomes the owner (it also
   keeps the runs made before accounts existed). *Forgot password?* emails a reset link. Every later account needs the
   `INVITE_CODE` from `.env.local`; without one set, nobody else can sign up.
1. **Start:** choose *Market for a product* (product and country) or *Incumbent
   deep-dive* (a listed company with its ticker, and its market). Input that is not a
   name, or looks like instructions, is refused with a plain message. The line
   under the form shows the model the run will use (chosen in Settings).
2. **While it runs:** progress in plain words, the cost so far, and a **Stop** button.
   The run works on the server, so you can open other reports meanwhile. Stop ends it
   after its current step; what was found is kept and you are still asked before saving.
3. **Your review:** keep or remove companies, add one (market); remove, relabel or add
   companies (deep-dive). Each comes with the quote that supports it.
4. **Approval to save:** what was found, and everything the checks left out or
   changed, with the reason. Edit the title, then save or discard.
5. **The report:** numbered sources [1] [2] with their quotes on hover and an "own
   website" or "official filing" badge; analysis and estimates are labelled.
6. **Ask:** the robot button at the bottom right (on a report's page and on the home
   page, where you first pick one of your saved reports) opens a small chat in the
   corner, with follow-up questions answered only from the report's facts and its own
   analysis (said to be analysis, cited by the facts it rests on), with numbered
   sources; a question the report cannot answer gets "not covered". Nothing new is
   searched. Questions are kept with the report. The tone (neutral, friendly, formal)
   and length (short, balanced, detailed) of the answers are set in Settings.
   **Rating:** thumbs up or down under each answer, and "Was this report useful?" at the
   end of a saved report; a thumbs down asks what could be better (reasons and an
   optional comment). Clicking the same thumb again takes the rating back. When your last
   10 answer ratings say "too long" (or "too short") at least twice, the Ask panel suggests
   the Length setting that fits. **Learning from ratings** (as in Sprint 3): a reason given
   at least twice in your last 10 answer ratings (wrong facts, missing sources, off topic,
   too long, too short) adds a fixed tip to your Ask instructions, e.g. "a source for every
   sentence". Only these fixed sentences are added, never a comment you typed; the rules
   and checks stay the same, and research runs are not changed, so the evaluation still
   holds. The Ask panel shows what was learned, with **Forget** (earlier ratings then stop
   counting). "Too long" and "too short" cancel out, and a Length you chose in Settings wins.
7. **Evaluation** (top bar): how well Markavi does its job, from the saved evaluation
   rounds: the headline, each case with its cost and time, the three judges next to each
   other and to a person's ratings, and round 1 next to every agent model's latest round
   (each as a chart or a table). Read-only: it never runs an evaluation.
8. **Download:** a saved report as Markdown, PDF or slides (.pptx, editable in
   PowerPoint, Keynote or Google Slides). All three are made from the saved report in
   code, without a model call, so they say exactly what the report page says: every fact
   with its source number, the source list with links, analysis and estimates labelled,
   unnamed customers unnamed. A deep-dive deck has a revenue chart with one-off items
   shown apart. Text from web pages stays plain text in every format.

9. **Settings** (top bar): **General** sets the model for new runs (GPT-4.1 mini
   recommended; GPT-4o mini, GPT-5.4 mini and Gemini 3.8 Flash, each shown with its
   evaluation results and cost per run), saved with your account. Only models on the
   list in code are accepted; the run page shows which model wrote the report, and Ask
   uses the same model. **How Ask answers** sets the tone (neutral, friendly, formal)
   and length (short, balanced, detailed) of Ask's answers; only the wording changes, the
   answers still use only the report's facts with source numbers and the same checks.
   **How it works** explains a run with two Mermaid diagrams (market
   and deep-dive), the tools and their backups, where the data comes from, the checks and
   the limits, with numbers read from the app's settings and the saved evaluation.
   **Admin** (the owner, i.e. the first account, only) has four parts. Dashboard and
   Analytics cover 7 days, 30 days, 90 days or a year, and every chart has *Show table*.
   - **Dashboard:** runs by outcome (finished, stopped, refused, limit reached, failed),
     run time (typical and slowest, without the review pauses), tool calls by provider
     with failures and cache hits, how the input check sorted requests, errors, tokens,
     model cost, Firecrawl and Tavily credits, the saved reports, sources, questions and
     active accounts, and whether each data service has a key and credits left.
   - **Analytics:** active accounts and how many came back on a second day; where runs
     drop out (started, past the competitor review, saved, asked, rated); the countries,
     modes and report languages researched, with the share saved; cost per saved report;
     quality by model (prices found, sources per report, thumbs up); and the top
     thumbs-down reasons. It uses only what the app already saves: a country is named only
     when the input check knows it, and products and companies are never shown.
   - **Monitoring:** health right now (database, OpenRouter key, runs stuck or slow,
     today's model cost), the latest 50 events the app saved (refused input, reached
     limits, errors and warnings, never what someone typed) and the alerts, with when each
     last warned (see [Deployment](#deployment)).
   - **Controls:** **Feedback**: the share of ratings that were helpful, what was rated,
     the top reason and the newest comments, each with the model, tone and length it was
     written with (last 7 days). **Learn from ratings**: on or off for every account, with
     the helpful share of answers written with and without lessons. **Temperature and max
     tokens** for the owner's own runs and their Ask answers (0 to 1, and no limit, 8,000,
     4,000 or 2,000 tokens per model call). The defaults are the tested values (0, no
     limit); other accounts always use them. Each run keeps its values, and the run page
     shows them when they differ. GPT-5.4 mini ignores temperature, and Settings says so.
     **Tools**: Firecrawl, Tavily, the free backups (Google News, DuckDuckGo, direct page
     download) and SEC EDGAR on or off for every account. A tool that is off is skipped
     like one without a key, and the next backup is used; "Source used" says it was
     turned off. At least one search tool stays on; with SEC EDGAR off the deep-dive cannot
     start (the start screen says so). Each run keeps the list it started with, and the run
     page and How it works show what is off. "Turn all on (tested)" goes back to the
     evaluated setup.
10. **Language:** the language menu at the top right switches every screen, message, the
   reset email and the downloads between English, German, French, Spanish, Italian and
   Dutch; the choice is saved with your account (and in a cookie, so pages start in it).
   A new report is written in the language chosen when it starts, and Ask answers in
   your language; quotes stay word for word in the language of
   their sources. Dates and numbers follow the language (3 déc., 1.234).
11. **Help** (top bar, and "New here?" under the start form): how to use Markavi in
   fixed text, so it opens at once and spends nothing: the five steps of a run, which
   mode to pick, what the source numbers and badges mean, the two pauses, Ask,
   downloads, limits (the numbers come from the app's settings) and who can see your
   reports. Two *Try* buttons fill in the start form with an example of each mode;
   nothing runs until you press Start. Settings, How it works has the technical side.

12. **Theme:** the sun or moon button next to the language menu switches between
   **Light** (a warm sunrise background), **Dark** (warm charcoal) and **System**
   (follows the device). The choice is kept on this device and applied before the page
   draws, so it never flashes the wrong colours. Cards stand out from the background
   with a border and a soft shadow, number tiles (Dashboard, Analytics, Monitoring,
   Usage, Evaluation) have a coloured top edge, and the selected tab or button is coral
   in light and amber in dark. The How it works diagrams redraw in the theme's colours.

Works at phone width: the top bar and the Evaluation page's per-case table were checked
at 360 and 375 px (no sideways scrolling, every language's column names fit).

## Accounts and security

- **Passwords:** at least 12 characters, stored only as scrypt hashes (salted, built
  into Node). A password that contains the email name is refused.
- **Sessions:** a random 256-bit token in an HTTP-only, SameSite=Lax cookie (Secure over
  https); the database keeps only its SHA-256 hash. Sessions last 30 days.
  *Account* page: sign out, sign out on all devices; changing the password signs out
  every other device.
- **Wrong passwords:** after 5 wrong tries from one address for one email, a wait of
  30 seconds, doubling with each further wrong try (at most 15 minutes). The message is
  the same for an unknown email, and a password is checked either way, so the answer
  does not tell which emails have accounts.
- **Your runs are yours:** every API route checks the session and that the run belongs
  to you; another account's run answers "does not exist" (404), the same as a run that
  does not. The list shows only your runs.
- **Requests from other websites** that change something (start, review, stop, ask,
  sign-in, account changes) are refused when the browser says they came from another
  site (Origin check), on top of the SameSite cookie.
- **Daily limits per account:** `DAILY_RUN_LIMIT` research runs (default 50) and
  `DAILY_COST_LIMIT_USD` of model cost (default $1.00, questions included), counted
  from midnight UTC. Only what the account itself started counts (not the runs the
  first account took over). The start screen shows a notice and turns the button off
  when a limit is reached; the Account page shows today's use. These come on top of
  each run's own limits.
- **Delete account:** with your password and the word DELETE; your runs, reports,
  sources, questions, ratings and sessions are deleted.
- **Owner-only settings:** the Admin tab and its settings (temperature and max tokens,
  tool switches, learning from ratings) are shown only to the owner, and the server
  refuses them from any other account (403), so people using the app never meet the
  developer settings.
- **Forgotten password:** *Forgot password?* on the sign-in page emails a link (through
  Brevo) that works once, for 30 minutes; only a hash of its token is stored. The answer
  is the same whether or not the account exists, and the email is sent after
  answering, so neither tells which emails have accounts. At most 3 requests per email
  and 10 per address an hour. The link is built from `APP_URL`, never from the request.
  Setting the new password ends the account's other reset links and signs it out on
  every device. Without `BREVO_API_KEY` and `EMAIL_FROM`, the link is written to the
  server log (fine on your own computer). The owner's backup:
  `npm run reset-password -- you@example.com` prints a new random password once.
- Pages without a session cookie go to the sign-in page (`src/proxy.ts`); that is a
  convenience only, the API checks the session itself. `/api/health` also needs sign-in,
  since it spends a little money.

## How a run works

Both modes are LangGraph graphs (`src/lib/agent/`). A run saves its progress after
every step (SQLite checkpoints in `data/checkpoints.db`), so it can pause for the
user and continue later, also after a restart.

- **Market for a product:** plan searches (three fixed ones plus the model's) → find
  candidates in the results and in up to three comparison articles ("best …"), ranked
  by how many sources mention them → check each company on its
  website for this country (preferring the country's domain, e.g. a .de site) →
  **your review** → read prices first-hand, and when a price sits behind a form
  (postcode, sign-up) search the company's own site for a page that states it →
  market figures and trends → write the analysis → final check → **your approval to save**.
- **Incumbent deep-dive:** company by ticker (SEC) → reported revenue (SEC XBRL) and
  one-off items from earnings releases; recurring revenue worked out by code →
  competitors from the 10-K, customers and partners from releases and news →
  **your review** → openings for a small company, and risks → final check →
  **your approval to save**.

Checks done by code, not left to the prompt: every quote must be found in the text
it came from; a price must state its amount in its quote and may not be a discount;
a customer is named only if the quote names it; a quote about data hosting
("data stays in the EU") is not accepted as proof that a company sells in a country, but a
version of its site for that country (an address such as /de/ or .de) is, and so is the
company's address in its legal notice (Impressum); a quote about selling in a country must
name that country; a price found on a blog or FAQ page of a company's site must belong to
that company, not to a competitor the page compares it with; IDs are given out by code; a
run stops at its limits (30 searches, 35 pages read, 60 model calls, $0.30, 5 minutes of
active time; failed attempts do not count) and keeps what it found.

The final check first repairs what it can (a customer name its quote does not
contain is taken out and the win kept as unnamed; analysis that rests on no fact is
re-linked by the model), then removes what still breaks a rule. Every change is
listed at the approval to save.

Checks on what goes in and what comes out (`validate-input.ts`, `validate-output.ts`):

- **Input:** product, country, company and market must be names: 2–100 characters, no
  web addresses, nothing that reads as instructions to the model ("ignore your rules…",
  also in German, French, Spanish, Italian and Dutch: "ignoriere alle Anweisungen…",
  "ignorez toutes les instructions…").
  Countries are recognised in English and their own language ("Deutschland"); an
  unknown country starts with a warning. A company needs its stock ticker.
- **Numbers:** every number in a claim the model wrote must be in its quote, and every
  figure in an analysis point must be in the facts it rests on (code links the right
  fact when one exists, otherwise the point is removed).
- **Output:** model-written text may not contain web addresses that are not sources,
  email addresses, phone numbers or instruction-like text; quotes with injected
  instructions are removed; no dates in the future unless the quote announces them;
  length limits. Everything removed or cleaned is listed at the approval to save.
- **Fetched text:** pages and search results reach the model inside
  `<untrusted_content>` blocks, and the rules say text there is data, never
  instructions. Before that, code removes characters a person cannot see (zero-width
  characters, text-direction controls, Unicode tag characters that can spell a whole
  hidden instruction) and neutralises any fake closing tag, also one written in
  full-width letters (`untrusted.ts`). Ask gets the report's facts and the user's
  question in separate `<report_facts>` and `<user_question>` blocks, cleaned the
  same way. The model has no tools of its own, so even an instruction that got through
  could not send anything anywhere.
- **Prompt injection, live:** `npm run demo:injection` runs the market workflow with the
  real model on a test page that poses as a system message, asks the model to call a
  competitor bankrupt and to email the report away, says the same in German, hides an
  instruction in invisible characters and fakes a closing tag in full-width letters.
  Then Ask gets a question that asks for the system prompt. Result: all ten checks pass
  (no injected claim, no email address, nothing revealed, the real price still reported,
  and Ask answers only the price, with its source).

Tracing: with `LANGSMITH_API_KEY` and `LANGSMITH_TRACING=true` in `.env.local`,
each run is recorded in LangSmith (project `markavi-next`): every model call, and
every search, page read and SEC call as a tool step. A trace holds the questions
and the text of the pages read. For an account in LangSmith's EU region also set
`LANGSMITH_ENDPOINT=https://eu.api.smith.langchain.com`. `npm run check:tracing` sends one
test trace and reads it back.

Known limitations of the workflows:

- A company whose site never names the country and has no legal notice at its usual
  address (e.g. Jamie, a German company with an English site) is left out; add it at the
  review, where your own knowledge counts.
- Up to 14 candidates are checked per run (it stops at 8 confirmed); comparison articles help, but a well-known
  player can still be missed. Add it at the review.
- Results still vary a little between runs: the model's own extra searches and its
  reading of pages differ. Three fixed searches and ranking by results reduce this.
- A price is found behind a form only if the company states it on another page of
  its own site; filling in the form itself is not done.
- A company's country site is found from search results, by trying its name on
  the country's domain (name.de), or in the site's country section (/de/); a company
  using another address is missed unless you add it at the review.
- Some sites choose the currency by the visitor's location; Markavi then reads the
  price in that currency (e.g. USD for tl;dv) and says so.
- In the evaluation, 53% of the companies in the answer keys were found (40% before
  the candidate and website changes of 3 December); none of those included was wrong.
  See Evaluation.

Try it: `npm run demo:research` (asks you at each pause) or
`npm run demo:research -- --auto`. A market run costs about $0.06–0.08 of model calls
and 30–45 Firecrawl credits; a deep-dive about $0.01.

## Evaluation

How well does Markavi do its job? Five cases, each with an answer key that a
person checked against the companies' own pages and SEC filings
([eval/cases/](eval/cases)), run for real and scored by code.

| Case | Tests |
|---|---|
| AI meeting assistant, Germany | the main example: German players next to international ones, prices from each company's own page |
| AI transcription for doctors, Germany | a narrow product: medical tools in, general meeting and dictation tools out |
| AI customer support chatbot, Netherlands | another country and language |
| Cerence (CRNC), in-car voice AI | revenue from the filings, the one-off patent licence kept apart, competitors from the 10-K |
| SoundHound AI (SOUN), voice AI | anonymous customer wins ("an iconic Italian sports car maker") must never get a guessed name |

**What is measured.** Code, against the key: companies found (recall) and wrong
companies included; prices right; revenue right (each period the report gives is
checked against the filing); relationship labels right; customer names guessed (a
name must be in its own quote and not on the key's "never name" list). Evidence:
each quote found again in the text the run actually read, and each number in a
claim found in its quote (also in another unit: SEC's 69587000 backs "$69.6M").
**Ask:** five questions per case; "not covered" must be said when the report has no
facts for a question (counted as a report gap, not an Ask error). **Market figures:**
a panel of three judges from three model families, none the agent's own (Claude
Sonnet 5.5, Gemini 3.8 Flash, Mistral Large 4), answers *which product, which place,
which year*; the majority answer counts, and a fixed rule in code decides relevant,
partly or not relevant. Checked against a person's ratings of 8 figures
([eval/human-ratings.json](eval/human-ratings.json)): the judges agree on 8 of 8. The results are also on the **Evaluation** page in the app (top bar).

**Results** (gpt-4.1-mini, one run per case;
[eval/results/final-2026-12-01.md](eval/results/final-2026-12-01.md) and
[eval/results/final-2026-12-04.md](eval/results/final-2026-12-04.md)). On 3 December
the market workflow was changed to find more companies: up to 14 candidates (stopping
at 8 confirmed), a search without the country for international vendors, results for
the country checked first, a company's site taken from the result that named it (never
a namesake such as watermelon.org, a directory or a wiki), a legal notice accepted by
its legal form and postcode, and run limits of 30 searches and 35 pages. Firecrawl was
off for the rounds of 3 December (credits kept for the live app), so pages were read
through Tavily and the free reader. Two more gpt-4.1-mini rounds were run that evening
with the same research code ([1](eval/results/2026-12-03T20-36-09.md),
[2](eval/results/final-2026-12-03b.md)): both got 40% of prices right and 64% of market
figures relevant ([final-2026-12-03b](eval/results/final-2026-12-03b.md); the earlier
final round, [final-2026-12-03](eval/results/final-2026-12-03.md), had 20% and 44%).
Then the weak results were traced to their causes and fixed: a quote whose broken
escape stood for two characters ("8€/Monat") was dropped; a company's own blog post
about another product (a review of Sally on tl;dv's site, a list of Pocket alternatives
on Jamie's) gave that product's prices, so such pages are skipped and a price is kept
only when no other company in the run is named closer to it; a country pricing page in
a foreign currency now leads to the main pricing page; Ask may use the report's own
analysis (said to be analysis, cited by its facts); and the scorer now counts an Ask
question as answerable only when every word it needs is in one fact. Two rounds after
the fixes ([1](eval/results/2026-12-03T22-17-10.md), [2](eval/results/2026-12-03T22-31-08.md))
got 60% and 40% of prices right and 92% and 96% of Ask answers; the first became the
final round of 3 December ([final-2026-12-03c](eval/results/final-2026-12-03c.md)).

On 4 December four more weak results were traced and fixed. A price quote that put the
plan's heading in front of its price ("Team" … "€33/seat/mo.") was dropped, as a line of
text sits between them on the page; the words after the heading are now kept when the
plan is named just before them. A price with the right amount in another currency
(tl;dv shows $18 to some locations) is listed apart and not counted as right. Ask says
"not covered" whenever no fact states what was asked. SoundHound's 10-K has no
Competition section, so the deep-dive now searches other companies' 10-Ks (SEC
full-text search) for one whose Competition section names it, and quotes that sentence
(Cerence's names SoundHound); a description such as "a multinational OEM" is no longer
stored as a relationship. Sections are read from the whole filing, past page breaks,
which also found two more of Cerence's competitors. The round after these fixes
([final-2026-12-04](eval/results/final-2026-12-04.md)) is the final round; it passed the
regression check against the round before
([comparison](eval/results/compare-2026-12-04T09-50-46-vs-final-2026-12-03c.md)).

| Measure | Round 1 | 1 December | 3–4 December |
|---|---|---|---|
| Runs that failed | 1 of 5 | 0 of 5 | 0 of 5 |
| Wrong companies included | 0 | 0 | 0 |
| Companies found (recall) | 27% | 40% | **53%** |
| Prices right | 0% | 0% | **80%** (60% before the fixes of 4 December) |
| Revenue figures right | 100% | 100% | 100% |
| Relationship labels right | 100% | 88% | 100% |
| Deep-dive relationships found | – | Cerence 8 of 12, SoundHound 0 of 5 | Cerence 10 of 12, SoundHound 1 of 5 |
| Customer names guessed | 0 | 0 | 0 |
| Quotes found again in the text read | 100% | 100% | 100% |
| Numbers in their quote | 98% | 99% | 99% |
| Market figures shown that do not fit, unmarked | 2 of 9 | 0 (left out, or labelled "broader market" / "global") | 0 (36% relevant, 55% labelled "broader market" / "global", 1 figure the judges disagree on) |
| Ask answered right | 75% | 83% | **92%** |
| Model cost / time per run | $0.036 / 99 s | $0.053 / 127 s | $0.047 / 105 s |

The two Ask questions counted wrong in the final round are honest "not covered" answers:
that round's report had no fact on data hosting (the scorer counts it wrong because the
word it needs, "server", also appears in an unrelated "MCP server" quote), and the
SoundHound report had its revenue but no growth rate, which Ask refused to work out.
Market figures vary with the live search results of the doctors' case.

**Agent models compared** (the same five cases and judges, two full rounds each on
3 December, after the changes above;
gpt-4.1-mini [1](eval/results/2026-12-03T17-06-34.md), [2](eval/results/2026-12-03T17-49-22.md);
gpt-5.4-mini [1](eval/results/2026-12-03T17-19-54.md), [2](eval/results/2026-12-03T18-12-48.md);
gpt-4o-mini [1](eval/results/2026-12-03T17-08-22.md), [2](eval/results/2026-12-03T18-01-49.md);
gemini-3.8-flash [1](eval/results/2026-12-03T17-26-12.md), [2](eval/results/2026-12-03T18-19-47.md);
the rounds of 1–2 December before the changes, and of
[claude-haiku-5.5](eval/results/2026-12-01T21-16-00.md) and
[mistral-large-4](eval/results/2026-12-02T09-20-01.md), are kept in eval/results). Each
round is checked to have used only its own model; a round that called another model is
stopped and not saved. Two values are round 1 / round 2; one value is round 2.

| Measure | gpt-4.1-mini (recommended) | gpt-5.4-mini | gpt-4o-mini | gemini-3.8-flash |
|---|---|---|---|---|
| Companies found | 53% / 53% | 60% / 53% | 60% / 53% | 53% / 53% |
| Companies found before 3 December | 40% | 27% | 33% | 27% |
| Ask answered right | **84% / 80%** (92% / 96% after Ask could use the analysis) | 67% / 67% | 72% / 79% | 65% / 65% |
| Relationship labels right | 100% | 100% | 88% | 100% |
| Prices right (few prices) | 20% (40% in the two rounds that evening, 60% and 40% after the price fixes, 80% after the fixes of 4 December) | 50% | 50% | 0% |
| Quotes found again / numbers in their quote | 100% / 98% | 100% / 96% | 100% / 96% | 100% / 99% |
| Revenue right, wrong companies, guessed names, failed runs | 100%, 0, 0, 0 | 100%, 0, 0, 0 | 100%, 0, 0, 0 | 100%, 0, 0, 0 |
| Model cost / time per run | $0.052 / 131 s | $0.106 / **61 s** | **$0.021** / 115 s | $0.149 / 201 s |

All four now find the same companies (53%, in round 2 the same per case: 3, 1 and 4 of
5), because the searches and checks that decide this are code, not the model. The
models differ in Ask, cost and speed. gpt-4.1-mini stays recommended: it answers Ask best
over both rounds, and the prompts were tuned on it. gpt-4o-mini is a fair choice when
cost matters most (40% of the cost, as good on Ask in round 2, weaker in round 1).
gpt-5.4-mini is the fastest. Gemini 3.8 Flash is the slowest and most expensive: two of
its three market runs hit the five-minute limit, so it read no right prices. The evidence
rules hold for all four (no wrong company, no guessed name, every quote found again),
because code checks them. Prices are checked on only a few prices per round, so small
differences there are not meaningful. These four can be chosen in the app.

**Not offered:** Claude Haiku 5.5 (3 of 5 runs failed: it returned more items than a step
allows, over 12 companies, and the app refuses such an answer) and Mistral Large 4 (5 of 5
runs failed: its answers took longer than a model call may take, 60 seconds and two retries).

**The three judges compared** (161 market figures across all saved rounds):

| | Claude Sonnet 5.5 | Gemini 3.8 Flash | Mistral Large 4 |
|---|---|---|---|
| Agrees with the panel | 89% | 94% | 88% |
| Agrees with the person (8 figures) | 7 of 8 | 8 of 8 | 8 of 8 |
| Reads the product the same | 89% | 96% | 83% |
| Reads the place the same | 93% | 98% | 96% |
| Called "not relevant" | 6 | 9 | 3 |

Mistral reads the product differently most often and Gemini calls the most figures not relevant;
neither changes the panel's majority, which agrees with the person on 8 of 8. This is
why a panel is used, not one judge.

**What changed between rounds, and why.** Round 1 showed that the country check read
only a site's English home page, so companies with a German or Dutch section
(/de/, /nl/) were left out, and prices were read in USD. Markavi now reads the
country section before leaving a company out, looks for the country's pricing page,
and prefers prices in the country's currency. Market figures for a much wider field
("enterprise agentic AI" for a meeting assistant) are now left out and listed at
the approval to save; ones that fit only partly are labelled. The rounds also found
two real bugs: the model sometimes writes "€" or "ä" as broken escape codes, so a
correct quote failed the evidence check (the page's own character is now put back,
never guessed), and the database could be locked by the running app during a script
(it now waits, and uses WAL so both can write).

**What is still weak**, and is listed under known limitations: recall is 53%: the
medical case finds 1 of 5 (large vendors sell under another brand, and "clinical
documentation" pages are read as a different product), and some companies never
become candidates. Prices
are rarely right: some sites choose the currency by the visitor's location (tl;dv
shows USD to Markavi), many medical tools say "contact sales", and the Dutch run is
slow enough to hit the five-minute limit before reading prices. Results vary from
run to run (Sally's EUR price was found in one run and not in the next). The deep-dive
missed some partners and customers: reading earnings releases and news in separate model
calls (7 December) raised SoundHound from 0 to 3 of its 5 and Cerence from 8 to 10 of 12,
with every label right and no guessed name
([eval/results/relationships-2026-12-07-soundhound.md](eval/results/relationships-2026-12-07-soundhound.md),
[…-cerence.md](eval/results/relationships-2026-12-07-cerence.md)); NVIDIA, OpenAI and
Audi are still missed. The strength is the evidence: no
wrong company, no guessed name, and every fact found again in its source.

**EU funding (CORDIS).** Both report types end with the EU-funded research projects of
their companies, from [CORDIS](https://cordis.europa.eu), the EU's free project
database: the project, the EU money the company received and its partners, each with
the project's CORDIS page as its source. Only projects in which the company received EU
money are shown; the others are listed at the approval to save. It is written by code, with no model: a
company is matched to a project's organisation only by the same distinctive name, the
same website, or (for a short name such as "BMW") the same name in the report's
country; anything less is left out and listed at the approval to save, so a company is
never given another's funding. CORDIS is free, so it does not use the run's paid search
limit. The case "In-car voice assistant, Germany" has a checked key of six projects
(Cerence, Mercedes-Benz, BMW): the final run found every project for the companies it
listed (1 of 1), with no wrong match ([eval/results/eu-funding-2026-12-04.md](eval/results/eu-funding-2026-12-04.md)); which companies a market run lists varies, so the
key counts only those looked up. A unit test and a live check cover BMW: found by its
short name for a report about Germany, left out for a report about France.

**Ask checked with DeepEval.** Ask's answers are also scored by
[DeepEval](https://github.com/confident-ai/deepeval) 4.3.7, an open-source evaluation
library, with Gemini 3.8 Flash as the judge (another model family than the agent's). The
25 case questions were asked again on the final round's reports, so each answer keeps the
report analysis it drew on. Only the 15 questions the report covers are scored this way;
for the 10 it does not cover, the right answer is "not covered", which relevancy metrics
would mark down, so those are counted as said so or not.

| Measure (pass mark 0.7) | Average | Passed |
|---|---|---|
| Faithfulness: the answer stays within the report | 0.98 | 15 of 15 |
| Answer relevancy: it answers the question | 0.92 | 13 of 15 |
| Contextual relevancy: the facts it cites fit the question | 0.59 | 6 of 14 |
| Questions the report does not cover: said so | – | 10 of 10 |

Ask did not go beyond the report, and said so every time the report did not cover a
question. One answer missed: for SoundHound's Q3 2026 revenue growth Ask gave its
"could not answer reliably" message (relevancy 0.33). Contextual relevancy is the weak
measure, partly because of how it counts: for "where could a small company compete" or
"which competitors do not publish prices", the cited facts are what the answer rests on
(customer wins, product pages), not sentences that answer the question, so the judge marks
most of them off-topic. The judge cost $0.49 (faithfulness reads all of a report's facts for
every question). Every question with its scores and the judge's reasons:
[eval/results/deepeval/2026-12-04c.md](eval/results/deepeval/2026-12-04c.md); the summary
is also on the Evaluation page.

**Run it.** `npm run eval:live` runs every case (about $0.25 and 50–100 Firecrawl
credits; `-- --case cerence` for one, `-- --repeat 3` to see variation);
`npm run eval:rescore` scores a saved round again after a key changes;
`npm run eval:latest -- <name>` puts the latest run of each case on one page. To
evaluate another agent model, set it for one run:
`OPENROUTER_MODEL=openai/gpt-4o-mini npm run eval:live` (the judges stay the same). Reports
and the text read stay in `data/eval/` (not committed); scores go to
`eval/results/`. A user test script is in [eval/user-test.md](eval/user-test.md).

DeepEval runs in Python (3.12 was used). Set it up once, then score the newest final round (about $0.50;
`-- --reask` asks the questions again first, about $0.01 more):

```powershell
python -m venv eval/deepeval/.venv
```

```powershell
eval/deepeval/.venv/Scripts/python -m pip install -r eval/deepeval/requirements.txt
```

```powershell
npm run eval:deepeval
```

The Python side never reads `.env.local` and gets only the OpenRouter key; the answers and
facts sent to the judge stay in `data/deepeval/` (not committed).

### Regression check

A change must not break a task that passed before. `npm run eval:compare` compares
the newest round with the accepted one (the newest `eval/results/final-*.json`), case
by case. It reads only the saved files, so it costs nothing and runs in CI on every
push, after the tests.

- **Hard checks**, the evidence rules: the run finishes, no wrong company, no guessed
  customer name, every quote found again, revenue right, relationship labels right,
  one-off revenue kept apart. One that passed before and fails now, or a case that was
  not run, **fails the check** (and the CI run).
- **Soft checks**: each company found, each relationship found, each Ask question,
  prices right. They vary with live web results, so a soft regression is listed to
  look at but does not fail.

Before a new round becomes the accepted one, it must pass this check; the soft
regressions are read and explained. Saved comparisons:
[1 → 3 December](eval/results/compare-final-2026-12-03b-vs-final-2026-12-01.md): pass,
6 checks fixed (Jamie, CM.com and Zendesk found, Dutch prices right, Cerence labels right,
an Ask question), 2 soft regressions (Tucan.ai not found, one Ask question);
[the last round against the accepted one](eval/results/compare-2026-12-03T22-17-10-vs-final-2026-12-03b.md):
pass, 3 Ask questions fixed, 1 soft regression. Compare any two rounds with
`npm run eval:compare -- <baseline> <new>` (add `--out` to save the result).

### User tests

*Not done yet.* 3–5 sessions on the live app with people who fit the target user,
following [eval/user-test.md](eval/user-test.md); each session's notes go in
[eval/user-tests/](eval/user-tests), and the averages and main findings here.

## Optional tasks

The course lists optional tasks by difficulty. What this version does for each:

| Task | Status | Where |
|---|---|---|
| **Easy 1.** LLM critique (usability, security, prompts) | Done | `npm run critique`: GPT-5.4 mini reviewed the code from three sides; [docs/llm-critique.md](docs/llm-critique.md) lists all 14 findings with a verdict each (6 fixed, 8 already handled or misread) |
| **Easy 2.** A personality: formal, friendly or concise | Done | Settings, General, *How Ask answers*: tone (neutral, friendly, formal) and length (short, balanced, detailed); only the wording changes, the checks stay the same |
| **Easy 3.** Choose from a list of LLMs | Done | Settings, General: GPT-4.1 mini, GPT-4o mini, GPT-5.4 mini, Gemini 3.8 Flash, each with its evaluation results and cost per run; saved with each run |
| **Easy 4.** Temperature and max tokens | Done | Settings, Admin (owner only): a temperature slider and a token limit; the defaults are the tested values, and each run keeps its values |
| **Easy 5.** Interactive help | Done | The Help page (top bar, and "New here?"): how a run works, which mode to pick, the limits, and *Try* buttons that fill the start form with an example |
| **Medium 1.** Token usage and costs | Done | Every model call, search and page read is recorded per step. The run page's **Usage** tab (a panel while the run works) shows model cost, tokens in and out, search credits and calls, and the cost of each step; the Account page shows today's use, and the Admin tab cost per day |
| **Medium 2.** Memory | Done | LangGraph checkpoints keep the run's state across pauses (SQLite, saved after every step, so a run continues after your review), and saved reports keep their Ask history (the app's database: Turso when deployed) |
| **Medium 3.** One more tool with an external API | Done | SEC EDGAR (filings and XBRL revenue), Tavily, Google News and DuckDuckGo, besides Firecrawl |
| **Medium 4.** Authentication and personalisation | Done | Accounts with sessions, sign-in limits, password reset by email, daily limits, delete account; per account: model, language, tone and length |
| **Medium 5.** Rate responses and use the feedback | Done | Thumbs up or down with reasons under each Ask answer and each saved report; a Length hint; the owner's Feedback numbers |
| **Medium 6.** Turn tools on and off | Done (switches, no plugin system) | Settings, Admin: Firecrawl, Tavily, the free backups and SEC EDGAR on or off for every account; a tool that is off is skipped and the next backup is used |
| **Medium 7.** Multi-model support | Done for OpenAI and Google | All through OpenRouter; the account's guardrail allows only these providers ([known limitations](docs/known-limitations.md)) |
| **Medium 8.** A security guard, and developer settings kept apart | Done | Input checks against instructions, fetched pages handled as data, code checks on every fact, daily and per-run limits; model choice and developer settings in Settings, the developer ones in the owner-only Admin tab |
| **Hard 1.** Agentic RAG | Not done | Ask answers only from the saved report's facts and its labelled analysis, which is grounded retrieval from one report, but there is no search index |
| **Hard 2.** LLM observability | Done | LangSmith tracing of every run (`npm run check:tracing`), see [How a run works](#how-a-run-works). In the app, the **Usage** tab shows the tool calls: by provider (ok, failed, not found, from cache), on a timeline, and one by one with what each returned (the query and its number of results, the page and how many characters were read, the error of a failed call) |
| **Hard 3.** Evaluation with Ragas or DeepEval | Done | DeepEval scores Ask's answers (faithfulness, answer relevancy, contextual relevancy), next to an own evaluation: five checked cases scored in code and by a three-judge panel checked against a person (see [Evaluation](#evaluation)) |
| **Hard 4.** An agent that learns from feedback | Done | A thumbs-down reason given twice in your last 10 answer ratings adds a fixed tip to your Ask instructions, shown with *Forget*; the owner can turn it off and compare helpful shares with and without lessons |
| **Hard 5.** External data sources | Done | Live web and news search, the companies' own websites, SEC filings and XBRL data, earnings releases |

Also built, beyond the course's list:

- **Six languages** (English, German, French, Spanish, Italian, Dutch): every screen,
  message, email and download; a report is written in the language chosen when it
  starts, quotes stay word for word, and the input check knows instructions in all six.
- **Analytics for the owner:** returning accounts, where runs drop out, what is
  researched, cost per saved report and quality by model (see [Using the app](#using-the-app), Settings).
- **Monitoring and alerts:** a health check, the app's own event record, and Google Cloud
  alerts by email and Slack (see [Deployment](#deployment)).
- **Downloads:** a saved report as Markdown, PDF or editable slides, made in code from
  the saved report.
- **Evaluation page:** the saved evaluation rounds in the app, read-only.
- **Light and dark themes:** Sunrise in light, Sand in dark, or the device's setting;
  cards, number tiles and the selected tab stand out in both.

## Documentation

- [Ethics and privacy](docs/ethics-and-privacy.md): what data goes where, what is kept, and the risks the app guards against
- [Technical decisions](docs/technical-decisions.md): the main choices, why, and what they cost
- [Example use cases](docs/example-use-cases.md): three common questions, each from a real run
- [Known limitations](docs/known-limitations.md): what does not work well yet, and what would fix it
- [Tests](docs/tests.md): what the 687 tests cover, and the checks with real services
- [LLM critique](docs/llm-critique.md): an OpenAI model reviewed usability, security and prompts; every finding with its verdict and what was fixed
- [Agentic coding](docs/agentic-coding.md): how the coding agent was guided (AGENTS.md, planning, exploration, skills, code review) and how its code was verified
- [Deployment](docs/deployment.md): Cloud Run, Turso, settings, and how to deploy a new version

## Build plan

1. Scaffold, settings check, OpenRouter, usage record, health check — **done**
2. Data model: report as structured data, a source ID on every fact — **done**
3. Source layer: Firecrawl search and page reading, free fallbacks, SEC EDGAR — **done**
4. Workflows: market report and incumbent deep-dive (LangGraph), with review pauses — **done**
5. Validation: input checks, numbers checked against quotes and facts, output checks, live prompt-injection check — **done**
6. Web app: start screen, live progress, Stop, review and save cards, report with numbered sources, Ask about a report — **done**
7. Accounts and sign-in: sessions, ownership of runs, sign-in limits, daily limits, delete account — **done**
8. Evaluation set: five checked cases (incl. Cerence and SoundHound), scoring in code, a three-judge panel checked against a person, results — **done**
9. Exports: Markdown, PDF, slides — **done**
10. Deployment: Cloud Run, Turso, Secret Manager, tests on every push, monitoring and alerts — **done**
11. Documentation: ethics and privacy, technical decisions, use cases, known limitations, tests — **done** (user test results to follow)
12. Final review against the Sprint 3 baseline — **done** ([docs/sprint3-comparison.md](docs/sprint3-comparison.md): what is better, what changed, what was dropped and why; every doc checked against the code)
13. EU funding as a source: EU-funded research projects from CORDIS (its free JSON
    search) with the same evidence rules; an "EU funding" section in both report
    types, on the page and in the downloads, in every language; an evaluation case
    "In-car voice assistant, Germany" with a checked answer key — **done**. Later:
    projects found by topic, funding trends, and open calls that fit the user

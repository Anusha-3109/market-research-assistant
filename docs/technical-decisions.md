# Technical decisions

[← Back to the README](../README.md)

Each decision with the reason for it and what it cost.

**A web app in Next.js and TypeScript, rebuilt from the Sprint 3 Streamlit app.** The
report is one typed shape (`src/backend/report/schema.ts`, zod) that the workflows, the
checks, the API and the screens all share, so a field cannot mean one thing to the
agent and another to the page. Next.js also gives real API routes (each checks the
session and ownership), runs that keep working in the background while you open other
pages, and a page layout that works at phone width. *Cost:* a rebuild of a working app,
done step by step against the Sprint 3 baseline (`../market-research-assistant`).

**Fixed workflows in LangGraph, not one free agent.** Sprint 3 showed that one agent
with many things to remember skipped steps and listed US companies as German
competitors. Each mode is now a graph whose order is set in code: search, check each
company on its own site, pause for your review, read prices, write the analysis, check,
pause for your approval. LangGraph saves the progress after every step, so a run can
pause for you and continue later. *Cost:* less freedom for the model; a new kind of
question needs a new step in the graph.

**The report is structured data, and the rules are checked by code.** A prompt that says
"cite your sources" is not enough. Code gives out every ID, finds every quote again in
the text that was actually read, checks that every number in a claim is in its quote,
refuses a customer name the quote does not contain, and refuses a "sells in Germany"
claim backed only by a data-hosting sentence. The final check first repairs what it can,
then removes what still breaks a rule, and lists every change at the approval to save.
*Cost:* a correct fact phrased loosely is sometimes removed; the report reads plainer.

**Revenue from SEC data, worked out by code.** For the deep-dive, reported revenue comes
from SEC XBRL data and one-off items from earnings releases; recurring revenue
(total minus one-offs) is calculated by code and shown with its formula, never by the
model. A competitor that the company's own 10-K does not name can be found in another
company's 10-K (SEC full-text search): code finds the sentence in its Competition section
that names the company and quotes it word for word; the model is not asked.
*Cost:* only US-listed companies; a company that files elsewhere has no deep-dive.

**Sources with backups: Firecrawl, then Serper, then Tavily, then free sources** (news: Firecrawl, then Google News, then Serper, then Tavily). Serper gives Google results and only searches, so pages it finds are read by the page order (Firecrawl, Tavily, the free reader); it was added when Tavily's free credits ran low. One entry point
(`SourceTools`) tries the next provider when one fails or runs out of credit, caches
results for 24 hours (SEC for 7 days) so nothing is paid for twice, and reads pages
through a safe download layer that checks the address at connection time (no private
networks), and limits size and type. Some failures are not worth passing on. A page that
answers 404 or 410 (with almost no text, since some single-page apps answer 404 and still
show the page) does not exist for any tool, so no other tool is asked and the address
is remembered for a day; guessed legal-notice pages such as `/impressum` were most of the
failed calls before. They are no longer guessed blindly: the legal-notice link is looked
for in the main page's own HTML (its footer, which page reading leaves out), and the
usual addresses are tried only when that HTML cannot be downloaded. The Usage tab shows a
page that does not exist as "not found" in grey, apart from real failures. The free direct download's 404 counts only when the site's main page
answers a plain download (one free request per site and run, recorded like every read); a site that turns automated
visitors away gets Firecrawl and Tavily as before. A service out of credits is skipped for
an hour, and Firecrawl or Tavily, when one says it had too many requests (Firecrawl's free plan
allows a few page reads a minute), for a minute; SEC and Wikipedia have no backup, so
they are asked again. When every tool fails on a page that exists (a site that
turns all automated visitors away), the last free backup is the newest saved copy in the
Internet Archive, used only when it is less than a year old and is a copy of the same site (the archive
sometimes redirects to the copy of another address). Its title says it is an archive
copy and from which day, and the report links to that copy, so the reader sees the text
that was read.
*Cost:* three providers to keep working, one extra free request per site after a 404, and
an archived copy can be months old.

**Learning from ratings with fixed tips, for Ask only.** A thumbs-down reason given twice
in an account's last 10 answer ratings adds a fixed sentence to that account's Ask prompt,
as in Sprint 3. Fixed sentences, not the user's comments, so a rating can never put
instructions in a prompt; Ask only, so the research runs stay the ones the evaluation
measured. Each answer keeps what it was written with, and the owner sees the helpful share
with and without lessons. *Cost:* the tips are general; a comment's details only reach the
owner, not the model.

**Tool switches in that one entry point, not in the workflows.** The owner turns a tool
off in Settings (Admin); `SourceTools` skips it like a tool without a key, also its cached
results, so the workflows need no change and the usual backups take over. The list is
saved with each run, like the model, so a run never changes tools halfway. Two rules are
checked in code: at least one search tool stays on, and a deep-dive cannot start without
SEC EDGAR. *Cost:* with Firecrawl off, results differ from the evaluated setup, so the
Admin card warns and offers "Turn all on (tested)".

**OpenRouter for the models.** One key reaches models from several companies, which
made the three-judge panel possible and let the agent model be compared. The
comparison of three models on the same five cases kept gpt-4.1-mini: it found the most
companies (40%) and answered Ask best (83%); gpt-4o-mini was about 4× cheaper but found
fewer. After the market workflow found more companies (3 December), all four models
found the same (53%, two rounds each), and gpt-4.1-mini still answered Ask best (84% and
80%; 92% and 96% once Ask could use the report's analysis); gpt-4o-mini came close in one round (79%) at 40% of the cost. *Cost:* one more service between the app and the model provider.

**A model choice from a fixed list, with its evaluation shown.** The founder may choose
the model for new runs in Settings, General (most keep the recommended one).
The server accepts only the four models listed in `src/backend/agent/models.ts` (three from
OpenAI, one from Google), never free text, so nobody can make the app call an expensive
or untested model through the API. The model is saved with the run, used for every step
and for Ask, and shown on the run page. Next to each model Settings shows its
results from the saved evaluation rounds, so the choice is made on evidence. A model is
offered only after a round in which it worked: Claude Haiku 5.5 (3 of 5 runs failed) and
Mistral Large 4 (5 of 5 failed) were evaluated and left out. *Cost:* the prompts are tuned
on one model; the others are measured, not tuned.

**Settings with the account; the model choice moved there.** The model for new runs is
a setting saved with the account (Settings, General), not a choice on every start, so
the start screen stays simple and the choice is the same on every device. A request may
still name a model (the API checks it against the list). The owner (the first account)
also sees an Admin tab (Dashboard, Analytics, Monitoring, Controls), computed on the server only for the owner.
*Cost:* a change in Settings applies to new runs only, which the page says.

**Six languages from word lists, read on the server.** Every text of the app is in
`src/backend/i18n/en.ts` and one list per language (`de.ts`, `fr.ts`, `es.ts`, `it.ts`,
`nl.ts`); TypeScript refuses a list that lacks a key, and tests check that the
placeholders match and that a list is not left in English. French, Spanish, Italian and
Dutch were chosen as the largest EU markets next to Germany (the Netherlands is already
an evaluation case) and because the PDF's built-in font has their letters; formal address
throughout, like the German "Sie". The language menu shows each language in its own name. The language comes from a cookie that
the server reads, so pages are rendered in it from the start (no English flash), and it
is also saved with the account. Messages from the server stay in English (they are also
the API's and the log's text) and are translated in one place in the browser's API
client. *Cost:* every new text needs an entry in every list.

**A report is written in the language chosen when it starts.** The language is saved
with the run, like its model. The prompts stay in English; for another language only the
sentence of the base rules that sets the language of the model's own text changes
(`inReportLanguage`): claims, labels and analysis in that language, quotes still word for
word, numbers exactly as the quote writes them (so the number check still finds them) and
search queries untouched, as they follow the country. Ask answers in the account's
language. Translating a finished report on demand was rejected: a second model call per
view, and two versions that could disagree with their quotes. *Cost:* the evaluation runs
in English only, so other languages are not measured.

**Every evaluation round checks the model it used.** The evaluation saves the model it
measures with each run, and afterwards checks every recorded model call. A round that
called another model is stopped and nothing is written. This came from a real mistake:
after the model choice was added, two rounds silently ran on the default model, and their
results nearly went out under another model's name.

**Market figures judged by three models plus a fixed rule, checked against a person.**
Whether a market size "fits" a product and country is a judgement, so three models from
other companies than the agent's (Claude Sonnet 5.5, Gemini 3.8 Flash, Mistral Large 4)
answer three narrow questions (which product, which place, which year), the majority
answer counts, and code turns it into relevant, partly or not relevant. On 8 figures a
person rated, the panel agreed 8 of 8. *Cost:* three model calls per figure, in the
evaluation only.

**Usage recorded at every step.** Every model call, search and page read goes through
one recorder that saves tokens, credits, cost and time as each step ends, also when it
fails. That is what the daily cost limit, the cost on each run's page and the cost in
the evaluation rest on. *Cost:* every new tool has to go through the recorder.

**Accounts built into the app.** Passwords as scrypt hashes, sessions and reset links
stored only as hashes of their tokens, limits on wrong passwords and reset requests, and
an invite code for new accounts. No outside sign-in service, so account data stays in
the app's own database. *Cost:* the security work (and its tests) is the app's own.

**One database library for a file and a hosted database.** libsql reads a local file
during development and Turso (hosted libsql, Frankfurt) when deployed, with the same
code; only `DATABASE_URL` changes. *Cost:* every query to Turso is a network call.

**Cloud Run with one copy and the CPU always on.** A run keeps working for a few minutes
after the page has its answer, and the runs in progress live in one server process, so
the CPU stays allocated while the instance is up and at most one copy runs. It still
shuts down when unused. *Cost:* the run progress (LangGraph checkpoints) is on the
instance's own disk, so a run caught by a restart is shown as interrupted.

**Downloads made from one outline, without a model.** Markdown, PDF and slides are all
built in code from the same outline of the saved report, so they say exactly what the
report page says, cost nothing and cannot invent anything. *Cost:* the slides are plain;
nobody rewrites them for a presentation.

**Monitoring from the app's own record, alerts from its log lines.** The owner's Dashboard,
Analytics and Monitoring tabs read the app's database (runs, usage rows and an `app_events` table),
not Google's APIs, so they work locally and need no extra permission. The server writes
one JSON line per event, which Cloud Logging reads; Google Cloud's uptime check calls
`/api/status`, and the alerts (app down, many errors, credits low, spend, a slow run) are
built on those log lines with the thresholds in `src/backend/admin/alerts.ts`. *Cost:* the
Monitoring tab cannot show whether Google has sent an alert, only the warnings the app wrote.

**Settings only through `src/backend/config.ts`.** Every setting is read and checked in one
place, trimmed (a key pasted into a secret store often ends with a line break), and
never logged or returned. A missing key gives a message that says what it is for.

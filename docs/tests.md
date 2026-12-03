# Tests

[← Back to the README](../README.md)

615 tests in 47 files (Vitest). They replace the model and every outside service with
fakes (`src/lib/agent/test-fakes.ts`, `src/lib/sources/test-helpers.ts`), so they need no
API keys, credit or internet, and run in a few seconds. Each piece of logic has a test
for what it should do and for the case where it must refuse or fail.

```powershell
npm test
```

```powershell
npm run lint
```

```powershell
npm run typecheck
```

GitHub runs all three on every push to `main` and `nextjs-rebuild`
([.github/workflows/tests.yml](../.github/workflows/tests.yml)).

## What they cover

| Area | Tests | Examples |
|---|---|---|
| Sources and safe downloads (`lib/sources`, `lib/net`) | 138 | Firecrawl, then Tavily, then free sources when one fails; the links in a page's own HTML, footer included (full addresses, no mail or script links, recorded and cached, off with the free backups); and last a saved copy from the Internet Archive (only when every other tool failed, not older than a year, titled as a copy with its date, linked to the copy in the report while the site stays the company's own, off with the free backups, refused when the archive redirects to another site's copy or to one older than a year, never asked for a private address); a page that answers 404 (direct download, Firecrawl or Tavily) asks no other tool and is remembered for a day, but a direct-download 404 from a site whose main page gives an error or no answer too (it turns automated visitors away; a main page that is only too large or has no readable text still counts as answering) still goes to Firecrawl, a Firecrawl 404 or 410 that still has text (single-page apps) goes to the next tool, a page remembered as missing is asked again when the tool that found it is now off, a search keeps its backups; Firecrawl or Tavily skipped for a minute after a rate limit (a service without a backup, such as Wikipedia, is asked again); text from pages and search results cleaned before the model sees it (invisible characters and Unicode tag characters removed, a fake closing tag neutralised, also in full-width letters or with a hidden character inside), quotes still matching the page; a tool turned off in Settings skipped (also its cached results), at least one search tool kept on; the cache; SEC filings and XBRL revenue; no private or reserved addresses, also after a redirect; size and type limits |
| Workflows (`lib/agent`: market, deep-dive, shared parts, relevance, answer style, temperature and max tokens, report language) | 111 | The report language: only the rule for the model's own text changes (quotes, numbers and search queries stay), applied to every model call of a run, saved with the run (English for older runs), the title in that language with a known country named in it, Ask asked to answer in the account's language, downloads in each language with accents; The legal notice read from the link in the site's footer, and no address guessed when the footer has none; The order of steps and both pauses; a "sells in Germany" claim backed only by data hosting refused; a price must state its amount in its quote; one-off revenue kept apart; the final check repairs, then removes, and lists every change |
| Accounts, settings, admin and API routes (`lib/auth`, `lib/admin`, `app/api`) | 104 | Sign-up, invite code, wrong-password waits, sessions, reset links; every route answers 401 without a session and 404 for another account's run (the Usage route too); requests from other sites refused; daily limits; downloads only for saved reports; the chosen model saved with the run and used by Ask, a model not on the list refused; a saved report still shown when the run's progress is gone; the model saved in Settings used for new runs; settings refused for a model not on the list, a language the app does not have or an unknown tone or length; a run written in the account's language, else the page's, and Ask answering in it; the tone and length saved in Settings change only how Ask words its answers, and a detailed answer still cannot state a number the facts do not; temperature and max tokens only from the owner and only in range, saved with the owner's runs and used by Ask and the real model call, the tested values for every other account; tool switches only from the owner, the same for every account, saved with each run, and a deep-dive refused while SEC EDGAR is off; learning only switched by the owner, the tip in the Ask prompt after two ratings (the comment never), saved with the rating, gone after Forget or with learning off; the owner's dashboard for 7, 30, 90 days or a year (runs by outcome, refused input and limits on new runs, run time without review pauses, tokens, cost, credits, tool calls with failures, errors; a year by week; scripts' runs counted in cost but not as runs) and only for the owner (404 for anyone else, 400 for another range); the owner's analytics (empty without runs; the funnel from started to rated; returning accounts; cost per saved report without Ask; prices found and sources by model; ratings and thumbs-down reasons in the range; a country named only when the checks know it, at most 8, the rest as Other; country names in the page's language), also owner-only; `/api/status` says only "ok" or 503 without the owner's session, never a key; the health check warns once an hour about low credits, high spend, slow and stuck runs, and closes a stuck run nobody is working on (so one restart does not warn every hour); cache hits counted apart from calls; credits kept for 10 minutes, a service error that holds the key not passed on; refused input, a reached limit and a run cut off by a restart recorded as events, without the input or the email |
| Logs and events (`lib/log`, `lib/events`) | 8 | One JSON line per event with the severity Cloud Logging reads, errors on stderr; emails, keys, tokens and fields such as the question or the input never written; an account only as a short tag; events saved newest first, removed after 400 days, a failed save only logged; why input was refused named from the check's messages |
| Input and output checks (`validate-input`, `validate-output`, `instruction-phrases`) | 81 | Instructions in an input refused, in English, German, French, Spanish, Italian and Dutch, while product names such as "Règles du jeu" pass; web addresses, emails and instruction-like text (also in those languages, and requests to send the report away or reveal the instructions) removed from model output, ordinary German text kept; future words in each language keep a planned date; numbers must be in their quotes |
| Ask and prompt injection (`agent/ask`) | 9 | The report's facts and the question in separate blocks marked as data; a question or a quote cannot close its block, hidden characters removed from the question; an answer that reveals the instructions, asks for the report to be sent, follows German instructions, links elsewhere or adds a figure is not shown; the real question inside an injection attempt still answered with its source |
| Report rules and storage (`lib/report`) | 30 | Every source ID exists, a customer named only when the quote names it, nothing saved that breaks a rule; a stored report from an unknown version refused |
| Evaluation (`lib/eval`) | 33 | Scoring against an answer key, the judges' majority rule, the Evaluation page (before and after, models and judges compared), the model numbers in Settings; a round stopped when a run used another model than the one evaluated |
| Usage and settings (`lib/usage`, `config`) | 42 | A page that does not exist shown as "not found", apart from failures (also in rows saved before, from their text; a search service's 404 stays a failure); Cost from OpenRouter or token prices, recorded also when a step fails; what each tool call did (query or page address, how much came back) saved without query strings or page text, older rows still read; the Usage tab's numbers: totals with Ask, cost by step, calls by provider (cache hits and failures), the timeline with long pauses shortened; settings trimmed; a missing key named with what it is for |
| Languages (`lib/i18n`) | 25 | Every English text has a German, French, Spanish, Italian and Dutch one with the same placeholders, no list left mostly in English, download counts starting with the number; dates and numbers in each language's form; server messages shown in every language, also with values in them; the daily limit notice and the How it works diagrams in every language; the reset email in the asker's language (account routes) |
| Ratings and learning (`lib/feedback`, `lib/learning`, `runs/[id]/rating`) | 14 | One rating per answer, replaced or taken back; reasons and comments only with a thumbs down, and only reasons that fit an answer or a report; saved with the model, tone, length and settings; deleted with the account; the Length hint after two "too long" or "too short" in the last 10 answer ratings, never when both are equal or the setting already fits; the owner's 7-day numbers and newest comments; learning: a reason given twice in the last 10 answer ratings adds its fixed tip, never a comment, "too long" and "too short" cancel out, the Length setting wins, Forget stops earlier ratings counting (also for the hint), the owner's switch, answers with and without lessons compared. The routes (in the API row): only your own run, only an existing answer or a saved report |
| Help page (`lib/help`) | 3 | The Try buttons fill the start form only for a known example (not `__proto__` or made-up names); the help texts use only the numbers the page passes in, in both languages; no promise of a feature the app does not have |
| LLM critique (`lib/critique`) | 4 | Only listed project files are sent, never `.env.local` or `data/`; a key or a real email in the bundle stops the run (the message does not repeat the address); findings only in the fixed shape |
| Downloads (`lib/export`) | 13 | Markdown, PDF and slides valid for both kinds of report; web-page text cannot add links or HTML; an unnamed customer stays unnamed; the revenue chart's split |

## Checks with real services

These spend a little money or credit, so they are run by hand, not with every push:

| Command | What it shows |
|---|---|
| `npm run demo:injection` | Prompt injection with the real model: a test page posing as a system message, with German instructions, an instruction in invisible characters and a full-width fake tag, then an Ask question that asks for the system prompt; all ten checks pass (about $0.003) |
| `npm run eval:live` | The evaluation: five checked cases, scored by code and the judge panel (about $0.25) |
| `npm run demo:research` | Both workflows end to end with the real model and sources |
| `npm run check:tracing` | One LangSmith test trace, read back |
| `npm run critique` | An OpenAI model reviews usability, security and prompts; findings saved in `docs/critique/`, verdicts in [llm-critique.md](llm-critique.md) (about $0.06) |

The deployed app was also checked end to end on 1 December 2026: a market run with both
pauses, Ask, and all three downloads (see [deployment](deployment.md)).

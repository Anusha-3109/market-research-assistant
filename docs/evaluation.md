# Evaluation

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
**Run it.** `npm run eval:live` runs every case (about $0.25 and 50–100 Firecrawl
credits; `-- --case cerence` for one, `-- --repeat 3` to see variation);
`npm run eval:rescore` scores a saved round again after a key changes;
`npm run eval:latest -- <name>` puts the latest run of each case on one page. To
evaluate another agent model, set it for one run:
`OPENROUTER_MODEL=openai/gpt-4o-mini npm run eval:live` (the judges stay the same). Reports
and the text read stay in `data/eval/` (not committed); scores go to
`eval/results/`. A user test script is in [eval/user-test.md](eval/user-test.md).
### User tests

*Not done yet.* 3–5 sessions on the live app with people who fit the target user,
following [eval/user-test.md](eval/user-test.md); each session's notes go in
[eval/user-tests/](eval/user-tests), and the averages and main findings here.

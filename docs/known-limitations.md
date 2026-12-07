# Known limitations

[← Back to the README](../README.md)

What Markavi does not do well yet, why, and what would fix it. The numbers come from
the evaluation ([eval/results/](../eval/results)) and the live deployment.

## Research results

| Limitation | Why | What would fix it |
|---|---|---|
| **Companies found is 53%** (all four models, two rounds each on 3 December, against checked answer keys; 27–40% before the changes of that day); none of those included was wrong | Up to 14 candidates are checked per run (it stops at 8 confirmed), and a company is kept only with proof on its own site that it sells the product in the country. Medical tools are the hardest (0–1 of 5): large vendors sell under another brand (Dragon Copilot on nuance.com), and the model reads "clinical documentation" pages as a different product | Matching a product to its maker's brand; a list of the product's other names for the check; meanwhile add missed companies at the review |
| **Prices are often wrong** (GPT-4.1 mini 20–80% in the rounds of 3–4 December, 0% before; 0–50% across the models; on few prices) | Some sites choose the currency by the visitor's location (tl;dv shows USD; the evaluation lists it as "right amount, other currency", not as right); many medical tools say "contact sales"; prices behind a form are not read; the Dutch run can hit the five-minute limit first | Reading the country's pricing page with the right location, more time for prices |
| **Results vary between runs** | The model's own extra searches and its reading of pages differ from run to run | Three fixed searches and ranking by results already reduce it; more fixed steps would reduce it further |
| **The deep-dive misses some partners and suppliers** (SoundHound 3 of the 5 in the answer key, Cerence 10 of 12, on 7 December; SoundHound was 0 of 5 before releases and news were read in separate model calls) | NVIDIA is only in a 2024 press release, older than the releases read; OpenAI is named only as "large language models like OpenAI's ChatGPT" in the 10-K's product text, which is not read for relationships; Audi's work with Cerence is in a company press release, not a filing | Older press releases; the 10-K's product section for suppliers |
| **Some Ask questions in the answer key are scored too loosely** | A question counts as answerable when one fact holds every word it needs; "server" also matches an unrelated "MCP server" quote, so an honest "not covered" is counted wrong | More specific words in the answer key |
| **Market figures are rarely an exact fit** | Published estimates are usually for a broader market or global; they are labelled "broader market" or "global" rather than left unmarked | Sources specific to the country and product, where they exist |
| **Deep-dive only for US-listed companies** | Revenue comes from SEC data | Other filing systems (e.g. European registers) |
| **EU funding is found by company name only** | CORDIS's topic search matches words anywhere in a project ("transcription" also finds gene transcription), so it is not used; small startups are rarely in CORDIS | Topic search with each project confirmed from its own text, as for web pages |
| **Some EU projects of a company are left out on purpose** | A match needs the same distinctive name, the same website, or a short name in the report's country. A group company with another website (MERCEDES-BENZ GROUP AG, daimler.com, next to MERCEDES-BENZ AG) is "unclear" and left out; so is a short name in a report about another country | A list of a company's known legal entities; meanwhile they are listed at the approval to save |
| **EU projects shown can be off-topic** | Every matched project in which the company received EU money is shown, also ones outside the market. Projects where it received none (often unrelated work of a large group, such as Microsoft's nanowire research) are left out and listed at the approval to save | Showing only projects whose description fits the market, confirmed by a quote |

## Evaluation

- **Five cases, one run each per round.** Results vary between runs, so differences of a
  few points are not meaningful. The model comparison is two rounds per model.
- **The judges were checked against one person,** on 8 market figures (agreement 8 of 8;
  one judge, Claude Sonnet 5.5, disagreed with the person once).
- **The prompts were tuned on gpt-4.1-mini** and used unchanged for the other models.
- **Two models could not be offered.** Claude Haiku 5.5 returned more items than a step
  allows (over 12 companies) in 3 of 5 runs, and the app refuses such an answer; keeping
  the first 12 instead would fix it. Mistral Large 4 timed out in all 5 runs (a model call
  may take 60 seconds, with two retries); a longer limit for slow models might help, but
  the runs would then hit the five-minute run limit. Other providers tried are blocked by
  the account's OpenRouter guardrail, so the choice is OpenAI and Google only.
- **Gemini 3.8 Flash is slow for market runs:** two of its three hit the five-minute limit
  (no prices read), at about $0.15 per run on average; it is listed with these numbers.
- **DeepEval's contextual relevancy undercounts analysis answers.** It scores the facts an
  answer cites against the question, so an answer built on the report's analysis ("where
  could a small company compete") scores low even when it is right. Its judge is one model
  (Gemini 3.8 Flash), not checked against a person, and a run costs about $0.50.
- **User tests** are prepared ([eval/user-test.md](../eval/user-test.md)) but not done yet.

## The deployed app

- **A run caught by a restart cannot continue.** Its step-by-step progress is on the
  instance's own disk; the run is then shown as failed with a message, and the founder
  starts it again. Accounts and saved reports are in the database and are not affected.
- **One copy at a time.** The runs in progress live in one server process, so the app
  does not scale out; fine for a few users, not for many at once.
- **An archived copy can be out of date.** When no tool can read a page, the app may use
  the Internet Archive's newest copy (up to a year old). The source says so and gives its
  date, but a price on it may have changed since. Many sub-pages, such as a country page
  of a large site, were never saved, so this backup often has nothing.
- **Cached pages are not cleaned up.** Fetched pages and searches stop being used after
  24 hours (SEC after 7 days), but expired entries stay in the database.
- **Every run costs money.** A market run with price checks costs about $0.06–0.08
  of model calls (the live test $0.06, with 35 search credits; market runs in the final
  evaluation round about $0.08 on average), a deep-dive about $0.01. The daily limits per
  account keep this in check.

## Languages

- **A report in another language is not evaluated.** A report is written in the
  language chosen when the run starts (claims, labels and analysis; quotes stay in the
  language of their sources), but the evaluation runs in English only, so the scores say
  nothing about French or Dutch wording. Numbers are kept as their quote writes them, so
  the number check still works, but a model may still reword one and lose that fact.
- **Searches follow the country, not the language:** a French report on the German
  market still searches German and English pages.
- **The German, French, Spanish, Italian and Dutch texts were written for this app and not
  yet reviewed by native speakers;** a review would catch wording that sounds translated.
  A few sentences with a placeholder cannot agree in gender or take the right article
  (French "au/aux" before a country), so they are phrased around it.
- **Dollar amounts keep the US form** ($0.125) in every language, as the costs are
  billed in dollars; dates and other numbers follow the language.
- **Only languages with Latin letters:** the PDF uses its built-in font, which has the
  letters of these six languages but not, for example, Polish ł or any non-Latin script.
- **A few texts from a run stay in English in the other languages:** the reasons a company was
  left out, and what the final check changed, since they are written while the run works.
- **Downloads use the report's language** (headings, counts and labels), not the page's:
  a report written in French downloads with French headings even when the app is in English.

## Downloads

- **The PDF uses the built-in Helvetica font,** so a few signs it lacks are written plainly
  (the minus sign as "-", the arrow as "->"), and scripts such as Chinese would not show.
- **The slides are plain:** made from the report by code, without rewriting for a
  presentation.

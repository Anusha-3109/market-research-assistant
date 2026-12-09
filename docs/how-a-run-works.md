# How a run works

Both modes are LangGraph graphs (`src/backend/agent/`). A run saves its progress after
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


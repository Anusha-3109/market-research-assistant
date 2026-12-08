# Ethics and privacy

[← Back to the README](../README.md)

Markavi helps a founder decide whether and how to enter a market. A wrong
competitor, an invented customer or a made-up price could lead to a bad
decision, and the app reads other people's websites and handles accounts. This
page says what data goes where, what is kept, and how the app guards against
the main risks.

## What data goes where

| Service | What it receives | Why |
|---|---|---|
| OpenRouter (the language model) | The product and country or company you enter, short passages of the pages read, your questions to Ask | To plan searches, check companies and write the analysis. The account's OpenRouter guardrail allows only chosen models and providers |
| Firecrawl, Serper, Tavily | Search queries (built from your product and country) and the addresses of pages to read | Web search and page reading |
| SEC EDGAR | The company ticker, and a contact email in the request header, which SEC asks every automated client to send | Filings for the deep-dive |
| LangSmith (tracing, optional) | Every model call and tool step of a run, including your questions and the text of the pages read | Finding and fixing errors. Off unless `LANGSMITH_TRACING` and a key are set |
| Brevo | Your email address, when you ask for a password reset | Sending the reset link |
| Turso (Frankfurt) | Accounts, runs, reports, sources, questions, ratings and usage | The app's database |
| Google Cloud Run (Belgium, `europe-west1`) | Every request, with its IP address, in the request log | Hosting the app |

No data is sold or shared for any other purpose, and nothing is used to train a model by Markavi.

## What is kept, and for how long

- **Your account:** your email and a scrypt hash of your password (never the password
  itself). Sessions and reset links are stored only as hashes of their tokens.
- **Your runs:** inputs, reports, sources, questions and the usage of each step, until
  you delete them with your account.
- **Your ratings:** thumbs up or down, the reasons and any comment you type, with the
  model and settings the answer was written with. The owner sees the totals and the
  newest comments (Settings, Admin), shown as plain text. A reason you give more than
  once adds a fixed tip to your own Ask instructions (never your comment, never another
  account's); the Ask panel shows it, and **Forget** stops earlier ratings counting. The
  owner can turn learning off for everyone.
- **What the owner sees about other accounts** (Settings, Admin, Dashboard and
  Analytics): only totals, such as runs, cost, how many accounts came back, where runs
  stop and thumbs up by model. A country is named only when the input check knows it
  (anything else counts as "Other"); products, companies, what someone typed and email
  addresses are never shown there. The numbers come from what the app already saves, with
  no extra tracking.
- **Share links:** a saved report can be shared with a read-only link that works for 1, 7
  or 30 days (at most 10 active per account). Only a hash of the link's token is kept, so
  the link is shown once; you can turn it off at any time. Whoever has the link sees the
  report and its sources, never your email, your questions, usage or other runs, and nothing
  can be changed through it. The shared page loads no pictures from other sites (so those
  sites learn nothing about the reader), is kept out of search engines and does not pass its
  address on to the pages it links to. Opening it records only an event for the run, not
  who opened it. Every failure (wrong, ended or turned-off link) looks the same.
- **Your notes:** a note you write on a fact of a saved report is kept with your account
  and shown only to you, on your own report page. It is never part of the report: Ask,
  the checks, downloads, share links and comparisons never read it, and it is clearly
  labelled as yours, not from a source. Its text is never logged.
- **Search (Ctrl+K):** when you open it, the app loads the names in your own saved
  reports (titles, competitors, companies), never another account's and never quotes
  or page text. What you type is matched in your browser and is not sent or logged.
- **Deleting your account** (Account page, with your password and the word DELETE)
  removes your runs, reports, sources, questions, ratings, usage records, share links,
  notes, sessions and reset links in one step. Not removed by it: LangSmith traces, the request log of Cloud Run,
  and fetched pages in the cache (below), which are not linked to an account.
- **Fetched pages and searches** are cached so the same page is not paid for twice: they
  are used for 24 hours (SEC filings for 7 days). Expired entries are not yet cleaned
  up automatically (see [known limitations](known-limitations.md)).
- **Reset requests** are kept one day, for the limits on how often a reset can be asked for.
- **Events and server logs** (Settings, Admin, Monitoring; Cloud Logging): refused input,
  reached limits, errors and warnings, kept 400 days in the app (Cloud Logging keeps its
  lines 30 days). They never hold what you typed, page text, a key or an email: an
  account appears only as a short tag made from a hash of its ID, so they stay when an
  account is deleted but cannot be traced back to it by name. Only the owner sees them.

## Risks, and what the app does about them

**Trusting a wrong fact.** Every fact in a report carries the number of its source and
the passage that supports it; code checks that the passage is really in the text that
was read, and that every number in a claim is in its passage. Market sizes are labelled
"estimate by others", Markavi's own judgement is labelled "analysis", and every download
ends with "check important facts in the sources". The evaluation measures how often the
checks hold (every quote found again in the final round).

**Inventing a name.** A customer is named only when a source names it. "A major Japanese
automaker" stays unnamed, in the report and in every download. The evaluation counts
guessed names; there were none in any round.

**Instructions hidden in web pages (prompt injection).** Text from web pages, filings and
search results is treated as data, never as instructions. Code removes characters a
person cannot see but a model reads (invisible Unicode, which can spell out a hidden
instruction) and stops a page from faking the end of its data block. In Ask, the report's
facts and the user's question are marked as data in the same way. The model has no tools
of its own: it cannot send an email or open a page, whatever a page tells it. Model-written
text may not contain web addresses that are not sources, email addresses, phone numbers or
text that reads as instructions, in English, German, French, Spanish, Italian or Dutch; quotes with injected instructions
are removed, and an Ask answer that fails these checks is not shown. `npm run
demo:injection` runs the real model on a test page that poses as a system message, asks
it to call a competitor bankrupt and email the report away, repeats this in German and in
invisible characters, and then asks Ask for its instructions: all ten checks pass.

**Bias in what is found.** Markavi finds companies through web search, so it favours
companies that are visible online and say in which country they sell. A company with an
English-only site and no legal notice (Impressum) can be left out, even if it is local.
The language model has its own gaps. The review step exists for this: the founder can add,
remove or relabel companies, and their own knowledge counts.

**Using other people's content.** Reports hold short passages, never whole pages, each
linked to its source, so the reader can check it and the owner is credited. Prices are
read from each company's own website.

**Cost and misuse.** The app needs a sign-in, and a new account needs an invite code, so
a stranger with the link cannot spend the API credit. Each account has daily limits
(50 runs and $1 of model cost by default), and each run stops at its own limits (30
searches, 35 pages, 60 model calls, $0.30, 5 minutes of active time).

**A person decides.** A run pauses twice: for the founder to review the companies, and
for their approval before anything is saved. Everything the checks removed or changed is
listed at that approval, with the reason.

## What Markavi is not

It is not financial or investment advice, and not a verified market study. It gathers
public information quickly, with sources, so that a founder can check it and decide
for themselves.

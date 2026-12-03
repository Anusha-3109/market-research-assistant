# Example use cases

[← Back to the README](../README.md)

Three common questions a founder brings, each from a real run.

## 1. "Who would I compete with, and what do they charge?"

**Who:** an AI engineer thinking about an AI meeting assistant for German companies.

**Input:** *Market for a product*: product "AI meeting assistant", country "Germany".

**What happens** (the live test on 1 December 2026):

1. Markavi searched the web 9 times and read 9 pages, listed candidate companies,
   and checked 5 of them on their own websites for proof that they sell in Germany
   (twice reading a legal notice).
2. **Your review:** 3 companies kept (tl;dv, casablanca.ai, AICX) and 5 left out,
   each with the reason, e.g. "its website does not show that it sells in Germany".
   Here you can add a company you know of, or remove one.
3. It read the prices on each company's own pricing page, found market figures and
   trends, and wrote the analysis.
4. **Your approval to save,** with everything the checks changed.

**What you get:** a report with 8 prices, 2 market figures (labelled as estimates by
others) and 9 sources, each fact numbered to its source. Ask "Which competitor has the
cheapest monthly plan?" and the answer is "casablanca.ai, with a Pro plan costing 9.16 EUR
per license per month [6]", with the source. Download it as Markdown, PDF or slides.

**Cost:** about $0.06 of model calls, 35 search credits and under 3 minutes of work.

## 2. "Where could a small company compete with the market leader?"

**Who:** the same founder, looking at in-car voice AI, where a large listed company leads.

**Input:** *Incumbent deep-dive*: company "Cerence", ticker "CRNC", market "In-car voice AI".

**What happens:** Markavi reads Cerence's SEC filings and earnings releases and the
news. Reported revenue comes from SEC data; a $49.5M patent licence payment in the
quarter ending 31 December 2025 is shown as one-off, and the revenue without it
($115.1M − $49.5M = $65.6M) is worked out by code, with the formula. Competitors come from
the 10-K, customers and partners from releases and news. At **your review** you can
remove, relabel (competitor, partner, supplier, customer) or add companies.

**What you get:** in a saved run, 5 revenue figures, 11 relationships, 5 customer wins
and 13 sources, most of them official filings; then where a small company could fit,
what only large companies can do, and the risks, each marked as analysis and linked to
the facts it rests on. A customer the source does not name stays unnamed. The slides
include a revenue chart with the one-off payment stacked on top.

## 3. "Is there room in a narrow, specialised market?"

**Who:** someone with a medical-documentation idea for German doctors.

**Input:** *Market for a product*: product "AI transcription for doctors", country "Germany".

**What it shows** (final evaluation round): Markavi keeps general meeting and dictation
tools out (none wrongly included) and listed MedTalk AI, Corti and MediSync to look at.
It missed 4 of the 5 companies in the answer key (among them Microsoft Dragon Copilot
and Doctolib), so **your review** matters here: add the players you know. Most prices
in this market are behind "contact sales"; the report shows them as not found on the
company's website instead of guessing.
The 5 market figures found were for the broader medical transcription market or global,
and each is labelled that way.

**Lesson:** in a narrow market, use the report as a starting list with sources, and add
what you know at the review. See [known limitations](known-limitations.md).

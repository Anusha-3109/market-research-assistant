# LLM critique: usability, security, prompts

An OpenAI model reviewed Markavi from three sides (Easy 1). This page lists every
finding and what was done about it. The model's own words are in
[critique/2026-12-02.json](critique/2026-12-02.json).

## How it was done

- **Reviewer:** GPT-5.4 mini through OpenRouter. It is not the app's default model
  (GPT-4.1 mini), so the model did not mark prompts written for itself.
- **What it read:** a fixed list of source files for each side, listed in
  `src/backend/critique.ts`. Usability got the UI words and the main screens, security got
  the auth, routes, safe downloads and settings, and prompts got the workflows, Ask,
  learning and the input and output checks. It never got `.env.local` or `data/`. The
  script stops before sending anything if a file contains a key or a real email address
  (tested).
- **How it answered:** three calls, one per side, each giving at most 12 findings in a
  fixed shape: title, severity, file, an exact quote as evidence, the problem and a
  suggestion.
- **Run it again:** `npm run critique` (about $0.06; `-- --model <id>` for another model).
- **This round:** 2 December 2026, 14 findings, 70,898 input and 2,447 output tokens,
  $0.064.
- **Verdicts:** each finding was checked against the code by hand before anything changed.

## Summary

| Side | Findings | Fixed | Already handled or misread |
|---|---|---|---|
| Usability | 8 | 4 | 4 |
| Security | 3 | 0 | 3 |
| Prompts | 3 | 2 | 1 |

The fixed findings were wording and accessibility gaps, plus two places where a prompt
did not match the code. None of the security findings held up: each describes a
protection the code already has. The reviewer did not see the files that showed this, or
misread them.

## Usability

| # | Finding (severity) | Verdict | What changed |
|---|---|---|---|
| U1 | A stopped or failed run gives no next step (high) | **Agree, fixed** | A "Start new research" link under the end message or error (`run-view.tsx`) |
| U2 | Pauses for review and save are not explained (high) | **Partly**: both review cards and the save card already have an intro | Merged into U5 |
| U3 | The deep-dive button says "Analyse company", not the mode's name (medium) | **Agree, fixed** | The button now says "Start deep-dive" ("Analyse starten") |
| U4 | Fields have only placeholder examples (medium) | **Disagree**: each field has a label ("Company and ticker"), and the mode text says "a listed company" | — |
| U5 | The review step does not say what happens next (medium) | **Agree, fixed** | Both review intros end with "The report is written from your list; nothing is saved until you approve at the end." |
| U6 | "Verified competitors … every fact linked to its source" overpromises (low) | **Disagree**: each competitor is checked on its own website, and code refuses a fact without a source and quote; estimates are labelled in the report | — |
| U7 | German may be missing (low) | **Misread**: the reviewer saw only `en.ts`. `de.ts` has every key, and a test checks it | — |
| U8 | A citation's quote shows only on mouse hover (low) | **Agree, fixed** | Citation links in the report and in Ask carry the source number, quote and title as an `aria-label`. A visible quote on tap (phones) is still to do |

## Security

| # | Finding (severity) | Verdict |
|---|---|---|
| S1 | A reset link can be reused (high) | **Disagree**: `resetPasswordWithToken` first marks that exact link as used, and only if it is still unused (`accounts.ts`), so two clicks cannot both set a password; then it invalidates the account's other links and signs out every session in one batch. Tested |
| S2 | The language cookie lacks HttpOnly and Secure (medium) | **Disagree**: the browser itself writes this cookie when you switch language, so it cannot be HttpOnly. It holds only a language code (en, de, fr, es, it or nl). The session cookie is HttpOnly, SameSite=Lax and Secure over https |
| S3 | Safe downloads allow DNS rebinding (medium) | **Disagree**: the address is checked inside the DNS lookup at connection time, for every redirect, which is what stops rebinding (`safe-fetch.ts`). Tested with private, reserved and rebound addresses |

## Prompts

| # | Finding (severity) | Verdict | What changed |
|---|---|---|---|
| P1 | The deep-dive prompt asks for source IDs it does not show (high) | **Misread**: each earnings release is wrapped with its S… ID, news results are listed as `[R1]`, `[R2]`, and the code drops any reference it does not know (`deep-dive.ts`) | — |
| P2 | The Ask prompt says an answer without markers is not shown, but the code shows it with the sources added (medium) | **Agree, fixed** | The prompt now says what the code does: an answer that names no fact IDs is not shown, and missing markers are added at the end |
| P3 | Learned tips could read like hard rules (medium) | **Agree, fixed** | The tips now say they change only the wording and every rule above still applies (tested) |

## What the critique was good for

It found real wording gaps that are easy to miss after writing every screen yourself
(U1, U3, U5), and two prompts that had drifted from the code (P2, P3). It was weaker on
security. With part of the code in view, it reported protections as missing, so every
security finding needed checking against the code. That is the main lesson: an LLM
review is a useful checklist, not a verdict.

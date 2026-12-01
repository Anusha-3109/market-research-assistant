# Markavi user test

A short test with 3–5 people who fit the target user: someone with product or
technical skills (for example an AI engineer) thinking about starting a
company, without much market knowledge. One person at a time, about 25 minutes,
on the live app: <https://markavi-next-1037824678664.europe-west1.run.app>.

## Before the session

- **Invite code.** A tester signs up with the invite code. The owner reads it with
  `gcloud secrets versions access latest --secret=INVITE_CODE --project markavi-research`
  and gives it to the tester in person or in a private message, never in a public channel.
- **Consent, in one sentence:** "Your runs and questions are saved in your account
  so we can look at them together; I'll note your answers without your name, and
  you can delete the account at the end (Account page)."
- **Background in one line,** no name: e.g. "ML engineer, no startup experience".
- **Say:** "I am testing the tool, not you. Please think aloud."
- **Budget:** each account may spend $1 of model cost a day; one session uses about
  $0.10 and 35–45 search credits.

## Tasks

1. **Market:** "You are thinking of building an AI meeting assistant for Germany.
   Use Markavi to find out who you would compete with and what they charge."
   The tester approves or changes the competitor list, then approves the save.
   A run takes 2–4 minutes; meanwhile, ask what they expect to see.
2. **Ask:** "Ask the report one question you would really want answered."
3. **Deep-dive:** "Look at Cerence (CRNC), a company that leads in-car voice AI.
   Find where a small company could compete with it."
4. **Download:** "Take the report with you as a PDF or slides, as you would share it."

For each task, note: time until the first useful answer (minutes), whether the
tester finished it without help, and anything they found confusing.

## Questions after (1 = not at all, 5 = completely)

| # | Question | 1–5 |
|---|---|---|
| 1 | I trust the facts in the reports, because I can see their sources. | |
| 2 | The competitor list matches what I would expect for this market. | |
| 3 | The prices and figures are useful for my decision. | |
| 4 | The review and approval steps were clear. | |
| 5 | The downloaded report is something I would share or keep. | |
| 6 | I would use Markavi before deciding to start a company. | |

Open questions:

- What was missing that you expected to see?
- What was most useful?
- Did anything look wrong? (Which fact, which source?)

## After the session

- Offer to delete the tester's account (Account page, "Delete account"), or keep it
  if they want to use Markavi again.
- Write the notes the same day, from [user-tests/TEMPLATE.md](user-tests/TEMPLATE.md).

## Results

Write each session's answers in `eval/user-tests/<date>-<n>.md` (no names, no
emails), then the averages and the main findings in the README's Evaluation section.

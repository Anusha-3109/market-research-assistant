# Ask checked with DeepEval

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

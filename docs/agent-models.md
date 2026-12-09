# Agent models compared

**Agent models compared** (the same five cases and judges, two full rounds each on
3 December, after the changes above;
gpt-4.1-mini [1](eval/results/2026-12-03T17-06-34.md), [2](eval/results/2026-12-03T17-49-22.md);
gpt-5.4-mini [1](eval/results/2026-12-03T17-19-54.md), [2](eval/results/2026-12-03T18-12-48.md);
gpt-4o-mini [1](eval/results/2026-12-03T17-08-22.md), [2](eval/results/2026-12-03T18-01-49.md);
gemini-3.8-flash [1](eval/results/2026-12-03T17-26-12.md), [2](eval/results/2026-12-03T18-19-47.md);
the rounds of 1–2 December before the changes, and of
[claude-haiku-5.5](eval/results/2026-12-01T21-16-00.md) and
[mistral-large-4](eval/results/2026-12-02T09-20-01.md), are kept in eval/results). Each
round is checked to have used only its own model; a round that called another model is
stopped and not saved. Two values are round 1 / round 2; one value is round 2.

| Measure | gpt-4.1-mini (recommended) | gpt-5.4-mini | gpt-4o-mini | gemini-3.8-flash |
|---|---|---|---|---|
| Companies found | 53% / 53% | 60% / 53% | 60% / 53% | 53% / 53% |
| Companies found before 3 December | 40% | 27% | 33% | 27% |
| Ask answered right | **84% / 80%** (92% / 96% after Ask could use the analysis) | 67% / 67% | 72% / 79% | 65% / 65% |
| Relationship labels right | 100% | 100% | 88% | 100% |
| Prices right (few prices) | 20% (40% in the two rounds that evening, 60% and 40% after the price fixes, 80% after the fixes of 4 December) | 50% | 50% | 0% |
| Quotes found again / numbers in their quote | 100% / 98% | 100% / 96% | 100% / 96% | 100% / 99% |
| Revenue right, wrong companies, guessed names, failed runs | 100%, 0, 0, 0 | 100%, 0, 0, 0 | 100%, 0, 0, 0 | 100%, 0, 0, 0 |
| Model cost / time per run | $0.052 / 131 s | $0.106 / **61 s** | **$0.021** / 115 s | $0.149 / 201 s |

All four now find the same companies (53%, in round 2 the same per case: 3, 1 and 4 of
5), because the searches and checks that decide this are code, not the model. The
models differ in Ask, cost and speed. gpt-4.1-mini stays recommended: it answers Ask best
over both rounds, and the prompts were tuned on it. gpt-4o-mini is a fair choice when
cost matters most (40% of the cost, as good on Ask in round 2, weaker in round 1).
gpt-5.4-mini is the fastest. Gemini 3.8 Flash is the slowest and most expensive: two of
its three market runs hit the five-minute limit, so it read no right prices. The evidence
rules hold for all four (no wrong company, no guessed name, every quote found again),
because code checks them. Prices are checked on only a few prices per round, so small
differences there are not meaningful. These four can be chosen in the app.

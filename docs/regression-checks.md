# Regression checks

A change must not break a task that passed before. `npm run eval:compare` compares
the newest round with the accepted one (the newest `eval/results/final-*.json`), case
by case. It reads only the saved files, so it costs nothing and runs in CI on every
push, after the tests.

- **Hard checks**, the evidence rules: the run finishes, no wrong company, no guessed
  customer name, every quote found again, revenue right, relationship labels right,
  one-off revenue kept apart. One that passed before and fails now, or a case that was
  not run, **fails the check** (and the CI run).
- **Soft checks**: each company found, each relationship found, each Ask question,
  prices right. They vary with live web results, so a soft regression is listed to
  look at but does not fail.

Before a new round becomes the accepted one, it must pass this check; the soft
regressions are read and explained. Saved comparisons:
[1 → 3 December](eval/results/compare-final-2026-12-03b-vs-final-2026-12-01.md): pass,
6 checks fixed (Jamie, CM.com and Zendesk found, Dutch prices right, Cerence labels right,
an Ask question), 2 soft regressions (Tucan.ai not found, one Ask question);
[the last round against the accepted one](eval/results/compare-2026-12-03T22-17-10-vs-final-2026-12-03b.md):
pass, 3 Ask questions fixed, 1 soft regression. Compare any two rounds with
`npm run eval:compare -- <baseline> <new>` (add `--out` to save the result).

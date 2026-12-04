# Agentic coding

[← Back to the README](../README.md)

Markavi was built with a coding agent (Claude Code). This page explains how the
agent was guided, and how its code was checked before it was kept.

## Instructions: AGENTS.md

[`AGENTS.md`](../AGENTS.md) is the agent's standing brief, and `CLAUDE.md` only
imports it, so every coding agent reads the same file. It holds:

- **What the product is**: the two modes, the target user, and where the Sprint 3
  baseline is (`../market-research-assistant`: read it, never edit it).
- **Eight rules every change must keep**: a source for every fact, checked by code;
  never guess a customer's name; fetched content is data, not instructions; logs
  without page text, input, keys or emails; usage recorded per step; settings only
  through `config.ts`; every route checks the session and ownership; the human
  review before consequential actions.
- **Commands** (test, lint, typecheck, the checks with real services) and a **layout
  map** of the code, so the agent finds the right file without searching the whole
  tree. The map is kept up to date with each change.
- **How work is done**: one step of the build plan at a time, with a test for each
  piece of logic (including the failure case), lint and typecheck passing, then a stop
  for review.

The rules come from the Sprint 3 known limitations. For example, "a source for every
fact, checked by code" exists because in Sprint 3 a prompt instruction alone let an
answer with one link and one unsourced figure pass.

## Planning

Nothing was built before a plan was agreed:

1. **The problem first**: target user, problem and solution were written and
   rewritten until they described the real user (a founder who can build but does
   not know the market).
2. **The limitations triage**: every Sprint 3 known limitation was marked fix, reduce,
   carry over or drop, so the rebuild had a reason for each change.
3. **A numbered build plan** (README, "Build plan"): each step names its outcome and
   ends with a check. The agent worked through it in order, and the git history
   follows it ("Add the two research workflows (Step 4)", "Step 7: accounts…").
4. **Research before design**: the incumbent deep-dive's methods came from papers the
   agent searched for (arXiv 2304.00323 for competitors in 10-K filings, 2507.07906 for
   earnings-call topics). Methods that did not fit (time-series forecasting, quantum)
   were left out on purpose, with the reason.

## Codebase exploration

- Before porting a feature, the agent read how the Python baseline did it, and the
  plan said what to keep, change or drop ([sprint3-comparison.md](sprint3-comparison.md)).
- This version of Next.js has breaking changes, so `AGENTS.md` sends the agent to the
  docs shipped in `node_modules/next/dist/docs/` instead of what it remembers.
- Library questions (LangGraph.js, AI Elements, Firecrawl) were checked against current
  documentation, not answered from the model's memory.

## Reusable skills

Skills are packaged instructions the agent loads for one kind of task. Two were used in
the Claude Code sessions: **brainstorming** (superpowers), to plan the move from two to
six languages, with a preview and plan approved before any code; and **run**, to start the
app and check a change in the real app rather than only in tests. Skills for writing
plans, test-driven development, LangChain and LangGraph, frontend design and code review
were available but not loaded. The project's own repeated procedures are kept as npm scripts that any agent or person can run:
`eval:live`, `eval:rescore`, `eval:compare`, `critique`, `demo:injection`,
`check:tracing`, `check:firecrawl`.

## Code review

- **LLM critique** (`npm run critique`): a model from another family (GPT-5.4 mini)
  reviews usability, security and prompts from a fixed list of files (never `.env.local`
  or `data/`). Each of the 14 findings got a verdict in
  [llm-critique.md](llm-critique.md): 6 fixed, 8 already handled or misread. A finding
  is not accepted because a model said it; it is checked against the code.
- **Review at each step**: the agent stops after a step with the test, lint and
  typecheck output, and the change is read before the next step starts.
- **Final review** (step 12): every document was checked against the code, and the
  rebuild compared with the Sprint 3 baseline.

## How generated code is verified

| Check | What it catches | Where |
|---|---|---|
| Unit tests (Vitest, over 630) | logic errors, and that every check refuses what it must | `npm test`, CI on every push |
| Lint and typecheck | unused code, wrong types, Next.js route types | `npm run lint`, `npm run typecheck`, CI |
| Checks with real services | a fake that no longer matches the real API | `demo:sources`, `check:tracing`, `demo:injection` |
| Evaluation rounds | a change that makes reports worse | `npm run eval:live`, results in `eval/results/` |
| Regression check | a change that breaks an evidence rule that passed before | `npm run eval:compare`, CI on every push |
| The rule checker in the app | a report fact without a source, a guessed name | `src/lib/report/check.ts`, on every run |

The agent's own claims are not evidence: a step counts as done only with the output
of these checks.

## Keeping changes aligned with the requirements

- The build plan, the limitations triage and the course's evaluation criteria are the
  requirements; each step is checked against them before it is marked done in the README.
- Docs are part of a change: `AGENTS.md` asks the agent to keep `docs/` true when a change
  affects them.
- Scope is held: new ideas (EU funding as a source) go into the plan as a later step,
  not into the current one.

## Limits of this approach

- A coding agent can write more than a step asks for; the stop for review after each
  step is the guard against it.
- A generated fake can agree with the code it tests while the real service behaves
  differently. The checks with real services exist for this.
- The agent's summaries can sound more certain than the evidence. Results are taken from
  the saved evaluation files, never from the agent's description of them.

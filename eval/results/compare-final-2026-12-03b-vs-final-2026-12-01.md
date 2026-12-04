# Regression check: final-2026-12-03b against final-2026-12-01

**Verdict:** PASS: every evidence rule that passed before still passes.

Checks passing in both rounds: 23; failing in both: 19.

## Hard regressions (evidence rules; fail the check)
- none

## Soft regressions (vary with live web results; look at them, do not fail)
- meeting-assistant-de: finds Tucan.ai
- meeting-assistant-de: Ask: What does tl;dv cost per seat?

## Fixed (failed before, pass now)
- meeting-assistant-de: finds Jamie
- meeting-assistant-de: Ask: Which of these tools host data in Germany?
- support-chatbot-nl: finds CM.com
- support-chatbot-nl: finds Zendesk
- support-chatbot-nl: every price right
- cerence: every relationship label right

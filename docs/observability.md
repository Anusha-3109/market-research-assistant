# Observability

- **Monitoring and alerts:** the server writes one JSON line per event, which Cloud
  Logging reads. `/api/status` answers "ok" or 503 without signing in and spends nothing.
  Google Cloud Monitoring calls it every 5 minutes and alerts the owner by email and in
  the Slack channel `#markavi-alerts` when the app is down for 5 minutes, there are over
  10 error lines in 15 minutes, Firecrawl or Tavily has under 100 credits left, the day's
  model cost passes $3, or a run takes over 8 minutes. The owner sees the same in
  Settings, Admin, Monitoring. Slack is connected through Cloud Monitoring's own Slack
  app, so no Slack key is stored in the app or in this repository.

Tracing: with `LANGSMITH_API_KEY` and `LANGSMITH_TRACING=true` in `.env.local`,
each run is recorded in LangSmith (project `markavi-next`): every model call, and
every search, page read and SEC call as a tool step. A trace holds the questions
and the text of the pages read. For an account in LangSmith's EU region also set
`LANGSMITH_ENDPOINT=https://eu.api.smith.langchain.com`. `npm run check:tracing` sends one
test trace and reads it back.

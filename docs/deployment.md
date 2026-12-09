# Deployment

Markavi (Next.js) runs on Google Cloud Run:
<https://markavi-next-1037824678664.europe-west1.run.app>.

## What runs where

| Part | Setting |
|---|---|
| Service | Cloud Run `markavi-next` in `europe-west1`, project `markavi-research`: 1 CPU, 1 GiB, CPU always allocated while an instance is up (`--no-cpu-throttling`), at most 1 running copy, 0 when unused, open to the internet (the app has its own sign-in) |
| Why one copy with CPU on | A research run works in the background after the page has its answer, and the runs in progress are held by one server process |
| Database | Turso (hosted libsql) `markavi`, region `aws-eu-central-1` (Frankfurt), through `DATABASE_URL` and `DATABASE_AUTH_TOKEN`. Accounts, runs, reports, sources, questions and usage survive restarts and deploys |
| Run progress | LangGraph checkpoints in `data/checkpoints.db` on the instance's own disk. A run caught by a restart is shown as interrupted, with a message |
| Identity | The app runs as `markavi-next-app@markavi-research.iam.gserviceaccount.com`, which can read only its own secrets |
| Image | `europe-west1-docker.pkg.dev/markavi-research/markavi/next:<tag>`, built from the [Dockerfile](../Dockerfile) |

The Sprint 3 app (`markavi`, Python) is a separate service and is not changed.

## Settings

Secrets (Secret Manager, passed in as environment variables):
`OPENROUTER_API_KEY`, `ANTHROPIC_API_KEY` (Claude models, the default for new runs),
`TAVILY_API_KEY`, `FIRECRAWL_API_KEY`, `LANGSMITH_API_KEY`,
`BREVO_API_KEY`, `SEC_EDGAR_USER_AGENT`, `INVITE_CODE`, `DATABASE_AUTH_TOKEN`.
`ANTHROPIC_API_KEY` is connected once with
`gcloud run services update markavi-next --update-secrets ANTHROPIC_API_KEY=ANTHROPIC_API_KEY:latest`;
without it, Claude runs stop with "ANTHROPIC_API_KEY is not set".
`SERPER_API_KEY` (optional; Google search results, tried after Firecrawl and before Tavily)
is connected the same way, with `--update-secrets SERPER_API_KEY=SERPER_API_KEY:latest`;
without it, search goes straight from Firecrawl to Tavily.

Plain settings: `DATABASE_URL`, `APP_URL` (the live address, used in password-reset
links), `OPENROUTER_MODEL`, `LANGSMITH_TRACING`, `LANGSMITH_PROJECT`
(`markavi-next-live`, so visitors' runs are not mixed with local experiments),
`LANGSMITH_ENDPOINT`, `EMAIL_FROM`, `DAILY_RUN_LIMIT`, `DAILY_COST_LIMIT_USD`.

Every setting is trimmed when it is read, so a secret stored with a trailing line
break (as `... | gcloud secrets create ... --data-file=-` does in PowerShell) still works.

**Invite code** for a new account (the owner reads it, it is never written in the repository):

```powershell
gcloud secrets versions access latest --secret=INVITE_CODE --project markavi-research
```

## Deploying a new version

Until the Next.js app is merged into `main`, deploy by hand from this folder:

```powershell
$IMAGE = "europe-west1-docker.pkg.dev/markavi-research/markavi/next:$(git rev-parse --short HEAD)"
docker build -t $IMAGE .
docker push $IMAGE
gcloud run deploy markavi-next --image $IMAGE --region europe-west1 --project markavi-research --quiet
```

Only the image changes; the secrets, settings, CPU setting and the limit of one copy
stay as they were set.

After a merge into `main`, [.github/workflows/deploy.yml](../.github/workflows/deploy.yml)
does this by itself once the tests pass. GitHub signs in to Google Cloud with
Workload Identity Federation, which accepts only this repository's `main` branch;
no key file is stored anywhere. [.github/workflows/tests.yml](../.github/workflows/tests.yml)
runs lint, typecheck and the tests on every push to `main` and `nextjs-rebuild`.

## Monitoring and alerts

- **Logs:** the server writes one JSON line per event (`src/backend/log.ts`) with `severity`
  and `message`, which Cloud Logging reads (Logs Explorer, service `markavi-next`). No page
  text, input, keys or emails. The owner also sees the latest events in Settings, Admin,
  Monitoring.
- **Health:** `GET /api/status` answers `{"status":"ok"}` or 503 without signing in, and
  spends no model call or credit. Each call also checks what the alerts watch and writes
  a warning line (`credits.low`, `spend.high`, `run.slow`, `run.stuck`) at most once an hour,
  and closes runs left "running" that the server is not working on (shown as interrupted).
- **Alerts (Google Cloud Monitoring, set up with the owner's OK):** an uptime check on
  `/api/status` every 5 minutes; an email channel to the address the owner chooses (not
  written in this repository); log-based metrics for error lines
  (`resource.labels.service_name="markavi-next" AND severity>=ERROR`) and for the warning
  events (`jsonPayload.event`); and three policies with the numbers in
  `src/backend/admin/alerts.ts`: app down for 5 minutes, over 10 error lines in 15 minutes,
  and one for the warning events (Firecrawl or Tavily below 100 credits, model cost over
  $3 in a day, a run over 8 minutes or stuck).
  Set up on 3 December 2026: the policies are in `deploy/alerts/` (the channel and uptime
  check IDs are filled in when they are created, through the Monitoring API).
  On 4 December 2026 a Slack channel was added to all three policies, next to the email:
  Cloud Monitoring's own Slack integration (Google Cloud Monitoring app in the owner's
  workspace, channel `#markavi-alerts`), so no Slack key is stored in the app or in this
  repository. It is connected in the Console (Monitoring, Alerting, Edit notification
  channels, Slack, Add New) in a normal browser, as the Slack sign-in uses a pop-up; the
  channel is then added to each policy's `notificationChannels` through the Monitoring API.
  To test it, write one log line with `jsonPayload.event` set to `run.slow` and a message
  that says it is a test: the warnings policy fires within about five minutes.
  An uptime check every 5 minutes also keeps the instance from scaling to zero for long,
  so it adds a little instance time (see Cost).

## Cost

Instance-based billing: about $0.000018 per vCPU-second and $0.000002 per GiB-second
(Cloud Run list prices), so about $0.07 per hour while the instance is up. The monthly
free allowance (240,000 vCPU-seconds, about 66 hours) is shared with the Sprint 3
service. Turso's free plan covers the database at this size. Model, search and page
costs are recorded per step in the app (Usage and cost in the README).

## Checked after deploying

- The sign-in page loads; pages and the API without a session go to sign-in or answer 401.
- The image was first run locally against a libsql server over HTTP (as Turso is
  reached): sign-up, sign-in after an app restart (data kept), the Evaluation page,
  a second sign-up refused without an invite code, SQLite progress file written as a
  normal user.

# Accounts and security

- **Passwords:** at least 12 characters, stored only as scrypt hashes (salted, built
  into Node). A password that contains the email name is refused.
- **Sessions:** a random 256-bit token in an HTTP-only, SameSite=Lax cookie (Secure over
  https); the database keeps only its SHA-256 hash. Sessions last 30 days.
  *Account* page: sign out, sign out on all devices; changing the password signs out
  every other device.
- **Wrong passwords:** after 5 wrong tries from one address for one email, a wait of
  30 seconds, doubling with each further wrong try (at most 15 minutes). The message is
  the same for an unknown email, and a password is checked either way, so the answer
  does not tell which emails have accounts.
- **Your runs are yours:** every API route checks the session and that the run belongs
  to you; another account's run answers "does not exist" (404), the same as a run that
  does not. The list shows only your runs.
- **Requests from other websites** that change something (start, review, stop, ask,
  sign-in, account changes) are refused when the browser says they came from another
  site (Origin check), on top of the SameSite cookie.
- **Daily limits per account:** `DAILY_RUN_LIMIT` research runs (default 50) and
  `DAILY_COST_LIMIT_USD` of model cost (default $1.00, questions included), counted
  from midnight UTC. Only what the account itself started counts (not the runs the
  first account took over). The start screen shows a notice and turns the button off
  when a limit is reached; the Account page shows today's use. These come on top of
  each run's own limits.
- **Delete account:** with your password and the word DELETE; your runs, reports,
  sources, questions, ratings and sessions are deleted.
- **Owner-only settings:** the Admin tab and its settings (temperature and max tokens,
  tool switches, learning from ratings) are shown only to the owner, and the server
  refuses them from any other account (403), so people using the app never meet the
  developer settings.
- **Forgotten password:** *Forgot password?* on the sign-in page emails a link (through
  Brevo) that works once, for 30 minutes; only a hash of its token is stored. The answer
  is the same whether or not the account exists, and the email is sent after
  answering, so neither tells which emails have accounts. At most 3 requests per email
  and 10 per address an hour. The link is built from `APP_URL`, never from the request.
  Setting the new password ends the account's other reset links and signs it out on
  every device. Without `BREVO_API_KEY` and `EMAIL_FROM`, the link is written to the
  server log (fine on your own computer). The owner's backup:
  `npm run reset-password -- you@example.com` prints a new random password once.
- Pages without a session cookie go to the sign-in page (`src/proxy.ts`); that is a
  convenience only, the API checks the session itself. `/api/health` also needs sign-in,
  since it spends a little money.

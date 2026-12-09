/**
 * Checks the Brevo settings for password reset emails.
 *
 *   npm run check:email                 checks the key and the sender (sends nothing)
 *   npm run check:email -- you@x.com    also sends one test email to that address
 *
 * A key limited to sending email cannot read the account or the senders; that
 * is fine (Markavi only sends), and the test email is then the real check.
 */
import { BrevoMailer } from "@/backend/auth/email";
import { getConfig, requireSetting } from "@/backend/config";

async function brevo(path: string, apiKey: string): Promise<{ ok: boolean; status: number; body: Record<string, unknown> }> {
  const response = await fetch(`https://api.brevo.com/v3/${path}`, {
    headers: { "api-key": apiKey, accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  return { ok: response.ok, status: response.status, body: (await response.json().catch(() => ({}))) as Record<string, unknown> };
}

async function main() {
  const config = getConfig();
  const apiKey = requireSetting(config, "BREVO_API_KEY");
  const from = config.EMAIL_FROM;
  if (!from) throw new Error("EMAIL_FROM is not set. Add the sender address you confirmed in Brevo to .env.local.");
  if (apiKey.startsWith("xsmtpsib-")) {
    throw new Error(
      "BREVO_API_KEY is an SMTP key (it starts with xsmtpsib-). Markavi uses Brevo's API, which needs an API key " +
        "(it starts with xkeysib-): Brevo > SMTP & API > API keys > Generate a new API key.",
    );
  }

  const account = await brevo("account", apiKey);
  if (account.ok) {
    const plan = (account.body.plan as { type?: string; credits?: number; creditsType?: string }[] | undefined)?.[0];
    console.log(`Key: accepted. Plan: ${plan?.type ?? "unknown"}${plan?.credits !== undefined ? `, ${plan.credits} ${plan.creditsType ?? "credits"} left` : ""}.`);
  } else if (account.body.code === "permission_denied") {
    console.log("Key: accepted, but limited (it may not read the account). Fine for sending; the test email is the real check.");
  } else if (account.status === 401) {
    throw new Error(`Brevo did not accept the key (401): ${String(account.body.message ?? "")}. Check BREVO_API_KEY.`);
  } else {
    const message = String(account.body.message ?? "no message");
    const hint = /ip/i.test(message) ? " Brevo blocks API calls from unknown addresses: Brevo > Security > Authorised IPs." : "";
    throw new Error(`Brevo answered ${account.status}: ${message.slice(0, 200)}.${hint}`);
  }

  const senders = await brevo("senders", apiKey);
  if (senders.ok) {
    const sender = ((senders.body.senders as { email: string; active: boolean }[] | undefined) ?? []).find((s) => s.email.toLowerCase() === from.toLowerCase());
    console.log(
      sender ? `Sender: ${sender.active ? "confirmed" : "NOT confirmed yet (open the confirmation email from Brevo)"}.` : "Sender: not found in Brevo. Add it under Senders, Domains & Dedicated IPs.",
    );
  } else {
    console.log("Sender: this key cannot list senders, so it is checked by the test email.");
  }

  const to = process.argv[2];
  if (!to) {
    console.log("Nothing sent. Add an address to send one test email: npm run check:email -- you@example.com");
    return;
  }
  await new BrevoMailer({ apiKey, from })
    .send({
      to,
      subject: "Markavi test email",
      text: "This is a test from Markavi. Password reset emails will come from this address.",
      html: "<p>This is a test from Markavi. Password reset emails will come from this address.</p>",
    })
    .catch((error: Error) => {
      if (/transactional\.email/.test(error.message)) {
        throw new Error(`${error.message}\nThe key may not send email. In Brevo, give the API key the permission to send transactional emails (or create a new key with it).`);
      }
      throw error;
    });
  console.log("Test email accepted by Brevo. Check the inbox (and the spam folder).");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

/**
 * Sending email: password reset links. Brevo's transactional email API when
 * BREVO_API_KEY and EMAIL_FROM are set; otherwise the link is written to the
 * server log, so a reset still works on your own computer.
 */

export interface Email {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  /** True when email really leaves the server (false: written to the log). */
  readonly sends: boolean;
  send(email: Email): Promise<void>;
}

export class EmailError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmailError";
  }
}

const BREVO_URL = "https://api.brevo.com/v3/smtp/email";

export class BrevoMailer implements Mailer {
  readonly sends = true;

  constructor(
    private readonly options: { apiKey: string; from: string; fromName?: string; fetch?: typeof fetch },
  ) {}

  async send(email: Email): Promise<void> {
    const response = await (this.options.fetch ?? fetch)(BREVO_URL, {
      method: "POST",
      headers: { "api-key": this.options.apiKey, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: { email: this.options.from, name: this.options.fromName ?? "Markavi" },
        to: [{ email: email.to }],
        subject: email.subject,
        textContent: email.text,
        htmlContent: email.html,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      // Brevo's own message, never the key: e.g. "sender not valid" when EMAIL_FROM is not confirmed in Brevo.
      const body = (await response.json().catch(() => ({}))) as { message?: string; code?: string };
      throw new EmailError(`Brevo refused the email (${response.status}${body.code ? ` ${body.code}` : ""}): ${String(body.message ?? "no message").slice(0, 200)}`);
    }
  }
}

export class LogMailer implements Mailer {
  readonly sends = false;

  constructor(private readonly log: (line: string) => void = (line) => console.log(line)) {}

  async send(email: Email): Promise<void> {
    this.log(`[email not sent: BREVO_API_KEY or EMAIL_FROM is not set] To ${email.to}: ${email.subject}\n${email.text}`);
  }
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The password reset email: plain words, the link, and what to do if you did not ask for it. */
export function resetEmail(to: string, link: string, minutes: number): Email {
  const lines = [
    "Someone (hopefully you) asked to reset the password of your Markavi account.",
    "",
    `Set a new password here. The link works once, for ${minutes} minutes:`,
    link,
    "",
    "If you did not ask for this, ignore this email: your password stays as it is.",
  ];
  const html = `<p>Someone (hopefully you) asked to reset the password of your Markavi account.</p>
<p><a href="${escapeHtml(link)}">Set a new password</a>. The link works once, for ${minutes} minutes.</p>
<p style="color:#666">If the button does not work, copy this address into your browser:<br>${escapeHtml(link)}</p>
<p style="color:#666">If you did not ask for this, ignore this email: your password stays as it is.</p>`;
  return { to, subject: "Reset your Markavi password", text: lines.join("\n"), html };
}

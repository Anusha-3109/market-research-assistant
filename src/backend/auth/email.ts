import { translator, type Translate } from "@/backend/i18n/translate";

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

/** The password reset email, in the language of the person asking: plain words, the link, and what to do if you did not ask for it. */
export function resetEmail(to: string, link: string, minutes: number, t: Translate = translator("en")): Email {
  const lines = [t("email.asked"), "", t("email.setHereText", { minutes }), link, "", t("email.ignore")];
  const html = `<p>${escapeHtml(t("email.asked"))}</p>
<p><a href="${escapeHtml(link)}">${escapeHtml(t("email.setLink"))}</a>. ${escapeHtml(t("email.works", { minutes }))}</p>
<p style="color:#666">${escapeHtml(t("email.copy"))}<br>${escapeHtml(link)}</p>
<p style="color:#666">${escapeHtml(t("email.ignore"))}</p>`;
  return { to, subject: t("email.subject"), text: lines.join("\n"), html };
}

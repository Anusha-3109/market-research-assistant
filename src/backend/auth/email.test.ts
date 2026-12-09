import { describe, expect, it } from "vitest";
import { BrevoMailer, EmailError, LogMailer, resetEmail } from "@/backend/auth/email";

const email = resetEmail("owner@example.com", "https://markavi.example/reset-password?token=abc", 30);

describe("Brevo", () => {
  it("sends the email to Brevo's transactional API with the key in its header", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const fake = (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return new Response(JSON.stringify({ messageId: "<1@brevo>" }), { status: 201 });
    }) as unknown as typeof fetch;
    await new BrevoMailer({ apiKey: "xkeysib-test", from: "sender@example.com", fetch: fake }).send(email);
    expect(seen!.url).toBe("https://api.brevo.com/v3/smtp/email");
    expect((seen!.init.headers as Record<string, string>)["api-key"]).toBe("xkeysib-test");
    expect(JSON.parse(String(seen!.init.body))).toMatchObject({
      sender: { email: "sender@example.com", name: "Markavi" },
      to: [{ email: "owner@example.com" }],
      subject: "Reset your Markavi password",
    });
  });

  it("reports Brevo's refusal without the key", async () => {
    const fake = (async () => new Response(JSON.stringify({ code: "unauthorized", message: "Key not found" }), { status: 401 })) as unknown as typeof fetch;
    const error = await new BrevoMailer({ apiKey: "xkeysib-secret", from: "s@example.com", fetch: fake }).send(email).catch((e) => e);
    expect(error).toBeInstanceOf(EmailError);
    expect(error.message).toMatch(/\(401 unauthorized\): Key not found/);
    expect(error.message).not.toContain("xkeysib-secret");
  });
});

describe("without Brevo", () => {
  it("writes the link to the server log instead", async () => {
    const lines: string[] = [];
    await new LogMailer((line) => lines.push(line)).send(email);
    expect(lines[0]).toContain("https://markavi.example/reset-password?token=abc");
  });
});

describe("the reset email", () => {
  it("has the link in text and HTML, escaped, and says what to do if you did not ask", () => {
    const tricky = resetEmail("a@b.co", 'https://x.example/r?token=a"b<c', 30);
    expect(tricky.html).toContain("token=a&quot;b&lt;c");
    expect(email.text).toContain("works once, for 30 minutes");
    expect(email.text).toContain("If you did not ask for this");
  });
});

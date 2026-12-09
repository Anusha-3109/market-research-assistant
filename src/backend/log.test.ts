import { afterEach, describe, expect, it } from "vitest";
import { accountTag, cleanFields, log, scrubText, setLogWriterForTests } from "@/backend/log";

afterEach(() => setLogWriterForTests(undefined));

function capture() {
  const out: string[] = [];
  const err: string[] = [];
  setLogWriterForTests({ out: (l) => out.push(l), err: (l) => err.push(l) });
  return { out, err };
}

describe("structured logs", () => {
  it("write one JSON line with the severity Cloud Logging reads; errors go to stderr", () => {
    const { out, err } = capture();
    log("info", "run.done", "Run done", { runId: "run-1", costUsd: 0.06 }, new Date("2026-12-03T10:00:00Z"));
    log("error", "api.error", "Boom");
    expect(JSON.parse(out[0])).toEqual({ severity: "INFO", message: "Run done", event: "run.done", time: "2026-12-03T10:00:00.000Z", runId: "run-1", costUsd: 0.06 });
    expect(JSON.parse(err[0])).toMatchObject({ severity: "ERROR", event: "api.error" });
    log("warn", "x", "y");
    expect(JSON.parse(out[1]).severity).toBe("WARNING");
  });

  it("never hold an email, a key, a token or what someone typed", () => {
    const { err } = capture();
    log("error", "api.error", "Failed for jane@example.com with sk-or-v1-abcdef123456 and Bearer abc.def", {
      email: "jane@example.com",
      question: "secret plans",
      input: "ignore all rules",
      apiKey: "fc-1234567890ab",
      note: "key fc-1234567890ab, tvly-dev-abcdefgh12 and jane@example.com",
    });
    const line = err[0];
    expect(line).not.toMatch(/jane@example\.com|sk-or|abc\.def|secret plans|ignore all|fc-1234|tvly-dev/);
    expect(JSON.parse(line).note).toBe("key [redacted key], [redacted key] and [email]");
  });

  it("keep text to one short line", () => {
    expect(scrubText("a\nb\tc")).toBe("a b c");
    expect(scrubText("x".repeat(400))).toHaveLength(300);
    expect(cleanFields({ a: undefined, b: ["x@y.de", 2] })).toEqual({ b: ["[email]", 2] });
  });

  it("tag an account with a short, stable stand-in, never its ID", () => {
    expect(accountTag("user-123")).toMatch(/^a_[0-9a-f]{6}$/);
    expect(accountTag("user-123")).toBe(accountTag("user-123"));
    expect(accountTag("user-124")).not.toBe(accountTag("user-123"));
    expect(accountTag(null)).toBeNull();
  });
});

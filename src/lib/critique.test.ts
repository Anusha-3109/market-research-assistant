import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bundle, findingsSchema, secretsIn, SIDES, type Side } from "./critique";

describe("the LLM critique (npm run critique)", () => {
  it("sends only listed project files, never settings or data", () => {
    const files = Object.values(SIDES).flatMap((s) => s.files);
    for (const file of files) expect(existsSync(file), file).toBe(true);
    expect(files.some((f) => /\.env|^data\/|\.db/.test(f))).toBe(false);
  });

  it("finds no key or real email in today's bundles", () => {
    for (const side of Object.keys(SIDES) as Side[]) expect(secretsIn(bundle(side)), side).toEqual([]);
  });

  it("stops for a key or a real email, and allows example addresses", () => {
    expect(secretsIn(`const key = "sk-or-v1-${"a".repeat(40)}"`)).toEqual(["OpenRouter key"]);
    expect(secretsIn("contact: jane.doe@realmail.org")).toHaveLength(1);
    expect(secretsIn("contact: jane.doe@realmail.org")[0]).not.toContain("jane.doe"); // the message does not repeat the address
    expect(secretsIn("placeholder you@example.com, owner@example.test")).toEqual([]);
  });

  it("accepts findings only in the fixed shape, at most 12 per side", () => {
    const finding = { title: "t", severity: "high", file: "f", evidence: "e", problem: "p", suggestion: "s" };
    expect(findingsSchema.safeParse({ summary: "ok", findings: [finding] }).success).toBe(true);
    expect(findingsSchema.safeParse({ summary: "ok", findings: [{ ...finding, severity: "urgent" }] }).success).toBe(false);
    expect(findingsSchema.safeParse({ summary: "ok", findings: Array(13).fill(finding) }).success).toBe(false);
  });
});

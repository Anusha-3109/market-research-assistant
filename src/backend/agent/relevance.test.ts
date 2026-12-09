import { describe, expect, it } from "vitest";
import { relevanceOf, scopeNote } from "@/backend/agent/relevance";

describe("market figure fit", () => {
  it("keeps the right market, labels a partly fitting one, and leaves out the rest", () => {
    expect(relevanceOf({ product: "same", place: "the_country", year: 2025 }, 2026)).toBe("relevant");
    expect(relevanceOf({ product: "broader", place: "the_country", year: 2025 }, 2026)).toBe("partly");
    expect(relevanceOf({ product: "same", place: "global", year: null }, 2026)).toBe("partly");
    expect(relevanceOf({ product: "much_broader", place: "the_country", year: 2025 }, 2026)).toBe("not_relevant"); // "enterprise agentic AI"
    expect(relevanceOf({ product: "same", place: "other_place", year: 2025 }, 2026)).toBe("not_relevant");
    expect(relevanceOf({ product: "same", place: "the_country", year: 2021 }, 2026)).toBe("not_relevant");
  });

  it("says in the label what a partly fitting figure covers", () => {
    expect(scopeNote({ product: "broader", place: "global" })).toBe(" (broader market, global)");
    expect(scopeNote({ product: "same", place: "unclear" })).toBe(" (place not stated)");
    expect(scopeNote({ product: "same", place: "the_country" })).toBe("");
  });
});

import { describe, expect, it } from "vitest";
import { limitNotice, nextReset, waitText } from "@/backend/auth/limits";

const now = new Date("2026-11-30T19:48:00Z");
const limits = { runs: 50, costUsd: 1 };

describe("daily limit notice", () => {
  it("is null below the limits", () => {
    expect(limitNotice({ runs: 49, costUsd: 0.99 }, limits, now)).toBeNull();
  });

  it("names the run limit and when it starts again", () => {
    expect(limitNotice({ runs: 50, costUsd: 0.2 }, limits, now)).toEqual({
      title: "You've used today's 50 research runs.",
      detail: "The limit starts again at midnight UTC (in 4 h 12 min). Your reports and questions still work.",
    });
  });

  it("names the cost limit; a question checks only the cost", () => {
    expect(limitNotice({ runs: 50, costUsd: 0.2 }, limits, now, { runs: false })).toBeNull();
    expect(limitNotice({ runs: 3, costUsd: 1.02 }, limits, now, { runs: false })?.title).toBe("You've used today's $1.00 of research.");
  });

  it("works out the wait until midnight UTC", () => {
    expect(nextReset(now).toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(waitText(35 * 60_000)).toBe("35 min");
    expect(waitText(2 * 3_600_000)).toBe("2 h");
    expect(waitText(0)).toBe("less than a minute");
  });
});

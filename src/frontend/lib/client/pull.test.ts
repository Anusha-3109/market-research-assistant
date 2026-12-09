import { describe, expect, it } from "vitest";
import { newIds, PULL_LIMIT, PULL_TRIGGER, pullOffset, pullProgress, releaseAction } from "./pull";

describe("pullOffset", () => {
  it("does not move for no drag or an upward one", () => {
    expect(pullOffset(0)).toBe(0);
    expect(pullOffset(-40)).toBe(0);
  });

  it("follows the finger closely at first, then resists more the further it goes", () => {
    const first = pullOffset(20);
    const later = pullOffset(220) - pullOffset(200);
    expect(first).toBeGreaterThan(8);
    expect(later).toBeLessThan(first);
  });

  it("never moves past the limit", () => {
    expect(pullOffset(5000)).toBeLessThan(PULL_LIMIT);
  });

  it("needs a real pull to reach the trigger line", () => {
    expect(pullOffset(60)).toBeLessThan(PULL_TRIGGER);
    expect(pullOffset(250)).toBeGreaterThanOrEqual(PULL_TRIGGER);
  });
});

describe("pullProgress", () => {
  it("goes from 0 to 1 at the trigger line and stays there", () => {
    expect(pullProgress(0)).toBe(0);
    expect(pullProgress(PULL_TRIGGER / 2)).toBeCloseTo(0.5);
    expect(pullProgress(PULL_TRIGGER * 1.5)).toBe(1);
  });
});

describe("releaseAction", () => {
  it("refreshes when let go past the line", () => {
    expect(releaseAction(PULL_TRIGGER)).toBe("refresh");
    expect(releaseAction(PULL_TRIGGER + 20)).toBe("refresh");
  });

  it("springs back after a shorter pull", () => {
    expect(releaseAction(PULL_TRIGGER - 1)).toBe("spring");
    expect(releaseAction(0)).toBe("spring");
  });
});

describe("newIds", () => {
  it("finds the items that arrived, in their new order", () => {
    expect(newIds(["b", "c"], ["a", "b", "c"])).toEqual(["a"]);
  });

  it("finds none when nothing changed", () => {
    expect(newIds(["a", "b"], ["a", "b"])).toEqual([]);
  });
});

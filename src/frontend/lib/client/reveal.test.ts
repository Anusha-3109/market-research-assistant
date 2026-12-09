import { describe, expect, it } from "vitest";
import { hasCrossed, nextReveal, NORMAL_LINE } from "./reveal";

describe("hasCrossed", () => {
  it("is false while the top is still below the trigger line", () => {
    expect(hasCrossed(900, 1000)).toBe(false);
    expect(hasCrossed(1000 * NORMAL_LINE, 1000)).toBe(false);
  });

  it("is true once the top rises past the line", () => {
    expect(hasCrossed(849, 1000)).toBe(true);
  });

  it("counts an element already above the view as crossed", () => {
    expect(hasCrossed(-2400, 1000)).toBe(true);
  });

  it("uses another line when given one", () => {
    expect(hasCrossed(600, 1000, 0.5)).toBe(false);
    expect(hasCrossed(400, 1000, 0.5)).toBe(true);
  });
});

describe("nextReveal", () => {
  it("shows a hidden element that has crossed", () => {
    expect(nextReveal(true, false, false)).toBe("show");
  });

  it("keeps a shown element when it plays once", () => {
    expect(nextReveal(false, true, false)).toBe("keep");
  });

  it("hides it again below the line when it plays every time", () => {
    expect(nextReveal(false, true, true)).toBe("hide");
  });

  it("leaves a hidden element below the line hidden", () => {
    expect(nextReveal(false, false, true)).toBe("keep");
    expect(nextReveal(true, true, true)).toBe("keep");
  });
});

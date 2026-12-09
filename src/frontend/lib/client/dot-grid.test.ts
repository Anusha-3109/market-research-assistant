import { describe, expect, it } from "vitest";
import { GLOW_RADIUS, glowAt, gridLine, gridSpacing, SPACING_DESKTOP, SPACING_PHONE } from "./dot-grid";

describe("gridSpacing", () => {
  it("spaces dots wider on a phone, so there are fewer", () => {
    expect(gridSpacing(390)).toBe(SPACING_PHONE);
    expect(gridSpacing(1280)).toBe(SPACING_DESKTOP);
    expect(SPACING_PHONE).toBeGreaterThan(SPACING_DESKTOP);
  });
});

describe("glowAt", () => {
  it("is full under the pointer and fades out softly", () => {
    expect(glowAt(0)).toBe(1);
    expect(glowAt(GLOW_RADIUS / 2)).toBeCloseTo(0.5);
    expect(glowAt(GLOW_RADIUS * 0.9)).toBeLessThan(0.1);
  });

  it("is off at and beyond the glow's edge", () => {
    expect(glowAt(GLOW_RADIUS)).toBe(0);
    expect(glowAt(GLOW_RADIUS + 40)).toBe(0);
  });
});

describe("gridLine", () => {
  it("spaces dots evenly and centres them in the view", () => {
    const xs = gridLine(100, 22);
    expect(xs).toHaveLength(5);
    expect(xs[1] - xs[0]).toBe(22);
    expect(xs[0]).toBeCloseTo(100 - xs[xs.length - 1]);
  });

  it("still gives one dot in a view smaller than the spacing", () => {
    expect(gridLine(10, 22)).toEqual([5]);
  });
});

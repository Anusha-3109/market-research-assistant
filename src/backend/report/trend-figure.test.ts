import { describe, expect, it } from "vitest";
import { checkedTrendFigure, percentInQuote, yearPoints } from "@/backend/report/trend-figure";

const quote = "The United States leads the market with a 22.3% share; North America grew 38,5 percent in 2025.";

describe("trend figures", () => {
  it("finds a percentage only when the quote writes it as one", () => {
    expect(percentInQuote(22.3, quote)).toBe(true);
    expect(percentInQuote(38.5, quote)).toBe(true); // "38,5 percent"
    expect(percentInQuote(2025, quote)).toBe(false); // a year, not a percentage
    expect(percentInQuote(22, quote)).toBe(false);
    expect(percentInQuote(12, "revenue of USD 12 billion")).toBe(false);
    expect(percentInQuote(12, "Marktanteil von 12 Prozent")).toBe(true);
  });

  it("keeps a figure whose percentage is in the quote, with a year only when the quote states it", () => {
    expect(checkedTrendFigure({ label: "  United States   share ", value: 22.3, year: 2026 }, quote)).toEqual({
      label: "United States share",
      value: 22.3,
      unit: "%",
      year: null,
    });
    expect(checkedTrendFigure({ label: "North America growth", value: 38.5, year: 2025 }, quote)).toMatchObject({ year: 2025 });
  });

  it("gives no figure when the number is not in the quote, out of range, unlabelled or missing", () => {
    expect(checkedTrendFigure({ label: "Europe share", value: 40, year: null }, quote)).toBeUndefined();
    expect(checkedTrendFigure({ label: "Growth", value: 150, year: null }, "grew 150% last year")).toBeUndefined();
    expect(checkedTrendFigure({ label: " ", value: 22.3, year: null }, quote)).toBeUndefined();
    expect(checkedTrendFigure({ label: "x".repeat(81), value: 22.3, year: null }, quote)).toBeUndefined();
    expect(checkedTrendFigure(null, quote)).toBeUndefined();
    expect(checkedTrendFigure(undefined, quote)).toBeUndefined();
  });

  it("keeps other years for a line only when each year and percentage are in the quote", () => {
    const rose = "Germany's share rose from 31% in 2023 to 36.5% in 2024 and 42.3% in 2025.";
    const figure = checkedTrendFigure(
      {
        label: "Germany share",
        value: 42.3,
        year: 2025,
        otherYears: [
          { year: 2023, value: 31 },
          { year: 2024, value: 36.5 },
          { year: 2022, value: 25 }, // neither in the quote
          { year: 2024, value: 30 }, // a second 2024
          { year: 2025, value: 42.3 }, // the figure's own year
        ],
      },
      rose,
    );
    expect(figure?.otherYears).toEqual([
      { year: 2023, value: 31 },
      { year: 2024, value: 36.5 },
    ]);
    expect(yearPoints(figure!, rose).map((p) => p.year)).toEqual([2023, 2024, 2025]);
  });

  it("draws no line without the figure's own year or another checked year", () => {
    const rose = "share rose from 31% in 2023 to 42.3% in 2025";
    // No year for the figure itself: the other years are not kept.
    expect(checkedTrendFigure({ label: "Share", value: 42.3, year: null, otherYears: [{ year: 2023, value: 31 }] }, rose)).not.toHaveProperty("otherYears");
    expect(checkedTrendFigure({ label: "Share", value: 42.3, year: 2025, otherYears: [] }, rose)).not.toHaveProperty("otherYears");
    expect(checkedTrendFigure({ label: "Share", value: 42.3, year: 2025, otherYears: null }, rose)).not.toHaveProperty("otherYears");
    // A saved point the quote does not state is dropped again when drawn.
    expect(yearPoints({ value: 42.3, year: 2025, otherYears: [{ year: 2021, value: 12 }] }, rose)).toEqual([]);
  });
});

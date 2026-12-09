import { describe, expect, it } from "vitest";
import { isDark, isTheme, THEME_KEY, THEME_SCRIPT } from "@/frontend/lib/theme";

describe("theme", () => {
  it("is dark for Dark, light for Light, whatever the device says", () => {
    expect(isDark("dark", false)).toBe(true);
    expect(isDark("light", true)).toBe(false);
  });

  it("follows the device for System, and when nothing is saved yet", () => {
    expect(isDark("system", true)).toBe(true);
    expect(isDark("system", false)).toBe(false);
    expect(isDark(null, true)).toBe(true);
    expect(isDark(null, false)).toBe(false);
  });

  it("accepts only the three choices from storage", () => {
    expect(isTheme("light")).toBe(true);
    expect(isTheme("system")).toBe(true);
    expect(isTheme("sepia")).toBe(false);
    expect(isTheme(null)).toBe(false);
  });

  it("applies the saved choice before the page paints, with the same rule", () => {
    expect(THEME_SCRIPT).toContain(JSON.stringify(THEME_KEY));
    // The script runs the same check in plain JavaScript: dark when saved "dark", or not "light" and the device is dark.
    const run = (saved: string | null, systemDark: boolean) => {
      const classes = new Set<string>();
      const fake = {
        localStorage: { getItem: () => saved },
        window: { matchMedia: () => ({ matches: systemDark, addEventListener: () => undefined }), addEventListener: () => undefined },
        document: { documentElement: { classList: { toggle: (c: string, on: boolean) => (on ? classes.add(c) : classes.delete(c)) } } },
      };
      new Function("localStorage", "window", "document", THEME_SCRIPT)(fake.localStorage, fake.window, fake.document);
      return classes.has("dark");
    };
    for (const saved of ["light", "dark", "system", null])
      for (const systemDark of [true, false]) expect(run(saved, systemDark)).toBe(isDark(saved as never, systemDark));
  });
});

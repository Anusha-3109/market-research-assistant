/**
 * Light or dark: Sunrise in light, Sand in dark (globals.css). The choice is kept
 * on the device (localStorage); "system" follows the device's own setting.
 */
export const THEMES = ["light", "dark", "system"] as const;
export type Theme = (typeof THEMES)[number];

export const THEME_KEY = "markavi-theme";

export function isTheme(value: unknown): value is Theme {
  return typeof value === "string" && (THEMES as readonly string[]).includes(value);
}

/** True when the page should be dark: the choice, or the device's setting for "system" and for no choice yet. */
export function isDark(theme: Theme | null, systemDark: boolean): boolean {
  return theme === "dark" || ((theme === "system" || theme === null) && systemDark);
}

/**
 * Runs in the page's head before it paints, so it never flashes the wrong theme.
 * Kept small and self-contained (it cannot import): the same rule as isDark.
 */
export const THEME_SCRIPT = `try{var k=${JSON.stringify(THEME_KEY)},m=window.matchMedia('(prefers-color-scheme: dark)'),s=function(){var t=localStorage.getItem(k);document.documentElement.classList.toggle('dark',t==='dark'||(t!=='light'&&m.matches))};s();m.addEventListener('change',s);window.addEventListener('storage',function(e){if(e.key===k)s()})}catch(e){}`;

/** The saved choice; "system" when none is saved or storage cannot be read. */
export function readTheme(): Theme {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    return isTheme(saved) ? saved : "system";
  } catch {
    return "system";
  }
}

/** Saves the choice on this device and applies it at once. */
export function applyTheme(theme: Theme): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Private mode: the choice holds for this page only.
  }
  const systemDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  document.documentElement.classList.toggle("dark", isDark(theme, systemDark));
  window.dispatchEvent(new Event(THEME_EVENT));
}

/** Sent on this page when the choice changes (other tabs get the storage event). */
export const THEME_EVENT = "markavi-theme";

/** Calls `onChange` when the choice changes here or in another tab; returns the way to stop. */
export function subscribeTheme(onChange: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === THEME_KEY) onChange();
  };
  window.addEventListener(THEME_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(THEME_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

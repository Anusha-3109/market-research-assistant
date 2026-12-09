// The rules of pull to refresh, pure so they can be tested without a
// browser; pull-to-refresh.tsx moves the list with them.

/** Settings from the demo: Pull distance Medium, Resistance Medium, Refresh time Medium. */
export const PULL_TRIGGER = 70; // px the list must move before letting go refreshes
export const PULL_LIMIT = 130; // px the list can never move past, however far the finger goes
export const RESISTANCE = 1; // how the pull hardens: a drag of about 150px reaches the line
export const PULL_HOLD = 52; // px the list stays down while new items load
export const MIN_REFRESH_MS = 800; // the spinner turns at least this long, so a quick load still reads as a refresh

/**
 * How far the list moves for a finger drag of `drag` px: almost one to one at
 * first, then harder and harder, never past PULL_LIMIT.
 */
export function pullOffset(drag: number): number {
  if (drag <= 0) return 0;
  return PULL_LIMIT * (1 - 1 / ((drag * RESISTANCE) / PULL_LIMIT + 1));
}

/** How far toward the trigger line the list is, 0 to 1: the spinner fades in and turns with it. */
export function pullProgress(offset: number): number {
  return Math.max(0, Math.min(1, offset / PULL_TRIGGER));
}

/** Letting go past the line refreshes; a shorter pull springs back. */
export function releaseAction(offset: number): "refresh" | "spring" {
  return offset >= PULL_TRIGGER ? "refresh" : "spring";
}

/** The IDs that are new after a refresh, so they can be marked on arrival. */
export function newIds(before: readonly string[], after: readonly string[]): string[] {
  const seen = new Set(before);
  return after.filter((id) => !seen.has(id));
}

// When an element revealed on scroll should show. Pure, so it can be tested
// without a browser; scroll-reveal.tsx feeds it the observer's numbers.

/** Trigger line "Normal": 15% up from the bottom of the view. */
export const NORMAL_LINE = 0.85;

/**
 * True when the element's top has risen past the trigger line. An element
 * already above the view (top below zero) counts as crossed too, so a fast
 * scroll that jumps over it never leaves it hidden.
 */
export function hasCrossed(top: number, viewHeight: number, line = NORMAL_LINE): boolean {
  return top < viewHeight * line;
}

/**
 * What to do with an element after the observer reports it:
 * "show" once it has crossed; "hide" again only when it plays every time
 * and has gone back below the line; otherwise leave it as it is.
 */
export function nextReveal(
  crossed: boolean,
  shown: boolean,
  everyTime: boolean,
): "show" | "hide" | "keep" {
  if (crossed && !shown) return "show";
  if (!crossed && shown && everyTime) return "hide";
  return "keep";
}

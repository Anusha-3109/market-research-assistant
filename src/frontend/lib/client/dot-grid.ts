// The rules of the dot grid background, pure so they can be tested without a
// canvas; dot-grid-background.tsx draws with them.

export const SPACING_DESKTOP = 22; // px between dots
export const SPACING_PHONE = 28; // fewer dots on a phone
export const PHONE_WIDTH = 640;
export const GLOW_RADIUS = 130; // px around the pointer where dots light up

/** Coral: Markavi's accent on Blush, a lighter coral on Dusk. */
export const CORAL_LIGHT = "216, 90, 48";
export const CORAL_DARK = "240, 153, 123";

export function gridSpacing(viewWidth: number): number {
  return viewWidth < PHONE_WIDTH ? SPACING_PHONE : SPACING_DESKTOP;
}

/** How much a dot lights up, 1 under the pointer to 0 at the glow's edge, with a soft falloff. */
export function glowAt(distance: number, radius = GLOW_RADIUS): number {
  if (distance >= radius) return 0;
  const t = 1 - distance / radius;
  return t * t * (3 - 2 * t); // smoothstep
}

/** The dot positions along one axis: evenly spaced, centred in the view. */
export function gridLine(size: number, spacing: number): number[] {
  const count = Math.floor(size / spacing) + 1;
  const offset = (size - (count - 1) * spacing) / 2;
  return Array.from({ length: count }, (_, i) => offset + i * spacing);
}

/**
 * The Ask button's picture: a robot reading a report through a magnifier, in a
 * cream circle with a coral ring. Drawn in code so it stays sharp at any size;
 * the colours are fixed, so it looks the same in the light and dark themes.
 */
export function AskRobotIcon({ size = 56, animated = false }: { size?: number; animated?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
      className={animated ? "robot-float" : undefined}
    >
      <circle cx="32" cy="32" r="29" fill="#FFF5DE" stroke="#F0997B" strokeWidth="3" />
      <line x1="32" y1="14" x2="32" y2="19" stroke="#1F3550" strokeWidth="2" />
      <circle cx="32" cy="12.5" r="2.4" fill="#E2553A" />
      <rect x="16.5" y="25" width="4" height="9" rx="1.5" fill="#E07A5F" />
      <rect x="43.5" y="25" width="4" height="9" rx="1.5" fill="#E07A5F" />
      <rect x="20" y="19" width="24" height="21" rx="5" fill="#1F3550" />
      <rect x="24" y="24" width="5" height="4" rx="1.5" fill="#7FD3F7" className={animated ? "robot-blink" : undefined} />
      <rect x="35" y="24" width="5" height="4" rx="1.5" fill="#7FD3F7" className={animated ? "robot-blink" : undefined} />
      <rect x="24" y="34" width="2" height="3" fill="#7FD3F7" />
      <rect x="27" y="32" width="2" height="5" fill="#F2C94C" />
      <rect x="30" y="33" width="2" height="4" fill="#7FD3F7" />
      <rect x="25" y="41" width="14" height="3" rx="1.5" fill="#1F3550" />
      <circle cx="40" cy="36" r="6" fill="#FFF5DE" fillOpacity="0.55" stroke="#F2A93B" strokeWidth="2.5" />
      <line x1="44.5" y1="40.5" x2="49" y2="45" stroke="#E8833A" strokeWidth="3.2" strokeLinecap="round" />
    </svg>
  );
}

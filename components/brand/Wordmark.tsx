// The Relok wordmark, drawn as SVG so it stays sharp at every size and loads with the page.
// R and k in navy, e in teal, l in orange, and the "o" is a map pin with a heart: a place you'll love.

export const BRAND = {
  navy: '#0B1F44',
  teal: '#06A7B5',
  orange: '#F9A12E',
  coral: '#FF5A5F',
  cream: '#FFF7F2',
} as const;

/** Paths for the pin-with-heart mark, in a 48×56 box. Shared by the wordmark, the icon and the auth pages. */
export const PIN_PATH = 'M24 54C17 46 2 35 2 22a22 22 0 0 1 44 0c0 13-15 24-22 32Z';
export const HEART_PATH =
  'M24 32.5c-1-.9-9-7.1-9-12a5 5 0 0 1 9-3 5 5 0 0 1 9 3c0 4.9-8 11.1-9 12Z';

/** The full "Relok" wordmark. Height is set by the className (e.g. `h-7`); width follows. */
export function Wordmark({ className = 'h-7', title = 'Relok' }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 262 106" className={`w-auto ${className}`} role="img" aria-label={title}>
      <g fill="none" strokeWidth="16" strokeLinecap="round" strokeLinejoin="round">
        {/* R */}
        <path d="M12 88V12h18a20 20 0 0 1 0 40H12M33 52l21 36" stroke={BRAND.navy} />
        {/* e */}
        <path d="M74 66l41-12A21.5 21.5 0 1 0 108 80" stroke={BRAND.teal} />
        {/* l */}
        <path d="M138 12v76" stroke={BRAND.orange} />
        {/* k */}
        <path d="M222 12v76M250 40l-26 26M234 58l18 30" stroke={BRAND.navy} />
      </g>
      {/* o: a map pin with a heart */}
      <g transform="translate(149 36) scale(1.22)">
        <path d={PIN_PATH} fill={BRAND.coral} />
        <path d={HEART_PATH} fill="#fff" />
      </g>
    </svg>
  );
}

/** Just the pin-with-heart, for tight spaces and app icons. */
export function BrandMark({ className = 'size-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 56" className={className} aria-hidden>
      <path d={PIN_PATH} fill={BRAND.coral} />
      <path d={HEART_PATH} fill="#fff" />
    </svg>
  );
}

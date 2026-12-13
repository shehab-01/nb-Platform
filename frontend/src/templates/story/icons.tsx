/*
 * The design wrote its asterisk and arrow as text (✳ ↗). iPhones and some
 * Android phones draw both as coloured emoji whatever the font or a text
 * variation selector says, so they are drawn here instead: thin strokes in
 * currentColor, sized to the surrounding text (1em).
 */

/** The eight-spoke asterisk of the highlights strip and the first card. */
export function Asterisk({ className = "" }: { className?: string }) {
  return (
    <svg className={`ico ${className}`} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2v20M2 12h20M4.93 4.93l14.14 14.14M19.07 4.93 4.93 19.07" />
    </svg>
  );
}

/** The up-right arrow of the order buttons and the last card. */
export function Arrow({ className = "" }: { className?: string }) {
  return (
    <svg className={`ico arrow ${className}`} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 18 18 6M8 6h10v10" />
    </svg>
  );
}

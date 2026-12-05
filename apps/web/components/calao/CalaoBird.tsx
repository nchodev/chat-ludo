/**
 * The hornbill of Calao, facing right, drawn in a 64×44 box: black body and long tail with white
 * tips, white wing band, and the big curved yellow beak topped by its orange casque.
 */
export function CalaoBirdShape() {
  return (
    <g>
      {/* Tail */}
      <path d="M14 25 L1 29.5 L2.5 34.5 L16 29.5 Z" fill="#14110f" />
      <path d="M1 29.5 L2.5 34.5 L5.5 33.4 L4.2 28.4 Z" fill="#f4efe6" />
      {/* Body and belly */}
      <path d="M12 26 C13 17 24 14 33 16 C40 18 42 25 39 30 C35 36 21 37 14 32 Z" fill="#1b1714" />
      <path d="M20 32.5 C26 35 33 34 37 30.5 C33 31 26 31.5 20 32.5 Z" fill="#f4efe6" />
      {/* Legs, tucked */}
      <path d="M24 34 l-2 4 M29 34 l-1 4" stroke="#4b3f35" strokeWidth="1.6" strokeLinecap="round" />
      {/* Head */}
      <circle cx="40.5" cy="17.5" r="7" fill="#1b1714" />
      <circle cx="42.6" cy="15.8" r="2.4" fill="#7dd3fc" />
      <circle cx="42.9" cy="15.7" r="1.15" fill="#0b0a09" />
      {/* Casque and beak */}
      <path d="M42.5 12 C46 6.5 55 6.5 59.5 13.5 C54.5 11.6 49 11.8 45.2 14.2 Z" fill="#f08a24" />
      <path d="M45 13.6 C52 12.4 59.5 16 63.5 25.5 C57.5 21.6 51.5 20.6 45.2 21.2 Z" fill="#f7b801" />
      <path d="M45.2 21.2 C51.5 20.6 57.5 21.6 63.5 25.5 C57 24.4 51 24 45.6 23.4 Z" fill="#d9480f" />
      <path d="M47 17.4 C52 16.8 57 18.6 60.5 21.8" stroke="#a16207" strokeOpacity=".45" strokeWidth=".8" fill="none" />
      {/* Wing: beats in flight (see .calao-wing) */}
      <g className="calao-wing">
        <path d="M17 24 C20 12 30 7.5 37 14 C35 19 30 22.5 17 24 Z" fill="#26201b" />
        <path d="M19 21.5 C23 15.5 28 12.5 33.5 12.8 C30 15.5 25.5 19 19 21.5 Z" fill="#f4efe6" />
      </g>
    </g>
  );
}

/** Calao's logo: the hornbill against a setting sun. */
export function CalaoLogo({ size = 64 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden className="calao-perched">
      <defs>
        <linearGradient id="calao-logo-sun" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffd166" />
          <stop offset="1" stopColor="#ef476f" />
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="30" fill="url(#calao-logo-sun)" />
      <path d="M2 44 C14 40 22 46 32 43 C44 39 52 44 62 41 L62 46 A30 30 0 0 1 2 46 Z" fill="#3b1d2e" opacity=".85" />
      <g transform="translate(2 11) scale(0.94)">
        <CalaoBirdShape />
      </g>
    </svg>
  );
}

/** The game's name, in the warm colours of its sky. */
export function CalaoWordmark({ className = '' }: { className?: string }) {
  return (
    <span className={`bg-gradient-to-b from-amber-200 via-orange-400 to-rose-500 bg-clip-text font-bold tracking-tight text-transparent ${className}`}>
      Calao
    </span>
  );
}

// Icone "Arcana" delle schede di Gioca (Tavolo, Automatico, Segnapunti,
// Limited, Impara): tratto come le icone della barra in basso, disegni
// originali senza simboli Wizards. Le carte davanti nel ventaglio usano
// .pm-cover, che prende il colore di fondo del pulsante (vedi styles.css).

import type { ReactNode } from "react";

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="pm-icon"
    >
      {children}
    </svg>
  );
}

/** Tavolo: ventaglio di tre carte. */
export function IconTable() {
  return (
    <Svg>
      <rect x="3.2" y="6" width="8" height="12" rx="1.4" transform="rotate(-18 7.2 12)" />
      <rect className="pm-cover" x="8" y="4.5" width="8" height="12" rx="1.4" />
      <rect className="pm-cover" x="12.8" y="6" width="8" height="12" rx="1.4" transform="rotate(18 16.8 12)" />
      <path d="M9 20.5h6" />
    </Svg>
  );
}

/** Automatico: sfera di cristallo. */
export function IconAuto() {
  return (
    <Svg>
      <circle cx="12" cy="10" r="7" />
      <path d="M7 21h10l-1.6-3.3H8.6z" />
      <path d="M9 7.3a3.6 3.6 0 0 1 2.6-1.6" />
      <path d="M14.6 10.6l.5 1 1 .5-1 .5-.5 1-.5-1-1-.5 1-.5z" fill="currentColor" />
    </Svg>
  );
}

/** Segnapunti: dado a 20 facce. */
export function IconLife() {
  return (
    <Svg>
      <path d="M12 2.5l8.3 4.8v9.4L12 21.5l-8.3-4.8V7.3z" />
      <path d="M12 7.2l4.3 7.4H7.7z" />
      <path d="M12 2.5v4.7M20.3 16.7l-4-2.1M3.7 16.7l4-2.1M3.7 7.3l4 7.3M20.3 7.3l-4 7.3M12 21.5v-6.9" />
    </Svg>
  );
}

/** Limited: busta con sigillo. */
export function IconLimited() {
  return (
    <Svg>
      <path d="M5.5 4.5l1.6-1.5 1.6 1.5 1.6-1.5 1.6 1.5 1.6-1.5 1.6 1.5 1.6-1.5 1.6 1.5v15l-1.6 1.5-1.6-1.5-1.6 1.5-1.6-1.5-1.6 1.5-1.6-1.5-1.6 1.5-1.6-1.5z" />
      <circle cx="12" cy="12" r="3.4" />
      <path d="M10.6 14.8l-1 3.2 2.4-1.2 2.4 1.2-1-3.2" />
    </Svg>
  );
}

/** Impara: grimorio con stella. */
export function IconLearn() {
  return (
    <Svg>
      <path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H18v15H6.5A1.5 1.5 0 0 0 5 19.5z" />
      <path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H18v-3" />
      <path d="M11.5 6.5l.9 1.9 2.1.3-1.5 1.5.4 2.1-1.9-1-1.9 1 .4-2.1-1.5-1.5 2.1-.3z" />
    </Svg>
  );
}

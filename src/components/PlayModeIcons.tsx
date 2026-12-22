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
      <rect
        x="3.2"
        y="6"
        width="8"
        height="12"
        rx="1.4"
        transform="rotate(-18 7.2 12)"
      />
      <rect className="pm-cover" x="8" y="4.5" width="8" height="12" rx="1.4" />
      <rect
        className="pm-cover"
        x="12.8"
        y="6"
        width="8"
        height="12"
        rx="1.4"
        transform="rotate(18 16.8 12)"
      />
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
      <path
        d="M14.6 10.6l.5 1 1 .5-1 .5-.5 1-.5-1-1-.5 1-.5z"
        fill="currentColor"
      />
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

// Icone delle modalità di Limited (bianche sulle tessere colorate).
function LimSvg({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="30"
      height="30"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="lim-svg"
    >
      {children}
    </svg>
  );
}

/** Sealed: busta aperta con due carte. */
export function IconSealed() {
  return (
    <LimSvg>
      <path d="M6.8 10.5 5.4 4.6a1 1 0 0 1 .7-1.2l4.5-1.1a1 1 0 0 1 1.2.7L13 7.5" />
      <path d="M12.4 10.5l1.2-7.2a1 1 0 0 1 1.1-.8l4.7.8a1 1 0 0 1 .8 1.1l-1.4 6.1" />
      <path
        className="cv"
        d="M4.5 10.5l2-1.2 2 1.2 2-1.2 2 1.2 2-1.2 2 1.2 2-1.2 1 .7v9.2l-1.2 1-1.3-1-1.3 1-1.3-1-1.3 1-1.3-1-1.3 1-1.3-1-1.3 1-1.3-1-1.3 1-1-1z"
      />
      <circle cx="12" cy="15.4" r="2.1" />
    </LimSvg>
  );
}

/** Draft contro bot: automa. */
export function IconDraftBot() {
  return (
    <LimSvg>
      <path d="M12 2.5v2.6" />
      <path d="M12 1.6l1 1-1 1-1-1z" fill="currentColor" />
      <rect className="cv" x="4.5" y="5.5" width="15" height="12" rx="3.2" />
      <circle cx="9.3" cy="10.6" r="1.3" fill="currentColor" />
      <circle cx="14.7" cy="10.6" r="1.3" fill="currentColor" />
      <path d="M8.5 14.3h7M10.5 14.3v1.4M13.5 14.3v1.4" />
      <path d="M4.5 10H2.6v3.5h1.9M19.5 10h1.9v3.5h-1.9" />
      <path d="M8 17.5v3h8v-3" />
    </LimSvg>
  );
}

/** Eventi: segnaposto sulla mappa con una stella. */
export function IconEvents() {
  return (
    <Svg>
      <path d="M12 21.5s-6.5-6.1-6.5-11.2a6.5 6.5 0 0 1 13 0c0 5.1-6.5 11.2-6.5 11.2z" />
      <path
        d="M12 6.6l1.1 2.2 2.4.3-1.75 1.7.42 2.4L12 12.1l-2.17 1.1.42-2.4L8.5 9.1l2.4-.3z"
        fill="currentColor"
        strokeWidth="1"
      />
    </Svg>
  );
}

/** Draft con amici: due amici con una carta. */
export function IconDraftFriends() {
  return (
    <LimSvg>
      <circle cx="5.5" cy="10" r="2.5" />
      <circle cx="18.5" cy="10" r="2.5" />
      <path d="M1.6 20.5c0-3.2 1.7-5.2 3.9-5.2s3.9 2 3.9 5.2M14.6 20.5c0-3.2 1.7-5.2 3.9-5.2s3.9 2 3.9 5.2" />
      <rect className="cv" x="9.6" y="3" width="4.8" height="7" rx=".9" />
      <path
        d="M12 5.1l.5 1 1.1.2-.8.8.2 1.1-1-.5-1 .5.2-1.1-.8-.8 1.1-.2z"
        fill="currentColor"
        strokeWidth=".8"
      />
    </LimSvg>
  );
}

/** Cerca › Carte: carta con lente (icone "Simbolo d'espansione"). */
export function IconSearchCards() {
  return (
    <Svg>
      <rect className="st-cover" x="2.6" y="6.4" width="8.2" height="12" rx="1.4" transform="rotate(-16 6.7 12.4)" />
      <rect className="st-cover" x="7.9" y="5" width="8.2" height="12" rx="1.4" transform="rotate(-4 12 11)" />
      <rect className="st-cover" x="13" y="5.6" width="8.2" height="12" rx="1.4" transform="rotate(10 17.1 11.6)" />
    </Svg>
  );
}

/** Cerca › Set: libro aperto con il segnalibro. */
export function IconSearchSets() {
  return (
    <Svg>
      <path className="st-fill" d="M12 6.6C9.8 5.2 6.6 4.8 3 5.4v12.4c3.6-.6 6.8-.2 9 1.2" />
      <path className="st-fill" d="M12 6.6c2.2-1.4 5.4-1.8 9-1.2v12.4c-3.6-.6-6.8-.2-9 1.2z" />
      <path d="M2 19.2c3.8-.6 7.4-.1 10 1.3 2.6-1.4 6.2-1.9 10-1.3" />
      <path d="M15.2 5.4v5.4l1.4-1.1 1.4 1.1V5" />
    </Svg>
  );
}

/** Copertina del mazzo: stendardo con la gemma, pieno quando la carta è la copertina. */
export function IconCover({ on = false }: { on?: boolean }) {
  return (
    <Svg>
      <path d="M6 2.8v18.4" />
      <path d="M6 3.5h12v12.2l-6-3-6 3" fill={on ? "currentColor" : "none"} fillOpacity={on ? 0.25 : undefined} />
      <path d="M12 6.2l1.8 2.4-1.8 2.4-1.8-2.4z" fill={on ? "currentColor" : "none"} />
    </Svg>
  );
}

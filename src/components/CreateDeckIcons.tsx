// Icone "tessere colorate" dei pulsanti di Mazzi > Crea: disegno bianco a
// linea su un quadrato arrotondato con sfumatura (colori in styles.css,
// classi .cd-tile--empty/paste/con/cmd). Disegni originali, niente simboli Wizards.

import type { ReactNode } from "react";

export type CreateIconKind = "empty" | "paste" | "con" | "cmd";

const GLYPH: Record<CreateIconKind, ReactNode> = {
  // Carta vuota con il più
  empty: (
    <>
      <rect x="5.5" y="3" width="13" height="18" rx="2" />
      <path d="M12 8.5v7M8.5 12h7" />
    </>
  ),
  // Pergamena con le righe della lista
  paste: (
    <>
      <path d="M7 3.5h11.5a2 2 0 0 1 0 4H17" />
      <path d="M7 3.5a2 2 0 0 0-2 2V19a1.5 1.5 0 0 0 1.5 1.5H15a2 2 0 0 0 2-2V5.5" />
      <path d="M8.5 9.5h5M8.5 12.5h5M8.5 15.5h3.5" />
    </>
  ),
  // Due carte con le scintille
  con: (
    <>
      <rect x="3.5" y="7" width="9" height="13" rx="1.5" transform="rotate(-12 8 13.5)" />
      <rect x="9.5" y="6.5" width="9" height="13" rx="1.5" className="cd-cover" />
      <path d="M19.5 1.8l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" />
      <path d="M14 11l.6 1.5 1.5.6-1.5.6-.6 1.5-.6-1.5-1.5-.6 1.5-.6z" />
    </>
  ),
  // Corona sopra la carta del comandante
  cmd: (
    <>
      <path d="M5 8.5 6.5 3.5l3 3L12 2.5l2.5 4 3-3L19 8.5z" />
      <rect x="5.5" y="11" width="13" height="10" rx="1.8" />
      <path d="M9 16h6" />
    </>
  ),
};

export function CreateDeckIcon({ kind }: { kind: CreateIconKind }) {
  return (
    <span className={`cd-tile cd-tile--${kind}`} aria-hidden="true">
      <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        {GLYPH[kind]}
      </svg>
    </span>
  );
}

// Anello con la percentuale di A (colore accento) contro B (accento 2),
// con legenda a fianco. Usato in Simula da Partite reali e Stima veloce.

import { ReactNode } from "react";

interface Props {
  /** Percentuale di A, 0-100. */
  pctA: number;
  nameA: string;
  nameB: string;
  /** Valori accanto ai nomi in legenda (es. vittorie o %). */
  valueA: ReactNode;
  valueB: ReactNode;
  /** Riga piccola sotto la legenda. */
  note?: ReactNode;
}

export function WinRing({ pctA, nameA, nameB, valueA, valueB, note }: Props) {
  const deg = Math.max(0, Math.min(100, pctA)) * 3.6;
  return (
    <div className="win-ring-box">
      <div
        className="win-ring"
        style={{
          background: `conic-gradient(var(--accent) 0 ${deg}deg, var(--accent-2) ${deg}deg 360deg)`,
        }}
        role="img"
        aria-label={`${nameA} ${pctA}%, ${nameB} ${100 - pctA}%`}
      >
        <div className="win-ring-in">
          <div className="win-ring-pct">{pctA}%</div>
          <div className="win-ring-name">{nameA}</div>
        </div>
      </div>
      <div className="win-ring-legend">
        <div>
          <i style={{ background: "var(--accent)" }} />
          <span className="wr-name">{nameA}</span> <b>{valueA}</b>
        </div>
        <div>
          <i style={{ background: "var(--accent-2)" }} />
          <span className="wr-name">{nameB}</span> <b>{valueB}</b>
        </div>
        {note && <div className="muted small">{note}</div>}
      </div>
    </div>
  );
}

// Confronto tra due mazzi: percentuale stimata + spiegazione dei fattori.

import { Comparison } from "../compare";
import { WinRing } from "./WinRing";

interface ComparisonViewProps {
  comparison: Comparison;
  nameA: string;
  nameB: string;
  title: string;
  /** probabilità A del confronto precedente, per mostrare il delta (post-side). */
  prevProbA?: number;
  /** Mostra l'avviso "non è una win-rate reale" (una volta sola nella pagina). */
  showNote?: boolean;
}

export function ComparisonView({
  comparison,
  nameA,
  nameB,
  title,
  prevProbA,
  showNote,
}: ComparisonViewProps) {
  const a = Math.round(comparison.probAFavored * 100);
  const b = 100 - a;
  const delta =
    prevProbA !== undefined
      ? Math.round((comparison.probAFavored - prevProbA) * 100)
      : undefined;

  return (
    <div className="comparison">
      <h2 className="sim-h">{title}</h2>
      <WinRing
        pctA={a}
        nameA={nameA}
        nameB={nameB}
        valueA={`${a}%`}
        valueB={`${b}%`}
        note={
          delta !== undefined && delta !== 0 ? (
            <span className={delta > 0 ? "delta-up" : "delta-down"}>
              {`${delta > 0 ? "▲" : "▼"} ${Math.abs(delta)}% per ${nameA} dopo il side`}
            </span>
          ) : undefined
        }
      />

      <details className="explain">
        <summary>Perché questi numeri? (fattori del confronto)</summary>
        <div className="factors-legend">
          <span className="fav-a">A</span> = {nameA} ·{" "}
          <span className="fav-b">B</span> = {nameB}
        </div>
        <div className="factors-wrap">
          <table className="factors">
            <thead>
              <tr>
                <th>Fattore</th>
                <th className="num fav-a">A</th>
                <th className="num fav-b">B</th>
                <th className="num">Peso</th>
                <th>Favorisce</th>
              </tr>
            </thead>
            <tbody>
              {comparison.factors.map((f) => {
                const favA = f.contribA > f.contribB + 0.05;
                const favB = f.contribB > f.contribA + 0.05;
                return (
                  <tr key={f.key}>
                    <td>{f.label}</td>
                    <td className="num">{f.a.toFixed(1)}</td>
                    <td className="num">{f.b.toFixed(1)}</td>
                    <td className="num">×{f.weight}</td>
                    <td className={favA ? "fav-a" : favB ? "fav-b" : ""}>
                      {favA ? "A" : favB ? "B" : "pari"}
                    </td>
                  </tr>
                );
              })}
              <tr>
                <td>
                  <strong>Punteggio totale</strong>
                </td>
                <td className="num">
                  <strong>{comparison.scoreA.toFixed(1)}</strong>
                </td>
                <td className="num">
                  <strong>{comparison.scoreB.toFixed(1)}</strong>
                </td>
                <td className="num" />
                <td />
              </tr>
            </tbody>
          </table>
        </div>
        <div className="explain-text" style={{ marginTop: 8 }}>
          La percentuale nasce dalla differenza dei punteggi totali passata in
          una curva logistica (differenze piccole → vicino a 50/50, differenze
          grandi → si allontanano). I punteggi sommano quattro fattori, ciascuno
          moltiplicato per il suo peso.
        </div>
      </details>

      {showNote && (
      <div className="disclaimer">
        <strong>⚠️ È una stima, non una win-rate reale.</strong> Confronta
        velocità e consistenza dei mazzi giocati da soli con le risposte che
        hanno sulla carta. Per le vittorie partita per partita usa Partite
        reali.
      </div>
      )}
    </div>
  );
}

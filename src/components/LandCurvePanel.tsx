// Riquadro "Terre e curva di mana": il numero di terre è adeguato alla curva?
// Usato nella scheda Statistiche del mazzo e nell'anteprima di Genera mazzo.

import { useMemo } from "react";
import type { SavedDeck } from "../decks";
import { landCurve } from "../deckStats";
import { tr } from "../i18n";

const pct = (x: number) => `${Math.round(x * 100)}%`;

export function LandCurvePanel({ deck, compact = false }: { deck: SavedDeck; compact?: boolean }) {
  const lc = useMemo(() => landCurve(deck), [deck]);
  if (lc.empty) return null;

  // Barra: da 0,6× a 1,3× delle terre consigliate, con la fascia giusta in verde.
  const lo = Math.floor(lc.target * 0.6);
  const hi = Math.ceil(lc.target * 1.3);
  const pos = (n: number) => `${Math.max(0, Math.min(100, ((n - lo) / (hi - lo)) * 100))}%`;
  const maxB = Math.max(1, ...lc.buckets.map((b) => b.count));
  const showTarget = lc.lands !== lc.target;

  return (
    <div className={`panel stat-panel lcp${compact ? " lcp--compact" : ""}`}>
      <h3 className="stat-title">{tr("Terre e curva di mana", "Lands and mana curve")}</h3>
      <div className={`lcp-head ${lc.verdict}`}>
        <div className="lcp-big">
          <b>{lc.lands}</b>
          <span>{tr("terre", "lands")}</span>
        </div>
        <div className="lcp-head-main">
          <div className="lcp-sum">{lc.summary}</div>
          <div className="lcp-gauge" aria-hidden="true">
            <span className="lcp-ok" style={{ left: pos(lc.min - 0.5), width: `calc(${pos(lc.max + 0.5)} - ${pos(lc.min - 0.5)})` }} />
            <span className="lcp-mark" style={{ left: pos(lc.lands) }} />
          </div>
          <div className="lcp-gauge-l">
            <span>{tr("poche", "too few")}</span>
            <span>~{lc.target} {tr("consigliate", "suggested")}</span>
            <span>{tr("troppe", "too many")}</span>
          </div>
        </div>
      </div>

      <div className="lcp-curve" aria-label={tr("Magie per costo", "Spells by cost")}>
        {lc.buckets.map((b) => (
          <div key={b.label} className={`lcp-col${(b.label === "6+" ? lc.top >= 6 : b.label === "0-1" ? lc.top <= 1 : Number(b.label) === lc.top) ? " top" : ""}`}>
            <span className="lcp-n">{b.count || ""}</span>
            <span className="lcp-bar" style={{ height: `${(b.count / maxB) * 100}%` }} />
            <span className="lcp-l">{b.label}</span>
          </div>
        ))}
      </div>
      <div className="lcp-curve-info">
          <span>
            {tr("Costo medio", "Average cost")} <b>{tr(lc.avgCmc.toFixed(2).replace(".", ","), lc.avgCmc.toFixed(2))}</b>
          </span>
          <span>
            {tr("Il 90% delle magie costa", "90% of spells cost")} <b>{lc.top}</b> {tr("o meno", "or less")}
          </span>
          <span>
            {tr("Magie da 5+", "Spells at 5+")} <b>{lc.heavy}</b>
          </span>
          <span>
            {tr("Pesca/mana economiche", "Cheap draw/mana")} <b>{lc.cheap}</b>
          </span>
      </div>

      <h4 className="lcp-h">{tr("Terre in tempo per lanciare le magie", "Lands in time to cast your spells")}</h4>
      <div className="lcp-drops">
        {lc.drops.map((d) => (
          <div key={`${d.turn}-${d.commander ?? ""}`} className={`lcp-drop ${d.verdict}`}>
            <span className="an-dot" />
            <div className="lcp-drop-main">
              <div className="lcp-drop-t">
                {d.commander ? `👑 ${d.commander}: ` : ""}
                {tr(`${d.turn} terre al turno ${d.turn}`, `${d.turn} lands by turn ${d.turn}`)}
                {!d.commander && (
                  <small className="muted">
                    {" "}
                    · {d.spells} {d.spells === 1 ? tr("magia", "spell") : tr("magie", "spells")} {tr("da", "at")} {d.turn}
                    {d === lc.drops.filter((x) => !x.commander).slice(-1)[0] && d.turn > 2 ? tr(" o più", "+") : ""}
                  </small>
                )}
              </div>
              {showTarget && (
                <small className="muted">
                  {tr(`con ${lc.target} terre: ${pct(d.playTarget)} se inizi`, `with ${lc.target} lands: ${pct(d.playTarget)} on the play`)}
                </small>
              )}
            </div>
            <div className="lcp-pp">
              <span>
                <b>{pct(d.play)}</b>
                <small>{tr("inizi", "play")}</small>
              </span>
              <span>
                <b>{pct(d.draw)}</b>
                <small>{tr("peschi", "draw")}</small>
              </span>
            </div>
          </div>
        ))}
      </div>
      {lc.tips.length > 0 && (
        <ul className="lcp-tips">
          {lc.tips.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      )}
      {!compact && (
        <p className="muted small lcp-foot">
          {tr(
            `Probabilità di avere almeno quelle terre entro quel turno, contando solo le terre (${lc.library} carte nel grimorio). Terre consigliate: formula di Frank Karsten su costo medio e magie economiche.`,
            `Chance of having at least that many lands by that turn, counting lands only (${lc.library} cards in the library). Suggested lands: Frank Karsten's formula on average cost and cheap spells.`,
          )}
        </p>
      )}
    </div>
  );
}

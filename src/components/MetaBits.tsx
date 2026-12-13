// Pezzi grafici comuni del meta: tier, colori, andamento della quota e barra
// delle vittorie con il suo intervallo di confidenza.

import { CONSTRUCTED_FORMATS, Format } from "../decks";
import { FEW_GAMES, Tier, winInterval } from "../metagame";
import { ManaSymbol } from "./ManaSymbol";

export const META_FORMAT_LABEL: Record<Format, string> = {
  standard: "Standard",
  pioneer: "Pioneer",
  modern: "Modern",
  pauper: "Pauper",
  legacy: "Legacy",
  vintage: "Vintage",
  commander: "Commander",
  limited: "Limited",
};

export const pctLabel = (x: number, digits = 1) =>
  (x * 100).toFixed(digits).replace(".", ",") + "%";

export function TierBadge({ tier }: { tier: Tier }) {
  return (
    <span className={`meta-tier meta-tier--${tier}`} title={`Tier ${tier}`}>
      {tier}
    </span>
  );
}

export function ColorPips({ colors, size = 15 }: { colors: string; size?: number }) {
  if (!colors || colors === "C") return <ManaSymbol sym="C" size={size} />;
  return (
    <span className="meta-pips">
      {colors.split("").map((c) => (
        <ManaSymbol key={c} sym={c} size={size} />
      ))}
    </span>
  );
}

/** Variazione della quota in punti percentuali (▲ sale, ▼ scende). */
export function Trend({ delta }: { delta: number | null }) {
  if (delta == null) return null;
  if (Math.abs(delta) < 0.005)
    return (
      <span className="meta-trend" title="Quota stabile">
        ＝
      </span>
    );
  const up = delta > 0;
  return (
    <span
      className={`meta-trend ${up ? "up" : "down"}`}
      title="Quota degli ultimi 7 giorni rispetto ai 7 precedenti, in punti"
    >
      {up ? "▲" : "▼"} {(Math.abs(delta) * 100).toFixed(1).replace(".", ",")}
    </span>
  );
}

/** Percentuale di vittorie con la barra dell'intervallo (la linea sottile è il 50%). */
export function WinBar({ wins, games, compact }: { wins: number; games: number; compact?: boolean }) {
  if (!games) {
    return (
      <div className="meta-win">
        <div className="meta-win-rate muted">—</div>
        <div className="muted meta-win-note">nessuna partita</div>
      </div>
    );
  }
  const { rate, low, high } = winInterval(wins, games);
  const tone = rate >= 0.53 ? "good" : rate <= 0.47 ? "bad" : "even";
  return (
    <div className={`meta-win meta-win--${tone}`}>
      <div className="meta-win-rate">{pctLabel(rate)}</div>
      <div className="meta-win-bar" aria-hidden="true">
        <span className="ci" style={{ left: `${low * 100}%`, width: `${(high - low) * 100}%` }} />
        <span className="half" />
        <span className="dot" style={{ left: `${rate * 100}%` }} />
      </div>
      <div className="muted meta-win-note">
        {`${compact ? "" : `${Math.round(low * 100)}–${Math.round(high * 100)}% · `}${games} partite${games < FEW_GAMES ? " · pochi dati" : ""}`}
      </div>
    </div>
  );
}

/** Scelta del formato a pulsanti scorrevoli. */
export function FormatChips({
  value,
  onChange,
}: {
  value: Format;
  onChange: (f: Format) => void;
}) {
  return (
    <div className="meta-formats" role="tablist">
      {CONSTRUCTED_FORMATS.map((f) => (
        <button
          key={f}
          type="button"
          role="tab"
          aria-selected={f === value}
          className={f === value ? "on" : ""}
          onClick={() => onChange(f)}
        >
          {META_FORMAT_LABEL[f]}
        </button>
      ))}
    </div>
  );
}

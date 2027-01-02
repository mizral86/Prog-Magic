// Scheda carta > "Potenziale in Pauper": voto, numeri, andamento e mazzi.

import { locale, tr } from "../i18n";
import { gradeClass } from "../limitedRatings";
import { halfLabel, pauperOf, pauperReasons, pauperVerdict, PauperVerdict, PLAYED, usePauper } from "../pauper";
import { CardInfo } from "../types";

export const pct1 = (v: number) =>
  v.toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export const dayOf = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(locale());

export function PauperBadge({ v, big }: { v: PauperVerdict; big?: boolean }) {
  const title =
    v.kind === "real"
      ? tr("Voto dai tornei", "Grade from tournaments")
      : v.kind === "twin"
        ? tr("Voto della carta identica già giocata", "Grade of the identical card already played")
        : v.kind === "guess"
          ? tr("Voto stimato dall'app", "Estimated by the app")
          : tr("Troppo presto per un voto", "Too early to grade");
  return (
    <span
      className={`lim-g pp-g ${v.g ? gradeClass(v.g) : "pp-wait"}${v.kind === "real" || v.kind === "wait" ? "" : " est"}${big ? " big" : ""}`}
      title={title}
    >
      {v.g ?? "?"}
    </span>
  );
}

export function CardPauper({ card, legal }: { card: CardInfo; legal: boolean }) {
  const basic = /\bbasic\b/i.test(card.typeLine);
  const data = usePauper(legal && !basic);
  if (!legal || basic || !data) return null;
  const c = pauperOf(data, card.name);
  const v = pauperVerdict(c, /\bland\b/i.test(card.typeLine));
  const played = (c?.s ?? 0) >= PLAYED;
  let sub: string;
  if (v.kind === "twin") sub = tr(`Uguale a ${c!.tw![0]}, nel ${pct1(c!.tw![1])}% dei mazzi`, `Same as ${c!.tw![0]}, in ${pct1(c!.tw![1])}% of decks`);
  else if (v.kind === "guess") {
    const why = pauperReasons(card);
    sub = tr("Da provare, stima dell'app", "Worth testing, app estimate") + (why.length ? `: ${why.join(", ")}` : "");
  } else if (v.kind === "wait") sub = tr("Appena uscita: ancora nessun segnale dai tornei", "Just released: no sign from tournaments yet");
  else if (played) sub = tr(`${c!.r}ª carta più giocata del formato`, `No. ${c!.r} most played card in the format`);
  else if ((c?.pk ?? 0) >= 1) sub = tr("Oggi si gioca poco, in passato di più", "Rarely played now, more in the past");
  else sub = tr("Quasi mai giocata nei tornei", "Hardly ever played in tournaments");

  const bars = (c?.h ?? []).map((x, i) => [data.halves[i], x] as const).filter((x): x is readonly [string, number] => x[1] != null);
  const top = Math.max(...bars.map(([, x]) => x), 0.1);
  const showNums = played || (c?.pk ?? 0) >= 1;
  return (
    <div className="pp-card" translate="no">
      <h3 className="mini-title">{tr("Potenziale in Pauper", "Pauper potential")}</h3>
      <div className="pp-top">
        <PauperBadge v={v} big />
        <div>{sub}</div>
      </div>
      {showNums && (
        <div className="lim-stats-nums">
          <div>
            <b>{pct1(c!.s)}%</b>
            <span>{c!.nw ? tr("dei mazzi dall'uscita", "of decks since release") : tr("dei mazzi nell'ultimo anno", "of decks in the last year")}</span>
          </div>
          {c!.q != null && (
            <div>
              <b>{pct1(c!.q)}</b>
              <span>{tr("copie in media nel main", "average main deck copies")}</span>
            </div>
          )}
          {c!.pk != null && (
            <div>
              <b>{pct1(c!.pk)}%</b>
              <span>{tr("nel semestre migliore", "in its best half-year")}</span>
            </div>
          )}
        </div>
      )}
      {showNums && bars.length > 1 && (
        <>
          <div className="muted small pp-sub">{tr("Quanto si gioca nel tempo (% dei mazzi)", "Play over time (% of decks)")}</div>
          <div className="pp-bars">
            {bars.map(([h, x]) => (
              <div key={h}>
                <b>{pct1(x)}</b>
                <i style={{ height: `${Math.max(2, (x / top) * 56)}px` }} />
                <span className="muted">{halfLabel(h)}</span>
              </div>
            ))}
          </div>
        </>
      )}
      {c?.d && (
        <>
          <div className="muted small pp-sub">{tr("Dove si gioca", "Where it is played")}</div>
          <ul className="pp-decks">
            {c.d.map(([a, p, q, side]) => (
              <li key={a}>
                <b>{a}</b>
                <span>
                  {tr(`${p}% delle liste · ${pct1(q)} copie`, `${p}% of lists · ${pct1(q)} copies`)}
                  {side ? " · side" : ""}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="muted small pp-src">
        {tr(
          `Da ${data.lists.toLocaleString(locale())} liste di tornei, fino al ${dayOf(data.updated)}.`,
          `From ${data.lists.toLocaleString(locale())} tournament lists, up to ${dayOf(data.updated)}.`,
        )}
      </p>
    </div>
  );
}

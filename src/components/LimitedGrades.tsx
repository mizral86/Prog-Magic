// Voti delle carte nel Limited: badge, numeri nella carta ingrandita,
// classifica dell'edizione, voto del mazzo e revisione delle scelte del draft.
// Dati: src/limitedRatings.ts (17lands, con la stima dell'app come riserva).

import { useEffect, useMemo, useState } from "react";
import { tr } from "../i18n";
import { LimitedSet, loadSetPool, LCard, PackCard, RARITY_IT } from "../limited";
import {
  CardStats,
  formatOf,
  FormatRatings,
  grade,
  GRADE_ORDER,
  gradeClass,
  PAIR_NAMES,
  pairColors,
  PickNote,
  RatingFormat,
  scoreOf,
  SetRatings,
  statsOf,
  useRatings,
  useShowGrades,
} from "../limitedRatings";
import { Color, COLORS } from "../types";
import { ManaCost, ManaSymbol } from "./ManaSymbol";

/** Nome leggibile del tipo di evento di 17lands. */
function eventName(ev: string | undefined, fmt: RatingFormat): string {
  if (!ev) return fmt === "sealed" ? "Sealed" : "Premier Draft";
  return ev.replace("Combined", "").replace(/([a-z])([A-Z])/g, "$1 $2");
}

const pct = (v: number) => v.toLocaleString("it-IT", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Voto di una carta pronto per il badge. */
export function gradeFor(f: FormatRatings | null | undefined, c: Pick<LCard, "name" | "score" | "isBasic">) {
  if (c.isBasic) return undefined;
  const { s, est } = scoreOf(f, c);
  return { g: grade(s), est, s };
}

export function GradeBadge({ g, est, big }: { g: string; est?: boolean; big?: boolean }) {
  return (
    <span
      className={`lim-g ${gradeClass(g)}${est ? " est" : ""}${big ? " big" : ""}`}
      title={est ? tr("Voto stimato dall'app", "Estimated by the app") : tr("Voto da 17lands", "Grade from 17lands")}
    >
      {g}
    </span>
  );
}

/** Interruttore "Mostra voti" con la fonte. */
export function GradesToggle({ ratings, fmt }: { ratings: SetRatings | null; fmt: RatingFormat }) {
  const [on, setOn] = useShowGrades();
  const f = formatOf(ratings, fmt);
  return (
    <label className="lim-gbar">
      <input type="checkbox" className="lim-switch" checked={on} onChange={(e) => setOn(e.target.checked)} />
      <span>
        <strong>{tr("Mostra voti", "Show grades")}</strong>{" "}
        <span className="muted small">
          ·{" "}
          {f
            ? `17lands ${f.fmt === "sealed" ? "Sealed" : "Draft"}, ${f.data.games.toLocaleString("it-IT")} ${tr("partite", "games")}`
            : tr("stima dell'app (17lands non ha dati per questa edizione)", "app estimate (no 17lands data for this set)")}
        </span>
      </span>
    </label>
  );
}

/** Classifica dei voti dell'edizione (per la posizione di una carta). */
function ranking(f: FormatRatings | null | undefined) {
  if (!f) return null;
  const all = Object.entries(f.cards)
    .filter(([, c]) => c.s != null)
    .sort((a, b) => b[1].s! - a[1].s!);
  return all;
}

/** Numeri di una carta, sotto l'immagine ingrandita. */
export function CardStatsPanel({ c, ratings, fmt }: { c: LCard; ratings: SetRatings | null; fmt: RatingFormat }) {
  const f = formatOf(ratings, fmt);
  const st = statsOf(f?.data, c.name);
  const gr = gradeFor(f?.data, c);
  const rank = useMemo(() => ranking(f?.data), [f]);
  if (!gr) return null;
  let pos: { all: number; tot: number; col?: number; colTot?: number } | null = null;
  if (rank && st?.s != null) {
    const i = rank.findIndex(([, x]) => x === st);
    const same = rank.filter(([, x]) => (x.c ?? "") === (st.c ?? ""));
    pos = { all: i + 1, tot: rank.length, col: same.findIndex(([, x]) => x === st) + 1, colTot: same.length };
  }
  const colName = (cc: string) =>
    cc === ""
      ? tr("incolori", "colourless")
      : cc.length > 1
        ? tr("multicolori", "multicolour")
        : ({ W: tr("bianche", "white"), U: tr("blu", "blue"), B: tr("nere", "black"), R: tr("rosse", "red"), G: tr("verdi", "green") } as Record<string, string>)[cc];
  const pairs = st?.p
    ? Object.entries(st.p)
        .filter((x): x is [string, number] => x[1] != null)
        // Solo coppie con i colori della carta: negli altri mazzi è uno "splash"
        // (pochi mazzi, percentuali poco affidabili).
        .filter(([p]) => c.colors.every((col) => p.includes(col)))
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
    : [];
  return (
    <div className="lim-stats panel" onClick={(e) => e.stopPropagation()}>
      <div className="lim-stats-top">
        <GradeBadge g={gr.g} est={gr.est} big />
        <div>
          <strong>{c.name}</strong>
          <div className="muted small">
            {pos
              ? `${pos.all}ª ${tr("di", "of")} ${pos.tot}${pos.col && st?.c != null && st.c.length <= 1 ? ` · ${pos.col}ª ${tr("tra le", "among")} ${colName(st.c)}` : ""}`
              : gr.est
                ? tr("Voto stimato dall'app: 17lands non ha ancora abbastanza partite.", "Estimated by the app: not enough 17lands games yet.")
                : ""}
          </div>
        </div>
      </div>
      {st && st.s != null && (
        <div className="lim-stats-nums">
          {st.w != null && (
            <div>
              <b>{pct(st.w)}%</b>
              <span>{tr("vittorie quando è in mano", "win rate when in hand")}</span>
            </div>
          )}
          {st.a != null ? (
            <div>
              <b>{st.a.toLocaleString("it-IT", { maximumFractionDigits: 1 })}</b>
              <span>{tr("scelta in media (prima = 1)", "average pick (first = 1)")}</span>
            </div>
          ) : (
            <div>
              <b>{st.n >= 10000 ? `${Math.round(st.n / 1000)}k` : st.n.toLocaleString("it-IT")}</b>
              <span>{tr("partite con la carta in mano", "games with the card in hand")}</span>
            </div>
          )}
          {st.i != null && (
            <div>
              <b>
                {st.i > 0 ? "+" : ""}
                {pct(st.i)}
              </b>
              <span>{tr("punti % rispetto a quando non c'è", "% points vs. not drawn")}</span>
            </div>
          )}
        </div>
      )}
      {pairs.length > 0 && (
        <div className="lim-stats-pairs">
          <span className="muted small">{tr("Rende meglio in", "Best in")}</span>
          {pairs.map(([p, w]) => (
            <span key={p} className="chip">
              {pairColors(p).map((x) => (
                <ManaSymbol key={x} sym={x} size={14} />
              ))}{" "}
              {PAIR_NAMES[p]} {pct(w)}%
            </span>
          ))}
        </div>
      )}
      {f && st?.s != null && (
        <p className="muted small lim-stats-src">
          {eventName(f.data.event, f.fmt)}, {f.data.games.toLocaleString("it-IT")}{" "}
          {tr("partite su MTG Arena", "MTG Arena games")}. {tr("Aggiornato il", "Updated")}{" "}
          {new Date(ratings!.updated).toLocaleDateString("it-IT", { day: "numeric", month: "short" })}.{" "}
          <SeventeenLandsCredit />
        </p>
      )}
    </div>
  );
}

// --- Voto del mazzo -------------------------------------------------------------------

export function DeckGrade({ spells, ratings, fmt }: { spells: LCard[]; ratings: SetRatings | null; fmt: RatingFormat }) {
  const f = formatOf(ratings, fmt)?.data;
  if (spells.length < 10) return null;
  const scores = spells.map((c) => scoreOf(f, c).s);
  const avg = scores.reduce((s, v) => s + v, 0) / scores.length;
  const est = spells.filter((c) => scoreOf(f, c).est).length;
  const g = grade(avg);
  return (
    <div className="lim-deckgrade panel">
      <GradeBadge g={g} big est={est > spells.length / 2} />
      <div style={{ flex: 1 }}>
        <strong>{tr("Voto del mazzo", "Deck grade")}</strong>
        <div className="muted small">
          {tr(`Media delle ${spells.length} magie`, `Average of ${spells.length} spells`)}:{" "}
          {avg.toLocaleString("it-IT", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} {tr("su 5", "out of 5")}
          {est > 0 && ` · ${est} ${tr("stimate", "estimated")}`}
        </div>
        <div className="lim-meter">
          <i style={{ width: `${Math.min(100, (avg / 5) * 100)}%` }} />
        </div>
      </div>
    </div>
  );
}

// --- Revisione delle scelte ---------------------------------------------------------

export function PickReview({ notes, ratings }: { notes: PickNote[]; ratings: SetRatings | null }) {
  const [all, setAll] = useState(false);
  const f = formatOf(ratings, "draft")?.data;
  const g = (name: string, s: number) => {
    const st = statsOf(f, name);
    return gradeFor(f, { name, score: st?.s ?? s, isBasic: false })!;
  };
  const same = notes.filter((n) => n.name === n.best).length;
  // Una scelta "diversa" conta solo se il consiglio valeva almeno mezzo voto in più.
  const off = notes.filter((n) => n.name !== n.best && n.bs - n.s >= 0.3);
  const list = all ? notes : off;
  return (
    <div className="lim-review">
      <h3 className="lim-h3">
        {tr("Rivedi le tue scelte", "Review your picks")}{" "}
        <span className="muted small">
          · {same} {tr("su", "of")} {notes.length} {tr("come il consiglio", "matched the suggestion")}
        </span>
      </h3>
      {list.length === 0 && <p className="muted small">{tr("Nessuna scelta lontana dal consiglio: ottimo draft!", "No pick far from the suggestion: great draft!")}</p>}
      {list.map((n) => {
        const a = g(n.name, n.s);
        const b = g(n.best, n.bs);
        const ok = n.name === n.best;
        return (
          <div key={`${n.r}-${n.p}`} className={`lim-rv${ok ? " ok" : ""}`}>
            <span className="lim-rv-n">
              {n.r + 1}·{n.p + 1}
            </span>
            <span className="lim-rv-c">
              <GradeBadge g={a.g} est={a.est} /> {n.name}
            </span>
            {ok ? (
              <span className="lim-rv-tag ok">✓</span>
            ) : (
              <span className="lim-rv-tag">
                {tr("consiglio", "suggested")}: <GradeBadge g={b.g} est={b.est} /> {n.best}
              </span>
            )}
          </div>
        );
      })}
      {notes.length > off.length && (
        <button type="button" className="ghost lim-small-btn" onClick={() => setAll((v) => !v)}>
          {all ? tr("Solo quelle da rivedere", "Only the ones to review") : tr(`Vedi tutte (${notes.length})`, `See all (${notes.length})`)}
        </button>
      )}
    </div>
  );
}

// --- Classifica dell'edizione ---------------------------------------------------------

type ColorPick = Color | "M" | "C";
const RARITIES = ["mythic", "rare", "uncommon", "common"] as const;

export function TierList({
  set,
  onExit,
  onZoom,
}: {
  set: LimitedSet;
  onExit: () => void;
  onZoom: (c: PackCard, fmt: RatingFormat) => void;
}) {
  const ratings = useRatings(set.code);
  const [cards, setCards] = useState<LCard[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fmt, setFmt] = useState<RatingFormat>("draft");
  const [col, setCol] = useState<ColorPick | null>(null);
  const [rar, setRar] = useState<string>("");

  useEffect(() => {
    let alive = true;
    loadSetPool(set)
      .then((p) => {
        if (!alive) return;
        const seen = new Set<string>();
        const list = [...p.mythic, ...p.rare, ...p.uncommon, ...p.common, ...p.lands].filter((c) => {
          if (c.isBasic || seen.has(c.name)) return false;
          seen.add(c.name);
          return true;
        });
        setCards(list);
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [set]);

  const f = formatOf(ratings, fmt);
  const groups = useMemo(() => {
    if (!cards) return [];
    const rows = cards
      .filter((c) =>
        col == null
          ? true
          : col === "M"
            ? c.colors.length > 1
            : col === "C"
              ? c.colors.length === 0
              : c.colors.length === 1 && c.colors[0] === col,
      )
      .filter((c) => !rar || c.rarity === rar)
      .map((c) => ({ c, ...scoreOf(f?.data, c), st: statsOf(f?.data, c.name) }))
      .sort((a, b) => b.s - a.s);
    const out = new Map<string, typeof rows>();
    for (const r of rows) {
      const g = grade(r.s);
      if (!out.has(g)) out.set(g, []);
      out.get(g)!.push(r);
    }
    return GRADE_ORDER.filter((g) => out.has(g)).map((g) => [g, out.get(g)!] as const);
  }, [cards, f, col, rar]);

  return (
    <>
      <div className="lim-top">
        <button type="button" className="lim-back" onClick={onExit} aria-label="Indietro">
          ←
        </button>
        <span className="lim-top-title">
          <strong>{tr("Classifica carte", "Card rankings")}</strong> · {set.name}
        </span>
      </div>
      <p className="muted small lim-intro">
        {f
          ? tr(
              `Voti dalle partite vere su MTG Arena (17lands, ${f.data.games.toLocaleString("it-IT")} partite). Il voto confronta la carta con le altre dell'edizione.`,
              `Grades from real MTG Arena games (17lands, ${f.data.games.toLocaleString("en-GB")} games), relative to the rest of the set.`,
            )
          : tr(
              "17lands non ha dati per questa edizione: i voti sono stimati dall'app.",
              "No 17lands data for this set: grades are estimated by the app.",
            )}
        {f && (
          <>
            {" "}
            <SeventeenLandsCredit />
          </>
        )}
      </p>
      <div className="segmented lim-fmt">
        <button type="button" className={fmt === "draft" ? "on" : ""} onClick={() => setFmt("draft")}>
          Draft
        </button>
        <button type="button" className={fmt === "sealed" ? "on" : ""} onClick={() => setFmt("sealed")}>
          Sealed
        </button>
      </div>
      {f && f.fmt !== fmt && (
        <p className="muted small">{tr("Per il Sealed non ci sono dati: mostro quelli del Draft.", "No Sealed data: showing Draft.")}</p>
      )}
      <div className="lim-colors lim-tier-filters">
        {[...COLORS, "M" as const, "C" as const].map((c) => (
          <button
            key={c}
            type="button"
            className={`lim-color${col === c ? " on" : ""}`}
            onClick={() => setCol((x) => (x === c ? null : c))}
            aria-label={c}
          >
            {c === "M" ? <span className="lim-color-txt">Multi</span> : <ManaSymbol sym={c} size={20} />}
          </button>
        ))}
        <select value={rar} onChange={(e) => setRar(e.target.value)} className="lim-rar-sel">
          <option value="">{tr("Rarità", "Rarity")}</option>
          {RARITIES.map((r) => (
            <option key={r} value={r}>
              {RARITY_IT[r]}
            </option>
          ))}
        </select>
      </div>
      {error && <div className="status-line error">{error}</div>}
      {!cards && !error && <p className="muted small">{tr("Carico le carte…", "Loading cards…")}</p>}
      {groups.map(([g, rows]) => (
        <div key={g} className="lim-tier">
          <div className={`lim-tier-h ${gradeClass(g)}`}>{g}</div>
          <div className="lim-tier-rows">
            {rows.map(({ c, est, st }) => (
              <button
                key={c.id}
                type="button"
                className="lim-tier-row"
                onClick={() => onZoom({ ...c, uid: c.id }, fmt)}
              >
                {c.img ? <img src={c.img} alt="" loading="lazy" /> : <span className="lim-tier-noimg" />}
                <span className="lim-tier-main">
                  <span className="lim-tier-name">
                    <span>{c.name}</span>
                    {c.manaCost && <ManaCost cost={c.manaCost} size={13} />}
                  </span>
                  <span className="muted small">
                    <i className={`lim-rar r-${c.rarity}`} /> {c.typeLine.split(" — ")[0]}
                  </span>
                </span>
                <span className="lim-tier-wr">
                  {st?.w != null && !est ? (
                    <>
                      <b>{pct(st.w)}%</b>
                      <span>{tr("in mano", "in hand")}</span>
                    </>
                  ) : (
                    <span>{tr("stima", "estimate")}</span>
                  )}
                </span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}

export type { CardStats };

/** Attribuzione richiesta dalla licenza CC BY 4.0 dei dataset pubblici di 17lands. */
export function SeventeenLandsCredit() {
  return (
    <span className="lim-credit">
      {tr("Dati", "Data")}:{" "}
      <a href="https://www.17lands.com/public_datasets" target="_blank" rel="noopener noreferrer">
        17lands
      </a>
      ,{" "}
      <a href="https://creativecommons.org/licenses/by/4.0/deed.it" target="_blank" rel="noopener noreferrer">
        CC BY 4.0
      </a>
      .{" "}
      {tr(
        "Voti e percentuali sono calcolati dall'app rielaborando i dati; 17lands non è coinvolto.",
        "Grades and percentages are computed by the app from the data; 17lands is not involved.",
      )}
    </span>
  );
}

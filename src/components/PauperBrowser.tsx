// Cerca > Pauper: le espansioni con le loro carte giocate in Pauper e, per
// ognuna, la classifica delle carte con il voto (src/pauper.ts).
// L'espansione aperta sta nell'URL (?tab=pauper&set=CODICE): Indietro torna all'elenco.

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useCollection } from "../collection";
import { locale, tr } from "../i18n";
import { gradeClass } from "../limitedRatings";
import {
  PAUPER_GRADES,
  PauperCard,
  PauperData,
  pauperGrade,
  pauperOf,
  pauperReasons,
  PauperSet,
  PauperVerdict,
  pauperVerdict,
  PILLAR,
  PLAYED,
  usePauper,
} from "../pauper";
import { getSetCards } from "../scryfall";
import { useSessionState } from "../sessionState";
import { CardInfo, Color, COLORS } from "../types";
import { CardDetail, CardNav } from "./CardDetail";
import { dayOf, PauperBadge, pct1 } from "./CardPauper";
import { ManaCost, ManaSymbol } from "./ManaSymbol";

const cardsCache = new Map<string, Promise<CardInfo[]>>();
/** Carte dell'espansione legali in Pauper, una per nome. */
function loadSetCards(code: string): Promise<CardInfo[]> {
  let p = cardsCache.get(code);
  if (!p) {
    p = getSetCards(code)
      .then((list) => {
        const seen = new Set<string>();
        return list.filter((c) => {
          if (c.legalities?.pauper !== "legal" || /\bbasic\b/i.test(c.typeLine) || seen.has(c.name)) return false;
          seen.add(c.name);
          return true;
        });
      })
      .catch((e) => (cardsCache.delete(code), Promise.reject(e)));
    cardsCache.set(code, p);
  }
  return p;
}

const TYPES: [string, string, string][] = [
  ["Land", "Terra", "Land"],
  ["Creature", "Creatura", "Creature"],
  ["Instant", "Istantaneo", "Instant"],
  ["Sorcery", "Stregoneria", "Sorcery"],
  ["Enchantment", "Incantesimo", "Enchantment"],
  ["Artifact", "Artefatto", "Artifact"],
];
function typeName(line: string): string {
  const t = TYPES.find(([k]) => line.includes(k));
  return t ? tr(t[1], t[2]) : line;
}

export function PauperBrowser() {
  const data = usePauper();
  const [params, setParams] = useSearchParams();
  const code = params.get("set");
  const open = (c: string | null) => setParams(c ? { tab: "pauper", set: c } : { tab: "pauper" });
  if (data === undefined) return <div className="muted small">{tr("Carico i voti…", "Loading grades…")}</div>;
  if (data === null)
    return (
      <div className="status-line error">
        {tr("Non riesco a caricare i voti Pauper. Controlla la connessione e riprova.", "Could not load the Pauper grades. Check your connection and try again.")}
      </div>
    );
  const set = code ? data.sets.find((s) => s.c === code) : undefined;
  return set ? <SetPage key={set.c} set={set} data={data} onBack={() => open(null)} /> : <SetList data={data} onOpen={open} />;
}

type Order = "new" | "played" | "decks" | "mine";

function SetList({ data, onOpen }: { data: PauperData; onOpen: (code: string) => void }) {
  const collection = useCollection();
  const [order, setOrder] = useSessionState<Order>("mm.pauper.order", "new");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(30);
  const owned = useMemo(() => new Set(collection.entries.map((e) => (e.setCode ?? "").toLowerCase())), [collection.entries]);
  const newFrom = useMemo(() => {
    const d = new Date(`${data.updated}T12:00:00`);
    d.setDate(d.getDate() - 75);
    return d.toISOString().slice(0, 10);
  }, [data.updated]);

  const list = useMemo(() => {
    const qq = q.trim().toLowerCase();
    if (qq) return data.sets.filter((s) => s.n.toLowerCase().includes(qq) || s.c.startsWith(qq));
    if (order === "mine") return data.sets.filter((s) => owned.has(s.c));
    if (order === "decks") return data.sets.filter((s) => s.x);
    const main = data.sets.filter((s) => !s.x);
    return order === "played" ? main.sort((a, b) => b.p - a.p) : main;
  }, [data, q, order, owned]);

  const chips: [Order, string][] = [
    ["new", tr("Più recenti", "Newest")],
    ["played", tr("Più carte giocate", "Most played cards")],
    ["decks", "Commander"],
    ["mine", tr("Le mie", "Mine")],
  ];
  return (
    <div className="sb" translate="no">
      <p className="muted small lim-intro">
        {tr(
          `Scegli un'espansione: vedi quali sue carte si giocano davvero in Pauper e, se è nuova, quali vale la pena provare. Voti da ${data.lists.toLocaleString(locale())} liste di tornei dell'ultimo anno, fino al ${dayOf(data.updated)}.`,
          `Pick a set to see which of its cards really see Pauper play and, for new sets, which are worth testing. Grades from ${data.lists.toLocaleString(locale())} tournament lists of the last year, up to ${dayOf(data.updated)}.`,
        )}
      </p>
      <input
        type="search"
        className="deck-name-input sb-search"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setLimit(30);
        }}
        placeholder={tr("Cerca espansione per nome o codice", "Search sets by name or code")}
      />
      {!q.trim() && (
        <div className="sb-chips pp-chips">
          {chips.map(([k, label]) => (
            <button
              key={k}
              type="button"
              className={`chip toggle${order === k ? " on" : ""}`}
              onClick={() => {
                setOrder(k);
                setLimit(30);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="pp-sets">
        {list.slice(0, limit).map((s) => (
          <button key={s.c} type="button" className="pp-set" onClick={() => onOpen(s.c)}>
            <span className="pp-set-m">
              <b>
                {s.n}{" "}
                <em>
                  {s.c.toUpperCase()} · {dayOf(s.r)}
                </em>
                {s.r > newFrom && <span className="sb-badge">{tr("NUOVA", "NEW")}</span>}
              </b>
              {s.t.length > 0 && (
                <span className="pp-set-t">
                  {s.t.map((n) => (
                    <span key={n}>
                      <PauperBadge v={{ kind: "real", g: pauperGrade(pauperOf(data, n)?.s ?? 0) }} /> {n}
                    </span>
                  ))}
                </span>
              )}
            </span>
            <span className="pp-set-n">
              <b>{s.p}</b>
              {s.p === 1 ? tr("giocata", "played") : tr("giocate", "played")}
            </span>
          </button>
        ))}
        {list.length === 0 && (
          <div className="muted small">
            {order === "mine" && !q.trim()
              ? tr("Non hai ancora carte in collezione di queste espansioni.", "You have no cards from these sets in your collection yet.")
              : tr("Nessuna espansione trovata.", "No sets found.")}
          </div>
        )}
      </div>
      {list.length > limit && (
        <button type="button" className="ghost sb-more" onClick={() => setLimit((l) => l + 60)}>
          {tr(`Mostra altre (${list.length - limit})`, `Show more (${list.length - limit})`)}
        </button>
      )}
    </div>
  );
}

interface Row {
  card: CardInfo;
  p?: PauperCard;
  v: PauperVerdict;
}
type ColorPick = Color | "M" | "C";

function SetPage({ set, data, onBack }: { set: PauperSet; data: PauperData; onBack: () => void }) {
  const [cards, setCards] = useState<CardInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [col, setCol] = useState<ColorPick | null>(null);
  const [all, setAll] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    loadSetCards(set.c)
      .then((c) => alive && setCards(c))
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [set.c]);

  const rows = useMemo<Row[]>(
    () =>
      (cards ?? [])
        .map((card) => {
          const p = pauperOf(data, card.name);
          return { card, p, v: pauperVerdict(p, card.isLand) };
        })
        .sort((a, b) => (b.p?.s ?? 0) - (a.p?.s ?? 0) || a.card.name.localeCompare(b.card.name)),
    [cards, data],
  );
  const shown = rows.filter(({ card }) =>
    col == null ? true : col === "M" ? card.colors.length > 1 : col === "C" ? !card.colors.length : card.colors.length === 1 && card.colors[0] === col,
  );
  const isPlayed = (r: Row) => (r.p?.s ?? 0) >= PLAYED;
  const isPast = (r: Row) => !isPlayed(r) && r.v.kind === "real" && (r.p?.pk ?? 0) >= 1;
  const played = shown.filter(isPlayed);
  const guess = shown.filter((r) => r.v.kind === "guess").sort((a, b) => (b.p?.e ?? 0) - (a.p?.e ?? 0));
  const twin = shown.filter((r) => r.v.kind === "twin").sort((a, b) => b.p!.tw![1] - a.p!.tw![1]);
  const past = shown.filter(isPast).sort((a, b) => (b.p?.pk ?? 0) - (a.p?.pk ?? 0));
  const rest = shown.filter((r) => !isPlayed(r) && !isPast(r) && (r.v.kind === "real" || r.v.kind === "wait"));
  // Ordine sullo schermo: serve a scorrere le carte dalla scheda aperta.
  const order = [...played, ...guess, ...twin, ...past, ...(all ? rest : [])];
  const fresh = rows.some((r) => r.p?.nw);

  const nav: CardNav | undefined =
    selected !== null
      ? {
          index: selected,
          total: order.length,
          onPrev: selected > 0 ? () => setSelected(selected - 1) : undefined,
          onNext: selected < order.length - 1 ? () => setSelected(selected + 1) : undefined,
        }
      : undefined;

  const line = (r: Row, sub: string, num?: number, label?: string, badge = true) => (
    <button key={r.card.scryfallId ?? r.card.name} type="button" className="lim-tier-row" onClick={() => setSelected(order.indexOf(r))}>
      {r.card.imageSmallUrl ? <img src={r.card.imageSmallUrl} alt="" loading="lazy" /> : <span className="lim-tier-noimg" />}
      <span className="lim-tier-main">
        <span className="lim-tier-name">
          {badge && <PauperBadge v={r.v} />}
          <span>{r.card.name}</span>
          {r.card.manaCost && <ManaCost cost={r.card.manaCost} size={13} />}
        </span>
        <span className="muted small pp-row-sub">{sub}</span>
      </span>
      {num != null && (
        <span className="lim-tier-wr">
          <b>{pct1(num)}%</b>
          <span>{label ?? tr("dei mazzi", "of decks")}</span>
        </span>
      )}
    </button>
  );
  const decksOf = (r: Row) => r.p?.d?.slice(0, 2).map(([a]) => a).join(", ") || typeName(r.card.typeLine);

  return (
    <div className="sp" translate="no">
      <button type="button" className="ghost sp-back" onClick={onBack}>
        ← {tr("Tutte le espansioni", "All sets")}
      </button>
      <div className="sp-head">
        <div>
          <b>{set.n}</b>
          <small>
            {set.c.toUpperCase()} · {dayOf(set.r)} · {tr(`${cards?.length ?? set.k} carte legali in Pauper`, `${cards?.length ?? set.k} Pauper-legal cards`)}
          </small>
        </div>
      </div>
      {error && <div className="status-line error">{error}</div>}
      {!cards && !error && <p className="muted small">{tr("Carico le carte…", "Loading cards…")}</p>}
      {cards && (
        <>
          <div className="sp-stats">
            <div>
              <small>{tr("Pilastri", "Pillars")}</small>
              <b>{rows.filter((r) => (r.p?.s ?? 0) >= PILLAR).length}</b> <span>{tr("≥ 5% mazzi", "≥ 5% of decks")}</span>
            </div>
            <div>
              <small>{tr("Giocate", "Played")}</small>
              <b>{rows.filter(isPlayed).length}</b> <span>{tr(`su ${rows.length}`, `of ${rows.length}`)}</span>
            </div>
            {fresh ? (
              <div>
                <small>{tr("Da provare", "To test")}</small>
                <b>{rows.filter((r) => r.v.kind === "guess").length}</b> <span>{tr("stime", "estimates")}</span>
              </div>
            ) : (
              <div>
                <small>{tr("In passato", "In the past")}</small>
                <b>{rows.filter(isPast).length}</b> <span>{tr("carte", "cards")}</span>
              </div>
            )}
          </div>
          <div className="lim-colors lim-tier-filters">
            {[...COLORS, "M" as const, "C" as const].map((c) => (
              <button
                key={c}
                type="button"
                className={`lim-color${col === c ? " on" : ""}`}
                onClick={() => setCol((x) => (x === c ? null : c))}
                aria-pressed={col === c}
                aria-label={c === "M" ? tr("Multicolore", "Multicolour") : c === "C" ? tr("Incolore", "Colourless") : c}
              >
                {c === "M" ? <span className="lim-color-txt">Multi</span> : <ManaSymbol sym={c} size={20} />}
              </button>
            ))}
          </div>
          {fresh && (
            <p className="pp-note small">
              <b>{tr("Uscita da poco.", "Just released.")}</b>{" "}
              {tr(
                "I voti col bordo tratteggiato non vengono ancora dai tornei e cambieranno. Tra le carte stimate così in passato se n'è giocata davvero circa una su quattro.",
                "Grades with a dashed border do not come from tournaments yet and will change. About one in four cards estimated this way in the past ended up seeing play.",
              )}
            </p>
          )}
          {played.length === 0 && (
            <p className="muted small">{tr("Nessuna carta giocata con regolarità nei tornei.", "No cards regularly played in tournaments.")}</p>
          )}
          {PAUPER_GRADES.map((g) => [g, played.filter((r) => r.v.g === g)] as const)
            .filter(([, l]) => l.length > 0)
            .map(([g, l]) => (
              <div key={g} className="lim-tier">
                <div className={`lim-tier-h ${gradeClass(g)}`}>{g}</div>
                <div className="lim-tier-rows">{l.map((r) => line(r, decksOf(r), r.p!.s, undefined, false))}</div>
              </div>
            ))}
          {guess.length > 0 && (
            <>
              <h3 className="lim-h3">{tr("Da provare", "Worth testing")}</h3>
              <div className="lim-tier-rows">{guess.map((r) => line(r, pauperReasons(r.card).join(", ") || typeName(r.card.typeLine)))}</div>
            </>
          )}
          {twin.length > 0 && (
            <>
              <h3 className="lim-h3">{tr("Uguali a carte già giocate", "Same as cards already played")}</h3>
              <div className="lim-tier-rows">
                {twin.map((r) => line(r, tr(`Stesso effetto di ${r.p!.tw![0]}`, `Same effect as ${r.p!.tw![0]}`), r.p!.tw![1]))}
              </div>
            </>
          )}
          {past.length > 0 && (
            <>
              <h3 className="lim-h3">{tr("Giocate in passato", "Played in the past")}</h3>
              <div className="lim-tier-rows">{past.map((r) => line(r, typeName(r.card.typeLine), r.p!.pk, tr("al massimo", "at its peak")))}</div>
            </>
          )}
          {rest.length > 0 && (
            <button type="button" className="ghost pp-rest" onClick={() => setAll((v) => !v)} aria-expanded={all}>
              {all
                ? tr("Nascondi le altre", "Hide the others")
                : fresh
                  ? tr(`Mostra le altre ${rest.length}, per ora senza segnali`, `Show the other ${rest.length}, no signs yet`)
                  : tr(`Mostra le altre ${rest.length}, quasi mai giocate`, `Show the other ${rest.length}, hardly ever played`)}
            </button>
          )}
          {all && <div className="lim-tier-rows">{rest.map((r) => line(r, typeName(r.card.typeLine)))}</div>}
        </>
      )}
      {selected !== null && order[selected] && (
        <CardDetail card={order[selected].card} onClose={() => setSelected(null)} nav={nav} />
      )}
    </div>
  );
}

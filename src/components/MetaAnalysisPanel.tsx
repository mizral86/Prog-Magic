// Nella scheda Carte di un mazzo costruito: "Analizza contro il meta". Trova il
// mazzo del meta più simile, confronta ciò che hai aggiunto con ciò che hai
// tolto e dice cosa ci guadagni (logica in src/metaAnalysis.ts). Resta aperto mentre cambi le
// carte: il giudizio si aggiorna subito.

import { useEffect, useMemo, useState } from "react";
import type { SavedDeck } from "../decks";
import { legalityIssues } from "../deckStats";
import { key } from "../edh";
import { locale } from "../i18n";
import { analyzeDeck, MIN_SIMILAR, rankArchetypes } from "../metaAnalysis";
import type { AnswerRow, Change, MetaAnalysis, Tone } from "../metaAnalysis";
import { COUNTS } from "../cardImpact";
import type { Axis, Impact, Theme } from "../cardImpact";
import { FEW_GAMES, useMeta, useMetaDetails } from "../metagame";
import { topMainNames } from "../metaSideboard";
import { resolveCards } from "../scryfall";
import type { CardInfo } from "../types";
import { CardZoomFor } from "./CardDetail";
import { Thumb } from "./DeckBracketTab";
import { ColorPips, pctLabel } from "./MetaBits";

const META_FORMATS = new Set(["standard", "pioneer", "modern", "pauper", "legacy", "vintage"]);

// Carte già scaricate, per nome: valgono per tutti i mazzi della sessione.
const infos = new Map<string, CardInfo>();
/** Nomi già chiesti e non trovati: non si richiedono. */
const tried = new Set<string>();

const VERDICT: Record<Tone, string> = {
  good: "👍 Gli innesti portano più di quello che togli",
  info: "⚖️ Cambio alla pari",
  warn: "🤔 Perdi un po' più di quello che guadagni",
  bad: "⚠️ Così il mazzo si indebolisce",
};

function verdict(r: MetaAnalysis): string {
  if (!r.added.length && !r.removed.length && !r.problems.length) return "👍 È la lista tipica, senza modifiche importanti";
  // Problemi di terre, colori o legalità: si dicono quelli, non gli innesti.
  if (r.problems.length && (r.gain ?? 0) > -0.5) return "🔧 Prima sistema la struttura del mazzo";
  if (r.gain === undefined && r.added.some((c) => c.board === "main")) return "Testi delle carte non disponibili: innesti non valutati";
  return VERDICT[r.tone];
}

const AXIS_LABEL: Record<Axis, string> = {
  close: "Carte che chiudono la partita",
  answer: "Risposte all'avversario",
  cards: "Carte in più",
  protect: "Protezione",
  synergy: "Carte in sinergia",
};

/** Cosa porta la carta, in due parole. */
const BRINGS: Record<Exclude<Axis, "synergy">, string> = {
  close: "chiude la partita",
  answer: "risponde all'avversario",
  cards: "dà carte in più",
  protect: "protegge",
};

const THEME_LABEL: Record<Theme, string> = {
  life: "vita guadagnata",
  counters: "segnalini +1/+1",
  enters: "creature che entrano",
  dies: "sacrifici e morti",
  grave: "cimitero",
  spells: "istantanei e stregonerie",
  artifacts: "artefatti",
  enchantments: "incantesimi",
  etb: "effetti quando entra",
  draw: "pescate",
  lands: "terre che entrano",
  discard: "scarti",
  fatties: "creature grosse dal cimitero",
  tribe: "tipo di creatura",
};

function Brings({ impact, added }: { impact: Impact; added: boolean }) {
  const parts = (Object.keys(BRINGS) as (keyof typeof BRINGS)[]).filter((a) => impact.axes[a] >= COUNTS[a]).map((a) => BRINGS[a]);
  const theme = impact.axes.synergy >= COUNTS.synergy ? impact.theme : undefined;
  if (!parts.length && !theme) return added ? <small>Porta poco a questo mazzo.</small> : null;
  return (
    <small className="ma-brings">
      {parts.map((p) => (
        <span key={p}>{p}</span>
      ))}
      {theme && (
        <span>
          <span>sinergia:</span> <span>{THEME_LABEL[theme.id]}</span> <span>{`(${Math.round(theme.partners)} carte)`}</span>
        </span>
      )}
    </small>
  );
}

const ANSWER_LABEL: Record<AnswerRow["answer"], string> = {
  cheapRemoval: "Rimozioni economiche",
  wipe: "Spazzavia",
  graveHate: "Contro il cimitero",
  artifactHate: "Contro artefatti e incantesimi",
  counter: "Counter",
  discard: "Scarto",
  lifegain: "Vita",
  hoser: "Contro un colore",
  landHate: "Contro le terre",
};

export function MetaAnalysisPanel({ deck }: { deck: SavedDeck }) {
  const meta = useMeta();
  const [open, setOpen] = useState(false);
  if (!META_FORMATS.has(deck.format) || !meta.formats[deck.format]?.details) return null;
  if (!deck.cards.some((c) => c.board === "main" && !c.isLand)) return null;
  if (!open)
    return (
      <div className="ms-bar">
        <button type="button" className="ms-pill" onClick={() => setOpen(true)}>
          📈 Analizza contro il meta
        </button>
      </div>
    );
  return (
    <section className="panel ms-panel">
      <div className="ms-head">
        <strong>📈 Analisi contro il meta</strong>
        <button type="button" className="ghost" onClick={() => setOpen(false)} aria-label="Chiudi">
          ✕
        </button>
      </div>
      <Analysis deck={deck} />
    </section>
  );
}

function Analysis({ deck }: { deck: SavedDeck }) {
  const details = useMetaDetails(deck.format);
  const data = details.status === "ok" ? details.data : null;
  const [picked, setPicked] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [offline, setOffline] = useState(false);
  const [retry, setRetry] = useState(0);
  const [zoom, setZoom] = useState<CardInfo | null>(null);

  const main = useMemo(() => deck.cards.filter((c) => c.board === "main"), [deck.cards]);
  const side = useMemo(() => deck.cards.filter((c) => c.board === "side"), [deck.cards]);
  const ranked = useMemo(() => (data ? rankArchetypes(main, data) : []), [main, data]);
  const best = ranked[0];
  const arch =
    ranked.find((r) => r.arch.name === picked)?.arch ?? (best && best.sim >= MIN_SIMILAR ? best.arch : undefined);

  // Testi delle carte (rimozioni, counter…): del mazzo, della lista tipica e
  // dei mazzi più giocati. Quelle già scaricate non si richiedono.
  const missing = useMemo(() => {
    if (!data || !arch) return "";
    const names = [
      ...[...main, ...side].map((c) => c.name),
      ...[...arch.main, ...arch.side].map((s) => s.n),
      ...topMainNames(data),
    ];
    return [...new Set(names)].filter((n) => !infos.has(key(n)) && !tried.has(n)).join("|");
  }, [data, arch, main, side, tick]);
  useEffect(() => {
    if (!missing) return;
    let alive = true;
    setOffline(false);
    resolveCards(missing.split("|"))
      .then(({ cards, notFound }) => {
        for (const n of notFound) tried.add(n);
        for (const [n, c] of cards) {
          infos.set(key(n), c);
          infos.set(key(c.name), c);
        }
        if (alive) setTick((t) => t + 1);
      })
      .catch(() => alive && setOffline(true));
    return () => {
      alive = false;
    };
  }, [missing, retry]);
  const loading = !!missing && !offline;

  const result = useMemo(
    () =>
      data && arch && !loading
        ? analyzeDeck({
            main,
            side,
            meta: data,
            arch,
            infos,
            illegal: legalityIssues(deck)
              .filter((i) => i.level === "error")
              .map((i) => i.text),
          })
        : null,
    [data, arch, main, side, deck, loading, tick],
  );

  if (details.status === "loading") return <p className="muted small">Leggo i mazzi del meta…</p>;
  if (!data)
    return (
      <p className="muted small">
        Statistiche non disponibili (sei offline?).{" "}
        <button type="button" className="link-btn" onClick={details.retry}>
          Riprova
        </button>
      </p>
    );

  const moved = result?.axes.filter((x) => x.before !== x.after) ?? [];
  const cost = result?.cost && Math.abs(result.cost.after - result.cost.before) >= 0.1 ? result.cost : undefined;
  const show = (name: string) => {
    const c = infos.get(key(name));
    if (c) setZoom(c);
  };

  return (
    <>
      <label className="ma-pick">
        <span className="muted">Confronta con</span>
        <select value={arch?.name ?? ""} onChange={(e) => setPicked(e.target.value)}>
          {!arch && <option value="">— scegli un mazzo —</option>}
          {ranked.map((r) => (
            <option key={r.arch.name} value={r.arch.name}>
              {`${r.arch.name} · ${Math.round(r.sim * 100)}%`}
            </option>
          ))}
        </select>
      </label>
      {!arch && (
        <p className="small">
          Questo mazzo non somiglia a nessuno di quelli del meta. Se è una versione di uno di loro, sceglilo qui sopra.
        </p>
      )}
      {loading && <p className="muted small">Leggo le carte…</p>}
      {offline && (
        <p className="small cg-error">
          Testi delle carte non scaricati: rimozioni e risposte possono mancare.{" "}
          <button type="button" className="link-btn" onClick={() => setRetry((x) => x + 1)}>
            Riprova
          </button>
        </p>
      )}

      {result && (
        <>
          <div className={`ma-verdict ma-verdict--${result.tone}`}>
            <strong>{verdict(result)}</strong>
            <span className="small">{`Hai tenuto il ${Math.round(result.core * 100)}% delle carte base di ${result.arch.name}.`}</span>
          </div>

          {(moved.length > 0 || result.engine.length > 0 || cost) && (
            <>
              <div className="ma-title">Cosa cambia nel main</div>
              <ul className="ma-list">
                {moved.map((x) => (
                  <li key={x.axis} className="ma-opp">
                    <span>{AXIS_LABEL[x.axis]}</span>
                    <span>
                      <span className="muted">{x.before} → </span>
                      <b className={x.after > x.before ? "ma-up" : "ma-down"}>{x.after}</b>
                    </span>
                  </li>
                ))}
                {result.engine.map((x) => (
                  <li key={x.theme} className="ma-opp">
                    <span>
                      <span>Carte che alimentano:</span> <span>{THEME_LABEL[x.theme]}</span>
                    </span>
                    <span>
                      <span className="muted">{x.before} → </span>
                      <b className={x.after > x.before ? "ma-up" : "ma-down"}>{x.after}</b>
                    </span>
                  </li>
                ))}
                {cost && (
                  <li className="ma-opp">
                    <span>Costo medio</span>
                    <span>
                      <span className="muted">{decimal(cost.before)} → </span>
                      <b className={cost.after < cost.before ? "ma-up" : "ma-down"}>{decimal(cost.after)}</b>
                    </span>
                  </li>
                )}
              </ul>
            </>
          )}

          {result.problems.length > 0 && (
            <>
              <div className="ma-title">Da sistemare</div>
              <ul className="ma-list">
                {result.problems.map((p) => (
                  <li key={p.text}>{p.text}</li>
                ))}
              </ul>
            </>
          )}

          <Changes title="Cosa hai aggiunto" list={result.added} onZoom={show} />
          <Changes title="Cosa hai tolto" list={result.removed} onZoom={show} />

          {result.swaps.length > 0 && (
            <>
              <div className="ma-title">Cosa proverei</div>
              <ul className="ma-list">
                {result.swaps.map((s) => (
                  <li key={`${s.back}|${s.out}`}>
                    {s.out ? `Rimetti ${s.qty}× ${s.back} al posto di ${s.out}.` : `Rimetti ${s.qty}× ${s.back}.`}
                  </li>
                ))}
              </ul>
            </>
          )}

          {!loading && !offline && result.answers.length > 0 && (
            <>
              <div className="ma-title">Risposte nel mazzo</div>
              <ul className="ma-list">
                {result.answers.map((a) => (
                  <li key={a.answer} className="ma-opp">
                    <span>{ANSWER_LABEL[a.answer]}</span>
                    <span>
                      <b>{a.mine}</b> <span className="muted">{`di solito ${a.usual}`}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}

          <div className="ma-title">Contro i mazzi più giocati</div>
          <ul className="ma-list">
            {result.opponents.map((o) => (
              <li key={o.name} className="ma-opp">
                <span>
                  {o.name} <ColorPips colors={o.colors} size={13} />
                </span>
                <b>{o.games ? pctLabel(o.wins / o.games, 0) : "—"}</b>
                <small className="muted">
                  {o.games
                    ? `${pctLabel(o.share)} del meta · ${o.games} partite${o.games < FEW_GAMES ? " · pochi dati" : ""}`
                    : `${pctLabel(o.share)} del meta · nessuna partita`}
                </small>
                {!offline && Math.abs(o.delta) >= 2 && (
                  <small>
                    {o.delta > 0
                      ? `▲ Hai ${o.delta} risposte utili in più del solito`
                      : `▼ Hai ${-o.delta} risposte utili in meno del solito`}
                  </small>
                )}
              </li>
            ))}
          </ul>
          <p className="muted small">
{`Il giudizio legge i testi delle carte e confronta ciò che aggiungi con ciò che togli: è una stima, non una percentuale di vittoria. Le percentuali contro gli altri mazzi sono quelle vere di ${result.arch.name} nei tornei, senza le tue modifiche.`}
          </p>
        </>
      )}
      {zoom && <CardZoomFor card={zoom} onClose={() => setZoom(null)} />}
    </>
  );
}

const decimal = (x: number) => x.toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function Changes({ title, list, onZoom }: { title: string; list: Change[]; onZoom: (name: string) => void }) {
  if (!list.length) return null;
  return (
    <>
      <div className="ma-title">{title}</div>
      {list.map((c) => (
        <button key={`${c.board}|${c.name}`} type="button" className="ma-card" onClick={() => onZoom(c.name)}>
          <span className={`ma-dot ma-dot--${c.tone}`} aria-hidden="true" />
          <Thumb card={infos.get(key(c.name)) ?? { name: c.name }} w={26} />
          <span className="ma-card-main">
            <span>
              <b>{`${c.mine > c.usual ? "+" : "−"}${Math.abs(c.mine - c.usual)} `}</b>
              <span>{infos.get(key(c.name))?.printedName ?? c.name}</span>
              {c.board === "side" && <span className="muted"> · side</span>}
            </span>
            {c.impact && <Brings impact={c.impact} added={c.mine > c.usual} />}
            <small className="muted">{c.why}</small>
            {c.wins && (
              <small>
                {c.wins.clear
                  ? `Con questa carta le liste vincono il ${Math.round(c.wins.withRate * 100)}% (${c.wins.withGames} partite), senza il ${Math.round(c.wins.withoutRate * 100)}%.`
                  : `Vittorie simili con (${Math.round(c.wins.withRate * 100)}%, ${c.wins.withGames} partite) e senza (${Math.round(c.wins.withoutRate * 100)}%): differenza non certa.`}
              </small>
            )}
          </span>
        </button>
      ))}
    </>
  );
}

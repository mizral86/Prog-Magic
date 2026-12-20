// Mazzi > "Genera mazzo Commander": scegli il comandante e il Bracket, l'app
// crea una lista di 100 carte (vedi commanderGen.ts). Si può rigenerare,
// cambiare nome e salvare come nuovo mazzo.

import { useEffect, useMemo, useRef, useState } from "react";
import { canBeCommander, useDecks } from "../decks";
import type { SavedDeck } from "../decks";
import { resolveCards, searchCards } from "../scryfall";
import type { CardInfo } from "../types";
import { formatMoney } from "../prices";
import { analyzeBracket, BracketN, BracketResult, BRACKETS, LIMITS, mainRole, RULES_DATE } from "../bracket";
import { tr } from "../i18n";
import { Combo, EdhrecCommander, key, loadCombos, loadEdhrecCommander, loadGameChangers } from "../edh";
import { BASIC_NAMES, generateDeck, GenResult, themeQueries } from "../commanderGen";
import { Crest, Thumb } from "./DeckBracketTab";
import { LandCurvePanel } from "./LandCurvePanel";
import { CardZoomFor } from "./CardDetail";

interface GenData {
  edhrec: EdhrecCommander | null;
  pool: CardInfo[];
  themeRank: Map<string, number>;
  gcNames: Set<string>;
  combos: Combo[];
  basics: Map<string, CardInfo>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Scarica tutto quello che serve per generare i mazzi di un comandante. */
async function loadGenData(cmd: CardInfo, onStep: (s: string) => void): Promise<GenData> {
  const id = cmd.colorIdentity.length ? `id<=${cmd.colorIdentity.join("").toLowerCase()}` : "id:c";
  onStep("Leggo le carte giocate con il comandante su EDHREC…");
  const [edhrec, gc, combos] = await Promise.all([loadEdhrecCommander([cmd.name]), loadGameChangers(), loadCombos()]);

  const pool: CardInfo[] = [];
  const themeRank = new Map<string, number>();
  if (edhrec) {
    onStep(`Scarico le ${edhrec.cards.size} carte EDHREC da Scryfall…`);
    const r = await resolveCards([...edhrec.cards.values()].map((c) => c.name));
    pool.push(...r.cards.values());
  }
  pool.push(...gc.cards);

  onStep("Cerco su Scryfall le carte più giocate nei suoi colori…");
  const searches = [`${id} f:commander -t:land`, `${id} f:commander t:land -t:basic`];
  const themes = themeQueries(cmd).map((q) => `${id} f:commander -t:land ${q}`);
  for (const q of [...searches, ...themes]) {
    try {
      const res = await searchCards(q, { order: "edhrec", dir: "asc" });
      pool.push(...res);
      if (themes.includes(q))
        res.forEach((c, i) => {
          const k = key(c.name);
          themeRank.set(k, Math.min(themeRank.get(k) ?? 999, i));
        });
    } catch {
      /* una ricerca che non risponde non blocca le altre */
    }
    await sleep(110);
  }
  const b = await resolveCards(BASIC_NAMES);
  const basics = new Map<string, CardInfo>();
  for (const n of BASIC_NAMES) {
    const c = b.cards.get(n.toLowerCase());
    if (c) basics.set(n.toLowerCase(), c);
  }
  return { edhrec, pool, themeRank, gcNames: gc.names, combos, basics };
}

const GROUPS: { id: string; label: string }[] = [
  { id: "combo", label: "Combo" },
  { id: "tutor", label: "Tutor" },
  { id: "ramp", label: "Ramp" },
  { id: "draw", label: "Pescate" },
  { id: "removal", label: "Rimozioni" },
  { id: "counter", label: "Counter" },
  { id: "boardwipe", label: "Spazzavia" },
  { id: "creature", label: "Creature" },
  { id: "other", label: "Altre magie" },
  { id: "land", label: "Terre" },
];

function groupOf(role: string, c: CardInfo): string {
  if (c.isLand) return "land";
  if (role === "combo") return "combo";
  const r = mainRole(c);
  if (GROUPS.some((g) => g.id === r)) return r;
  return "other";
}

export function CommanderGenerator({ onClose, onSaved }: { onClose: () => void; onSaved: (id: string) => void }) {
  const decks = useDecks();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<CardInfo[]>([]);
  const [searching, setSearching] = useState(false);
  const [cmd, setCmd] = useState<CardInfo | null>(null);
  const [zoom, setZoom] = useState<CardInfo | null>(null);
  const [bracket, setBracket] = useState<BracketN>(3);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<{ name: string; d: GenData } | null>(null);
  const [result, setResult] = useState<GenResult | null>(null);
  const [variety, setVariety] = useState(0);
  const [name, setName] = useState("");
  const reqId = useRef(0);

  // Ricerca comandante (con un attimo di attesa mentre si scrive).
  useEffect(() => {
    const text = q.trim();
    if (text.length < 2 || cmd) {
      setResults([]);
      return;
    }
    const my = ++reqId.current;
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const r = await searchCards(`${text} is:commander f:commander`);
        if (my === reqId.current) setResults(r.filter((c) => canBeCommander(c)).slice(0, 12));
      } catch {
        if (my === reqId.current) setResults([]);
      } finally {
        if (my === reqId.current) setSearching(false);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [q, cmd]);

  async function generate(v = variety) {
    if (!cmd) return;
    setError(null);
    setResult(null);
    try {
      let d = data?.name === cmd.name ? data.d : null;
      if (!d) {
        d = await loadGenData(cmd, setStep);
        setData({ name: cmd.name, d });
      }
      setStep("Compongo il mazzo…");
      await sleep(30);
      const r = generateDeck({ commander: cmd, bracket, variety: v, ...d });
      setResult(r);
      setName(`${(cmd.printedName ?? cmd.name).split(",")[0]} · Bracket ${bracket}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Dati non disponibili, riprova tra poco.");
    } finally {
      setStep(null);
    }
  }

  const genDeck = useMemo<SavedDeck | null>(
    () => (result ? { id: "gen", name: "", format: "commander", cards: result.cards, createdAt: 0, updatedAt: 0 } : null),
    [result],
  );

  // Analisi Bracket della lista generata (la stessa della scheda ⚖ Bracket).
  const analysis = useMemo<BracketResult | null>(() => {
    if (!result || !data || !cmd) return null;
    const infos = new Map<string, CardInfo>();
    infos.set(key(cmd.name), cmd);
    for (const p of result.picks) infos.set(key(p.card.name), p.card);
    const deck: SavedDeck = { id: "gen", name, format: "commander", cards: result.cards, createdAt: 0, updatedAt: 0 };
    return analyzeBracket({ deck, infos, gcNames: data.d.gcNames, combos: data.d.combos, edhrec: data.d.edhrec });
  }, [result, data, cmd, name]);

  const total = result ? result.cards.reduce((s, c) => s + c.qty, 0) : 0;
  const price = result ? result.cards.reduce((s, c) => s + (c.prices?.eur ?? 0) * c.qty, 0) : 0;

  function save() {
    if (!result) return;
    const id = decks.create(name.trim() || "Mazzo Commander", "commander");
    decks.replaceCards(id, result.cards);
    onSaved(id);
  }

  const busy = step !== null;

  return (
    <div className="page cg">
      <div className="cg-top">
        <button type="button" className="ghost" onClick={onClose}>
          ← Mazzi
        </button>
        <h1 className="page-title">Genera mazzo Commander</h1>
      </div>

      {!result && (
        <>
          <div className="panel">
            <strong className="cg-h">1 · Comandante</strong>
            {cmd ? (
              <div className="cg-cmd">
                {cmd.imageSmallUrl && (
                  <button type="button" className="cg-cmd-img" onClick={() => setZoom(cmd)} aria-label="Ingrandisci il comandante">
                    <img src={cmd.imageSmallUrl} alt="" width={60} height={84} />
                  </button>
                )}
                <div className="cg-cmd-main">
                  <b>{cmd.printedName ?? cmd.name}</b>
                  <span className="muted small">{cmd.typeLine}</span>
                </div>
                <button
                  type="button"
                  className="ghost"
                  disabled={busy}
                  onClick={() => {
                    setCmd(null);
                    setQ("");
                  }}
                >
                  Cambia
                </button>
              </div>
            ) : (
              <>
                <input
                  className="deck-name-input cg-search"
                  placeholder="Cerca il comandante (es. Atraxa, Krenko…)"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  autoFocus
                />
                {searching && <div className="muted small">Cerco…</div>}
                {!searching && q.trim().length >= 2 && results.length === 0 && (
                  <div className="muted small">Nessun comandante trovato.</div>
                )}
                <div className="cg-results">
                  {results.map((c) => (
                    <button key={c.scryfallId ?? c.name} type="button" className="cg-res" onClick={() => setCmd(c)}>
                      <Thumb card={c} w={34} />
                      <span>
                        <b>{c.printedName ?? c.name}</b>
                        <small className="muted">{c.typeLine}</small>
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="panel">
            <strong className="cg-h">2 · Bracket</strong>
            <div className="br-scale cg-scale">
              {BRACKETS.map((x) => (
                <button
                  key={x.n}
                  type="button"
                  className={`br-step cg-step${x.n === bracket ? " on" : ""}`}
                  onClick={() => setBracket(x.n)}
                  disabled={busy}
                >
                  <b>{x.n}</b>
                  <span>{x.name}</span>
                  <small>{x.turns}</small>
                </button>
              ))}
            </div>
            <p className="muted small cg-rule">
              {BRACKETS[bracket - 1].desc} {ruleText(bracket)}
            </p>
            <p className="muted small cg-rule">
              {tr(`Regole Wizards del ${RULES_DATE[0]}.`, `Wizards rules of ${RULES_DATE[1]}.`)}
            </p>
          </div>

          {error && <div className="panel cg-error">{error}</div>}
          <button type="button" className="primary cg-go" disabled={!cmd || busy} onClick={() => generate(0)}>
            {busy ? step : "✨ Genera la lista"}
          </button>
        </>
      )}

      {result && cmd && (
        <>
          <section className="panel cg-hero">
            {cmd.artCropUrl && <div className="cg-art" style={{ backgroundImage: `url(${cmd.artCropUrl})` }} />}
            <div className="cg-hero-row">
              <Crest n={bracket} />
              <div className="cg-hero-main">
                <input className="deck-name-input cg-name" value={name} onChange={(e) => setName(e.target.value)} aria-label="Nome del mazzo" />
                <div className="muted small">
                  {total} carte · {result.lands} terre ({result.basics} base) · {formatMoney(price, "EUR")}
                </div>
                {analysis && (
                  <div className={`cg-check${analysis.n === bracket || (bracket === 1 && analysis.n === 2) ? " ok" : ""}`}>
                    {bracket === 1 && analysis.n === 2
                      ? "Analisi: Bracket 2 dalle carte (l'1 dipende dal tema, non si vede dalle carte)."
                      : analysis.n === bracket
                        ? `Analisi Bracket: ${analysis.n} ✓`
                        : `Analisi Bracket: ${analysis.n}${analysis.n < bracket ? " (non ci sono abbastanza carte potenti nei colori del comandante)" : ""}`}
                    {analysis.why.length > 0 && <span> · {analysis.why.join(" · ")}</span>}
                  </div>
                )}
              </div>
            </div>
            <div className="cg-stats">
              <Stat label="Ramp" n={analysis?.ramp} />
              <Stat label="Pescate" n={analysis?.draw} />
              <Stat label="Game Changers" n={analysis?.gc.length} max={LIMITS[bracket].gc < 99 ? LIMITS[bracket].gc : undefined} />
              <Stat label="Tutor" n={analysis?.tutors.length} />
              <Stat label="Combo 2 carte" n={analysis?.combos.length} />
            </div>
            {result.notes.map((n) => (
              <p key={n} className="muted small cg-note">
                {n}
              </p>
            ))}
            {cmd.artCropUrl && cmd.artist && (
              <p className="muted small cg-art-credit">
                {tr("Illustrazione di", "Art by")} {cmd.artist} · ©Wizards of the Coast
              </p>
            )}
            <div className="cg-acts">
              <button type="button" className="primary" onClick={save} disabled={busy}>
                💾 Salva mazzo
              </button>
              <button
                type="button"
                className="ghost"
                disabled={busy}
                onClick={() => {
                  const v = variety + 1;
                  setVariety(v);
                  generate(v);
                }}
              >
                🎲 Rigenera
              </button>
              <button type="button" className="ghost" disabled={busy} onClick={() => setResult(null)}>
                ✎ Cambia scelte
              </button>
            </div>
          </section>

          {genDeck && <LandCurvePanel deck={genDeck} compact />}

          <div className="cg-list">
            <section className="panel cg-group">
              <h3 className="cg-gh">👑 Comandante</h3>
              <Row card={cmd} why="zona di comando" onOpen={setZoom} />
            </section>
            {GROUPS.map((g) => {
              const items = result.picks.filter((p) => groupOf(p.role, p.card) === g.id);
              if (!items.length) return null;
              const n = items.reduce((s, p) => s + p.qty, 0);
              return (
                <section key={g.id} className="panel cg-group">
                  <h3 className="cg-gh">
                    {g.label} <span className="muted small">{n}</span>
                  </h3>
                  {items
                    .slice()
                    .sort((a, b) => a.card.cmc - b.card.cmc || a.card.name.localeCompare(b.card.name))
                    .map((p) => (
                      <Row key={p.card.name} card={p.card} qty={p.qty} why={p.why} onOpen={setZoom} />
                    ))}
                </section>
              );
            })}
          </div>
        </>
      )}
      {zoom && <CardZoomFor card={zoom} onClose={() => setZoom(null)} />}
    </div>
  );
}

function ruleText(b: BracketN): string {
  switch (b) {
    case 1:
    case 2:
      return "Nessun Game Changer, niente combo a 2 carte, al massimo 1 turno extra.";
    case 3:
      return "Fino a 3 Game Changers (nessuno di fast mana), niente combo a 2 carte: solo combo a 3 carte.";
    case 4:
      return "Fino a 6 Game Changers (massimo 3 di fast mana), combo a 2 carte e tutor: ne aggiungo una.";
    case 5:
      return "Nessun limite: Game Changers, fast mana, tutor e combo.";
  }
}

function Stat({ label, n, max }: { label: string; n?: number; max?: number }) {
  return (
    <div className="cg-stat">
      <b>
        {n ?? "–"}
        {max !== undefined && <small>/{max}</small>}
      </b>
      <span>{label}</span>
    </div>
  );
}

function Row({ card, qty = 1, why, onOpen }: { card: CardInfo; qty?: number; why: string; onOpen: (c: CardInfo) => void }) {
  return (
    <button type="button" className="cg-row" onClick={() => onOpen(card)} title="Tocca per ingrandire">
      <Thumb card={card} w={26} />
      <span className="cg-row-main">
        <span className="cg-row-name">
          {qty > 1 && <b>{qty}× </b>}
          {card.printedName ?? card.name}
        </span>
        <small className="muted">{why}</small>
      </span>
      <span className="muted small">{card.prices?.eur ? formatMoney(card.prices.eur * qty, "EUR") : ""}</span>
    </button>
  );
}

// Mazzi > "Genera mazzo costruito": scegli formato e archetipo, e se vuoi
// colori e carte da includere; l'app crea 60 carte + 15 di sideboard (vedi
// constructedGen.ts). Si può rigenerare, cambiare nome e salvare.

import { useEffect, useMemo, useRef, useState } from "react";
import { useDecks } from "../decks";
import type { SavedDeck } from "../decks";
import { resolveCards, searchCards } from "../scryfall";
import { COLORS } from "../types";
import type { CardInfo, Color } from "../types";
import { formatMoney } from "../prices";
import { getMetaDetails } from "../metagame";
import type { MetaDetails } from "../metagame";
import { themeQueries } from "../commanderGen";
import { key } from "../edh";
import {
  ARCHETYPES,
  ArchId,
  combineArchetypes,
  chooseColors,
  ColorChoice,
  colorsName,
  CON_BASICS,
  CON_FORMATS,
  ConFormat,
  ConResult,
  conQueries,
  generateConstructed,
  GROUP_LABEL,
  GROUP_ORDER,
  IncludeCard,
  metaNamesFor,
} from "../constructedGen";
import { PLAN_LABEL, topMainNames } from "../metaSideboard";
import { Thumb } from "./DeckBracketTab";
import { LandCurvePanel } from "./LandCurvePanel";
import { CardZoomFor } from "./CardDetail";
import { ManaSymbol } from "./ManaSymbol";

const FORMAT_LABEL: Record<ConFormat, string> = {
  standard: "Standard",
  pioneer: "Pioneer",
  modern: "Modern",
  pauper: "Pauper",
  legacy: "Legacy",
  vintage: "Vintage",
};

const COLOR_LABEL: Record<Color, string> = { W: "Bianco", U: "Blu", B: "Nero", R: "Rosso", G: "Verde" };

interface ConData {
  meta: MetaDetails | null;
  colors: ColorChoice;
  pool: CardInfo[];
  queryRank: Map<string, number>;
  basics: Map<string, CardInfo>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Colori più frequenti di un tipo di creatura (per il Tribale senza colori). */
async function tribeColorsFromScryfall(format: ConFormat, tribe: string): Promise<Color[]> {
  try {
    const res = (await searchCards(`f:${format} t:${tribe}`, { order: "edhrec", dir: "asc" })).slice(0, 40);
    const n: Record<string, number> = {};
    for (const c of res) for (const col of c.colorIdentity) n[col] = (n[col] ?? 0) + 1;
    return COLORS.filter((c) => (n[c] ?? 0) >= Math.max(3, res.length * 0.3))
      .sort((a, b) => (n[b] ?? 0) - (n[a] ?? 0))
      .slice(0, 2);
  } catch {
    return [];
  }
}

async function loadConData(
  opts: { format: ConFormat; archs: ArchId[]; tribe: string; colors: Color[]; include: IncludeCard[] },
  onStep: (s: string) => void,
): Promise<ConData> {
  const arch = combineArchetypes(opts.archs);
  const tribe = opts.archs.includes("tribal") ? opts.tribe.trim() : undefined;
  onStep("Leggo i mazzi del meta…");
  const meta = await getMetaDetails(opts.format).catch(() => null);
  let tribeColors: Color[] | undefined;
  if (tribe && !opts.colors.length && !opts.include.length) tribeColors = await tribeColorsFromScryfall(opts.format, tribe);
  const colors = chooseColors({ arch, chosen: opts.colors, include: opts.include.map((x) => x.card), meta, tribe, tribeColors });

  const pool: CardInfo[] = [];
  const names = meta ? [...new Set([...metaNamesFor(meta, colors.colors), ...topMainNames(meta)])] : [];
  if (names.length) {
    onStep(`Scarico le ${names.length} carte dei mazzi del meta…`);
    try {
      const r = await resolveCards(names);
      pool.push(...r.cards.values());
    } catch {
      /* si va avanti con le ricerche */
    }
  }

  onStep("Cerco su Scryfall le carte adatte all'archetipo…");
  const themes = [...new Set(opts.include.flatMap((x) => themeQueries(x.card)))].slice(0, 3);
  const queryRank = new Map<string, number>();
  const queries = conQueries(opts.format, colors.colors, arch, tribe, themes);
  for (const q of queries) {
    try {
      const res = await searchCards(q, { order: "edhrec", dir: "asc" });
      pool.push(...res);
      // La ricerca generica (la prima) conta meno: dice solo che la carta è popolare.
      const w = q === queries[0] ? 2 : 1;
      res.forEach((c, i) => {
        const k = key(c.name);
        queryRank.set(k, Math.min(queryRank.get(k) ?? 999, i * w));
      });
    } catch {
      /* una ricerca che non risponde non blocca le altre */
    }
    await sleep(110);
  }
  const b = await resolveCards(CON_BASICS);
  const basics = new Map<string, CardInfo>();
  for (const n of CON_BASICS) {
    const c = b.cards.get(n.toLowerCase());
    if (c) basics.set(n.toLowerCase(), c);
  }
  return { meta, colors, pool, queryRank, basics };
}

export function ConstructedGenerator({ onClose, onSaved }: { onClose: () => void; onSaved: (id: string) => void }) {
  const decks = useDecks();
  const [format, setFormat] = useState<ConFormat>("modern");
  const [archIds, setArchIds] = useState<ArchId[]>(["aggro"]);
  const [tribe, setTribe] = useState("");
  const [colors, setColors] = useState<Color[]>([]);
  const [include, setInclude] = useState<IncludeCard[]>([]);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<CardInfo[]>([]);
  const [searching, setSearching] = useState(false);
  const [zoom, setZoom] = useState<CardInfo | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<{ sig: string; d: ConData } | null>(null);
  const [result, setResult] = useState<ConResult | null>(null);
  const [variety, setVariety] = useState(0);
  const [name, setName] = useState("");
  const reqId = useRef(0);
  const arch = combineArchetypes(archIds);
  const tribal = archIds.includes("tribal");
  // Tocco su un archetipo: lo aggiunge (fino a 3) o lo toglie (ne resta almeno uno).
  const toggleArch = (id: ArchId) =>
    setArchIds((xs) => (xs.includes(id) ? (xs.length > 1 ? xs.filter((x) => x !== id) : xs) : xs.length >= 3 ? [...xs.slice(0, 2), id] : [...xs, id]));

  // Ricerca delle carte da includere (legali nel formato).
  useEffect(() => {
    const text = q.trim();
    if (text.length < 2) {
      setResults([]);
      return;
    }
    const my = ++reqId.current;
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const r = await searchCards(`${text} f:${format}`);
        if (my === reqId.current) setResults(r.slice(0, 10));
      } catch {
        if (my === reqId.current) setResults([]);
      } finally {
        if (my === reqId.current) setSearching(false);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [q, format]);

  const sig = JSON.stringify([format, archIds, tribal ? tribe.trim().toLowerCase() : "", colors, include.map((x) => x.card.name)]);

  async function generate(v = variety) {
    if (tribal && !tribe.trim()) {
      setError("Scrivi il tipo di creatura (in inglese, es. Elf, Goblin, Merfolk).");
      return;
    }
    setError(null);
    setResult(null);
    try {
      let d = data?.sig === sig ? data.d : null;
      if (!d) {
        d = await loadConData({ format, archs: archIds, tribe, colors, include }, setStep);
        setData({ sig, d });
      }
      setStep("Compongo il mazzo…");
      await sleep(30);
      const r = generateConstructed({
        format,
        arch,
        tribe: tribal ? tribe.trim() : undefined,
        colors: d.colors.colors,
        include,
        meta: d.meta,
        pool: d.pool,
        queryRank: d.queryRank,
        basics: d.basics,
        variety: v,
      });
      setResult(r);
      const label = arch.label.replace("Tribale", `${tribe.trim()} tribale`);
      setName(`${label} ${colorsName(r.colors)}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Dati non disponibili, riprova tra poco.");
    } finally {
      setStep(null);
    }
  }

  const genDeck = useMemo<SavedDeck | null>(
    () => (result ? { id: "gen", name: "", format, cards: result.cards, createdAt: 0, updatedAt: 0 } : null),
    [result, format],
  );

  function addInclude(c: CardInfo) {
    setInclude((xs) => {
      if (xs.some((x) => key(x.card.name) === key(c.name))) return xs;
      const restricted = c.legalities?.[format] === "restricted";
      const basic = c.isLand && /\bbasic\b/i.test(c.typeLine);
      return [...xs, { card: c, qty: restricted ? 1 : basic ? 4 : /\blegendary\b/i.test(c.typeLine) ? 2 : 4 }];
    });
    setQ("");
    setResults([]);
  }
  function setQty(name: string, qty: number) {
    setInclude((xs) =>
      xs.map((x) => {
        if (x.card.name !== name) return x;
        const max = x.card.legalities?.[format] === "restricted" ? 1 : x.card.isLand && /\bbasic\b/i.test(x.card.typeLine) ? 30 : 4;
        return { ...x, qty: Math.max(1, Math.min(max, qty)) };
      }),
    );
  }

  function save() {
    if (!result) return;
    const id = decks.create(name.trim() || "Mazzo generato", format);
    decks.replaceCards(id, result.cards);
    onSaved(id);
  }

  const busy = step !== null;
  const mainCount = result ? result.main.reduce((s, p) => s + p.qty, 0) : 0;
  const sideCount = result ? result.side.reduce((s, p) => s + p.qty, 0) : 0;
  const price = result ? result.cards.reduce((s, c) => s + (c.prices?.eur ?? 0) * c.qty, 0) : 0;
  const nOf = (g: string) => (result ? result.main.filter((p) => p.group === g).reduce((s, p) => s + p.qty, 0) : 0);
  const spells = result ? result.main.filter((p) => !p.card.isLand) : [];
  const avgCmc = spells.length ? spells.reduce((s, p) => s + p.card.cmc * p.qty, 0) / spells.reduce((s, p) => s + p.qty, 0) : 0;
  const coverArt = result?.main.filter((p) => !p.card.isLand).sort((a, b) => b.card.cmc - a.card.cmc || b.qty - a.qty)[0]?.card;

  return (
    <div className="page cg">
      <div className="cg-top">
        <button type="button" className="ghost" onClick={onClose}>
          ← Mazzi
        </button>
        <h1 className="page-title">Genera mazzo costruito</h1>
      </div>

      {!result && (
        <>
          <div className="panel">
            <strong className="cg-h">1 · Formato</strong>
            <div className="chips">
              {CON_FORMATS.map((f) => (
                <button
                  key={f}
                  type="button"
                  className={`chip toggle${f === format ? " on" : ""}`}
                  disabled={busy}
                  onClick={() => {
                    setFormat(f);
                    setInclude((xs) => xs.filter((x) => !x.card.legalities || ["legal", "restricted"].includes(x.card.legalities[f])));
                  }}
                >
                  {FORMAT_LABEL[f]}
                </button>
              ))}
            </div>
          </div>

          <div className="panel">
            <strong className="cg-h">
              2 · Archetipo <span className="muted small">(puoi combinarne fino a 3)</span>
            </strong>
            <div className="kg-archs">
              {ARCHETYPES.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className={`kg-arch${archIds.includes(a.id) ? " on" : ""}`}
                  disabled={busy}
                  aria-pressed={archIds.includes(a.id)}
                  onClick={() => toggleArch(a.id)}
                >
                  <span className="kg-arch-ico" aria-hidden>
                    {a.emoji}
                  </span>
                  <b>{a.label}</b>
                  <small>{a.desc}</small>
                </button>
              ))}
            </div>
            {archIds.length > 1 && <p className="muted small cg-rule">Mazzo {arch.label}: le carte che vanno bene per entrambi gli stili valgono di più.</p>}
            {tribal && (
              <input
                className="deck-name-input cg-search kg-tribe"
                placeholder="Tipo di creatura in inglese (Elf, Goblin, Merfolk, Zombie…)"
                value={tribe}
                onChange={(e) => setTribe(e.target.value.replace(/[^A-Za-z-]/g, ""))}
              />
            )}
          </div>

          <div className="panel">
            <strong className="cg-h">
              3 · Colori <span className="muted small">(facoltativo)</span>
            </strong>
            <div className="color-toggles">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`color-tog c-${c}${colors.includes(c) ? " on" : ""}`}
                  onClick={() => setColors((xs) => (xs.includes(c) ? xs.filter((x) => x !== c) : [...xs, c]))}
                  title={COLOR_LABEL[c]}
                  aria-label={COLOR_LABEL[c]}
                  aria-pressed={colors.includes(c)}
                  disabled={busy}
                >
                  <ManaSymbol sym={c} size={26} title={COLOR_LABEL[c]} />
                </button>
              ))}
            </div>
            <p className="muted small cg-rule">
              {colors.length
                ? `Mazzo ${colorsName(colors)}.`
                : "Se non scegli, decido io dai colori delle carte che includi o dal mazzo del meta più giocato con questo archetipo."}
            </p>
          </div>

          <div className="panel">
            <strong className="cg-h">
              4 · Carte da includere <span className="muted small">(facoltativo)</span>
            </strong>
            {include.length > 0 && (
              <div className="kg-incs">
                {include.map((x) => (
                  <div key={x.card.name} className="kg-inc">
                    <button type="button" className="cg-cmd-img" onClick={() => setZoom(x.card)} aria-label="Ingrandisci">
                      <Thumb card={x.card} w={26} />
                    </button>
                    <span className="kg-inc-name">{x.card.printedName ?? x.card.name}</span>
                    <span className="kg-qty">
                      <button type="button" onClick={() => setQty(x.card.name, x.qty - 1)} aria-label="Una copia in meno" disabled={busy}>
                        −
                      </button>
                      <b>{x.qty}</b>
                      <button type="button" onClick={() => setQty(x.card.name, x.qty + 1)} aria-label="Una copia in più" disabled={busy}>
                        +
                      </button>
                    </span>
                    <button
                      type="button"
                      className="ghost kg-x"
                      onClick={() => setInclude((xs) => xs.filter((y) => y.card.name !== x.card.name))}
                      aria-label="Togli"
                      disabled={busy}
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}
            <input
              className="deck-name-input cg-search"
              placeholder={`Cerca una carta legale in ${FORMAT_LABEL[format]}…`}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              disabled={busy}
            />
            {searching && <div className="muted small">Cerco…</div>}
            {!searching && q.trim().length >= 2 && results.length === 0 && <div className="muted small">Nessuna carta trovata.</div>}
            <div className="cg-results">
              {results.map((c) => (
                <button key={c.scryfallId ?? c.name} type="button" className="cg-res" onClick={() => addInclude(c)}>
                  <Thumb card={c} w={34} />
                  <span>
                    <b>{c.printedName ?? c.name}</b>
                    <small className="muted">{c.typeLine}</small>
                  </span>
                </button>
              ))}
            </div>
            {include.length === 0 && !q && (
              <p className="muted small cg-rule">Le carte scelte entrano nel mazzo e il resto viene costruito attorno a loro (stesso tema, stessi colori).</p>
            )}
          </div>

          {error && <div className="panel cg-error">{error}</div>}
          <button type="button" className="primary cg-go" disabled={busy} onClick={() => generate(0)}>
            {busy ? step : "✨ Genera il mazzo"}
          </button>
        </>
      )}

      {result && data && (
        <>
          <section className="panel cg-hero">
            {coverArt?.artCropUrl && <div className="cg-art" style={{ backgroundImage: `url(${coverArt.artCropUrl})` }} />}
            <div className="cg-hero-row">
              <div className="kg-colors">
                {result.colors.map((c) => (
                  <ManaSymbol key={c} sym={c} size={22} title={COLOR_LABEL[c]} />
                ))}
              </div>
              <div className="cg-hero-main">
                <input className="deck-name-input cg-name" value={name} onChange={(e) => setName(e.target.value)} aria-label="Nome del mazzo" />
                <div className="muted small">
                  {FORMAT_LABEL[format]} · {mainCount} carte · {result.lands} terre · {sideCount} side · {formatMoney(price, "EUR")}
                </div>
              </div>
            </div>
            <div className="cg-stats">
              <Stat label="Creature" n={nOf("creature")} />
              <Stat label="Rimozioni" n={nOf("removal") + nOf("burn")} />
              <Stat label="Counter" n={nOf("counter")} />
              <Stat label="Pescate" n={nOf("draw")} />
              <Stat label="Costo medio" n={avgCmc.toFixed(1).replace(".", ",")} />
            </div>
            <p className="muted small cg-note">Colori: {data.d.colors.why}.</p>
            {result.sidePlans && result.sidePlans.length > 0 && (
              <p className="muted small cg-note">
                Sideboard contro il meta di oggi:{" "}
                {result.sidePlans
                  .slice(0, 4)
                  .map((p) => `${PLAN_LABEL[p.plan]} ${Math.round(p.share * 100)}%`)
                  .join(", ")}
                .
              </p>
            )}
            {result.closest && (
              <p className="muted small cg-note">
                Somiglia a {result.closest.name} ({(result.closest.share * 100).toFixed(1).replace(".", ",")}% del meta {FORMAT_LABEL[format]}): {Math.round(result.closest.overlap * 100)}% delle sue carte fisse.
              </p>
            )}
            {result.notes.map((n) => (
              <p key={n} className="muted small cg-note">
                {n}
              </p>
            ))}
            {coverArt?.artCropUrl && coverArt.artist && (
              <p className="muted small cg-art-credit">Illustrazione di {coverArt.artist} · ©Wizards of the Coast</p>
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
                  void generate(v);
                }}
              >
                🎲 Altra versione
              </button>
              <button type="button" className="ghost" disabled={busy} onClick={() => setResult(null)}>
                ✎ Cambia scelte
              </button>
            </div>
          </section>

          {genDeck && <LandCurvePanel deck={genDeck} compact />}

          <div className="cg-list">
            {GROUP_ORDER.map((g) => {
              const items = result.main.filter((p) => p.group === g);
              if (!items.length) return null;
              const n = items.reduce((s, p) => s + p.qty, 0);
              return (
                <section key={g} className="panel cg-group">
                  <h3 className="cg-gh">
                    {GROUP_LABEL[g]} <span className="muted small">{n}</span>
                  </h3>
                  {items.map((p) => (
                    <Row key={p.card.name} card={p.card} qty={p.qty} why={p.why} onOpen={setZoom} />
                  ))}
                </section>
              );
            })}
            {result.side.length > 0 && (
              <section className="panel cg-group">
                <h3 className="cg-gh">
                  Sideboard <span className="muted small">{sideCount}</span>
                </h3>
                {result.side.map((p) => (
                  <Row key={p.card.name} card={p.card} qty={p.qty} why={p.why} onOpen={setZoom} />
                ))}
              </section>
            )}
          </div>
        </>
      )}
      {zoom && <CardZoomFor card={zoom} onClose={() => setZoom(null)} />}
    </div>
  );
}

function Stat({ label, n }: { label: string; n?: number | string }) {
  return (
    <div className="cg-stat">
      <b>{n ?? "–"}</b>
      <span>{label}</span>
    </div>
  );
}

function Row({ card, qty, why, onOpen }: { card: CardInfo; qty: number; why: string; onOpen: (c: CardInfo) => void }) {
  return (
    <button type="button" className="cg-row" onClick={() => onOpen(card)} title="Tocca per ingrandire">
      <Thumb card={card} w={26} />
      <span className="cg-row-main">
        <span className="cg-row-name">
          <b>{qty}× </b>
          {card.printedName ?? card.name}
        </span>
        <small className="muted">{why}</small>
      </span>
      <span className="muted small">{card.prices?.eur ? formatMoney(card.prices.eur * qty, "EUR") : ""}</span>
    </button>
  );
}

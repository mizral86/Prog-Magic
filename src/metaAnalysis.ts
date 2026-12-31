// "Analizza contro il meta": confronta un mazzo costruito con il mazzo del meta
// più simile e dice se le differenze reggono.
//
// Il giudizio confronta ciò che entra con ciò che esce: chiusura, risposte,
// carte in più, protezione e sinergie nel mazzo (src/cardImpact.ts). Quanto una
// carta è giocata nei tornei è solo un'informazione in più: da sola non rende
// peggiore una scelta nuova. Il simulatore dell'app non si usa: provato sui
// mazzi del meta dà percentuali lontane dai risultati dei tornei (Lifegain
// contro 4c Control 83% simulato, 41% vero).

import { AXES, COUNTS, deckImpact, themeCounts } from "./cardImpact";
import type { Axis, Impact, Theme } from "./cardImpact";
import { key } from "./edh";
import type { MetaArchetypeStats, MetaCardStat, MetaDetails } from "./metagame";
import { answersOf, plansOf, topDecks } from "./metaSideboard";
import type { Answer, Plan } from "./metaSideboard";
import { COLORS } from "./types";
import type { CardInfo, Color } from "./types";

export type Tone = "good" | "warn" | "bad" | "info";

export interface AnalyzedCard {
  name: string;
  qty: number;
  isLand: boolean;
}

export interface CardWins {
  /** Vittorie delle liste con la carta e senza (0-1), e partite giocate. */
  withRate: number;
  withGames: number;
  withoutRate: number;
  /** La differenza è troppo grande per essere solo caso. */
  clear: boolean;
}

export interface Change {
  name: string;
  board: "main" | "side";
  /** Copie nel mazzo e copie abituali nelle liste. */
  mine: number;
  usual: number;
  tone: Tone;
  why: string;
  wins?: CardWins;
  /** Cosa porta (o portava) la carta nel mazzo; manca se non c'è il testo. */
  impact?: Impact;
}

export interface OpponentRow {
  name: string;
  colors: string;
  share: number;
  /** Partite vere del mazzo del meta (non delle modifiche). */
  wins: number;
  games: number;
  /** Quante risposte in più o in meno del solito contro questo mazzo. */
  delta: number;
}

export interface AnswerRow {
  answer: Answer;
  mine: number;
  usual: number;
}

/** Copie che contano per un asse, prima e dopo le modifiche. */
export interface AxisRow {
  axis: Axis;
  before: number;
  after: number;
}

export interface MetaAnalysis {
  arch: MetaArchetypeStats;
  /** Quanto il main è uguale alla lista tipica (0-1). */
  similarity: number;
  tone: Tone;
  /** Quota delle carte base (nell'80% delle liste) rimaste nel mazzo. */
  core: number;
  /** Quanto vale in media ciò che entra rispetto a ciò che esce, per copia. */
  gain?: number;
  axes: AxisRow[];
  /** Motore del mazzo: copie che alimentano i temi su cui si regge, se cambiano. */
  engine: { theme: Theme; before: number; after: number }[];
  /** Costo medio delle magie prima e dopo. */
  cost?: { before: number; after: number };
  problems: { tone: Tone; text: string }[];
  added: Change[];
  removed: Change[];
  /** Scambi consigliati: rimettere una carta base al posto di una aggiunta debole. */
  swaps: { qty: number; back: string; out?: string }[];
  opponents: OpponentRow[];
  answers: AnswerRow[];
}

/** Sotto questa somiglianza il mazzo non è una versione di quello del meta. */
export const MIN_SIMILAR = 0.4;
const CORE = 0.8;
/** Differenza media per copia sotto cui il cambio è alla pari. */
const EVEN = 0.5;
/** Fonti di un colore sotto cui una magia resta spesso in mano (60 carte). */
const MIN_SOURCES = 9;

const BASIC = new Set(["plains", "island", "swamp", "mountain", "forest", "wastes"]);
const isBasic = (k: string) => BASIC.has(k) || k.startsWith("snow-covered ");

function countBy(cards: AnalyzedCard[]): Map<string, AnalyzedCard> {
  const m = new Map<string, AnalyzedCard>();
  for (const c of cards) {
    const k = key(c.name);
    const e = m.get(k);
    if (e) e.qty += c.qty;
    else m.set(k, { ...c });
  }
  return m;
}

/** Quanto due main si somigliano, senza le terre (0-1). */
export function similarityTo(main: AnalyzedCard[], a: MetaArchetypeStats): number {
  const mine = countBy(main.filter((c) => !c.isLand));
  let common = 0;
  let theirs = 0;
  let total = 0;
  for (const c of mine.values()) total += c.qty;
  for (const s of a.main) {
    if (s.l) continue;
    const n = s.p * s.a;
    theirs += n;
    // Una carta giocata da poche liste conta quanto è giocata.
    common += Math.min(mine.get(key(s.n))?.qty ?? 0, s.a) * s.p;
  }
  return common / Math.max(1, Math.min(total, theirs));
}

/** Mazzi del meta dal più simile al meno simile. */
export function rankArchetypes(main: AnalyzedCard[], meta: MetaDetails): { arch: MetaArchetypeStats; sim: number }[] {
  return meta.archetypes
    .map((arch) => ({ arch, sim: similarityTo(main, arch) }))
    .sort((x, y) => y.sim - x.sim || y.arch.share - x.arch.share);
}

function winsWith(a: MetaArchetypeStats, name: string): CardWins | undefined {
  const k = key(name);
  const hit = Object.entries(a.cw ?? {}).find(([n]) => key(n) === k)?.[1];
  if (!hit) return undefined;
  const [w, n] = hit;
  const w2 = a.wins - w;
  const n2 = a.games - n;
  if (n <= 0 || n2 <= 0) return undefined;
  const p = a.wins / a.games;
  const z = (w / n - w2 / n2) / Math.sqrt(p * (1 - p) * (1 / n + 1 / n2) || 1);
  // Soglia alta: le carte confrontate sono tante e qualcuna sembra forte per caso.
  return { withRate: w / n, withGames: n, withoutRate: w2 / n2, clear: Math.abs(z) >= 2.5 };
}

const pct = (x: number) => Math.round(x * 100);
const copies = (x: number) => String(Math.max(1, Math.round(x)));

/** Chi altro nel formato gioca la carta (main, almeno 1 lista su 5). */
function playedBy(name: string, meta: MetaDetails, not: string): string[] {
  const k = key(name);
  return meta.archetypes
    .filter((a) => a.name !== not && a.main.some((s) => s.p >= 0.2 && key(s.n) === k))
    .slice(0, 2)
    .map((a) => a.name);
}

function whyAdded(name: string, qty: number, main: MetaCardStat | undefined, side: MetaCardStat | undefined, a: MetaArchetypeStats, meta: MetaDetails): { tone: Tone; why: string } {
  if (main && main.p >= 0.5) return { tone: "info", why: `Di solito ${copies(main.a)} copie: tu ne hai ${qty}.` };
  if (main && main.p >= 0.15) return { tone: "good", why: `La gioca il ${pct(main.p)}% delle liste: scelta normale.` };
  if (side && side.p >= 0.15) return { tone: "info", why: `Di solito sta in sideboard (${pct(side.p)}% delle liste).` };
  if (main) return { tone: "info", why: `La gioca solo il ${pct(main.p)}% delle liste.` };
  const others = playedBy(name, meta, a.name);
  if (others.length) return { tone: "info", why: `Nessuna lista ${a.name} la gioca; la usa ${others.join(", ")}.` };
  return { tone: "info", why: "Non la gioca nessun mazzo del meta: mancano dati dai tornei." };
}

function whyRemoved(s: MetaCardStat): { tone: Tone; why: string } {
  if (s.p >= 0.9)
    return { tone: "warn", why: `È nel cuore del mazzo: la gioca il ${pct(s.p)}% delle liste, di solito in ${copies(s.a)} copie.` };
  if (s.p >= 0.7) return { tone: "info", why: `La gioca il ${pct(s.p)}% delle liste, di solito in ${copies(s.a)} copie.` };
  return { tone: "good", why: `La gioca solo il ${pct(s.p)}% delle liste: taglio normale.` };
}

const TONE_ORDER: Record<Tone, number> = { bad: 0, warn: 1, info: 2, good: 3 };

/** Copie di risposte di ogni tipo: `n` = copie per carta. */
function countAnswers(cards: { k: string; n: number }[], infos: Map<string, CardInfo>): Map<Answer, number> {
  const out = new Map<Answer, number>();
  for (const { k, n } of cards) {
    const c = infos.get(k);
    if (!c) continue;
    // Una creatura che a volte distrugge tutto (Amalia) non è una spazzavia su cui contare.
    for (const a of answersOf(c)) if (a !== "wipe" || !c.categories.includes("creature")) out.set(a, (out.get(a) ?? 0) + n);
  }
  return out;
}

// Risposte utili contro ogni piano; le stesse carte contano una volta sola.
const USEFUL: Record<Plan, Answer[]> = {
  graveyard: ["graveHate"],
  artifacts: ["artifactHate"],
  aggro: ["wipe", "cheapRemoval"],
  combo: ["counter", "discard"],
  control: ["counter", "discard"],
  ramp: ["counter", "discard", "landHate"],
  midrange: ["cheapRemoval", "discard"],
};

export function analyzeDeck(inp: {
  main: AnalyzedCard[];
  side: AnalyzedCard[];
  meta: MetaDetails;
  arch: MetaArchetypeStats;
  /** Dati Scryfall delle carte, per nome (key). */
  infos: Map<string, CardInfo>;
  /** Errori di legalità già pronti (legalityIssues). */
  illegal?: string[];
}): MetaAnalysis {
  const { meta, arch, infos } = inp;
  const main = countBy(inp.main);
  const side = countBy(inp.side);
  const mainStat = new Map(arch.main.map((s) => [key(s.n), s]));
  const sideStat = new Map(arch.side.map((s) => [key(s.n), s]));

  // ---- differenze nel main (le terre si guardano tutte insieme, sotto)
  const added: Change[] = [];
  const removed: Change[] = [];
  for (const [k, c] of main) {
    if (c.isLand || isBasic(k)) continue;
    const s = mainStat.get(k);
    const usual = s && s.p >= 0.5 ? Math.round(s.a) : 0;
    if (c.qty <= usual) continue;
    const w = winsWith(arch, c.name);
    const y = whyAdded(c.name, c.qty, s, sideStat.get(k), arch, meta);
    if (w?.clear && usual === 0) y.tone = w.withRate > w.withoutRate ? "good" : "warn";
    added.push({ name: c.name, board: "main", mine: c.qty, usual, ...y, wins: usual === 0 ? w : undefined });
  }
  for (const [k, s] of mainStat) {
    if (s.l || isBasic(k) || s.p < 0.5) continue;
    const usual = Math.round(s.a);
    const mine = main.get(k)?.qty ?? 0;
    if (mine >= usual) continue;
    const w = mine === 0 ? winsWith(arch, s.n) : undefined;
    const y = whyRemoved(s);
    if (w?.clear) y.tone = w.withRate > w.withoutRate ? "warn" : "good";
    removed.push({ name: s.n, board: "main", mine, usual, ...y, wins: w });
  }
  // Sideboard: varia molto da lista a lista, si segnala solo ciò che stona.
  if (side.size) {
    for (const [k, c] of side) {
      if (c.isLand || (sideStat.get(k)?.p ?? 0) >= 0.03 || mainStat.has(k)) continue;
      added.push({ name: c.name, board: "side", mine: c.qty, usual: 0, tone: "info", why: `Nessuna lista ${arch.name} la tiene in sideboard.` });
    }
    for (const [k, s] of sideStat) {
      if (s.p < 0.7 || side.has(k) || (main.get(k)?.qty ?? 0) > Math.round((mainStat.get(k)?.a ?? 0) * (mainStat.get(k)?.p ?? 0))) continue;
      removed.push({ name: s.n, board: "side", mine: 0, usual: Math.round(s.a), tone: "warn", why: `In sideboard la tiene il ${pct(s.p)}% delle liste.` });
    }
  }

  // ---- cosa entra e cosa esce: ogni carta si valuta nel mazzo in cui sta
  const known = (m: Map<string, number>) =>
    [...m].flatMap(([k, qty]) => {
      const card = infos.get(k);
      return card && qty > 0 ? [{ card, qty }] : [];
    });
  const now = new Map([...main].filter(([k, c]) => !c.isLand && !isBasic(k)).map(([k, c]) => [k, c.qty]));
  const old = new Map(now);
  const ins = added.filter((c) => c.board === "main");
  const outs = removed.filter((c) => c.board === "main");
  for (const c of [...ins, ...outs]) old.set(key(c.name), c.usual);
  const nowCards = known(now);
  const oldCards = known(old);
  const inNow = deckImpact(nowCards);
  const inOld = deckImpact(oldCards);
  // Una carta provata dai giocatori (tolta: la giocano tutti; aggiunta: almeno
  // una lista su dieci) vale almeno quanto la media del mazzo, anche se il suo
  // testo non dice perché (combo, ruoli che l'app non riconosce).
  const mean = (l: { v: number; n: number }[]) => l.reduce((t, x) => t + x.v * x.n, 0) / (l.reduce((t, x) => t + x.n, 0) || 1);
  const usualValue = mean(oldCards.map((d) => ({ v: inOld(d.card).value, n: d.qty })));
  for (const c of outs) {
    const card = infos.get(key(c.name));
    if (!card) continue;
    const i = inOld(card);
    c.impact = (mainStat.get(key(c.name))?.p ?? 0) >= 0.9 ? { ...i, value: Math.max(i.value, usualValue) } : i;
  }
  for (const c of ins) {
    const card = infos.get(key(c.name));
    if (!card) continue;
    const i = inNow(card);
    c.impact = (mainStat.get(key(c.name))?.p ?? 0) >= 0.1 ? { ...i, value: Math.max(i.value, usualValue) } : i;
  }
  const readable = [...ins, ...outs].every((c) => c.impact);
  const nIn = ins.reduce((t, c) => t + c.mine - c.usual, 0);
  const nOut = outs.reduce((t, c) => t + c.usual - c.mine, 0);
  const inValue = mean(ins.map((c) => ({ v: c.impact?.value ?? 0, n: c.mine - c.usual })));
  // Se non è uscito niente dal main si confronta con la carta media del mazzo.
  const outValue = nOut ? mean(outs.map((c) => ({ v: c.impact?.value ?? 0, n: c.usual - c.mine }))) : usualValue;
  const gain = readable && nIn ? inValue - outValue : undefined;
  if (gain !== undefined) {
    for (const c of ins) {
      const d = c.impact!.value - outValue;
      if (c.wins?.clear) continue;
      if (d >= EVEN) c.tone = "good";
      else if (d <= -2 * EVEN && c.tone !== "good") c.tone = "warn";
    }
    for (const c of outs) if (!c.wins?.clear && c.impact!.value <= inValue) c.tone = "good";
  }
  const count = (l: { card: CardInfo; qty: number }[], f: (c: CardInfo) => Impact, a: Axis) =>
    l.reduce((t, d) => t + (f(d.card).axes[a] >= COUNTS[a] ? d.qty : 0), 0);
  const axes: AxisRow[] = readable ? AXES.map((axis) => ({ axis, before: count(oldCards, inOld, axis), after: count(nowCards, inNow, axis) })) : [];
  const themesOld = themeCounts(oldCards);
  const themesNow = themeCounts(nowCards);
  const engine = !readable
    ? []
    : [...themesOld]
        .filter(([, t]) => t.wants >= 6 && t.gives >= 4)
        .map(([theme, t]) => ({ theme, before: t.gives, after: themesNow.get(theme)?.gives ?? 0 }))
        .filter((e) => Math.abs(e.after - e.before) >= 2);
  const cost = readable ? { before: mean(oldCards.map((d) => ({ v: d.card.cmc, n: d.qty }))), after: mean(nowCards.map((d) => ({ v: d.card.cmc, n: d.qty }))) } : undefined;

  const order = (a: Change, b: Change) =>
    (a.board === b.board ? 0 : a.board === "main" ? -1 : 1) || TONE_ORDER[a.tone] - TONE_ORDER[b.tone] || Math.abs(b.mine - b.usual) - Math.abs(a.mine - a.usual);
  added.sort(order);
  removed.sort(order);

  // ---- carte base rimaste
  let coreTot = 0;
  let coreMine = 0;
  for (const [k, s] of mainStat) {
    if (s.l || isBasic(k) || s.p < CORE) continue;
    const n = Math.round(s.a);
    coreTot += n;
    coreMine += Math.min(n, main.get(k)?.qty ?? 0);
  }
  const core = coreTot ? coreMine / coreTot : 1;

  // ---- scambi: solo dove la carta tolta porta più di quella aggiunta
  const swaps: MetaAnalysis["swaps"] = [];
  const spare = ins.map((c) => ({ name: c.name, n: c.mine - c.usual, v: c.impact?.value ?? 0 })).sort((a, b) => a.v - b.v);
  let free = Math.max(0, 60 - [...main.values()].reduce((t, c) => t + c.qty, 0));
  for (const c of [...outs].sort((a, b) => (b.impact?.value ?? 0) - (a.impact?.value ?? 0))) {
    if (!readable) break;
    let n = c.usual - c.mine;
    if (free > 0) {
      const q = Math.min(n, free);
      swaps.push({ qty: q, back: c.name });
      free -= q;
      n -= q;
    }
    while (n > 0 && swaps.length < 4) {
      const o = spare.find((x) => x.n > 0);
      if (!o || c.impact!.value - o.v < 2 * EVEN) break;
      const q = Math.min(n, o.n);
      swaps.push({ qty: q, back: c.name, out: o.name });
      o.n -= q;
      n -= q;
    }
    if (swaps.length >= 4) break;
  }

  // ---- struttura: numero di carte, terre, colori
  const problems: MetaAnalysis["problems"] = [];
  const total = [...main.values()].reduce((s, c) => s + c.qty, 0);
  for (const text of inp.illegal ?? []) problems.push({ tone: "bad", text });
  if (total > 60) problems.push({ tone: "warn", text: `Il main ha ${total} carte: con più di 60 peschi meno spesso le carte migliori.` });

  const lands = [...main.entries()].filter(([k, c]) => c.isLand || isBasic(k));
  const landN = lands.reduce((s, [, c]) => s + c.qty, 0);
  const usualLands = arch.main.filter((s) => s.l || isBasic(key(s.n))).reduce((s, c) => s + c.p * c.a, 0);
  if (total >= 60 && usualLands > 0 && Math.abs(landN - usualLands) >= 2)
    problems.push({
      tone: Math.abs(landN - usualLands) >= 4 ? "bad" : "warn",
      text: landN < usualLands ? `Hai ${landN} terre: queste liste ne giocano circa ${Math.round(usualLands)}.` : `Hai ${landN} terre: queste liste ne giocano solo ${Math.round(usualLands)} circa.`,
    });

  // Magie aggiunte di un colore che le terre del mazzo fanno poco o niente.
  const sources: Partial<Record<Color, number>> = {};
  for (const [k, c] of main) {
    const i = infos.get(k);
    // Multiversal Passage e simili: il colore si sceglie quando entrano.
    const any = i?.isLand && /choose a (basic land type|color)/i.test(i.oracleText);
    for (const col of any ? COLORS : (i?.producedMana ?? [])) sources[col] = (sources[col] ?? 0) + c.qty;
  }
  // Le fetchland non producono mana: con quelle il controllo darebbe falsi allarmi.
  const fetches = lands.some(([k]) => /search your library for an? /i.test(infos.get(k)?.oracleText ?? ""));
  if (lands.length && !fetches && lands.every(([k]) => infos.has(k))) {
    for (const [k, c] of main) {
      const info = infos.get(k);
      if (!info || c.isLand || (mainStat.get(k)?.p ?? 0) >= 0.15) continue;
      // Solo i simboli pieni: gli ibridi si pagano in un altro modo.
      const cost = info.manaCost.split(" // ")[0];
      const least = Math.min(...COLORS.filter((col) => cost.includes(`{${col}}`)).map((col) => sources[col] ?? 0));
      if (least === 0) problems.push({ tone: "bad", text: `${c.name}: le tue terre non fanno il suo colore.` });
      else if (least < MIN_SOURCES) problems.push({ tone: "warn", text: `${c.name}: solo ${least} fonti di mana fanno il suo colore, spesso resterà in mano.` });
    }
  }
  problems.sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone]);

  // ---- risposte: le mie (main + side) contro quelle abituali
  const all = (m: Map<string, AnalyzedCard>) => [...m].map(([k, c]) => ({ k, n: c.qty }));
  const mineAns = countAnswers([...all(main), ...all(side)], infos);
  const stats = side.size ? [...arch.main, ...arch.side] : arch.main;
  const usualAns = countAnswers(stats.map((s) => ({ k: key(s.n), n: s.p * s.a })), infos);
  const answers = (["cheapRemoval", "wipe", "graveHate", "artifactHate", "counter", "discard"] as Answer[])
    .map((answer) => ({ answer, mine: mineAns.get(answer) ?? 0, usual: Math.round(usualAns.get(answer) ?? 0) }))
    .filter((r) => r.mine || r.usual);

  // ---- mazzi più giocati
  const opponents = topDecks(meta)
    .filter((a) => a.name !== arch.name)
    .slice(0, 8)
    .map((o) => {
      const [wins, games] = arch.matchups[o.name] ?? [0, 0];
      const cards = o.main.flatMap((s) => {
        const c = infos.get(key(s.n));
        return c ? [{ card: c, n: s.a * s.p }] : [];
      });
      const useful = new Set(plansOf(o.name, cards.length >= o.main.length * 0.6 ? cards : undefined).flatMap((p) => USEFUL[p]));
      let delta = 0;
      for (const u of useful) delta += (mineAns.get(u) ?? 0) - (usualAns.get(u) ?? 0);
      return { name: o.name, colors: o.colors, share: o.share, wins, games, delta: Math.round(delta) };
    });

  // ---- giudizio
  // Un cambio di una carta sposta poco: per parlare di "peggio" conta anche quante sono.
  const swing = (gain ?? 0) * nIn;
  const tone: Tone = problems.some((p) => p.tone === "bad") || (gain !== undefined && gain <= -3 * EVEN && swing <= -6)
    ? "bad"
    : problems.length > 0 || (gain !== undefined && gain <= -1.6 * EVEN && swing <= -3)
      ? "warn"
      : gain !== undefined && gain >= EVEN
        ? "good"
        : "info";

  return { arch, similarity: similarityTo(inp.main, arch), tone, core, gain, axes, engine, cost, problems, added, removed, swaps, opponents, answers };
}

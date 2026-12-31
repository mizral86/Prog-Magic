// "Analizza contro il meta": confronta un mazzo costruito con il mazzo del meta
// più simile e dice se le differenze reggono.
//
// Il giudizio si basa solo su dati veri (public/meta/<formato>.json): quante
// liste dei tornei giocano ogni carta, in quante copie, e come vanno le liste
// che ce l'hanno. Il simulatore dell'app non si usa: provato sui mazzi del meta
// dà percentuali lontane dai risultati dei tornei (Lifegain contro 4c Control
// 83% simulato, 41% vero), quindi darebbe consigli sbagliati.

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

export interface MetaAnalysis {
  arch: MetaArchetypeStats;
  /** Quanto il main è uguale alla lista tipica (0-1). */
  similarity: number;
  tone: Tone;
  /** Quota delle carte base (nell'80% delle liste) rimaste nel mazzo. */
  core: number;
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
  if (side && side.p >= 0.15) return { tone: "warn", why: `Di solito sta in sideboard (${pct(side.p)}% delle liste).` };
  if (main) return { tone: "info", why: `La gioca solo il ${pct(main.p)}% delle liste.` };
  const others = playedBy(name, meta, a.name);
  if (others.length) return { tone: "warn", why: `Nessuna lista ${a.name} la gioca; la usa ${others.join(", ")}.` };
  return { tone: "warn", why: "Non la gioca nessun mazzo del meta: è una scommessa." };
}

function whyRemoved(s: MetaCardStat, cut: number): { tone: Tone; why: string } {
  if (s.p >= 0.9)
    return { tone: cut >= 2 ? "bad" : "warn", why: `È nel cuore del mazzo: la gioca il ${pct(s.p)}% delle liste, di solito in ${copies(s.a)} copie.` };
  if (s.p >= 0.7) return { tone: "warn", why: `La gioca il ${pct(s.p)}% delle liste, di solito in ${copies(s.a)} copie.` };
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
    const y = whyRemoved(s, usual - mine);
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

  // ---- scambi: prima le carte del cuore del mazzo, al posto delle scommesse
  const swaps: MetaAnalysis["swaps"] = [];
  // Escono prima le carte che nessuno gioca, per ultime quelle da sideboard.
  const known = (k: string) => (sideStat.has(k) ? 2 : playedBy(k, meta, arch.name).length ? 1 : 0);
  const spare = added
    .filter((c) => c.board === "main" && c.tone === "warn")
    .map((c) => ({ name: c.name, n: c.mine - c.usual, known: known(key(c.name)) }))
    .sort((a, b) => a.known - b.known);
  for (const c of removed) {
    if (swaps.length >= 4) break;
    if (c.board !== "main" || (c.tone !== "bad" && c.tone !== "warn")) continue;
    let n = c.usual - c.mine;
    while (n > 0 && swaps.length < 4) {
      const o = spare.find((x) => x.n > 0);
      const q = o ? Math.min(n, o.n) : n;
      swaps.push({ qty: q, back: c.name, out: o?.name });
      if (o) o.n -= q;
      n -= q;
    }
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
  const odd = added.filter((c) => c.board === "main" && c.tone === "warn").reduce((s, c) => s + c.mine - c.usual, 0);
  const tone: Tone =
    problems.some((p) => p.tone === "bad") || core < 0.7 || removed.some((c) => c.tone === "bad" && c.mine === 0 && c.usual >= 3)
      ? "bad"
      : core < 0.88 || odd >= 5 || problems.length > 0
        ? "warn"
        : "good";

  return { arch, similarity: similarityTo(inp.main, arch), tone, core, problems, added, removed, swaps, opponents, answers };
}

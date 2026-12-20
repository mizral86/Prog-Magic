// Statistiche e controlli di legalità di un mazzo.

import { DeckCard, Format, SavedDeck } from "./decks";
import { CardCategory, Color, TokenRef } from "./types";
import { tr } from "./i18n";

export interface Bucket {
  label: string;
  count: number;
}

export interface CurveBucket extends Bucket {
  /** Di cui creature. */
  creatures: number;
}

export interface DeckStats {
  mainCount: number;
  sideCount: number;
  maybeCount: number;
  landCount: number;
  curve: CurveBucket[]; // magie (non terre) del main per CMC
  /** CMC medio delle magie del main. */
  avgCmc: number;
  /** Tipi di creatura del main (Elfo, Goblin…), dal più frequente. */
  creatureTypes: Bucket[];
  /** Valore della maybeboard (non conta nel prezzo del mazzo). */
  maybePriceEur: number;
  colors: Record<Color, number>; // copie main che includono quel colore
  colorless: number;
  types: Bucket[];
  totalPriceEur: number;
  missingPrice: number;
}

const TYPE_ORDER: CardCategory[] = [
  "creature",
  "planeswalker",
  "instant",
  "sorcery",
  "artifact",
  "enchantment",
  "battle",
  "land",
  "other",
];
const TYPE_LABEL: Record<CardCategory, string> = {
  creature: "Creature",
  planeswalker: "Planeswalker",
  instant: "Istantanei",
  sorcery: "Stregonerie",
  artifact: "Artefatti",
  enchantment: "Incantesimi",
  battle: "Battaglie",
  land: "Terre",
  other: "Altro",
};

function primaryType(c: DeckCard): CardCategory {
  for (const t of TYPE_ORDER) if (c.categories.includes(t)) return t;
  return "other";
}

export function deckStats(deck: SavedDeck): DeckStats {
  const main = deck.cards.filter((c) => c.board === "main");
  const side = deck.cards.filter((c) => c.board === "side");
  const maybe = deck.cards.filter((c) => c.board === "maybe");

  const curveMap = new Map<string, number>(
    ["0", "1", "2", "3", "4", "5", "6", "7+"].map((k) => [k, 0]),
  );
  const curveCre = new Map<string, number>();
  const ctypes = new Map<string, number>();
  let cmcSum = 0;
  let spellN = 0;
  const colors: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  let colorless = 0;
  const typeMap = new Map<CardCategory, number>();
  let landCount = 0;

  for (const c of main) {
    if (c.isLand) landCount += c.qty;
    else {
      const key = c.cmc >= 7 ? "7+" : String(Math.floor(c.cmc));
      curveMap.set(key, (curveMap.get(key) ?? 0) + c.qty);
      if (c.categories.includes("creature"))
        curveCre.set(key, (curveCre.get(key) ?? 0) + c.qty);
      cmcSum += c.cmc * c.qty;
      spellN += c.qty;
    }
    for (const t of creatureSubtypes(c.typeLine))
      ctypes.set(t, (ctypes.get(t) ?? 0) + c.qty);
    if ((c.colors?.length ?? 0) === 0 && !c.isLand) colorless += c.qty;
    for (const col of c.colors ?? []) colors[col] += c.qty;
    const t = primaryType(c);
    typeMap.set(t, (typeMap.get(t) ?? 0) + c.qty);
  }

  let totalPriceEur = 0;
  let missingPrice = 0;
  for (const c of [...main, ...side]) {
    const p = eurOf(c);
    if (p != null) totalPriceEur += p * c.qty;
    else missingPrice += c.qty;
  }
  const maybePriceEur = maybe.reduce((s, c) => s + (eurOf(c) ?? 0) * c.qty, 0);

  return {
    mainCount: main.reduce((s, c) => s + c.qty, 0),
    sideCount: side.reduce((s, c) => s + c.qty, 0),
    maybeCount: maybe.reduce((s, c) => s + c.qty, 0),
    landCount,
    curve: [...curveMap].map(([label, count]) => ({
      label,
      count,
      creatures: curveCre.get(label) ?? 0,
    })),
    avgCmc: spellN ? cmcSum / spellN : 0,
    creatureTypes: [...ctypes]
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
    maybePriceEur,
    colors,
    colorless,
    types: TYPE_ORDER.filter((t) => (typeMap.get(t) ?? 0) > 0).map((t) => ({
      label: TYPE_LABEL[t],
      count: typeMap.get(t) ?? 0,
    })),
    totalPriceEur,
    missingPrice,
  };
}

/** Prezzo in euro di una copia non foil (Cardmarket via Scryfall). */
export function eurOf(c: DeckCard): number | undefined {
  return c.prices?.eur ?? undefined;
}

/**
 * Tipi di creatura dalla riga del tipo ("Legendary Creature — Elf Druid" →
 * Elf, Druid). Per le carte doppie conta ogni faccia creatura una volta.
 */
export function creatureSubtypes(typeLine: string): string[] {
  const out = new Set<string>();
  for (const face of typeLine.split(" // ")) {
    const [types, subs] = face.split(" — ");
    if (!subs || !/\bCreature\b/.test(types)) continue;
    for (const t of subs.trim().split(/\s+/)) if (t) out.add(t);
  }
  return [...out];
}

// --- Pedine generate dalle carte del mazzo ----------------------------------

export interface DeckToken extends TokenRef {
  /** Carte del mazzo che la creano (nomi). */
  from: string[];
  /** Almeno una delle carte che la creano è nel main. */
  inMain: boolean;
}

/** Pedine create dalle carte di main e side (la maybeboard non conta). */
export function deckTokens(deck: SavedDeck): DeckToken[] {
  const map = new Map<string, DeckToken>();
  for (const c of deck.cards) {
    if (c.board === "maybe") continue;
    for (const t of c.tokens ?? []) {
      // Stesso nome e tipo = stessa pedina, anche se di stampe diverse.
      const key = `${t.name}|${t.typeLine ?? ""}`;
      const cur = map.get(key) ?? { ...t, from: [], inMain: false };
      if (!cur.from.includes(c.name)) cur.from.push(c.name);
      if (c.board === "main") cur.inMain = true;
      map.set(key, cur);
    }
  }
  return [...map.values()].sort(
    (a, b) => Number(b.inMain) - Number(a.inMain) || a.name.localeCompare(b.name),
  );
}

// --- Analisi single-deck (linee guida euristiche, non regole assolute) -------

export type Verdict = "good" | "warn" | "info";

export interface AnalysisItem {
  label: string;
  value: string;
  verdict: Verdict;
  note?: string;
}

export interface DeckAnalysis {
  items: AnalysisItem[];
  /** Vuoto se il main è troppo piccolo per una stima sensata. */
  empty: boolean;
}

// Coefficiente binomiale in virgola mobile (n,k piccoli: mazzi ≤ ~250 carte).
function comb(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  k = Math.min(k, n - k);
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}

// Ipergeometrica: P(k successi) pescando `draw` da N con L successi totali.
function hyp(N: number, L: number, draw: number, k: number): number {
  if (draw > N) return k === L ? 1 : 0;
  return (comb(L, k) * comb(N - L, draw - k)) / comb(N, draw);
}

const clamp = (x: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, x));

export function deckAnalysis(deck: SavedDeck): DeckAnalysis {
  const main = deck.cards.filter((c) => c.board === "main");
  const mainCount = main.reduce((s, c) => s + c.qty, 0);
  const lands = main.filter((c) => c.isLand);
  const spells = main.filter((c) => !c.isLand);
  const landCount = lands.reduce((s, c) => s + c.qty, 0);
  const spellCount = spells.reduce((s, c) => s + c.qty, 0);
  const commander = deck.format === "commander";

  if (mainCount < 7) return { items: [], empty: true };

  const items: AnalysisItem[] = [];

  // 1) CMC medio delle magie.
  const avgCmc = spellCount
    ? spells.reduce((s, c) => s + c.cmc * c.qty, 0) / spellCount
    : 0;
  items.push({
    label: "CMC medio (magie)",
    value: avgCmc.toFixed(2),
    verdict: "info",
    note:
      avgCmc >= 3.5
        ? "curva alta: valuta più terre/ramp"
        : avgCmc <= 2
          ? "curva bassa e aggressiva"
          : "curva equilibrata",
  });

  // 2) Terre consigliate: formula di Frank Karsten (analisi di migliaia di
  // mazzi da torneo). 60 carte: 19,59 + 1,90 × CMC medio − 0,28 × magie
  // economiche (costo ≤ 2) che pescano o danno mana. Commander: 31,42 +
  // 3,13 × CMC medio − 0,28 × le stesse magie. Mazzi più grandi in proporzione.
  const cheap = spells.filter((c) => c.drawRamp).reduce((s, c) => s + c.qty, 0);
  const raw = commander
    ? 31.42 + 3.13 * avgCmc - 0.28 * cheap
    : (19.59 + 1.9 * avgCmc - 0.28 * cheap) *
      (deck.format === "limited" ? mainCount / 60 : Math.max(1, mainCount / 60));
  const target = commander ? clamp(Math.round(raw), 30, 42) : clamp(Math.round(raw), 14, 28);
  const pct = mainCount ? Math.round((landCount / mainCount) * 100) : 0;
  const diff = landCount - target;
  // La formula tende a stare un po' alta: una o due terre in meno vanno ancora bene.
  const landVerdict: Verdict = diff >= -2 && diff <= 1 ? "good" : "warn";
  const why =
    `CMC medio ${avgCmc.toFixed(2)}` +
    (cheap > 0 ? `, ${cheap} magie economiche di pesca/mana` : "");
  items.push({
    label: "Terre",
    value: `${landCount} (${pct}%)`,
    verdict: landVerdict,
    note:
      landVerdict === "good"
        ? `giuste: ~${target} consigliate (${why})`
        : diff < 0
          ? `poche: ~${target} consigliate (${why})`
          : `troppe: ~${target} consigliate (${why})`,
  });

  // 3) Mano iniziale (7 carte): probabilità di avere 2, 3 o 4 terre.
  // In Commander il comandante non sta nel grimorio: si pesca dalle altre 99.
  const inZone = commander ? main.filter((c) => c.commander).reduce((s, c) => s + c.qty, 0) : 0;
  const libCount = mainCount - inZone;
  const keep = [2, 3, 4].reduce((s, k) => s + hyp(libCount, landCount, 7, k), 0);
  const screw = [0, 1].reduce((s, k) => s + hyp(libCount, landCount, 7, k), 0);
  const flood = Math.max(0, 1 - keep - screw);
  items.push({
    label: "Mano iniziale con 2-4 terre",
    value: `${Math.round(keep * 100)}%`,
    verdict: keep >= 0.7 ? "good" : "warn",
    note: `0-1 terre ${Math.round(screw * 100)}% · 5 o più terre ${Math.round(flood * 100)}%`,
  });

  // 4) Bilancio fonti/richieste per colore.
  // Fonte = terra la cui identità colore include quel colore (proxy: le terre
  // non hanno `colors`, ma l'identità riflette bene ciò che producono).
  for (const col of ["W", "U", "B", "R", "G"] as Color[]) {
    const demand = spells
      .filter((c) => (c.colors ?? []).includes(col))
      .reduce((s, c) => s + c.qty, 0);
    if (demand === 0) continue;
    // Fonte = terra che produce quel colore (dati Scryfall); per i mazzi
    // salvati prima, l'identità di colore della terra.
    const sources = lands
      .filter((c) =>
        c.producedMana?.length ? c.producedMana.includes(col) : (c.colorIdentity ?? []).includes(col),
      )
      .reduce((s, c) => s + c.qty, 0);
    // Regola pratica: servono ~ demand/2 fonti (min 8-10 su 60 per un colore
    // molto richiesto). Segnaliamo se le fonti sono chiaramente sotto.
    const wantSources = clamp(Math.round(demand * 0.6) + 5, 6, landCount || 6);
    const ok = sources >= Math.min(wantSources, Math.round(landCount * 0.45));
    items.push({
      label: `Fonti ${COLOR_NAME[col]}`,
      value: `${sources} per ${demand} magie`,
      verdict: ok ? "good" : "warn",
      note: ok ? "sufficienti" : "poche fonti per la domanda",
    });
  }

  return { items, empty: false };
}

// --- Terre e curva di mana ------------------------------------------------------
//
// Se il numero di terre è giusto dipende dalla curva: quanto costano le magie
// e a che turno le vuoi lanciare. Per ogni costo importante calcoliamo la
// probabilità di avere abbastanza terre in tempo (ipergeometrica), e la
// confrontiamo con quella che avrebbe lo stesso mazzo con le terre consigliate
// dalla formula di Karsten.

export interface CurveDrop {
  /** Turno (= terre che servono). */
  turn: number;
  /** Magie del main con quel costo (l'ultima riga conta anche quelle più care). */
  spells: number;
  play: number;
  draw: number;
  /** Stessa probabilità con le terre consigliate (in gioco per primo). */
  playTarget: number;
  verdict: Verdict;
  /** Riga del comandante (Commander). */
  commander?: string;
}

export interface LandCurve {
  empty: boolean;
  lands: number;
  target: number;
  /** Intervallo considerato giusto (la formula sta un po' alta). */
  min: number;
  max: number;
  verdict: Verdict;
  /** Frase riassuntiva. */
  summary: string;
  avgCmc: number;
  /** Costo "di punta": il 90% delle magie costa questo o meno. */
  top: number;
  buckets: { label: string; count: number }[];
  drops: CurveDrop[];
  /** Acceleratori economici (costo ≤ 2 che danno mana o pescano). */
  cheap: number;
  /** Magie da 5 o più. */
  heavy: number;
  /** Libreria da cui si pesca (Commander: senza comandante). */
  library: number;
  tips: string[];
}

function atLeast(N: number, L: number, draw: number, k: number): number {
  let p = 0;
  for (let i = k; i <= Math.min(draw, L); i++) p += hyp(N, L, draw, i);
  return Math.min(1, p);
}

/** Terre consigliate (formula di Karsten), come nell'analisi qui sotto. */
export function recommendedLands(deck: SavedDeck): { target: number; avgCmc: number; cheap: number } {
  const main = deck.cards.filter((c) => c.board === "main");
  const mainCount = main.reduce((s, c) => s + c.qty, 0);
  const spells = main.filter((c) => !c.isLand);
  const spellCount = spells.reduce((s, c) => s + c.qty, 0);
  const commander = deck.format === "commander";
  const avgCmc = spellCount ? spells.reduce((s, c) => s + c.cmc * c.qty, 0) / spellCount : 0;
  const cheap = spells.filter((c) => c.drawRamp).reduce((s, c) => s + c.qty, 0);
  const raw = commander
    ? 31.42 + 3.13 * avgCmc - 0.28 * cheap
    : (19.59 + 1.9 * avgCmc - 0.28 * cheap) *
      (deck.format === "limited" ? mainCount / 60 : Math.max(1, mainCount / 60));
  const target = commander ? clamp(Math.round(raw), 30, 42) : clamp(Math.round(raw), deck.format === "limited" ? 14 : 14, 28);
  return { target, avgCmc, cheap };
}

export function landCurve(deck: SavedDeck): LandCurve {
  const main = deck.cards.filter((c) => c.board === "main");
  const commander = deck.format === "commander";
  const cmdCards = commander ? main.filter((c) => c.commander) : [];
  const lib = main.filter((c) => !(commander && c.commander));
  const library = lib.reduce((s, c) => s + c.qty, 0);
  const lands = lib.filter((c) => c.isLand).reduce((s, c) => s + c.qty, 0);
  const spells = lib.filter((c) => !c.isLand);
  const spellCount = spells.reduce((s, c) => s + c.qty, 0);
  const { target, avgCmc, cheap } = recommendedLands(deck);
  const min = target - 2;
  const max = target + 1;
  const empty = library < 7 || spellCount === 0;

  const costs: number[] = [];
  for (const c of spells) for (let i = 0; i < c.qty; i++) costs.push(Math.floor(c.cmc));
  costs.sort((a, b) => a - b);
  const top = costs.length ? clamp(costs[Math.min(costs.length - 1, Math.floor(costs.length * 0.9))], 1, 7) : 0;
  const heavy = costs.filter((c) => c >= 5).length;
  const buckets = [
    { label: "0-1", count: costs.filter((c) => c <= 1).length },
    { label: "2", count: costs.filter((c) => c === 2).length },
    { label: "3", count: costs.filter((c) => c === 3).length },
    { label: "4", count: costs.filter((c) => c === 4).length },
    { label: "5", count: costs.filter((c) => c === 5).length },
    { label: "6+", count: costs.filter((c) => c >= 6).length },
  ];

  // Turni da controllare: 2, 3, 4 e il costo di punta (se più alto), solo se ci sono magie con quel costo.
  const turns = [...new Set([2, 3, 4, top].filter((t) => t >= 2 && t <= 7))].sort((a, b) => a - b);
  // Il "Terre consigliate" con la stessa libreria: si scambiano magie con terre.
  const tLands = clamp(target, 0, library);
  const verdictOf = (p: number, ref: number): Verdict => (p >= ref - 0.05 ? "good" : "warn");
  const drops: CurveDrop[] = [];
  for (const t of turns) {
    const n = t === turns[turns.length - 1] ? costs.filter((c) => c >= t).length : costs.filter((c) => c === t).length;
    if (!n && t > 2) continue;
    const play = atLeast(library, lands, 7 + t - 1, t);
    const draw = atLeast(library, lands, 7 + t, t);
    const playTarget = atLeast(library, tLands, 7 + t - 1, t);
    drops.push({ turn: t, spells: n, play, draw, playTarget, verdict: verdictOf(play, playTarget) });
  }
  for (const c of cmdCards) {
    const t = Math.max(1, Math.floor(c.cmc));
    const play = atLeast(library, lands, 7 + t - 1, t);
    drops.push({
      turn: t,
      spells: 1,
      play,
      draw: atLeast(library, lands, 7 + t, t),
      playTarget: atLeast(library, tLands, 7 + t - 1, t),
      verdict: verdictOf(play, atLeast(library, tLands, 7 + t - 1, t)),
      commander: c.printedName ?? c.name,
    });
  }

  const verdict: Verdict = lands >= min && lands <= max ? "good" : "warn";
  const avgIt = avgCmc.toFixed(2).replace(".", ",");
  const avgEn = avgCmc.toFixed(2);
  const summary =
    lands < min
      ? tr(
          `Poche terre: ${lands}, ne consiglio ~${target} per questa curva (costo medio ${avgIt}).`,
          `Too few lands: ${lands}, I suggest ~${target} for this curve (average cost ${avgEn}).`,
        )
      : lands > max
        ? tr(
            `Troppe terre: ${lands}, ne bastano ~${target} per questa curva (costo medio ${avgIt}).`,
            `Too many lands: ${lands}, ~${target} are enough for this curve (average cost ${avgEn}).`,
          )
        : tr(
            `Terre giuste: ${lands} per questa curva (consigliate ~${target}, va bene da ${min} a ${max}).`,
            `Right number of lands: ${lands} for this curve (suggested ~${target}, ${min} to ${max} is fine).`,
          );

  const tips: string[] = [];
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const topDrop = drops.filter((d) => !d.commander).slice(-1)[0];
  if (topDrop && topDrop.turn >= 4 && topDrop.verdict === "warn")
    tips.push(
      tr(
        `Le magie da ${topDrop.turn}${topDrop.turn === turns[turns.length - 1] ? " o più" : ""} arrivano in curva solo nel ${pct(topDrop.play)} delle partite: aggiungi terre o acceleratori, oppure abbassa la curva.`,
        `Spells costing ${topDrop.turn}${topDrop.turn === turns[turns.length - 1] ? " or more" : ""} are on curve in only ${pct(topDrop.play)} of games: add lands or ramp, or lower the curve.`,
      ),
    );
  if (lands > max && costs.filter((c) => c <= 2).length >= spellCount * 0.5)
    tips.push(
      tr(
        "Curva bassa: con meno terre peschi più magie nei turni avanzati (rischio di \"flood\").",
        "Low curve: with fewer lands you draw more spells in the late game (less \"flood\").",
      ),
    );
  if (heavy >= Math.max(4, spellCount * 0.2) && cheap < 4 && !commander)
    tips.push(
      tr(
        `${heavy} magie da 5 o più con pochi acceleratori: valuta qualche ramp o pescata economica.`,
        `${heavy} spells costing 5 or more with little acceleration: consider some ramp or cheap card draw.`,
      ),
    );
  const rocks = spells.filter((c) => (c.producedMana?.length ?? 0) > 0 && c.cmc <= 3).reduce((s, c) => s + c.qty, 0);
  if (commander && rocks < 6)
    tips.push(
      tr(
        `In Commander di solito si giocano 8-12 ramp: hai ${rocks} mana rock/creature che danno mana fino a costo 3 (più le magie che cercano terre).`,
        `Commander decks usually run 8-12 ramp pieces: you have ${rocks} mana rocks/creatures costing up to 3 (plus spells that fetch lands).`,
      ),
    );
  if (cheap > 0)
    tips.push(
      tr(
        `${cheap} magie economiche di pesca/mana contano come mezza terra nella formula.`,
        `${cheap} cheap draw/mana spells count as half a land in the formula.`,
      ),
    );

  return { empty, lands, target, min, max, verdict, summary, avgCmc, top, buckets, drops, cheap, heavy, library, tips };
}

const COLOR_NAME: Record<Color, string> = {
  W: "bianche",
  U: "blu",
  B: "nere",
  R: "rosse",
  G: "verdi",
};

export interface LegalityIssue {
  level: "error" | "warn";
  text: string;
}

function isBasicLand(c: DeckCard): boolean {
  return c.typeLine.toLowerCase().includes("basic");
}

export function legalityIssues(deck: SavedDeck): LegalityIssue[] {
  const issues: LegalityIssue[] = [];
  const f: Format = deck.format;
  const main = deck.cards.filter((c) => c.board === "main");
  const side = deck.cards.filter((c) => c.board === "side");
  const mainCount = main.reduce((s, c) => s + c.qty, 0);
  const sideCount = side.reduce((s, c) => s + c.qty, 0);

  // Limited (sealed/draft): conta solo il minimo di 40 carte.
  if (f === "limited") {
    if (mainCount < 40)
      issues.push({
        level: mainCount === 0 ? "warn" : "error",
        text: `Il main deve avere almeno 40 carte (ora ${mainCount}).`,
      });
    return issues;
  }

  // Legalità delle singole carte nel formato (la maybeboard non conta).
  const played = [...main, ...side];
  for (const c of played) {
    const status = c.legalities?.[f];
    if (status === "banned")
      issues.push({ level: "error", text: `${c.name}: bandita in ${f}.` });
    else if (status === "not_legal")
      issues.push({ level: "error", text: `${c.name}: non legale in ${f}.` });
    else if (status === "restricted")
      issues.push({ level: "warn", text: `${c.name}: ristretta (max 1) in ${f}.` });
  }

  // Limiti di copie.
  const singleton = f === "commander";
  const maxCopies = singleton ? 1 : 4;
  const totals = new Map<string, number>();
  for (const c of played) {
    if (isBasicLand(c)) continue;
    totals.set(c.name, (totals.get(c.name) ?? 0) + c.qty);
  }
  for (const [name, n] of totals) {
    if (n > maxCopies)
      issues.push({
        level: "error",
        text: `${name}: ${n} copie (max ${maxCopies} in ${f}).`,
      });
  }

  // Dimensioni del mazzo.
  if (f === "commander") {
    if (mainCount !== 100)
      issues.push({
        level: mainCount === 0 ? "warn" : "error",
        text: `Commander richiede 100 carte nel main (ora ${mainCount}).`,
      });
    const cmds = main.filter((c) => c.commander);
    if (cmds.length === 0 && mainCount > 0)
      issues.push({ level: "warn", text: "Manca il comandante: sceglilo in cima alla scheda Carte." });
    if (cmds.length > 0) {
      // Identità di colore: nessuna carta fuori dai colori del comandante.
      const allowed = new Set(cmds.flatMap((c) => c.colorIdentity ?? []));
      for (const c of [...main, ...side]) {
        if (c.commander) continue;
        const out = (c.colorIdentity ?? []).filter((col) => !allowed.has(col));
        if (out.length)
          issues.push({
            level: "error",
            text: `${c.name}: fuori dall'identità di colore del comandante (${out.join("")}).`,
          });
      }
    }
  } else {
    if (mainCount < 60)
      issues.push({
        level: mainCount === 0 ? "warn" : "error",
        text: `Il main deve avere almeno 60 carte (ora ${mainCount}).`,
      });
    if (sideCount > 15)
      issues.push({
        level: "error",
        text: `Il sideboard può avere al massimo 15 carte (ora ${sideCount}).`,
      });
  }

  return issues;
}

// --- Grafici della scheda Statistiche ---------------------------------------

export const CURVE_KEYS = ["0", "1", "2", "3", "4", "5", "6", "7+"] as const;

/** Gruppo per colorare la curva: un colore, multicolore o incolore. */
export type ColorGroup = Color | "M" | "C";
export const COLOR_GROUPS: ColorGroup[] = ["W", "U", "B", "R", "G", "M", "C"];

export interface StackedBucket {
  label: string;
  total: number;
  parts: { key: string; count: number }[];
}

function curveKey(cmc: number): string {
  return cmc >= 7 ? "7+" : String(Math.floor(cmc));
}

/**
 * Curva delle magie del main, divisa per colore (W…G, multicolore, incolore)
 * oppure per tipo principale (creature, istantanei…).
 */
export function stackedCurve(deck: SavedDeck, by: "color" | "type"): StackedBucket[] {
  const spells = deck.cards.filter((c) => c.board === "main" && !c.isLand);
  return CURVE_KEYS.map((label) => {
    const m = new Map<string, number>();
    for (const c of spells) {
      if (curveKey(c.cmc) !== label) continue;
      const key =
        by === "type"
          ? primaryType(c)
          : (c.colors?.length ?? 0) > 1
            ? "M"
            : (c.colors?.[0] ?? "C");
      m.set(key, (m.get(key) ?? 0) + c.qty);
    }
    const order: string[] = by === "type" ? TYPE_ORDER : COLOR_GROUPS;
    const parts = order.filter((k) => m.has(k)).map((k) => ({ key: k, count: m.get(k)! }));
    return { label, total: parts.reduce((s, p) => s + p.count, 0), parts };
  });
}

export function typeLabel(t: string): string {
  return TYPE_LABEL[t as CardCategory] ?? t;
}

/** Somma dei costi di mana (CMC) delle magie del main. */
export function totalManaValue(deck: SavedDeck): number {
  return deck.cards
    .filter((c) => c.board === "main" && !c.isLand)
    .reduce((s, c) => s + c.cmc * c.qty, 0);
}

/**
 * Simboli di mana nei costi delle magie del main, per colore (un ibrido conta
 * per entrambi i colori). `generic` = mana generico (numeri).
 */
export function costPips(deck: SavedDeck): { colors: Record<Color, number>; generic: number } {
  const colors: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  let generic = 0;
  for (const c of deck.cards) {
    if (c.board !== "main" || c.isLand || !c.manaCost) continue;
    // Solo la prima faccia delle carte doppie.
    const cost = c.manaCost.split(" // ")[0];
    for (const tok of cost.match(/\{[^}]+\}/g) ?? []) {
      const sym = tok.slice(1, -1).toUpperCase();
      if (/^\d+$/.test(sym)) {
        generic += parseInt(sym, 10) * c.qty;
        continue;
      }
      for (const col of ["W", "U", "B", "R", "G"] as Color[])
        if (sym.split("/").includes(col)) colors[col] += c.qty;
    }
  }
  return { colors, generic };
}

/** Fonti di mana del main per colore: copie che producono quel colore (C = incolore). */
export function manaProduction(deck: SavedDeck): Record<Color | "C", number> {
  const out: Record<Color | "C", number> = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
  for (const c of deck.cards) {
    if (c.board !== "main") continue;
    const prod = c.producedMana ?? [];
    if (prod.length === 0) {
      // Dati vecchi senza produzione: per le terre si usa l'identità di colore.
      if (c.isLand && c.producedMana === undefined)
        for (const col of c.colorIdentity ?? []) out[col] += c.qty;
      continue;
    }
    for (const col of prod) {
      if (col in out) out[col as Color | "C"] += c.qty;
    }
  }
  return out;
}

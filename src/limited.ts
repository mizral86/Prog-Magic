// Limited: buste virtuali (Sealed) e Draft contro bot.
//
// Le carte di un'edizione arrivano da Scryfall (solo quelle che escono nelle
// buste, "is:booster"). Le buste seguono la struttura reale:
// - Play Booster (dal 2024, Karlov Manor in poi): 14 carte = 7 comuni,
//   3 non comuni, 1 rara/mitica, 1 jolly (qualsiasi rarità), 1 foil
//   (qualsiasi rarità), 1 terra;
// - Draft Booster (edizioni precedenti): 14 carte giocabili = 10 comuni,
//   3 non comuni, 1 rara/mitica (la terra base non si conta).
// Le probabilità delle rarità sono quelle pubblicate da Wizards, arrotondate.
//
// I bot del draft scelgono con un punteggio: forza della carta (il voto di
// 17lands quando c'è, src/limitedRatings.ts, altrimenti una stima da rarità,
// rimozioni, creature efficienti) + quanto è nei colori che stanno già prendendo. Tutto resta in questo browser (chiavi "mm.*", non sincronizzate).

import { Color, COLORS } from "./types";
import { loadRatings, PickNote, statsOf } from "./limitedRatings";

const SEARCH_URL = "https://api.scryfall.com/cards/search";

/** Carta del Limited: dati minimi per mostrarla, sceglierla e salvarla. */
export interface LCard {
  /** ID Scryfall della stampa. */
  id: string;
  name: string;
  manaCost: string;
  cmc: number;
  typeLine: string;
  colors: Color[];
  rarity: "common" | "uncommon" | "rare" | "mythic" | "special";
  img?: string;
  imgLarge?: string;
  /** Punteggio di forza (circa 1-5), usato dai bot e dai suggerimenti. */
  score: number;
  isLand: boolean;
  isBasic: boolean;
  isCreature: boolean;
  /** Colori che la terra produce (per le terre doppie). */
  produces?: Color[];
}

/** Copia di una carta in una busta (la stessa carta può uscire due volte). */
export interface PackCard extends LCard {
  /** Chiave unica della copia. */
  uid: string;
  foil?: boolean;
  /** Slot jolly (rarità a sorpresa). */
  wild?: boolean;
}

export interface LimitedSet {
  code: string;
  name: string;
  released?: string;
  iconUrl?: string;
}

// --- Edizioni ----------------------------------------------------------------

const DRAFTABLE = new Set(["expansion", "core", "draft_innovation", "masters"]);

/** Edizioni con buste (dalla più recente), già uscite. */
export async function getLimitedSets(): Promise<LimitedSet[]> {
  const res = await fetch("https://api.scryfall.com/sets", { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Scryfall ha risposto ${res.status}. Riprova tra poco.`);
  const json = (await res.json()) as {
    data: {
      code: string;
      name: string;
      released_at?: string;
      card_count: number;
      icon_svg_uri?: string;
      set_type?: string;
      digital?: boolean;
    }[];
  };
  const today = new Date().toISOString().slice(0, 10);
  return json.data
    .filter(
      (s) =>
        DRAFTABLE.has(s.set_type ?? "") &&
        !s.digital &&
        s.card_count >= 100 &&
        (s.released_at ?? "9999") <= today,
    )
    .sort((a, b) => (b.released_at ?? "").localeCompare(a.released_at ?? ""))
    .map((s) => ({ code: s.code, name: s.name, released: s.released_at, iconUrl: s.icon_svg_uri }));
}

/** Play Booster (14 carte con jolly e foil) dalle edizioni di febbraio 2024 in poi. */
export function isPlayBoosterEra(set: LimitedSet): boolean {
  return (set.released ?? "") >= "2024-02-01";
}

// --- Carte dell'edizione -----------------------------------------------------

interface ScryLite {
  id: string;
  name: string;
  mana_cost?: string;
  cmc?: number;
  type_line?: string;
  colors?: string[];
  rarity?: string;
  oracle_text?: string;
  power?: string;
  toughness?: string;
  keywords?: string[];
  produced_mana?: string[];
  collector_number?: string;
  image_uris?: { normal?: string; large?: string };
  card_faces?: {
    mana_cost?: string;
    type_line?: string;
    oracle_text?: string;
    colors?: string[];
    power?: string;
    toughness?: string;
    image_uris?: { normal?: string; large?: string };
  }[];
}

const REMOVAL =
  /(destroy|exile) target (creature|nonland permanent|permanent|artifact or creature|creature or)|deals? (\d+|x) damage to (any target|target creature|target attacking|each creature|target player or planeswalker)|target creature gets -\d+\/-\d+|fights? (target|another|up to)|target creature an opponent controls gets -|can't attack or block|return target (creature|nonland permanent) to its owner's hand/i;

/** Forza approssimata di una carta nel Limited (non c'è un dato ufficiale). */
export function rateCard(c: {
  rarity: string;
  typeLine: string;
  text: string;
  cmc: number;
  colors: string[];
  power?: number;
  toughness?: number;
  keywords: string[];
}): number {
  const t = c.typeLine.toLowerCase();
  if (t.includes("basic")) return 0;
  let s =
    c.rarity === "mythic" ? 3.4 : c.rarity === "rare" ? 3.1 : c.rarity === "uncommon" ? 2.4 : 1.7;
  if (t.includes("land")) return Math.min(s, 1.4);
  if (REMOVAL.test(c.text)) s += 0.9;
  if (t.includes("creature")) {
    const body = (c.power ?? 0) + (c.toughness ?? 0);
    if (c.cmc > 0 && body / c.cmc >= 2.2) s += 0.3;
    if (c.cmc >= 2 && c.cmc <= 4) s += 0.15;
  }
  const kw = c.keywords.map((k) => k.toLowerCase());
  if (kw.includes("flying")) s += 0.3;
  if (kw.some((k) => ["deathtouch", "lifelink", "menace", "trample", "ward"].includes(k))) s += 0.1;
  if (/draw (a|two) cards?/i.test(c.text)) s += 0.2;
  if (c.cmc >= 7) s -= 0.4;
  if (c.colors.length >= 2) s -= 0.15; // più difficile da giocare
  if (!t.includes("creature") && /^aura|aura —/.test(t) && !REMOVAL.test(c.text)) s -= 0.3;
  return Math.round(s * 100) / 100;
}

function num(v?: string): number | undefined {
  if (v == null) return undefined;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : 0;
}

function toLCard(c: ScryLite): LCard {
  const f = c.card_faces?.[0];
  const typeLine = c.type_line ?? f?.type_line ?? "";
  const colors = (c.colors ?? f?.colors ?? []).filter((x): x is Color =>
    (COLORS as string[]).includes(x),
  );
  const text = c.oracle_text ?? c.card_faces?.map((x) => x.oracle_text ?? "").join("\n") ?? "";
  const rarity = (["common", "uncommon", "rare", "mythic"].includes(c.rarity ?? "")
    ? c.rarity
    : "special") as LCard["rarity"];
  const tl = typeLine.toLowerCase();
  const cmc = c.cmc ?? 0;
  const produces = (c.produced_mana ?? []).filter((x): x is Color => (COLORS as string[]).includes(x));
  return {
    id: c.id,
    name: c.name,
    manaCost: c.mana_cost ?? f?.mana_cost ?? "",
    cmc,
    typeLine,
    colors,
    rarity,
    img: c.image_uris?.normal ?? f?.image_uris?.normal,
    imgLarge: c.image_uris?.large ?? f?.image_uris?.large,
    isLand: tl.includes("land"),
    isBasic: tl.includes("basic") && tl.includes("land"),
    isCreature: tl.includes("creature"),
    produces: tl.includes("land") && produces.length ? produces : undefined,
    score: rateCard({
      rarity: c.rarity ?? "common",
      typeLine,
      text,
      cmc,
      colors,
      power: num(c.power ?? f?.power),
      toughness: num(c.toughness ?? f?.toughness),
      keywords: c.keywords ?? [],
    }),
  };
}

export interface SetPool {
  set: LimitedSet;
  common: LCard[];
  uncommon: LCard[];
  rare: LCard[];
  mythic: LCard[];
  /** Terre per lo slot terra (comuni non base + base). */
  lands: LCard[];
  basics: LCard[];
}

const poolCache = new Map<string, Promise<SetPool>>();

async function searchAll(q: string): Promise<ScryLite[]> {
  let next: string | null = `${SEARCH_URL}?q=${encodeURIComponent(q)}&order=set&dir=asc&unique=cards`;
  const out: ScryLite[] = [];
  let guard = 0;
  while (next && guard < 10) {
    const res: Response = await fetch(next, { headers: { Accept: "application/json" } });
    if (res.status === 404) break;
    if (!res.ok) throw new Error(`Scryfall ha risposto ${res.status}. Riprova tra poco.`);
    const json = (await res.json()) as { data: ScryLite[]; has_more?: boolean; next_page?: string };
    out.push(...(json.data ?? []));
    next = json.has_more ? json.next_page ?? null : null;
    guard++;
    if (next) await new Promise((r) => setTimeout(r, 100));
  }
  return out;
}

/** Carte delle buste di un'edizione, divise per rarità (in memoria per la sessione). */
export function loadSetPool(set: LimitedSet): Promise<SetPool> {
  const hit = poolCache.get(set.code);
  if (hit) return hit;
  const p = (async () => {
    let raw = await searchAll(`e:${set.code} is:booster`);
    if (raw.length < 60) raw = await searchAll(`e:${set.code} -is:promo -is:digital`);
    // Le basi a volte non sono "is:booster": le cerco a parte se mancano.
    if (!raw.some((c) => /basic/i.test(c.type_line ?? ""))) {
      raw = raw.concat(await searchAll(`e:${set.code} t:basic`).catch(() => []));
    }
    const cards = raw.map(toLCard);
    // Voti veri da 17lands (se l'edizione li ha): li usano bot e consigli.
    const ratings = await loadRatings(set.code);
    const f = ratings?.formats.draft ?? ratings?.formats.sealed;
    if (f)
      for (const c of cards) {
        const st = statsOf(f, c.name);
        if (st?.s != null && !c.isBasic) c.score = st.s;
      }
    const pool: SetPool = { set, common: [], uncommon: [], rare: [], mythic: [], lands: [], basics: [] };
    const playEra = isPlayBoosterEra(set);
    for (const c of cards) {
      if (c.isBasic) {
        if (!pool.basics.some((b) => b.name === c.name)) pool.basics.push(c);
        continue;
      }
      if (playEra && c.isLand && c.rarity === "common") {
        pool.lands.push(c);
        continue;
      }
      if (c.rarity === "special") continue;
      pool[c.rarity].push(c);
    }
    if (!pool.mythic.length) pool.mythic = pool.rare;
    if (pool.common.length < 10 || pool.uncommon.length < 3 || !pool.rare.length)
      throw new Error("Questa edizione non ha abbastanza carte per fare le buste.");
    return pool;
  })();
  poolCache.set(set.code, p);
  p.catch(() => poolCache.delete(set.code));
  return p;
}

// --- Buste -------------------------------------------------------------------

let uidN = 0;
function copy(c: LCard, extra?: Partial<PackCard>): PackCard {
  uidN++;
  return { ...c, uid: `${c.id}#${Date.now().toString(36)}${uidN}`, ...extra };
}

function pickFrom<T>(arr: T[], rnd: () => number): T {
  return arr[Math.floor(rnd() * arr.length)];
}

/** Estrae `n` carte diverse tra loro (come nei fogli di stampa). */
function distinct(arr: LCard[], n: number, rnd: () => number, avoid: Set<string>): LCard[] {
  const out: LCard[] = [];
  let guard = 0;
  while (out.length < n && guard < 200) {
    guard++;
    const c = pickFrom(arr, rnd);
    if (avoid.has(c.id) && guard < 150) continue;
    avoid.add(c.id);
    out.push(c);
  }
  return out;
}

function byRarity(pool: SetPool, r: number): LCard[] {
  // r: numero tra 0 e 1 già confrontato con le soglie dal chiamante
  return r === 0 ? pool.common : r === 1 ? pool.uncommon : r === 2 ? pool.rare : pool.mythic;
}

function rollRarity(rnd: () => number, odds: [number, number, number, number]): number {
  let x = rnd();
  for (let i = 0; i < 4; i++) {
    if (x < odds[i]) return i;
    x -= odds[i];
  }
  return 0;
}

const MYTHIC_PLAY = 1 / 7.4; // ~13,5% nelle Play Booster
const MYTHIC_DRAFT = 1 / 8;

/** Una busta: le comuni prima, la rara in fondo (come quando la apri). */
export function makePack(pool: SetPool, rnd: () => number = Math.random): PackCard[] {
  const avoid = new Set<string>();
  const out: PackCard[] = [];
  const play = isPlayBoosterEra(pool.set);
  const rareCard = () =>
    rnd() < (play ? MYTHIC_PLAY : MYTHIC_DRAFT) ? pickFrom(pool.mythic, rnd) : pickFrom(pool.rare, rnd);
  if (play) {
    for (const c of distinct(pool.common, 7, rnd, avoid)) out.push(copy(c));
    for (const c of distinct(pool.uncommon, 3, rnd, avoid)) out.push(copy(c));
    const land = pool.lands.length && rnd() < 0.5 ? pickFrom(pool.lands, rnd) : pool.basics.length ? pickFrom(pool.basics, rnd) : null;
    if (land) out.push(copy(land));
    // Jolly non foil e foil: comuni più probabili, ma può uscire di tutto.
    const w = rollRarity(rnd, [0.5, 0.33, 0.145, 0.025]);
    out.push(copy(pickFrom(byRarity(pool, w), rnd), { wild: true }));
    const f = rollRarity(rnd, [0.65, 0.27, 0.07, 0.01]);
    out.push(copy(pickFrom(byRarity(pool, f), rnd), { foil: true }));
    out.push(copy(rareCard()));
  } else {
    for (const c of distinct(pool.common, 10, rnd, avoid)) out.push(copy(c));
    for (const c of distinct(pool.uncommon, 3, rnd, avoid)) out.push(copy(c));
    out.push(copy(rareCard()));
  }
  return out;
}

// --- Bot del draft -------------------------------------------------------------

/** Peso dei colori nelle scelte di un giocatore (somma dei punteggi). */
export function colorWeights(picks: LCard[]): Record<Color, number> {
  const w: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  for (const c of picks) {
    if (c.isLand) continue;
    for (const col of c.colors) w[col] += Math.max(0.5, c.score - 1) / c.colors.length;
  }
  return w;
}

/** I due colori principali (in ordine), solo se pesano abbastanza. */
export function mainColors(picks: LCard[], min = 1): Color[] {
  const w = colorWeights(picks);
  return COLORS.filter((c) => w[c] >= min)
    .sort((a, b) => w[b] - w[a])
    .slice(0, 2);
}

/** Punteggio di una carta per chi ha già queste scelte. */
export function pickValue(card: LCard, picks: LCard[]): number {
  let v = card.score;
  const n = picks.length;
  if (n < 3 || card.colors.length === 0) return v + (card.colors.length === 0 && !card.isLand ? 0.2 : 0);
  const top = mainColors(picks, 0.1);
  const inColors = card.colors.every((c) => top.includes(c));
  const commit = Math.min(1, n / 12); // più scelte = più fedele ai colori
  if (inColors) v += 1.2 * commit;
  else v -= 1.0 * commit * card.colors.filter((c) => !top.includes(c)).length;
  return v;
}

/** Scelta di un bot: la carta con il valore più alto, con un filo di casualità. */
export function botPick(pack: PackCard[], picks: LCard[], rnd: () => number = Math.random): number {
  let best = 0;
  let bestV = -Infinity;
  pack.forEach((c, i) => {
    const v = pickValue(c, picks) + (rnd() - 0.5) * 0.5;
    if (v > bestV) {
      bestV = v;
      best = i;
    }
  });
  return best;
}

// --- Stato del draft ---------------------------------------------------------

export const SEATS = 8;
export const ROUNDS = 3;

export interface DraftState {
  id: string;
  set: LimitedSet;
  round: number; // 0..2
  pick: number; // 0.. nella busta
  packSize: number;
  /** Busta che ogni posto ha in mano adesso (0 = tu). */
  hands: PackCard[][];
  /** Buste ancora chiuse: [round][posto]. */
  sealed: PackCard[][][];
  picks: PackCard[][];
  /** Carte buone viste per colore (per il consiglio "colore aperto"). */
  seen: Record<Color, number>;
  startedAt: number;
}

export function newDraft(pool: SetPool, rnd: () => number = Math.random): DraftState {
  const sealed: PackCard[][][] = [];
  for (let r = 0; r < ROUNDS; r++) {
    const row: PackCard[][] = [];
    for (let s = 0; s < SEATS; s++) row.push(makePack(pool, rnd));
    sealed.push(row);
  }
  const hands = sealed[0];
  return {
    id: newId(),
    set: pool.set,
    round: 0,
    pick: 0,
    packSize: hands[0].length,
    hands,
    sealed: sealed.map((row, i) => (i === 0 ? [] : row)),
    picks: Array.from({ length: SEATS }, () => []),
    seen: { W: 0, U: 0, B: 0, R: 0, G: 0 },
    startedAt: Date.now(),
  };
}

/** Busta 1 e 3 passano a sinistra, la 2 a destra. */
export function passLeft(round: number): boolean {
  return round !== 1;
}

/**
 * Tu scegli la carta `idx`, i bot scelgono, le buste passano.
 * Restituisce il nuovo stato (`done` quando il draft è finito).
 */
export function draftPick(st: DraftState, idx: number, rnd: () => number = Math.random): DraftState & { done: boolean } {
  const choices: (number | null)[] = Array.from({ length: SEATS }, (_, s) => (s === 0 ? idx : null));
  return draftStep(st, choices, rnd);
}

/**
 * Un giro di scelte: per ogni posto l'indice della carta scelta, oppure null
 * (sceglie il bot). Poi le buste passano. Il consiglio sui colori liberi
 * (`seen`) riguarda il posto 0.
 */
export function draftStep(
  st: DraftState,
  choices: (number | null)[],
  rnd: () => number = Math.random,
): DraftState & { done: boolean } {
  const hands = st.hands.map((h) => h.slice());
  const picks = st.picks.map((p) => p.slice());
  for (let s = 0; s < SEATS; s++) {
    const want = choices[s];
    const i = want != null && want >= 0 && want < hands[s].length ? want : botPick(hands[s], picks[s], rnd);
    const [card] = hands[s].splice(i, 1);
    if (card) picks[s].push(card);
  }
  let round = st.round;
  let pick = st.pick + 1;
  let next: PackCard[][];
  let sealed = st.sealed;
  if (hands[0].length === 0) {
    round++;
    pick = 0;
    if (round >= ROUNDS) return { ...st, hands: [], picks, round, pick, done: true };
    next = st.sealed[round];
    sealed = st.sealed.map((row, i) => (i === round ? [] : row));
  } else {
    // Passa: a sinistra il posto s riceve la busta del posto s-1.
    const left = passLeft(round);
    next = hands.map((_, s) => hands[(s + (left ? SEATS - 1 : 1)) % SEATS]);
  }
  const seen = pick >= 3 ? addSeen(st.seen, next[0]) : { ...st.seen };
  return { ...st, hands: next, sealed, picks, seen, round, pick, done: false };
}

/** Consiglio: dalla quarta scelta, le carte buone che ti arrivano dicono quali colori sono liberi. */
export function addSeen(seen: Record<Color, number>, pack: LCard[]): Record<Color, number> {
  const out = { ...seen };
  for (const c of pack) {
    if (c.colors.length !== 1 || c.score < 2.2) continue;
    out[c.colors[0]] += c.score - 2;
  }
  return out;
}

/** Colore che sembra libero (ti arrivano carte buone), se è chiaro. */
export function openColor(st: { seen: Record<Color, number> }): Color | null {
  const best = COLORS.slice().sort((a, b) => st.seen[b] - st.seen[a]);
  const [a, b] = best;
  if (st.seen[a] < 1.5 || st.seen[a] < st.seen[b] * 1.3) return null;
  return a;
}

// --- Costruzione del mazzo -------------------------------------------------------

export type BasicCounts = Record<Color, number>;

export const BASIC_NAME: Record<Color, string> = {
  W: "Plains",
  U: "Island",
  B: "Swamp",
  R: "Mountain",
  G: "Forest",
};

/** Divide `total` terre base in proporzione ai simboli di mana delle magie. */
export function suggestLands(deck: LCard[], total = 17): BasicCounts {
  const pips: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  for (const c of deck) {
    if (c.isLand) continue;
    for (const m of c.manaCost.match(/\{[^}]+\}/g) ?? []) {
      for (const col of COLORS) if (m.includes(col)) pips[col] += 1;
    }
  }
  const nonBasicLands = deck.filter((c) => c.isLand && !c.isBasic).length;
  const n = Math.max(0, total - nonBasicLands);
  const sum = COLORS.reduce((s, c) => s + pips[c], 0);
  const out: BasicCounts = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  if (!sum) return out;
  const raw = COLORS.map((c) => ({ c, v: (pips[c] / sum) * n }));
  let used = 0;
  for (const r of raw) {
    out[r.c] = Math.floor(r.v);
    used += out[r.c];
  }
  raw.sort((a, b) => (b.v % 1) - (a.v % 1));
  for (const r of raw) {
    if (used >= n) break;
    if (r.v > 0) {
      out[r.c]++;
      used++;
    }
  }
  return out;
}

/**
 * Mazzo consigliato dal pool: i due colori più forti, 23 magie
 * (creature prima a parità di forza) e 17 terre.
 */
export function suggestDeck(pool: PackCard[]): { deck: string[]; lands: BasicCounts } {
  const playable = pool.filter((c) => !c.isBasic);
  const pairs: [Color, Color][] = [];
  for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) pairs.push([COLORS[i], COLORS[j]]);
  let best: { deck: PackCard[]; v: number } = { deck: [], v: -1 };
  for (const pair of pairs) {
    const fits = playable.filter((c) =>
      c.isLand
        ? !!c.produces && c.produces.every((x) => pair.includes(x)) && c.produces.length > 1
        : c.colors.every((x) => pair.includes(x)),
    );
    const spells = fits
      .filter((c) => !c.isLand)
      .sort((a, b) => b.score + (b.isCreature ? 0.1 : 0) - (a.score + (a.isCreature ? 0.1 : 0)))
      .slice(0, 23);
    const v = spells.reduce((s, c) => s + c.score, 0);
    if (v > best.v) {
      const duals = fits.filter((c) => c.isLand).slice(0, 2);
      best = { deck: [...spells, ...duals], v };
    }
  }
  // Pochi giocabili nei due colori: una terra in più (18), poi le migliori
  // carte incolori o di altri colori fino a 40.
  const deck = best.deck.slice();
  const core = best.deck.slice();
  const spellsIn = () => deck.filter((c) => !c.isLand).length;
  if (spellsIn() < 22) {
    const rest = playable
      .filter((c) => !c.isLand && !deck.includes(c))
      .sort((a, b) => (a.colors.length === 0 ? -1 : 0) - (b.colors.length === 0 ? -1 : 0) || b.score - a.score);
    deck.push(...rest.slice(0, 22 - spellsIn()));
  }
  const basics = Math.max(0, 40 - deck.length);
  const duals = core.filter((c) => c.isLand).length;
  const lands = suggestLands(core, basics + duals);
  return { deck: deck.map((c) => c.uid), lands };
}

// --- Pool salvati -------------------------------------------------------------

export interface SavedPool {
  id: string;
  kind: "sealed" | "draft";
  set: LimitedSet;
  createdAt: number;
  cards: PackCard[];
  /** uid delle carte messe nel mazzo. */
  deck: string[];
  lands: BasicCounts;
  /** Mazzo creato in Mazzi da questo pool. */
  deckId?: string;
  /** Le tue scelte del draft con il consiglio di quel momento (revisione). */
  review?: PickNote[];
}

const POOLS_KEY = "mm.limited.pools.v1";
const DRAFT_KEY = "mm.limited.draft.v1";
const MAX_POOLS = 12;

export function newId(): string {
  return Math.random().toString(36).slice(2, 9) + Date.now().toString(36);
}

/** Toglie i campi che si possono ricostruire, per occupare meno memoria. */
function slim(c: PackCard): PackCard {
  const { imgLarge: _drop, ...rest } = c;
  return rest;
}

export function loadPools(): SavedPool[] {
  try {
    const raw = localStorage.getItem(POOLS_KEY);
    return raw ? (JSON.parse(raw) as SavedPool[]) : [];
  } catch {
    return [];
  }
}

export function savePool(p: SavedPool): SavedPool[] {
  const list = loadPools().filter((x) => x.id !== p.id);
  list.unshift({ ...p, cards: p.cards.map(slim) });
  const trimmed = list.slice(0, MAX_POOLS);
  try {
    localStorage.setItem(POOLS_KEY, JSON.stringify(trimmed));
  } catch {
    /* memoria piena: il pool resta solo finché la pagina è aperta */
  }
  return trimmed;
}

export function deletePool(id: string): SavedPool[] {
  const list = loadPools().filter((x) => x.id !== id);
  try {
    localStorage.setItem(POOLS_KEY, JSON.stringify(list));
  } catch {
    /* ignora */
  }
  return list;
}

export function loadDraft(): DraftState | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    return raw ? (JSON.parse(raw) as DraftState) : null;
  } catch {
    return null;
  }
}

export function saveDraft(st: DraftState | null) {
  try {
    if (!st) localStorage.removeItem(DRAFT_KEY);
    else
      localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({
          ...st,
          hands: st.hands.map((h) => h.map(slim)),
          sealed: st.sealed.map((r) => r.map((h) => h.map(slim))),
          picks: st.picks.map((h) => h.map(slim)),
        }),
      );
  } catch {
    /* ignora */
  }
}

/** Immagine grande dall'immagine normale di Scryfall. */
export function largeImg(c: LCard): string | undefined {
  return c.imgLarge ?? c.img?.replace("/normal/", "/large/");
}

export const RARITY_IT: Record<string, string> = {
  common: "comune",
  uncommon: "non comune",
  rare: "rara",
  mythic: "mitica",
  special: "speciale",
};

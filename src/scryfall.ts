// Risoluzione delle carte tramite l'API pubblica di Scryfall.
// Usa l'endpoint /cards/collection (POST) che accetta fino a 75 identificatori
// per richiesta: molto più gentile del rate limit del lookup singolo.
//
// Docs: https://scryfall.com/docs/api/cards/collection

import { CardCategory, CardInfo, Color, COLORS, ManaAbility, TokenRef } from "./types";

const COLLECTION_URL = "https://api.scryfall.com/cards/collection";
const CHUNK = 75;

// Oggetto carta di Scryfall (solo i campi che ci servono).
const DOUBLE_FACED = new Set(["transform", "modal_dfc", "double_faced_token", "reversible_card"]);

interface ScryCardFace {
  name?: string;
  flavor_name?: string;
  mana_cost?: string;
  type_line?: string;
  oracle_text?: string;
  colors?: string[];
  power?: string;
  toughness?: string;
  loyalty?: string;
  image_uris?: ImageUris;
  artist?: string;
  flavor_text?: string;
}
type ImageUris = {
  normal?: string;
  small?: string;
  large?: string;
  png?: string;
  art_crop?: string;
};
interface ScryCard {
  id?: string;
  name: string;
  printed_name?: string; // nome stampato nelle carte non inglesi
  flavor_name?: string; // nome alternativo (Universes Beyond / Secret Lair)
  lang?: string;
  cmc?: number;
  mana_cost?: string;
  type_line?: string;
  oracle_text?: string;
  colors?: string[];
  color_identity?: string[];
  produced_mana?: string[];
  image_uris?: ImageUris;
  card_faces?: ScryCardFace[];
  /** Forma della carta: "transform", "modal_dfc" (bifronti), "split", "adventure"… */
  layout?: string;
  all_parts?: { id: string; component: string; name: string; type_line?: string }[];
  rarity?: string;
  set?: string;
  set_name?: string;
  collector_number?: string;
  released_at?: string;
  power?: string;
  toughness?: string;
  loyalty?: string;
  legalities?: Record<string, string>;
  artist?: string;
  flavor_text?: string;
  /** Carta della lista Game Changers dei Bracket Commander. */
  game_changer?: boolean;
  /** Posizione di popolarità su EDHREC (1 = la più giocata). */
  edhrec_rank?: number;
  prices?: {
    eur?: string | null;
    eur_foil?: string | null;
    usd?: string | null;
    usd_foil?: string | null;
    tix?: string | null;
  };
}

interface CollectionResponse {
  data: ScryCard[];
  not_found: { name?: string }[];
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function asColors(arr: string[] | undefined): Color[] {
  if (!arr) return [];
  return arr.filter((c): c is Color => (COLORS as string[]).includes(c));
}

function parsePips(manaCost: string): {
  pips: Partial<Record<Color, number>>;
  generic: number;
} {
  const pips: Partial<Record<Color, number>> = {};
  let generic = 0;
  const matches = manaCost.match(/\{([^}]+)\}/g) ?? [];
  for (const token of matches) {
    const sym = token.slice(1, -1); // rimuove le graffe
    if (/^\d+$/.test(sym)) {
      generic += parseInt(sym, 10);
    } else if ((COLORS as string[]).includes(sym)) {
      const c = sym as Color;
      pips[c] = (pips[c] ?? 0) + 1;
    } else if (sym.includes("/")) {
      // Simbolo ibrido (es. "R/G" o "2/W"): lo contiamo come 1 generico
      // (approssimazione: pagabile in modo flessibile).
      generic += 1;
    } else if (sym === "X" || sym === "Y" || sym === "Z") {
      // X vale 0 al lancio ai fini della curva.
    } else {
      generic += 1; // simboli speciali (Phyrexian, ecc.)
    }
  }
  return { pips, generic };
}

function categoriesFromTypeLine(typeLine: string): CardCategory[] {
  const t = typeLine.toLowerCase();
  const cats: CardCategory[] = [];
  if (t.includes("land")) cats.push("land");
  if (t.includes("creature")) cats.push("creature");
  if (t.includes("planeswalker")) cats.push("planeswalker");
  if (t.includes("instant")) cats.push("instant");
  if (t.includes("sorcery")) cats.push("sorcery");
  if (t.includes("artifact")) cats.push("artifact");
  if (t.includes("enchantment")) cats.push("enchantment");
  if (t.includes("battle")) cats.push("battle");
  if (cats.length === 0) cats.push("other");
  return cats;
}

function detectEntersTapped(card: ScryCard): boolean {
  const text = (
    card.oracle_text ??
    card.card_faces?.map((f) => f.oracle_text ?? "").join("\n") ??
    ""
  ).toLowerCase();
  // "enters tapped" o "enters the battlefield tapped", ma non se è condizionale
  // ("unless", "you may"): in quei casi assumiamo prudenzialmente NON tappata.
  if (!/enters (the battlefield )?tapped/.test(text)) return false;
  const idx = text.indexOf("tapped");
  const around = text.slice(Math.max(0, idx - 60), idx + 20);
  if (around.includes("unless") || around.includes("you may")) return false;
  return true;
}

// Quanti mana produce una clausola "add {...}".
function parseAddAmount(text: string): number {
  const m = text.match(/add ((?:\{[^}]+\}\s*)+)/);
  if (m) {
    const syms = m[1].match(/\{[^}]+\}/g);
    if (syms) return Math.min(3, syms.length);
  }
  if (/add three mana/.test(text)) return 3;
  if (/add two mana/.test(text)) return 2;
  return 1;
}

// Deduce l'eventuale abilità di mana (dork/rock/ramp) di una carta non-terra.
function deriveManaAbility(
  producedRaw: string[] | undefined,
  isLand: boolean,
  cats: CardCategory[],
  text: string,
): ManaAbility | undefined {
  if (isLand) return undefined;
  const isCreature = cats.includes("creature");
  const isArtifact = cats.includes("artifact");
  const produces = producedRaw ?? [];

  // Permanente che tappa per mana (mana dork / mana rock).
  if (
    (isCreature || isArtifact) &&
    produces.length > 0 &&
    /\{t\}/.test(text) &&
    /add (\{|one mana|two mana|three mana|that much)/.test(text)
  ) {
    return {
      kind: "permanent",
      colors: asColors(produces),
      amount: parseAddAmount(text),
      isCreature,
    };
  }

  // Ramp che mette terre in gioco (Rampant Growth, Cultivate, Explosive Vegetation…).
  // Deve essere il proprietario a cercare NELLA PROPRIA libreria una terra da
  // mettere in gioco: così si evita di scambiare per ramp le rimozioni con
  // clausola "il controllore cerca una terra" (es. Path to Exile).
  if (
    /search your library for [^.]*\bland/.test(text) &&
    /onto the battlefield/.test(text) &&
    !/exile target|destroy target|counter target/.test(text)
  ) {
    const two =
      /two (basic )?lands?[^.]*onto the battlefield/.test(text) ||
      /both[^.]*onto the battlefield/.test(text);
    return { kind: "fetch", colors: [], amount: two ? 2 : 1, isCreature };
  }

  return undefined;
}

// Fetchland (Marsh Flats): Scryfall non indica mana prodotto, ma conta come
// fonte dei colori delle terre che può cercare (Plains → W, Swamp → B…).
const BASIC_COLOR: Record<string, Color> = {
  plains: "W",
  island: "U",
  swamp: "B",
  mountain: "R",
  forest: "G",
};
function fetchColors(
  produced: string[] | undefined,
  isLand: boolean,
  oracle: string,
): Color[] {
  const own = asColors(produced);
  if (!isLand || own.length > 0) return own;
  const m = oracle
    .toLowerCase()
    .match(/sacrifice [^:]*: search your library for (?:a|an) ([^.]*?) card/);
  if (!m) return own;
  return COLORS.filter((c) =>
    Object.entries(BASIC_COLOR).some(
      ([t, col]) => col === c && new RegExp(`\\b${t}\\b`).test(m[1]),
    ),
  );
}

export function toCardInfo(card: ScryCard): CardInfo {
  const front = card.card_faces?.[0];
  const typeLine = card.type_line ?? front?.type_line ?? "";
  const manaCost = card.mana_cost ?? front?.mana_cost ?? "";
  const isLand = typeLine.toLowerCase().includes("land");
  const { pips, generic } = parsePips(manaCost);
  const colors = asColors(card.colors ?? front?.colors);
  const imageUrl =
    card.image_uris?.normal ?? front?.image_uris?.normal ?? undefined;
  const imageLargeUrl =
    card.image_uris?.large ??
    card.image_uris?.png ??
    front?.image_uris?.large ??
    front?.image_uris?.png ??
    undefined;
  const imageSmallUrl =
    card.image_uris?.small ?? front?.image_uris?.small ?? undefined;
  const artCropUrl =
    card.image_uris?.art_crop ?? front?.image_uris?.art_crop ?? undefined;
  // Retro delle bifronti: solo quando ogni faccia ha la sua immagine.
  const back = !card.image_uris ? card.card_faces?.[1] : undefined;
  const backImageUrl = back?.image_uris?.normal ?? back?.image_uris?.large;
  const backImageLargeUrl = back?.image_uris?.large ?? back?.image_uris?.png ?? backImageUrl;
  // Pedine ed emblemi che la carta crea (escluse le altre parti, es. meld/combo).
  const tokens: TokenRef[] = (card.all_parts ?? [])
    .filter((p) => p.component === "token" && p.id !== card.id)
    .map((p) => ({ id: p.id, name: p.name, typeLine: p.type_line }));
  const oracleText =
    card.oracle_text ??
    card.card_faces?.map((f) => f.oracle_text ?? "").join("\n") ??
    "";
  // Carte bifronti (Boggart Trawler // Boggart Bog): il retro è un'altra carta
  // (spesso una terra), quindi per capire cosa fa conta solo il fronte.
  const frontText =
    card.layout && DOUBLE_FACED.has(card.layout) && card.card_faces?.[0]
      ? card.card_faces[0].oracle_text ?? ""
      : undefined;

  return {
    name: card.name,
    printedName:
      card.printed_name && card.printed_name !== card.name
        ? card.printed_name
        : undefined,
    cmc: card.cmc ?? 0,
    typeLine,
    categories: categoriesFromTypeLine(typeLine),
    colors,
    colorIdentity: asColors(card.color_identity),
    isLand,
    producedMana: fetchColors(card.produced_mana, isLand, oracleText),
    producesColorless: (card.produced_mana ?? []).includes("C"),
    entersTapped: isLand && detectEntersTapped(card),
    manaCost,
    pips,
    generic,
    oracleText,
    frontText,
    manaAbility: deriveManaAbility(
      card.produced_mana,
      isLand,
      categoriesFromTypeLine(typeLine),
      oracleText.toLowerCase(),
    ),
    imageUrl,
    imageSmallUrl,
    imageLargeUrl,
    artCropUrl,
    layout: card.layout ?? "normal",
    backImageUrl,
    backImageLargeUrl,
    backName: backImageUrl ? back?.name : undefined,
    tokens,
    scryfallId: card.id,
    rarity: card.rarity,
    setCode: card.set,
    setName: card.set_name,
    collectorNumber: card.collector_number,
    releasedAt: card.released_at,
    power: parsePT(card.power ?? front?.power),
    toughness: parsePT(card.toughness ?? front?.toughness),
    loyalty: parsePT(card.loyalty ?? front?.loyalty),
    legalities: card.legalities,
    artist: card.artist ?? front?.artist,
    flavorText: card.flavor_text ?? front?.flavor_text,
    gameChanger: card.game_changer || undefined,
    edhrecRank: card.edhrec_rank,
    prices: {
      eur: num(card.prices?.eur),
      eurFoil: num(card.prices?.eur_foil),
      usd: num(card.prices?.usd),
      usdFoil: num(card.prices?.usd_foil),
      tix: num(card.prices?.tix),
    },
  };
}

function num(v: string | null | undefined): number | undefined {
  if (v == null) return undefined;
  const n = parseFloat(v);
  return isNaN(n) ? undefined : n;
}

// Forza/costituzione/lealtà: numerico, con "*"/valori variabili trattati come 0.
function parsePT(v: string | null | undefined): number | undefined {
  if (v == null) return undefined;
  const n = parseInt(v, 10);
  return isNaN(n) ? 0 : n;
}

export interface ResolveResult {
  cards: Map<string, CardInfo>; // chiave: nome lowercase
  notFound: string[];
}

export async function resolveCards(names: string[]): Promise<ResolveResult> {
  const unique = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  const cards = new Map<string, CardInfo>();
  const notFound: string[] = [];
  // Il nome restituito da Scryfall può essere diverso da quello chiesto
  // (es. "Wear/Tear" → "Wear // Tear", solo il fronte di una bifronte,
  // accenti, nomi alternativi): abbiniamo con chiavi normalizzate.
  const byAlias = new Map<string, CardInfo>();
  const missing: string[] = [];

  for (const group of chunk(unique, CHUNK)) {
    const body = JSON.stringify({
      identifiers: group.map((name) => ({ name })),
    });
    const res = await fetch(COLLECTION_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body,
    });
    if (!res.ok) {
      throw new Error(
        `Scryfall ha risposto ${res.status} ${res.statusText}. Riprova tra poco.`,
      );
    }
    const json = (await res.json()) as CollectionResponse;
    for (const c of json.data) {
      const info = toCardInfo(c);
      cards.set(c.name.toLowerCase(), info);
      for (const alias of cardAliases(c)) {
        if (!byAlias.has(alias)) byAlias.set(alias, info);
      }
    }
    // Piccola pausa di cortesia tra i chunk (Scryfall consiglia ~50-100ms).
    if (unique.length > CHUNK) await sleep(120);
  }

  // Ogni nome chiesto deve trovare la sua carta, anche se Scryfall l'ha
  // scritta in modo diverso.
  for (const name of unique) {
    const key = name.toLowerCase();
    if (cards.has(key)) continue;
    const hit = byAlias.get(nameKey(name)) ?? byAlias.get(nameKey(name.split(/\s*\/\/?\s*/)[0]));
    if (hit) cards.set(key, hit);
    else missing.push(name);
  }

  // Ultimo tentativo, uno alla volta, con la ricerca "fuzzy" di Scryfall
  // (tollera errori di battitura, "/" al posto di "//", nomi parziali).
  for (const name of missing.slice(0, FUZZY_MAX)) {
    let hit: CardInfo | null = null;
    try {
      hit = await cardByFuzzyName(name);
    } catch {
      hit = null;
    }
    if (hit) cards.set(name.toLowerCase(), hit);
    else notFound.push(name);
    await sleep(100);
  }
  notFound.push(...missing.slice(FUZZY_MAX));

  return { cards, notFound };
}

// Quante carte non trovate riproviamo una per una (rispetto del rate limit).
const FUZZY_MAX = 25;

/** Chiave di confronto dei nomi: minuscolo, senza accenti né punteggiatura. */
export function nameKey(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Tutti i nomi con cui una carta può comparire in una lista. */
function cardAliases(c: ScryCard): string[] {
  const out = [c.name, c.flavor_name, c.printed_name];
  const faces = c.card_faces ?? [];
  for (const f of faces) out.push(f.name, f.flavor_name);
  if (faces.length > 1) out.push(faces.map((f) => f.name ?? "").join(" / "));
  return [...new Set(out.filter((n): n is string => !!n).map(nameKey).filter(Boolean))];
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

const SEARCH_URL = "https://api.scryfall.com/cards/search";

// Criteri di ordinamento supportati dalla ricerca (sottoinsieme di Scryfall).
export type SortOrder =
  | "relevance"
  | "name"
  | "cmc"
  | "rarity"
  | "eur"
  | "released"
  | "edhrec";
export interface SearchOptions {
  order?: SortOrder;
  dir?: "asc" | "desc";
}

// Normalizza per i confronti: minuscolo, senza accenti né punteggiatura.
function norm(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// True se la query è solo testo libero (un nome), senza sintassi di ricerca.
export function isPlainNameQuery(q: string): boolean {
  return !/[:=<>!"()]/.test(q) && !/(^|\s)-\S/.test(q);
}

// Punteggio di pertinenza di un nome rispetto al testo cercato (più alto = meglio).
function nameScore(name: string, q: string): number {
  const n = norm(name);
  if (!n || !q) return 0;
  if (n === q) return 100; // nome identico
  const words = n.split(" ");
  const qWords = q.split(" ");
  if (n.startsWith(q + " ")) return 80; // il nome inizia con la parola cercata
  // Tutte le parole cercate presenti come parole intere nel nome.
  if (qWords.every((w) => words.includes(w))) return 60;
  if (n.startsWith(q)) return 40; // "fulmine" → "Fulminea…"
  if (qWords.every((w) => words.some((x) => x.startsWith(w)))) return 30;
  if (n.includes(q)) return 20;
  return 0;
}

export function relevance(c: Pick<ScryCard, "name" | "printed_name">, q: string): number {
  const names = [c.name, c.printed_name ?? ""];
  const faces: string[] = [];
  // Le carte bifronte hanno il nome "A // B": contano anche le singole facce,
  // ma un poco meno del nome intero: "Lightning Bolt" viene prima di
  // "Emeritus of Conflict // Lightning Bolt".
  for (const full of names) {
    if (full.includes("//")) faces.push(...full.split("//"));
  }
  return Math.max(...names.map((n) => nameScore(n, q)), ...faces.map((n) => nameScore(n, q) - 1));
}

// Ricerca carte per query (nome o sintassi Scryfall). Prima pagina di risultati.
// include_multilingual=true fa matchare anche i nomi in italiano (e altre
// lingue), così si può cercare sia "Lightning Bolt" sia "Fulmine".
//
// Scryfall però cerca il testo come *parte* del nome, in tutte le lingue: con
// "fulmine" arrivano anche carte come "Mangusta Fulminea" (Blurrer Mongoose),
// e con l'ordine alfabetico inglese finiscono prima di "Lightning Bolt". Con
// l'ordinamento "relevance" (predefinito) per le ricerche per nome mettiamo in
// cima le corrispondenze esatte, poi quelle a parola intera, poi le parziali.
export async function searchCards(
  query: string,
  opts: SearchOptions = {},
): Promise<CardInfo[]> {
  const q = query.trim();
  if (!q) return [];
  const order = opts.order ?? "relevance";
  const apiOrder = order === "relevance" ? "name" : order;
  const dir = opts.dir ?? (apiOrder === "name" ? "asc" : "desc");
  const url =
    `${SEARCH_URL}?q=${encodeURIComponent(q)}` +
    `&unique=cards&order=${apiOrder}&dir=${dir}&include_multilingual=true`;
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (res.status === 404) return []; // nessun risultato
  if (!res.ok) {
    throw new Error(`Scryfall ha risposto ${res.status}. Riprova tra poco.`);
  }
  const json = (await res.json()) as { data: ScryCard[] };
  // Con il multilingua possono arrivare doppioni per nome (stessa carta in più
  // lingue): li riduciamo a una voce per carta (oracle_id o nome).
  const seen = new Set<string>();
  let cards: ScryCard[] = [];
  for (const c of json.data) {
    const key = (c.name || "").toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cards.push(c);
  }
  if (order === "relevance" && isPlainNameQuery(q)) {
    const nq = norm(q);
    cards = cards
      .map((c, i) => ({ c, i, s: relevance(c, nq) }))
      .sort((a, b) => b.s - a.s || a.i - b.i) // stabile: a parità, alfabetico
      .map((x) => x.c);
  }
  return cards.map(toCardInfo);
}

// --- Set / espansioni --------------------------------------------------------

export interface SetInfo {
  code: string;
  name: string;
  released?: string;
  cardCount: number;
  iconUrl?: string;
  setType?: string;
  digital?: boolean;
  /** Set principale (es. il set di pedine o Commander punta all'espansione). */
  parentCode?: string;
}

const SETS_URL = "https://api.scryfall.com/sets";

// Elenco di tutti i set pubblicati, dal più recente.
export async function getSets(): Promise<SetInfo[]> {
  const res = await fetch(SETS_URL, { headers: { Accept: "application/json" } });
  if (!res.ok) {
    throw new Error(`Scryfall ha risposto ${res.status}. Riprova tra poco.`);
  }
  const json = (await res.json()) as {
    data: {
      code: string;
      name: string;
      released_at?: string;
      card_count: number;
      icon_svg_uri?: string;
      set_type?: string;
      digital?: boolean;
      parent_set_code?: string;
    }[];
  };
  return json.data
    .map((s) => ({
      code: s.code,
      name: s.name,
      released: s.released_at,
      cardCount: s.card_count,
      iconUrl: s.icon_svg_uri,
      setType: s.set_type,
      digital: s.digital,
      parentCode: s.parent_set_code,
    }))
    .sort((a, b) => (b.released ?? "").localeCompare(a.released ?? ""));
}

// Carte di un set (per codice), in ordine di numero di collezione.
// Segue la paginazione di Scryfall (175/pagina) con un tetto di sicurezza.
export async function getSetCards(code: string): Promise<CardInfo[]> {
  const q = `e:${code} unique:prints`;
  let next: string | null =
    `${SEARCH_URL}?q=${encodeURIComponent(q)}&order=set&dir=asc`;
  const out: CardInfo[] = [];
  let guard = 0;
  while (next && guard < 8) {
    const res: Response = await fetch(next, {
      headers: { Accept: "application/json" },
    });
    if (res.status === 404) break; // set senza carte / codice ignoto
    if (!res.ok) {
      throw new Error(`Scryfall ha risposto ${res.status}. Riprova tra poco.`);
    }
    const json = (await res.json()) as {
      data: ScryCard[];
      has_more?: boolean;
      next_page?: string;
    };
    for (const c of json.data) out.push(toCardInfo(c));
    next = json.has_more ? json.next_page ?? null : null;
    guard++;
    if (next) await sleep(100);
  }
  return out;
}

// Tutte le stampe/edizioni di una carta (per nome esatto), dalla più recente.
export async function getPrintings(name: string): Promise<CardInfo[]> {
  const q = `!"${name}" unique:prints`;
  const url = `${SEARCH_URL}?q=${encodeURIComponent(q)}&order=released&dir=desc`;
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (res.status === 404) return [];
  if (!res.ok) {
    throw new Error(`Scryfall ha risposto ${res.status}. Riprova tra poco.`);
  }
  const json = (await res.json()) as { data: ScryCard[] };
  return json.data.map(toCardInfo);
}

// --- Risoluzione per identificatori (import CSV, aggiornamento prezzi) -------

/** Identificatore accettato da /cards/collection. */
export type CardIdentifier =
  | { id: string }
  | { set: string; collector_number: string }
  | { name: string };

/**
 * Risolve una lista di identificatori (ID Scryfall, set+numero o nome) a gruppi
 * di 75. Restituisce le carte trovate; chi chiama le abbina all'identificatore.
 */
export async function resolveIdentifiers(
  identifiers: CardIdentifier[],
  onProgress?: (done: number, total: number) => void,
): Promise<CardInfo[]> {
  const out: CardInfo[] = [];
  const groups = chunk(identifiers, CHUNK);
  let done = 0;
  for (const group of groups) {
    const res = await fetch(COLLECTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ identifiers: group }),
    });
    if (!res.ok) {
      throw new Error(
        `Scryfall ha risposto ${res.status} ${res.statusText}. Riprova tra poco.`,
      );
    }
    const json = (await res.json()) as CollectionResponse;
    for (const c of json.data) out.push(toCardInfo(c));
    done += group.length;
    onProgress?.(done, identifiers.length);
    if (groups.length > 1) await sleep(120);
  }
  return out;
}

// --- Ricerca di una singola carta (scanner) -----------------------------------

const API = "https://api.scryfall.com";

async function getCard(path: string): Promise<CardInfo | null> {
  const res = await fetch(API + path, { headers: { Accept: "application/json" } });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`Scryfall ha risposto ${res.status}. Riprova tra poco.`);
  }
  return toCardInfo((await res.json()) as ScryCard);
}

/** Stampa esatta da codice set + numero da collezionista (opzionale la lingua). */
export function cardBySetNumber(
  set: string,
  number: string,
  lang?: string,
): Promise<CardInfo | null> {
  const base = `/cards/${encodeURIComponent(set.toLowerCase())}/${encodeURIComponent(number)}`;
  return getCard(lang && lang !== "en" ? `${base}/${lang}` : base);
}

/** Una stampa precisa dal suo ID Scryfall. */
export function cardById(id: string): Promise<CardInfo | null> {
  return getCard(`/cards/${encodeURIComponent(id)}`);
}

/** Carta dal nome, anche scritto in modo impreciso (ricerca "fuzzy" in inglese). */
export function cardByFuzzyName(name: string): Promise<CardInfo | null> {
  return getCard(`/cards/named?fuzzy=${encodeURIComponent(name)}`);
}

/** Carte il cui nome stampato (in qualsiasi lingua, es. italiano) contiene le parole date. */
export async function cardsByPrintedName(words: string): Promise<CardInfo[]> {
  const q = `${words} lang:any`;
  const res = await fetch(
    `${API}/cards/search?q=${encodeURIComponent(q)}&include_multilingual=true&unique=cards`,
    { headers: { Accept: "application/json" } },
  );
  if (!res.ok) return [];
  const json = (await res.json()) as { data?: ScryCard[] };
  return (json.data ?? []).slice(0, 40).map(toCardInfo);
}

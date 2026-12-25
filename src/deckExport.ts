// Esportazione dei mazzi in più formati (finestra "Esporta mazzo").
// Funzioni pure: la finestra (components/DeckExportSheet.tsx) costruisce le
// opzioni e mostra il risultato; i test sono in tests/deckExport.test.ts.

import { Board, DeckCard, SavedDeck } from "./decks";
import { tr } from "./i18n";
import { CardCategory } from "./types";

export type ExportFormat = "text" | "arena" | "mtgo" | "csv";
export type ExportGroup = "none" | "type" | "cost";
export type ExportSort = "name" | "cost" | "qty";

export interface ExportOptions {
  format: ExportFormat;
  boards: Board[];
  group: ExportGroup;
  sort: ExportSort;
  /** Nomi in inglese o come stampati (italiano, se la stampa è italiana). */
  lang: "en" | "it";
  /** Aggiunge "(SET) numero" a ogni riga. */
  withSet: boolean;
  /** Solo le copie che mancano in collezione (lista della spesa). */
  onlyMissing: boolean;
  /** Aggiunge in fondo le pedine create dalle carte. */
  tokens: boolean;
  /** Copie possedute per nome (minuscolo): serve per onlyMissing. */
  owned?: Map<string, number>;
}

export const DEFAULT_EXPORT: ExportOptions = {
  format: "text",
  boards: ["main", "side"],
  group: "type",
  sort: "name",
  lang: "en",
  withSet: false,
  onlyMissing: false,
  tokens: false,
};

export const TYPE_ORDER: CardCategory[] = [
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

export function typeLabel(t: CardCategory): string {
  const L: Record<CardCategory, [string, string]> = {
    creature: ["Creature", "Creatures"],
    planeswalker: ["Planeswalker", "Planeswalkers"],
    instant: ["Istantanei", "Instants"],
    sorcery: ["Stregonerie", "Sorceries"],
    artifact: ["Artefatti", "Artifacts"],
    enchantment: ["Incantesimi", "Enchantments"],
    battle: ["Battaglie", "Battles"],
    land: ["Terre", "Lands"],
    other: ["Altro", "Other"],
  };
  return tr(...L[t]);
}

export function primaryType(c: DeckCard): CardCategory {
  for (const t of TYPE_ORDER) if (c.categories.includes(t)) return t;
  return "other";
}

const isBasic = (c: DeckCard) => /\bBasic\b/.test(c.typeLine);

interface Line {
  card: DeckCard;
  qty: number;
  board: Board;
  commander: boolean;
}

/** Righe da esportare: quantità corrette (comandante a parte, solo mancanti). */
export function exportLines(deck: SavedDeck, o: ExportOptions): Line[] {
  const lines: Line[] = [];
  const isCmdDeck = deck.format === "commander";
  for (const c of deck.cards) {
    if (!o.boards.includes(c.board)) continue;
    if (isCmdDeck && c.board === "main" && c.commander) {
      lines.push({ card: c, qty: 1, board: c.board, commander: true });
      if (c.qty > 1) lines.push({ card: c, qty: c.qty - 1, board: c.board, commander: false });
      continue;
    }
    lines.push({ card: c, qty: c.qty, board: c.board, commander: false });
  }
  if (!o.onlyMissing) return lines;

  // Copie che mancano per nome (main + side insieme, terre base escluse),
  // distribuite sulle righe nell'ordine del mazzo.
  const owned = o.owned ?? new Map<string, number>();
  const left = new Map<string, number>();
  for (const l of lines) {
    const k = l.card.name.toLowerCase();
    left.set(k, (left.get(k) ?? 0) + l.qty);
  }
  for (const [k, n] of left) left.set(k, Math.max(0, n - (owned.get(k) ?? 0)));
  const out: Line[] = [];
  for (const l of lines) {
    if (isBasic(l.card)) continue;
    const k = l.card.name.toLowerCase();
    const lack = Math.min(l.qty, left.get(k) ?? 0);
    if (lack <= 0) continue;
    left.set(k, (left.get(k) ?? 0) - lack);
    out.push({ ...l, qty: lack });
  }
  return out;
}

function cardName(c: DeckCard, lang: "en" | "it"): string {
  return lang === "it" && c.printedName ? c.printedName : c.name;
}

function setSuffix(c: DeckCard): string {
  return c.setCode && c.collectorNumber ? ` (${c.setCode.toUpperCase()}) ${c.collectorNumber}` : "";
}

function sortLines(lines: Line[], o: ExportOptions): Line[] {
  const name = (l: Line) => cardName(l.card, o.lang);
  return [...lines].sort((a, b) => {
    if (o.sort === "cost") return a.card.cmc - b.card.cmc || name(a).localeCompare(name(b));
    if (o.sort === "qty") return b.qty - a.qty || name(a).localeCompare(name(b));
    return name(a).localeCompare(name(b));
  });
}

export function costGroup(c: DeckCard): string {
  if (c.isLand) return tr("Terre", "Lands");
  const n = Math.floor(c.cmc);
  if (n <= 1) return tr("Costo 0-1", "Cost 0-1");
  if (n >= 6) return tr("Costo 6+", "Cost 6+");
  return tr(`Costo ${n}`, `Cost ${n}`);
}

export function costRank(c: DeckCard): number {
  return c.isLand ? 99 : Math.min(6, Math.max(1, Math.floor(c.cmc)));
}

function boardTitle(b: Board): string {
  return b === "side" ? "Sideboard" : b === "maybe" ? "Maybeboard" : "Deck";
}

function csvCell(v: string | number | undefined): string {
  const s = v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Testo del mazzo nel formato scelto. */
export function exportDeck(deck: SavedDeck, o: ExportOptions): string {
  const lines = exportLines(deck, o);
  // Arena e MTGO vogliono sempre i nomi inglesi.
  const lang = o.format === "arena" || o.format === "mtgo" ? "en" : o.lang;
  const fmt = (l: Line, withSet = o.withSet) => `${l.qty} ${cardName(l.card, lang)}${withSet ? setSuffix(l.card) : ""}`;

  if (o.format === "csv") {
    const rows = [["Quantity", "Name", "Set code", "Set name", "Collector number", "Board", "Scryfall ID"].join(",")];
    for (const l of sortLines(lines, o)) {
      const c = l.card;
      rows.push(
        [
          l.qty,
          cardName(c, lang),
          c.setCode?.toUpperCase(),
          c.setName,
          c.collectorNumber,
          l.commander ? "commander" : l.board,
          /^[0-9a-f-]{36}$/.test(c.id) ? c.id : "",
        ]
          .map(csvCell)
          .join(","),
      );
    }
    return rows.join("\n");
  }

  const out: string[] = [];
  const push = (block: string[]) => {
    if (block.length === 0) return;
    if (out.length > 0) out.push("");
    out.push(...block);
  };

  const commanders = lines.filter((l) => l.commander);
  const rest = lines.filter((l) => !l.commander);

  if (o.format === "arena") {
    if (commanders.length) push(["Commander", ...commanders.map((l) => fmt(l))]);
    for (const b of ["main", "side"] as Board[]) {
      const ls = sortLines(rest.filter((l) => l.board === b), o);
      if (ls.length) push([boardTitle(b), ...ls.map((l) => fmt(l))]);
    }
    return out.join("\n");
  }

  if (o.format === "mtgo") {
    // MTGO: main senza intestazione, riga vuota, poi la sideboard; niente edizioni.
    const main = sortLines([...commanders, ...rest.filter((l) => l.board === "main")], o);
    const side = sortLines(rest.filter((l) => l.board === "side"), o);
    out.push(...main.map((l) => fmt(l, false)));
    if (side.length) out.push("", ...side.map((l) => fmt(l, false)));
    return out.join("\n");
  }

  // Testo leggibile: commander, poi main raggruppato, sideboard e maybeboard.
  if (commanders.length) push([`// Commander`, ...commanders.map((l) => fmt(l))]);
  for (const b of ["main", "side", "maybe"] as Board[]) {
    const ls = rest.filter((l) => l.board === b);
    if (!ls.length) continue;
    if (b !== "main") {
      push([`// ${boardTitle(b)} (${ls.reduce((s, l) => s + l.qty, 0)})`, ...sortLines(ls, o).map((l) => fmt(l))]);
      continue;
    }
    if (o.group === "none") {
      push(sortLines(ls, o).map((l) => fmt(l)));
      continue;
    }
    const groups = new Map<string, { rank: number; ls: Line[] }>();
    for (const l of ls) {
      const key = o.group === "type" ? typeLabel(primaryType(l.card)) : costGroup(l.card);
      const rank = o.group === "type" ? TYPE_ORDER.indexOf(primaryType(l.card)) : costRank(l.card);
      const g = groups.get(key) ?? { rank, ls: [] };
      g.ls.push(l);
      groups.set(key, g);
    }
    for (const [key, g] of [...groups].sort((a, b) => a[1].rank - b[1].rank)) {
      push([`// ${key} (${g.ls.reduce((s, l) => s + l.qty, 0)})`, ...sortLines(g.ls, o).map((l) => fmt(l))]);
    }
  }

  if (o.tokens) {
    const names = new Set<string>();
    for (const l of lines) for (const t of l.card.tokens ?? []) names.add(t.name);
    if (names.size) push([`// ${tr("Pedine", "Tokens")}`, ...[...names].sort().map((n) => `1 ${n}`)]);
  }
  return out.join("\n");
}

/** Nome file sicuro per il mazzo. */
export function exportFileName(deck: SavedDeck, format: ExportFormat): string {
  const base = deck.name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "mazzo";
  return `${base}.${format === "csv" ? "csv" : format === "mtgo" ? "txt" : "txt"}`;
}

// ---------- Compra: lista per i negozi ----------

export type BuyStore = "cardmarket" | "cardtrader" | "cardhoarder";

/**
 * Lista "4 Nome" per un negozio: main (con comandante) + sideboard, copie della
 * stessa carta sommate, senza maybeboard. Cardhoarder (Magic Online) vuole i
 * nomi MTGO: "Fire // Ice" diventa "Fire/Ice".
 */
export function buyLines(
  deck: Pick<SavedDeck, "cards">,
  store: BuyStore,
  opts: { skipBasics?: boolean; owned?: Map<string, number> } = {},
): string[] {
  const m = new Map<string, { name: string; qty: number }>();
  for (const c of deck.cards) {
    if (c.board === "maybe") continue;
    if (opts.skipBasics && /\bBasic\b/.test(c.typeLine) && /\bLand\b/.test(c.typeLine)) continue;
    const k = c.name.toLowerCase();
    const name = store === "cardhoarder" ? c.name.replace(/ \/\/ /g, "/") : c.name;
    m.set(k, { name, qty: (m.get(k)?.qty ?? 0) + c.qty });
  }
  // Con la collezione: solo le copie che mancano (posseduta = per nome, come in Info).
  const out: string[] = [];
  for (const [k, { name, qty }] of m) {
    const q = opts.owned ? qty - (opts.owned.get(k) ?? 0) : qty;
    if (q > 0) out.push(`${q} ${name}`);
  }
  return out;
}

/** Pagina del negozio. Solo Cardhoarder accetta la lista nel link; gli altri vanno incollati. */
export function buyUrl(store: BuyStore, lines: string[], lang: "it" | "en" = "it"): string {
  if (store === "cardhoarder") return `https://www.cardhoarder.com/decks/upload?deck=${encodeURIComponent(lines.join("||"))}`;
  if (store === "cardtrader") return "https://www.cardtrader.com/wishlists/new";
  return `https://www.cardmarket.com/${lang}/Magic/Wants`;
}

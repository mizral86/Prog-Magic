// Carte e mazzi finti per i test: solo i campi che servono alla logica.
import type { CardInfo } from "../src/types";
import type { DeckCard, SavedDeck } from "../src/decks";

export function card(name: string, extra: Partial<CardInfo> = {}): CardInfo {
  const isLand = /land/i.test(extra.typeLine ?? "");
  return {
    name,
    cmc: 0,
    typeLine: "Instant",
    categories: [],
    colors: [],
    colorIdentity: [],
    isLand,
    producedMana: [],
    entersTapped: false,
    manaCost: "",
    pips: {},
    generic: 0,
    oracleText: "",
    ...extra,
  } as CardInfo;
}

export function deckCard(c: CardInfo, qty = 1, extra: Partial<DeckCard> = {}): DeckCard {
  return {
    id: c.name,
    name: c.name,
    cmc: c.cmc,
    colors: c.colors,
    colorIdentity: c.colorIdentity,
    typeLine: c.typeLine,
    isLand: c.isLand,
    categories: c.categories,
    manaCost: c.manaCost,
    qty,
    board: "main",
    ...extra,
  };
}

export function deck(cards: DeckCard[], format: SavedDeck["format"] = "commander"): SavedDeck {
  return { id: "t", name: "Test", format, cards, createdAt: 0, updatedAt: 0 };
}

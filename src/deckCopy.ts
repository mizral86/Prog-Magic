// Copia di un mazzo: stesse carte, formato, copertina e note, ma mazzo a sé.
// L'originale non cambia più quando si modifica la copia (e viceversa).

import type { SavedDeck } from "./decks";

/** Nome libero per la copia: "X (copia)", poi "X (copia 2)"… La copia di una
 *  copia riparte dal nome originale, senza "(copia) (copia)". */
export function copyName(name: string, taken: Iterable<string>, word = "copia"): string {
  const used = new Set([...taken].map((n) => n.trim().toLowerCase()));
  const base = name.replace(/\s*\((?:copia|copy)(?: \d+)?\)\s*$/i, "").trim() || name.trim();
  for (let i = 1; ; i++) {
    const n = `${base} (${word}${i > 1 ? ` ${i}` : ""})`.trim();
    if (!used.has(n.toLowerCase())) return n;
  }
}

/** Mazzo nuovo con lo stesso contenuto di `deck`. */
export function copyOf(deck: SavedDeck, id: string, name: string, now: number): SavedDeck {
  return { ...deck, id, name, cards: deck.cards.map((c) => ({ ...c })), createdAt: now, updatedAt: now };
}

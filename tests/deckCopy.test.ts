import { test } from "node:test";
import assert from "node:assert/strict";
import { copyName, copyOf } from "../src/deckCopy";
import type { DeckCard, SavedDeck } from "../src/decks";

test("nome della copia: libero e senza (copia) ripetuti", () => {
  assert.equal(copyName("Lifegain", ["Lifegain"]), "Lifegain (copia)");
  assert.equal(copyName("Lifegain", ["Lifegain", "lifegain (copia)"]), "Lifegain (copia 2)");
  assert.equal(copyName("Lifegain (copia 2)", ["Lifegain (copia)", "Lifegain (copia 2)"]), "Lifegain (copia 3)");
  assert.equal(copyName("Lifegain (copia)", ["Lifegain (copia)"], "copy"), "Lifegain (copy)");
});

test("la copia tiene tutto e non tocca l'originale", () => {
  const cards = [
    { id: "a", name: "Amalia", qty: 4, board: "main", commander: true },
    { id: "b", name: "Duress", qty: 3, board: "side" },
    { id: "c", name: "Opt", qty: 1, board: "maybe" },
  ] as DeckCard[];
  const deck: SavedDeck = { id: "x", name: "D", format: "commander", cards, createdAt: 1, updatedAt: 2, notes: "n", coverImageUrl: "u" };
  const c = copyOf(deck, "y", "D (copia)", 9);
  assert.deepEqual(c, { ...deck, id: "y", name: "D (copia)", createdAt: 9, updatedAt: 9 });
  c.cards[0].qty = 1;
  assert.equal(deck.cards[0].qty, 4);
});

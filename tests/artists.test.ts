import { test } from "node:test";
import assert from "node:assert/strict";
import { artIdFromUrl, artistList } from "../src/artists";

test("ID Scryfall dall'indirizzo di un'illustrazione", () => {
  assert.equal(
    artIdFromUrl("https://cards.scryfall.io/art_crop/front/8/e/8ee443cc-e17a-493b-9c93-1f9e141a30e4.jpg?1789644446"),
    "8ee443cc-e17a-493b-9c93-1f9e141a30e4",
  );
  assert.equal(artIdFromUrl("/menga-cover.webp"), undefined);
  assert.equal(artIdFromUrl("sym:WU"), undefined);
});

test("elenco degli artisti", () => {
  assert.equal(artistList(["A"]), "A");
  assert.equal(artistList(["A", "B"]), "A e B");
  assert.equal(artistList(["A", "B", "C", "D", "E"]), "A, B, C e altri 2 artisti");
  assert.equal(artistList(["A", "B", "C", "D"], 3, true), "A, B, C and 1 other artist");
});

test("un solo artista in più", () => {
  assert.equal(artistList(["A", "B", "C", "D"]), "A, B, C e un altro artista");
});

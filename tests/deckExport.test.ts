import { test } from "node:test";
import assert from "node:assert/strict";
import { buyLines, buyUrl, DEFAULT_EXPORT, exportDeck } from "../src/deckExport";
import { decodeDeckLink, deckToLinkData, encodeDeckLink } from "../src/deckLink";
import { card, deck, deckCard } from "./helpers";

const bolt = deckCard(card("Lightning Bolt", { cmc: 1, categories: ["instant"] }), 4, {
  setCode: "2x2",
  collectorNumber: "117",
  printedName: "Fulmine",
});
const goblin = deckCard(card("Goblin Guide", { cmc: 1, categories: ["creature"], typeLine: "Creature — Goblin" }), 4, {
  tokens: [{ id: "x", name: "Goblin" }],
});
const mountain = deckCard(card("Mountain", { typeLine: "Basic Land — Mountain", categories: ["land"] }), 20, { id: "m" });
const abrade = deckCard(card("Abrade", { cmc: 2, categories: ["instant"] }), 3, { board: "side" });
const d = deck([bolt, goblin, mountain, abrade], "modern");

test("testo raggruppato per tipo, con sideboard", () => {
  const t = exportDeck(d, DEFAULT_EXPORT);
  assert.match(t, /^\/\/ Creature \(4\)\n4 Goblin Guide/);
  assert.match(t, /\/\/ Istantanei \(4\)\n4 Lightning Bolt/);
  assert.match(t, /\/\/ Sideboard \(3\)\n3 Abrade$/);
});

test("Arena con edizione e nomi sempre inglesi", () => {
  const t = exportDeck(d, { ...DEFAULT_EXPORT, format: "arena", withSet: true, lang: "it" });
  assert.match(t, /^Deck\n/);
  assert.match(t, /4 Lightning Bolt \(2X2\) 117/);
  assert.match(t, /\n\nSideboard\n3 Abrade$/);
});

test("solo mancanti esclude terre base e copie possedute", () => {
  const owned = new Map([["lightning bolt", 3]]);
  const t = exportDeck(d, { ...DEFAULT_EXPORT, group: "none", onlyMissing: true, owned });
  assert.ok(t.includes("1 Lightning Bolt") && t.includes("4 Goblin Guide") && !t.includes("Mountain"));
});

test("nomi come stampati e pedine", () => {
  const t = exportDeck(d, { ...DEFAULT_EXPORT, lang: "it", tokens: true, boards: ["main"] });
  assert.ok(t.includes("4 Fulmine"));
  assert.match(t, /\/\/ Pedine\n1 Goblin$/);
});

test("CSV con intestazione e virgolette", () => {
  const t = exportDeck(deck([deckCard(card("Ach, Hans", {}), 1)], "modern"), { ...DEFAULT_EXPORT, format: "csv" });
  assert.equal(t.split("\n")[1], '1,"Ach, Hans",,,,main,');
});

test("link: codifica e decodifica il mazzo", async () => {
  const code = await encodeDeckLink(deckToLinkData(d));
  assert.match(code, /^[A-Za-z0-9_-]+$/);
  const back = await decodeDeckLink(code);
  assert.equal(back?.name, "Test");
  assert.deepEqual(back?.cards[0], { qty: 4, board: "main", set: "2x2", number: "117", name: undefined, commander: false });
  assert.equal(back?.cards[1].name, "Goblin Guide");
  assert.equal(await decodeDeckLink("rotto!!"), null);
});

test("link: porta il giorno dell'ultima modifica", async () => {
  const day = Date.UTC(2026, 11, 20);
  const back = await decodeDeckLink(await encodeDeckLink({ ...deckToLinkData(d), updatedAt: day + 3600000 }));
  assert.equal(back?.updatedAt, day);
});

test("compra: righe sommate, senza maybe e terre base, nomi MTGO per Cardhoarder", () => {
  const d2 = deck(
    [
      deckCard(card("Fire // Ice", {}), 2),
      { ...deckCard(card("Fire // Ice", {}), 1), board: "side" as const },
      { ...deckCard(card("Mountain", { typeLine: "Basic Land — Mountain" }), 10) },
      { ...deckCard(card("Opt", {}), 4), board: "maybe" as const },
    ],
    "modern",
  );
  assert.deepEqual(buyLines(d2, "cardmarket", { skipBasics: true }), ["3 Fire // Ice"]);
  assert.deepEqual(buyLines(d2, "cardhoarder"), ["3 Fire/Ice", "10 Mountain"]);
  assert.equal(buyUrl("cardhoarder", ["3 Fire/Ice", "10 Mountain"]), "https://www.cardhoarder.com/decks/upload?deck=3%20Fire%2FIce%7C%7C10%20Mountain");
  assert.equal(buyUrl("cardmarket", [], "en"), "https://www.cardmarket.com/en/Magic/Wants");
});

test("compra: con la collezione solo le copie che mancano", () => {
  const d3 = deck([deckCard(card("Lightning Bolt", {}), 4), deckCard(card("Opt", {}), 2)], "modern");
  const owned = new Map([["lightning bolt", 3], ["opt", 5]]);
  assert.deepEqual(buyLines(d3, "cardmarket", { owned }), ["1 Lightning Bolt"]);
});

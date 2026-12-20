import { test } from "node:test";
import assert from "node:assert/strict";
import { recommendedLands } from "../src/deckStats";
import { card, deck, deckCard } from "./helpers";

test("terre consigliate (Karsten) per un 60 carte a curva bassa e alta", () => {
  const low = deck([deckCard(card("Bolt", { cmc: 1 }), 36), deckCard(card("Mountain", { typeLine: "Basic Land — Mountain" }), 24)], "modern");
  const high = deck([deckCard(card("Big", { cmc: 4 }), 36), deckCard(card("Mountain", { typeLine: "Basic Land — Mountain" }), 24)], "modern");
  const a = recommendedLands(low).target;
  const b = recommendedLands(high).target;
  assert.ok(a >= 19 && a <= 23, `curva 1 → ${a}`);
  assert.ok(b > a, `curva 4 (${b}) deve chiedere più terre di curva 1 (${a})`);
});

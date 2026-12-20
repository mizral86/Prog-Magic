import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDecklist } from "../src/deckParser";

test("lista Arena con comandante, quantità, edizioni e sideboard", () => {
  const p = parseDecklist(
    ["Commander", "1 Krenko, Mob Boss (DDT) 52", "", "Deck", "4x Lightning Bolt", "2 Goblin Guide [ZEN]", "", "Sideboard", "3 Pyroblast"].join("\n"),
  );
  assert.deepEqual(p.commander, [{ quantity: 1, name: "Krenko, Mob Boss" }]);
  // Il comandante resta anche nel main: conta nelle 100 carte.
  assert.deepEqual(p.main, [
    { quantity: 1, name: "Krenko, Mob Boss" },
    { quantity: 4, name: "Lightning Bolt" },
    { quantity: 2, name: "Goblin Guide" },
  ]);
  assert.deepEqual(p.side, [{ quantity: 3, name: "Pyroblast" }]);
});

test("etichetta *CMDR* di Moxfield e righe senza quantità", () => {
  const p = parseDecklist("1 Atraxa, Praetors' Voice *CMDR*\nSol Ring\n// commento");
  assert.deepEqual(p.commander, [{ quantity: 1, name: "Atraxa, Praetors' Voice" }]);
  assert.deepEqual(p.main, [
    { quantity: 1, name: "Atraxa, Praetors' Voice" },
    { quantity: 1, name: "Sol Ring" },
  ]);
});

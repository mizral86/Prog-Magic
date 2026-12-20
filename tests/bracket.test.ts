import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeBracket, safeForTarget } from "../src/bracket";
import { key } from "../src/edh";
import { card, deck, deckCard } from "./helpers";

const filler = Array.from({ length: 20 }, (_, i) => card(`Filler ${i}`, { cmc: 3, typeLine: "Creature — Goblin" }));
const gcs = ["Demonic Tutor", "Rhystic Study", "Smothering Tithe", "Cyclonic Rift"].map((n) => card(n, { cmc: 2 }));

function run(extra: ReturnType<typeof card>[], opts: { gc?: string[]; combos?: Parameters<typeof analyzeBracket>[0]["combos"] } = {}) {
  const all = [...filler, ...extra];
  return analyzeBracket({
    deck: deck(all.map((c) => deckCard(c))),
    infos: new Map(all.map((c) => [key(c.name), c])),
    gcNames: new Set((opts.gc ?? []).map(key)),
    combos: opts.combos ?? [],
  });
}

test("mazzo senza Game Changers né combo: Bracket 2", () => {
  assert.equal(run([]).n, 2);
});

test("da 1 a 3 Game Changers: Bracket 3", () => {
  assert.equal(run(gcs.slice(0, 3), { gc: gcs.slice(0, 3).map((c) => c.name) }).n, 3);
});

test("4 Game Changers: almeno Bracket 4", () => {
  assert.ok(run(gcs, { gc: gcs.map((c) => c.name) }).n >= 4);
});

test("combo a 2 carte (Spellbook R): almeno Bracket 4", () => {
  const a = card("Thassa's Oracle", { cmc: 2, typeLine: "Creature — Merfolk Wizard" });
  const b = card("Demonic Consultation", { cmc: 1 });
  const r = run([a, b], { combos: [{ a: a.name, b: b.name, tag: "R", identity: "UB", result: "Win", id: "1", pop: 1 }] });
  assert.ok(r.n >= 4);
  assert.equal(r.combos.length, 1);
});

test("scendendo di Bracket non propone un Game Changer come sostituto", () => {
  const vamp = card("Vampiric Tutor", { cmc: 1 });
  const inp = {
    deck: deck([]),
    infos: new Map(),
    gcNames: new Set([key("Vampiric Tutor")]),
    combos: [],
  };
  assert.equal(safeForTarget(vamp, inp, 3, new Set()), false);
  assert.equal(safeForTarget(card("Diabolic Intent", { cmc: 2 }), inp, 3, new Set()), true);
});

test("fino al Bracket 3 niente carte che chiudono una combo a 2 carte", () => {
  const inp = {
    deck: deck([]),
    infos: new Map(),
    gcNames: new Set<string>(),
    combos: [{ a: "Thassa's Oracle", b: "Demonic Consultation", tag: "R", identity: "UB", result: "Win", id: "1", pop: 1 }],
  };
  const oracle = card("Thassa's Oracle", { cmc: 2 });
  assert.equal(safeForTarget(oracle, inp, 3, new Set([key("Demonic Consultation")])), false);
  assert.equal(safeForTarget(oracle, inp, 4, new Set([key("Demonic Consultation")])), true);
});

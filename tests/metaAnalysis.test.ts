import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeDeck, rankArchetypes } from "../src/metaAnalysis";
import { consensusList } from "../src/metagame";
import type { MetaArchetypeStats, MetaDetails } from "../src/metagame";
import { card } from "./helpers";

const base = { shareLast: null, sharePrev: null, recent: [], side: [], cw: {}, matchups: {} };
const life: MetaArchetypeStats = {
  ...base,
  name: "Lifegain", colors: "WB", lists: 40, share: 0.04, wins: 500, games: 1000,
  cw: { "Seam Rip": [40, 100], Bat: [270, 500] },
  matchups: { Red: [30, 60] },
  main: [
    { n: "Amalia", p: 1, a: 4 }, { n: "Case", p: 1, a: 4 }, { n: "Haliya", p: 1, a: 4 }, { n: "Moseo", p: 0.95, a: 4 },
    ...["C1", "C2", "C3", "C4"].map((n) => ({ n, p: 1, a: 4 })),
    { n: "Seam Rip", p: 0.3, a: 2 }, { n: "Bat", p: 0.6, a: 2 },
    { n: "Shrine", p: 1, a: 24, l: 1 as const },
  ],
  side: [{ n: "Duress", p: 0.8, a: 3 }],
};
const red: MetaArchetypeStats = { ...base, name: "Red", colors: "R", lists: 90, share: 0.1, wins: 1, games: 2, main: [{ n: "Bolt", p: 1, a: 4 }] };
const meta: MetaDetails = { days: 21, muDays: 75, lists: 900, matches: 1, events: 1, archetypes: [red, life] };
const infos = new Map([
  ["shrine", card("Shrine", { typeLine: "Land", producedMana: ["W", "B"] })],
  ["bolt", card("Bolt", { manaCost: "{R}" })],
]);

const list = (over: Record<string, number> = {}) =>
  Object.entries({ Amalia: 4, Case: 4, Haliya: 4, Moseo: 4, C1: 4, C2: 4, C3: 4, C4: 4, Bat: 4, Shrine: 24, ...over })
    .filter(([, qty]) => qty > 0)
    .map(([name, qty]) => ({ name, qty, isLand: name === "Shrine" }));
const run = (over: Record<string, number> = {}, side: { name: string; qty: number; isLand: boolean }[] = []) =>
  analyzeDeck({ main: list(over), side, meta, arch: life, infos });

test("riconosce il mazzo del meta più simile", () => {
  assert.equal(rankArchetypes(list({ Amalia: 2 }), meta)[0].arch.name, "Lifegain");
});

test("una modifica già giocata dalle liste regge", () => {
  const r = run({ Bat: 2, "Seam Rip": 2 });
  assert.equal(r.tone, "info");
  assert.equal(r.added.find((c) => c.name === "Seam Rip")?.wins?.clear, false);
});

const rich = (extra: Record<string, ReturnType<typeof card>> = {}) =>
  new Map([
    ...infos,
    ...["Amalia", "Case", "Haliya", "Moseo", "C1", "C2", "C3", "C4", "Bat"].map((n) => [n.toLowerCase(), card(n, { typeLine: "Creature — Bat", categories: ["creature"], cmc: 2, power: 2, manaCost: "{W}", oracleText: n === "Amalia" ? "Whenever you gain life, draw a card." : "Lifelink" })] as const),
    ...Object.entries(extra),
  ]);
const drain = card("Drain", { typeLine: "Creature — Bat", categories: ["creature"], cmc: 2, power: 2, manaCost: "{W}", oracleText: "Flying\nWhenever you gain life, each opponent loses 1 life." });
const vanilla = card("Vanilla", { typeLine: "Creature — Ox", categories: ["creature"], cmc: 5, power: 2, manaCost: "{4}{W}" });
const swap = (over: Record<string, number>) => analyzeDeck({ main: list(over), side: [], meta, arch: life, infos: rich({ drain, vanilla }) });

test("un innesto che nessuno gioca ma chiude la partita migliora il mazzo", () => {
  const r = swap({ C1: 0, Drain: 4 });
  assert.equal(r.tone, "good");
  assert.equal(r.swaps.length, 0);
  const close = r.axes.find((x) => x.axis === "close")!;
  assert.equal(close.after - close.before, 4);
  assert.deepEqual(r.added[0].impact?.theme?.id, "life");
});

test("carte che portano poco al posto di quelle base: peggiora e consiglia di rimetterle", () => {
  const r = swap({ Amalia: 0, Vanilla: 4 });
  assert.equal(r.tone, "bad");
  assert.deepEqual(r.swaps, [{ qty: 4, back: "Amalia", out: "Vanilla" }]);
});

test("senza i testi delle carte non giudica gli innesti", () => {
  const r = run({ C1: 0, Mystery: 4 });
  assert.equal(r.gain, undefined);
  assert.equal(r.tone, "info");
});

test("segnala carte che le terre non possono pagare e poche terre", () => {
  const r = run({ Bat: 0, Bolt: 4, Shrine: 20, C1: 8 });
  assert.ok(r.problems.some((p) => p.text.startsWith("Bolt")));
  assert.ok(r.problems.some((p) => p.text.includes("20 terre")));
  assert.match(r.added.find((c) => c.name === "Bolt")!.why, /Red/);
});

test("la sideboard mancante si nota solo se il mazzo ha una sideboard", () => {
  assert.equal(run().removed.some((c) => c.board === "side"), false);
  assert.ok(run({}, [{ name: "Other", qty: 2, isLand: false }]).removed.some((c) => c.name === "Duress"));
});

test("la lista media non supera 4 copie tra main e side", () => {
  const l = consensusList({ ...life, main: [{ n: "Vamp", p: 1, a: 3 }], side: [{ n: "Vamp", p: 1, a: 2 }] });
  assert.deepEqual([l.main, l.side], [[["Vamp", 3]], [["Vamp", 1]]]);
});

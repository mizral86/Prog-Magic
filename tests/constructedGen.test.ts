import { test } from "node:test";
import assert from "node:assert/strict";
import { archetype, chooseColors, generateConstructed, tagsOf } from "../src/constructedGen";
import type { CardInfo } from "../src/types";
import { card } from "./helpers";

const legal = (extra: Record<string, string> = {}) => ({ modern: "legal", vintage: "legal", ...extra });

function creature(name: string, cmc: number, col: "R" | "U" | "G", extra: Partial<CardInfo> = {}): CardInfo {
  return card(name, { cmc, typeLine: "Creature — Goblin", categories: ["creature"], colors: [col], colorIdentity: [col], pips: { [col]: 1 }, power: cmc + 1, legalities: legal(), ...extra });
}
function bolt(name: string, col: "R" | "U" = "R", extra: Partial<CardInfo> = {}): CardInfo {
  return card(name, { cmc: 1, typeLine: "Instant", categories: ["instant"], colors: [col], colorIdentity: [col], pips: { [col]: 1 }, oracleText: "This spell deals 3 damage to any target.", legalities: legal(), ...extra });
}
const basics = new Map<string, CardInfo>(
  ["Mountain", "Island", "Forest", "Plains", "Swamp"].map((n) => [n.toLowerCase(), card(n, { typeLine: `Basic Land — ${n}`, isLand: true, categories: ["land"] })]),
);

function pool(): CardInfo[] {
  const out: CardInfo[] = [];
  for (let i = 0; i < 14; i++) out.push(creature(`Goblin ${i}`, 1 + (i % 3), "R"));
  for (let i = 0; i < 6; i++) out.push(bolt(`Bolt ${i}`));
  out.push(creature("Blue Guy", 1, "U"));
  out.push(creature("Banned Guy", 1, "R", { legalities: { modern: "banned" } }));
  return out;
}

test("aggro rosso: 60 carte, 15 o meno in side, niente carte fuori colore o bandite", () => {
  const r = generateConstructed({
    format: "modern",
    arch: archetype("aggro"),
    colors: ["R"],
    include: [],
    meta: null,
    pool: pool(),
    queryRank: new Map(),
    basics,
    variety: 0,
  });
  const main = r.main.reduce((s, p) => s + p.qty, 0);
  assert.equal(main, 60);
  assert.ok(r.lands >= 19 && r.lands <= 22, `terre ${r.lands}`);
  assert.ok(!r.main.some((p) => p.card.name === "Blue Guy" || p.card.name === "Banned Guy"));
  assert.ok(r.main.every((p) => p.qty <= 4 || /basic/i.test(p.card.typeLine)));
  assert.ok(r.side.reduce((s, p) => s + p.qty, 0) <= 15);
});

test("le carte scelte entrano con le copie scelte, le ristrette con 1 copia", () => {
  const inc = bolt("Chosen Bolt");
  const restricted = bolt("Restricted Bolt", "R", { legalities: legal({ vintage: "restricted" }) });
  const r = generateConstructed({
    format: "vintage",
    arch: archetype("burn"),
    colors: ["R"],
    include: [{ card: inc, qty: 3 }],
    meta: null,
    pool: [...pool(), restricted],
    queryRank: new Map(),
    basics,
    variety: 0,
  });
  assert.equal(r.main.find((p) => p.card.name === "Chosen Bolt")?.qty, 3);
  const rb = r.main.find((p) => p.card.name === "Restricted Bolt");
  if (rb) assert.equal(rb.qty, 1);
});

test("colori: scelti, poi dalle carte incluse, poi dal meta dello stesso stile", () => {
  const arch = archetype("control");
  assert.deepEqual(chooseColors({ arch, chosen: ["U", "W"], include: [], meta: null }).colors, ["W", "U"]);
  assert.deepEqual(chooseColors({ arch, chosen: [], include: [bolt("x", "U")], meta: null }).colors, ["U"]);
  const meta = { days: 30, muDays: 30, lists: 1, matches: 0, events: 1, archetypes: [{ name: "Dimir Control", colors: "UB", lists: 10, share: 0.1, shareLast: null, sharePrev: null, wins: 0, games: 0, matchups: {}, main: [], side: [], recent: [] }] };
  assert.deepEqual(chooseColors({ arch, chosen: [], include: [], meta }).colors, ["U", "B"]);
  assert.deepEqual(chooseColors({ arch, chosen: [], include: [bolt("x", "U")], meta }).colors, ["U", "B"]);
});

test("ruoli: una rianimazione non è una rimozione, il ramp è solo economico", () => {
  const zombify = card("Zombify", { cmc: 4, typeLine: "Sorcery", categories: ["sorcery"], oracleText: "Return target creature card from your graveyard to the battlefield." });
  const t = tagsOf(zombify);
  assert.ok(t.has("reanimate"));
  assert.ok(!t.has("removal"));
  const big = card("Big", { cmc: 7, typeLine: "Creature — Giant", categories: ["creature"], oracleText: "{T}: Add {G}{G}." });
  assert.ok(!tagsOf(big).has("ramp"));
});

import { combineArchetypes } from "../src/constructedGen";
import { answersOf, plansOf } from "../src/metaSideboard";

test("archetipi combinati: nome, posti per ruolo di entrambi, terre in mezzo", () => {
  const a = combineArchetypes(["aggro", "tokens"]);
  assert.equal(a.label, "Aggro + Pedine");
  assert.deepEqual(a.ids, ["aggro", "tokens"]);
  assert.ok(a.slots.some((s) => s.tag === "token") && a.slots.some((s) => s.tag === "cheapCreature"));
  assert.ok(a.lands[0] >= 19 && a.lands[1] <= 24);
  assert.equal(combineArchetypes(["control"]).id, "control");
});

test("sideboard dal meta: piani dei mazzi e risposte", () => {
  assert.ok(plansOf("Dimir Reanimator").includes("graveyard"));
  assert.ok(plansOf("Grixis Affinity").includes("artifacts"));
  assert.ok(plansOf("Ruby Storm").includes("combo"));
  const rip = card("Rest in Peace", { cmc: 2, typeLine: "Enchantment", categories: ["enchantment"], oracleText: "When Rest in Peace enters, exile all graveyards. If a card or token would be put into a graveyard from anywhere, exile it instead." });
  assert.ok(answersOf(rip).has("graveHate"));
  const grapeshot = card("Grapeshot", { cmc: 2, typeLine: "Sorcery", categories: ["sorcery"], oracleText: "Grapeshot deals 1 damage to any target. Storm" });
  assert.ok(!answersOf(grapeshot).has("cheapRemoval"));
});

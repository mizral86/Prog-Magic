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

test("blink: chi fa rientrare le proprie carte, non le rimozioni temporanee", () => {
  const spell = (name: string, oracleText: string) => tagsOf(card(name, { cmc: 1, typeLine: "Instant", categories: ["instant"], oracleText }));
  const cre = (name: string, oracleText: string) => tagsOf(card(name, { cmc: 3, typeLine: "Creature", categories: ["creature"], oracleText }));
  assert.ok(spell("Ephemerate", "Exile target creature you control, then return it to the battlefield under its owner's control.\nRebound").has("blink"));
  assert.ok(spell("Ghostly Flicker", "Exile two target artifacts, creatures, and/or lands you control, then return those cards to the battlefield under your control.").has("blink"));
  const wisp = cre("Flickerwisp", "Flying\nWhen this creature enters, exile another target permanent. Return that card to the battlefield under its owner's control at the beginning of the next end step.");
  assert.ok(wisp.has("blink") && wisp.has("etb"));
  assert.ok(cre("Phelia", "Flash\nWhenever Phelia attacks, exile up to one other target nonland permanent. At the beginning of the next end step, return that card to the battlefield under its owner's control.").has("blink"));
  assert.ok(!spell("Journey to Nowhere", "When this enchantment enters, exile target creature.\nWhen this enchantment leaves the battlefield, return the exiled card to the battlefield under its owner's control.").has("blink"));
  assert.ok(!cre("Banisher Priest", "When this creature enters, exile target creature an opponent controls until this creature leaves the battlefield.").has("blink"));
  assert.ok(!cre("Soul Warden", "Whenever another creature enters, you gain 1 life.").has("etb"));
});

test("blink: colori dal mazzo Blink del meta, altrimenti bianco-blu", () => {
  const arch = archetype("blink");
  assert.equal(arch.id, "blink");
  assert.deepEqual(chooseColors({ arch, chosen: [], include: [], meta: null }).colors, ["W", "U"]);
  const base = { lists: 10, shareLast: null, sharePrev: null, wins: 0, games: 0, matchups: {}, main: [], side: [], recent: [] };
  const meta = { days: 30, muDays: 30, lists: 1, matches: 0, events: 1, archetypes: [{ name: "Rakdos Midrange", colors: "BR", share: 0.2, ...base }, { name: "Esper Blink", colors: "WUB", share: 0.03, ...base }] };
  assert.deepEqual(chooseColors({ arch, chosen: [], include: [], meta }).colors, ["W", "U", "B"]);
});

test("bounce: distingue chi riprende le proprie carte da chi rimbalza quelle avversarie", () => {
  const tags = (oracleText: string) => tagsOf(card("X", { cmc: 2, typeLine: "Creature", categories: ["creature"], oracleText }));
  const sky = tags("Flying\nWhen this creature enters, return a permanent you control to its owner's hand.");
  assert.ok(sky.has("selfBounce") && !sky.has("bounce"));
  const pixie = tags("Flying\nWhen this creature enters, return up to one target non-Faerie, nonland permanent you control to its owner's hand.");
  assert.ok(pixie.has("selfBounce") && !pixie.has("bounce"));
  assert.ok(tags("Return target creature to its owner's hand.").has("bounce"));
  assert.ok(tags("When this creature enters, return up to one other target creature to its owner's hand.").has("bounce"));
  assert.ok(tags("Return target spell or nonland permanent an opponent controls to its owner's hand.").has("bounce"));
  assert.ok(!tags("Return target creature card from your graveyard to your hand.").has("bounce"));
  assert.equal(archetype("bounce").id, "bounce");
});

test("blink: un tetto alle carte che fanno rientrare lascia posto alle creature con effetto quando entrano", () => {
  const w = (name: string, oracleText: string, cre: boolean) =>
    card(name, { cmc: 2, typeLine: cre ? "Creature" : "Instant", categories: [cre ? "creature" : "instant"], colors: ["W"], colorIdentity: ["W"], pips: { W: 1 }, power: 2, oracleText, legalities: legal() });
  const p: CardInfo[] = [];
  for (let i = 0; i < 12; i++) {
    p.push(w(`Shimmer ${i}`, "Exile target creature you control, then return it to the battlefield under its owner's control.", false));
    p.push(w(`Helper ${i}`, "When this creature enters, draw a card.", true));
  }
  const r = generateConstructed({ format: "modern", arch: archetype("blink"), colors: ["W"], include: [], meta: null, pool: p, queryRank: new Map(), basics, variety: 0 });
  const n = (s: string) => r.main.filter((x) => x.card.name.startsWith(s)).reduce((t, x) => t + x.qty, 0);
  assert.ok(n("Shimmer") >= 8 && n("Shimmer") <= 14, `blink ${n("Shimmer")}`);
  assert.ok(n("Helper") >= 16, `etb ${n("Helper")}`);
  assert.equal(r.main.reduce((t, x) => t + x.qty, 0), 60);
});

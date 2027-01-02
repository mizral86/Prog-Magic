import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PauperData, pauperGrade, pauperOf, pauperReasons, pauperVerdict } from "../src/pauper";
// @ts-ignore script senza tipi
import { front, readDecks, signature, updateHistory, usage } from "../scripts/update-pauper.mjs";

const deck = (main: [string, number][], side: [string, number][] = []) => ({
  Mainboard: main.map(([CardName, Count]) => ({ CardName, Count })),
  Sideboard: side.map(([CardName, Count]) => ({ CardName, Count })),
});
const event = (day: string, ...Decks: unknown[]) => ({ Tournament: { Date: `${day}T00:00:00` }, Decks });

test("lettura delle liste: nomi del fronte, altri nomi, liste incomplete scartate", () => {
  const d = readDecks(
    event("2026-12-01", deck([["Fire/Ice", 4], ["Kavaero", 4], ["Island", 52]], [["Pyroblast", 3]]), deck([["Island", 40]])),
    { Kavaero: "Superior Spider-Man" },
  );
  assert.equal(d.length, 1);
  assert.deepEqual([...d[0].main.keys()], ["Fire", "Superior Spider-Man", "Island"]);
  assert.ok(d[0].side.has("Pyroblast"));
  assert.equal(front("Delver of Secrets // Insectile Aberration"), "Delver of Secrets");
});

test("una carta nuova si conta solo sulle liste dopo l'uscita", () => {
  const old = readDecks(event("2026-10-01", ...Array(8).fill(deck([["Bolt", 4], ["Mountain", 56]]))));
  const now = readDecks(event("2026-12-01", deck([["New", 2], ["Mountain", 58]]), deck([["Bolt", 4], ["Mountain", 56]])));
  const { total, cards } = usage([...old, ...now], new Map([["Bolt", "1993-08-05"], ["New", "2026-11-13"]]), "2026-12-01");
  assert.equal(total, 10);
  assert.equal(cards.get("New").share, 0.5);
  assert.equal(cards.get("Bolt").share, 0.9);
});

test("la storia tiene i semestri vecchi e salta quello scaricato a metà", () => {
  const d = [...readDecks(event("2025-12-01", deck([["A", 60]]))), ...readDecks(event("2026-03-01", deck([["B", 60]])))];
  const h = updateHistory({ "2025b": { lists: 900, cards: { A: 30 } } }, d, false);
  assert.equal(h["2025b"].lists, 900);
  assert.deepEqual(h["2026a"], { lists: 1, cards: { B: 1 } });
});

test("carte identiche con un altro nome", () => {
  const land = (name: string, text: string) => ({ name, text, cost: "", type: "Land", power: undefined, toughness: undefined });
  const a = land("Bajor", "This land enters tapped.\nWhen this land enters, you gain 1 life.\n{T}: Add {R} or {W}.");
  const b = land("Wind-Scarred Crag", "Wind-Scarred Crag enters tapped.\nWhen Wind-Scarred Crag enters, you gain 1 life.\n{T}: Add {R} or {W}.");
  assert.equal(signature(a), signature(b));
  assert.notEqual(signature(a), signature(land("X", "{T}: Add {R}.")));
});

test("voti: tornei prima, poi carta identica, poi stima", () => {
  assert.equal(pauperGrade(24), "A+");
  assert.equal(pauperGrade(0.5), "C+");
  assert.equal(pauperGrade(0), "F");
  assert.deepEqual(pauperVerdict(undefined, false), { kind: "real", g: "F" });
  assert.deepEqual(pauperVerdict({ s: 5.2, nw: 1, e: 0.1 }, false), { kind: "real", g: "A-" });
  assert.deepEqual(pauperVerdict({ s: 0.1, nw: 1, tw: ["Crag", 2], e: 0.99 }, true), { kind: "twin", g: "B" });
  assert.deepEqual(pauperVerdict({ s: 0, nw: 1, e: 0.97 }, false), { kind: "guess", g: "B-" });
  assert.deepEqual(pauperVerdict({ s: 0, nw: 1, e: 0.97 }, true), { kind: "wait", g: null });
  assert.deepEqual(pauperVerdict({ s: 0, nw: 1, e: 0.3 }, false), { kind: "wait", g: null });
});

test("motivi dal testo", () => {
  const r = pauperReasons({ oracleText: "Draw a card. This deals 2 damage to target opponent.", cmc: 2, categories: ["artifact"] } as never);
  assert.deepEqual(r, ["fa pescare", "toglie minacce"]);
});

test("file dei voti: dati coerenti", () => {
  const d = JSON.parse(readFileSync(new URL("../public/pauper.json", import.meta.url), "utf8")) as PauperData;
  assert.ok(d.lists > 5000 && d.sets.length > 150);
  assert.ok(pauperOf(d, "Lightning Bolt")!.s > 5);
  assert.equal(pauperOf(d, "constructor"), undefined);
  for (const s of d.sets) for (const n of s.t) assert.ok(pauperOf(d, n)!.s >= 0.5, `${s.c}: ${n}`);
});

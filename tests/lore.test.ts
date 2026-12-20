import { test } from "node:test";
import assert from "node:assert/strict";
import { PLANES, SAGAS, SETS, WALKERS, chapterForSet, planeForSet, walkerForType } from "../src/lore/data";

const planeIds = new Set(PLANES.map((p) => p.id));
const walkerIds = new Set(WALKERS.map((w) => w.id));

test("id unici e riferimenti tra piani, planeswalker e saghe validi", () => {
  assert.equal(planeIds.size, PLANES.length);
  assert.equal(walkerIds.size, WALKERS.length);
  for (const p of PLANES) for (const w of p.people) assert.ok(walkerIds.has(w), `${p.id} → ${w}`);
  for (const w of WALKERS) assert.ok(!w.home || planeIds.has(w.home), `${w.id} home ${w.home}`);
  for (const s of SAGAS) {
    for (const p of s.planes) assert.ok(planeIds.has(p), `${s.id} → ${p}`);
    for (const w of s.walkers) assert.ok(walkerIds.has(w), `${s.id} → ${w}`);
  }
});

test("ogni edizione citata ha nome e anno", () => {
  const cited = [...PLANES.flatMap((p) => p.sets), ...SAGAS.flatMap((s) => s.chapters.flatMap((c) => c.sets))];
  for (const c of cited) assert.ok(SETS[c], `manca ${c} in SETS`);
});

test("testi sempre in italiano e inglese", () => {
  const pairs = [
    ...PLANES.flatMap((p) => [p.name, p.sub, ...p.text]),
    ...WALKERS.flatMap((w) => [w.title, ...w.text, ...w.moments.map((m) => m.what)]),
    ...SAGAS.flatMap((s) => [s.title, s.sub, ...s.chapters.flatMap((c) => [c.title, ...c.text])]),
  ];
  for (const [it, en] of pairs) assert.ok(it.trim() && en.trim(), `testo vuoto: ${it || en}`);
});

test("collegamenti dalla scheda carta", () => {
  assert.equal(planeForSet("MKM")?.id, "ravnica");
  assert.equal(walkerForType("Legendary Planeswalker — Jace")?.id, "jace");
  assert.equal(walkerForType("Legendary Creature — Human"), undefined);
  assert.equal(chapterForSet("fra")?.saga.id, "frattura");
});

// Sideboard dal meta attuale: guarda i mazzi più giocati del formato
// (public/meta/<formato>.json), capisce cosa fanno (cimitero, artefatti,
// aggro, combo, controllo, ramp) e sceglie 15 carte nei colori del mazzo che
// rispondono a quei piani, in proporzione a quanto sono giocati.
//
// Le carte vengono dalle sideboard vere dei mazzi del meta nei colori del
// mazzo (quello che i giocatori mettono davvero) e da ricerche Scryfall di
// risposte (odio cimitero, artefatti, spazzavia, counter, scarto…).

import { hosedColors } from "./cardRoles";
import { key } from "./edh";
import type { MetaArchetypeStats, MetaDetails } from "./metagame";
import { COLORS } from "./types";
import type { CardInfo, Color } from "./types";

export type Plan = "graveyard" | "artifacts" | "aggro" | "combo" | "control" | "ramp" | "midrange";

export const PLAN_LABEL: Record<Plan, string> = {
  graveyard: "cimitero",
  artifacts: "artefatti",
  aggro: "aggressivi",
  combo: "combo",
  control: "controllo",
  ramp: "ramp e mana grosso",
  midrange: "midrange",
};

/**
 * Cosa fa un mazzo del meta (può fare più cose). Con le carte della lista
 * (infos) si guarda cosa gioca davvero; il nome aiuta soprattutto per le combo.
 */
export function plansOf(name: string, cards?: { card: CardInfo; n: number }[]): Plan[] {
  const out = new Set<Plan>(plansFromName(name));
  if (cards?.length) {
    // Il nome dice lo stile (aggro, controllo…) quando c'è; dalle carte si
    // aggiunge se il mazzo usa il cimitero o tanti artefatti.
    const fromCards = plansFromCards(cards);
    const styled = [...out].some((p) => p !== "graveyard" && p !== "artifacts");
    for (const p of fromCards) if (!styled || p === "graveyard" || p === "artifacts") out.add(p);
  }
  if (!out.size) out.add("midrange");
  return [...out];
}

function plansFromCards(cards: { card: CardInfo; n: number }[]): Plan[] {
  let creatures = 0, spells = 0, cmc = 0, artifacts = 0, grave = 0, inter = 0, ramp = 0, big = 0, burn = 0;
  for (const { card: c, n } of cards) {
    if (c.isLand) continue;
    const t = text(c);
    spells += n;
    cmc += c.cmc * n;
    if (c.categories.includes("creature")) creatures += n;
    if (c.categories.includes("artifact")) artifacts += n;
    if (/\b(flashback|escape|unearth|delve|dredge|disturb|embalm|eternalize|jump-start|retrace|mill|surveil)\b|from your graveyard|from a graveyard onto the battlefield|into your graveyard/.test(t)) grave += n;
    if (/counter target|(destroy|exile) (target|all)|deals? \d+ damage to (target|any|each)|draw (two|three|a card)|target creature gets -/.test(t)) inter += n;
    if ((c.manaAbility || /search your library for (a|up to \w+) (basic )?lands?/.test(t)) && c.cmc <= 3) ramp += n;
    if (c.cmc >= 6) big += n;
    if (/deals? \d+ damage to (any target|each opponent|target player)/.test(t)) burn += n;
  }
  const avg = spells ? cmc / spells : 0;
  const out: Plan[] = [];
  if (grave >= 14) out.push("graveyard");
  if (artifacts >= 14) out.push("artifacts");
  if ((creatures >= 14 && avg <= 2.4) || burn >= 12) out.push("aggro");
  if (inter >= 18 && creatures <= 12) out.push("control");
  if (ramp >= 8 || big >= 6) out.push("ramp");
  if (!out.length && creatures >= 10) out.push("midrange");
  return out;
}

function plansFromName(name: string): Plan[] {
  const n = name.toLowerCase();
  const out: Plan[] = [];
  if (/reanimat|dredge|graveyard|living end|goryo|hogaak|necro|neobrand|frog|delirium|phoenix|unearth|persist|breach|lurrus breach|sewer|cam combo/.test(n)) out.push("graveyard");
  if (/affinity|artifact|shops|urza|thopter|construct|metalcraft|cutter|robots|jewel|hammer|vehicles/.test(n)) out.push("artifacts");
  if (/aggro|burn|zoo|energy|humans|stompy|weenie|knights|heroic|landfall|madness|red deck|mice|prowess|rally|tokens|elves|goblins|merfolk|slivers|boros|lifegain|pride|kuldotha|initiative|sligh|faeries|delver|terror/.test(n)) out.push("aggro");
  if (/combo|storm|show|doomsday|oath|breach|titan|scapeshift|greasefang|aluren|belcher|spy|ruby|cauldron|depths|painter|kiln|lessons|neobrand|living end|tameshi|amulet/.test(n)) out.push("combo");
  if (/control|miracles|stoneblade/.test(n)) out.push("control");
  if (/midrange|blink|rock/.test(n)) out.push("midrange");
  if (/ramp|tron|eldrazi|titan|scapeshift|lands\b|valakut|amulet|big|shops/.test(n)) out.push("ramp");
  return out;
}

/** Ruoli di una carta di sideboard (risposte). */
export type Answer = "graveHate" | "artifactHate" | "wipe" | "cheapRemoval" | "lifegain" | "counter" | "discard" | "hoser" | "landHate";

const PLAN_ANSWERS: Record<Plan, Answer[]> = {
  graveyard: ["graveHate"],
  artifacts: ["artifactHate"],
  aggro: ["wipe", "cheapRemoval", "lifegain", "hoser"],
  combo: ["counter", "discard", "graveHate"],
  control: ["counter", "discard"],
  ramp: ["counter", "discard", "landHate"],
  midrange: ["discard", "cheapRemoval", "counter"],
};

function text(c: CardInfo): string {
  return (c.frontText ?? c.oracleText ?? "").toLowerCase();
}

export function answersOf(c: CardInfo): Set<Answer> {
  const t = text(c);
  const out = new Set<Answer>();
  if (c.isLand) return out;
  if (
    /exile (all |each |target |up to \w+ target )?(cards?|creature cards?) from (a|target player's|an opponent's|each opponent's|target opponent's|all|their)? ?graveyards?|exile (each opponent's|target player's|all|target opponent's) graveyards?|cards in graveyards can't|would be put into (a|an opponent's) graveyard[^.]*exile|exiles? (a|target) card from (a|their) graveyard/.test(t)
  )
    out.add("graveHate");
  if (/(destroy|exile) (target|all|each|up to \w+ target) (artifacts?|enchantments?|noncreature)|artifact or enchantment|(destroy|exile) target (nonland )?permanent|artifacts? can't|activated abilities of artifacts/.test(t)) out.add("artifactHate");
  if (/(destroy|exile) all (other )?(creatures|nonland permanents)|all creatures get -\d|deals? \d+ damage to each (creature|other creature)|each creature gets -/.test(t)) out.add("wipe");
  if (c.cmc <= 2 && !out.has("wipe") && /(destroy|exile) target (creature|attacking)|deals? ([2-9]|\d\d) damage to (target creature|any target)|target creature gets -\d/.test(t) && !/target creature card/.test(t)) out.add("cheapRemoval");
  if (!c.categories.includes("creature") && /gain \d+ life|you gain life/.test(t)) out.add("lifegain");
  if (c.categories.includes("creature") && c.cmc <= 3 && /lifelink/.test(t)) out.add("lifegain");
  if (/counter target (spell|noncreature spell|instant|activated|creature spell|artifact)/.test(t)) out.add("counter");
  if (/target (player|opponent) (reveals|discards)|each opponent discards|reveals? (their|his or her) hand/.test(t)) out.add("discard");
  if (hosedColors(c).length) out.add("hoser");
  if (/(destroy|exile) target (nonbasic )?land|nonbasic lands are mountains|lands? (don't|can't) untap|each land is a|players can't search libraries|nonbasic lands/.test(t)) out.add("landHate");
  return out;
}

const ANSWER_WHY: Record<Answer, string> = {
  graveHate: "odio cimitero",
  artifactHate: "rimuove artefatti",
  wipe: "spazzavia",
  cheapRemoval: "rimozione economica",
  lifegain: "guadagna vita",
  counter: "counter",
  discard: "scarto",
  hoser: "punisce un colore",
  landHate: "contro le terre speciali",
};

export interface SidePick {
  card: CardInfo;
  qty: number;
  why: string;
}

export interface MetaSideResult {
  picks: SidePick[];
  /** Piani del meta con la loro quota (somma delle quote dei mazzi). */
  plans: { plan: Plan; share: number; decks: string[] }[];
}

export interface MetaSideInput {
  format: string;
  colors: Color[];
  meta: MetaDetails;
  /** Carte candidate (sideboard del meta + ricerche Scryfall). */
  pool: CardInfo[];
  /** Carte delle liste del meta con i dati Scryfall (per capire cosa fanno i mazzi). */
  infos?: Map<string, CardInfo>;
  /** Carte già nel main (non si ripetono). */
  mainKeys: Set<string>;
  /** Carte scelte dall'utente da tenere (contano nelle 15). */
  keep?: SidePick[];
  variety?: number;
  size?: number;
}

function rnd(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

function legal(c: CardInfo, f: string): "legal" | "restricted" | null {
  if (!c.legalities) return "legal";
  const l = c.legalities[f];
  return l === "legal" ? "legal" : l === "restricted" ? "restricted" : null;
}

function colorsOf(s: string): Color[] {
  return COLORS.filter((c) => s.includes(c));
}

/** Mazzi del meta da considerare: i più giocati, fino a coprire l'85% (max 12). */
export function topDecks(meta: MetaDetails): MetaArchetypeStats[] {
  const sorted = [...meta.archetypes].sort((a, b) => b.share - a.share);
  const out: MetaArchetypeStats[] = [];
  let tot = 0;
  for (const a of sorted) {
    if (out.length >= 12 || (tot >= 0.85 && out.length >= 5)) break;
    if (a.share < 0.01 && out.length >= 5) break;
    out.push(a);
    tot += a.share;
  }
  return out;
}

export function metaSideboard(inp: MetaSideInput): MetaSideResult {
  const size = inp.size ?? 15;
  const deck = new Set(inp.colors);
  const rand = rnd(Math.floor((inp.variety ?? 0) * 7919) + 53);
  const decks = topDecks(inp.meta);

  // ---- piani del meta
  const planMap = new Map<Plan, { share: number; decks: string[] }>();
  for (const a of decks) {
    const cards = inp.infos
      ? a.main.flatMap((s) => {
          const c = inp.infos!.get(key(s.n));
          return c ? [{ card: c, n: s.a * s.p }] : [];
        })
      : undefined;
    const ps = plansOf(a.name, cards && cards.length >= a.main.length * 0.6 ? cards : undefined);
    for (const p of ps) {
      const e = planMap.get(p) ?? { share: 0, decks: [] };
      e.share += a.share / Math.sqrt(ps.length);
      e.decks.push(a.name);
      planMap.set(p, e);
    }
  }
  const plans = [...planMap].map(([plan, e]) => ({ plan, ...e })).sort((a, b) => b.share - a.share);
  const totPlan = plans.reduce((s, p) => s + p.share, 0) || 1;

  // ---- quanto i giocatori nei colori del mazzo mettono ogni carta in sideboard
  const sideUse = new Map<string, { w: number; copies: number; cw: number }>();
  for (const a of inp.meta.archetypes) {
    const cs = colorsOf(a.colors);
    const cw = !cs.length ? 0.5 : cs.every((c) => deck.has(c)) ? 1 : cs.some((c) => deck.has(c)) ? 0.5 : 0;
    if (!cw) continue;
    const w = cw * (0.4 + 0.6 * Math.min(1, a.share / 0.05));
    for (const s of a.side) {
      const k = key(s.n);
      const e = sideUse.get(k) ?? { w: 0, copies: 0, cw: 0 };
      e.w += s.p * w;
      e.copies += s.a * s.p * w;
      e.cw += s.p * w;
      sideUse.set(k, e);
    }
  }

  // ---- colori del meta (per le carte che puniscono un colore: Pyroblast, Kor Firewalker…)
  const colorShare: Record<string, number> = {};
  for (const a of decks) for (const c of colorsOf(a.colors)) colorShare[c] = (colorShare[c] ?? 0) + a.share;

  // ---- candidate
  const seen = new Set<string>();
  const cands: { c: CardInfo; ans: Set<Answer> }[] = [];
  for (const c of inp.pool) {
    const k = key(c.name);
    if (seen.has(k) || inp.mainKeys.has(k)) continue;
    seen.add(k);
    if (c.isLand || !legal(c, inp.format) || !c.colorIdentity.every((x) => deck.has(x))) continue;
    const ans = answersOf(c);
    if (!ans.size && !sideUse.has(k)) continue;
    if (c.cmc > 5) continue;
    if (c.categories.includes("creature") && c.cmc >= 4 && !sideUse.has(k)) continue;
    cands.push({ c, ans });
  }

  // Valore di una carta contro un piano.
  const planFit = (ans: Set<Answer>, plan: Plan) => PLAN_ANSWERS[plan].some((a) => ans.has(a));
  const hoserValue = (c: CardInfo) => hosedColors(c).reduce((s, col) => s + (colorShare[col] ?? 0), 0);
  const score = (x: { c: CardInfo; ans: Set<Answer> }): number => {
    const u = sideUse.get(key(x.c.name));
    let s = u ? 1.8 * Math.min(1.5, u.w) : 0;
    for (const p of plans) if (planFit(x.ans, p.plan)) s += (1.5 * p.share) / totPlan;
    if (x.ans.has("hoser")) s += 2.5 * Math.min(0.6, hoserValue(x.c)) - 0.4;
    if (x.c.cmc <= 2) s += 0.25;
    if (x.c.cmc >= 4) s -= 0.3;
    if (x.c.edhrecRank) s += 0.15 * Math.max(0, 1 - x.c.edhrecRank / 15000);
    return s + (rand() - 0.5) * 0.3 * (1 + 2 * (inp.variety ?? 0));
  };
  const scored = cands.map((x) => ({ ...x, s: score(x) })).sort((a, b) => b.s - a.s);

  // ---- posti per piano (in proporzione alla quota; almeno 2 se il piano pesa ≥ 8%)
  const picks: SidePick[] = [...(inp.keep ?? [])];
  const picked = new Set(picks.map((p) => key(p.card.name)));
  const count = () => picks.reduce((s, p) => s + p.qty, 0);
  const want = new Map<Plan, number>();
  for (const p of plans) {
    const n = Math.round((size * p.share) / totPlan);
    want.set(p.plan, p.share / totPlan >= 0.08 ? Math.max(2, n) : n);
  }
  const have = new Map<Plan, number>();
  const credit = (ans: Set<Answer>, qty: number) => {
    for (const p of plans) if (planFit(ans, p.plan)) have.set(p.plan, (have.get(p.plan) ?? 0) + qty);
  };
  for (const p of picks) credit(answersOf(p.card), p.qty);

  const whyOf = (x: { c: CardInfo; ans: Set<Answer> }, forPlan?: Plan): string => {
    if (x.ans.has("hoser") && hoserValue(x.c) >= 0.12 && (!forPlan || forPlan === "aggro")) {
      const cols = hosedColors(x.c);
      const vs = decks.filter((d) => cols.some((c) => d.colors.includes(c))).slice(0, 2).map((d) => d.name);
      if (vs.length) return `punisce un colore · contro ${vs.join(", ")}`;
    }
    const plan = forPlan ? plans.find((p) => p.plan === forPlan) : plans.find((p) => planFit(x.ans, p.plan));
    if (plan) {
      const role = PLAN_ANSWERS[plan.plan].find((a) => x.ans.has(a));
      return `${role ? ANSWER_WHY[role] : "risposta"} · contro ${plan.decks.slice(0, 2).join(", ")} (${Math.round(Math.min(1, plan.share) * 100)}% del meta)`;
    }
    const u = sideUse.get(key(x.c.name));
    const first = [...x.ans][0];
    return u ? "giocata in sideboard dai mazzi nei tuoi colori" : first ? ANSWER_WHY[first] : "sideboard";
  };
  const copies = (x: { c: CardInfo }, room: number): number => {
    if (legal(x.c, inp.format) === "restricted") return 1;
    const u = sideUse.get(key(x.c.name));
    const n = u && u.cw > 0.15 ? Math.round(u.copies / u.cw) : 2;
    return Math.max(1, Math.min(3, n, room));
  };
  const add = (x: (typeof scored)[number], forPlan?: Plan) => {
    const k = key(x.c.name);
    if (picked.has(k) || count() >= size) return false;
    const q = copies(x, size - count());
    picked.add(k);
    picks.push({ card: x.c, qty: q, why: whyOf(x, forPlan) });
    credit(x.ans, q);
    return true;
  };

  // 1) per ogni piano, dal più giocato, le migliori risposte fino ai posti previsti
  for (const p of plans) {
    for (const x of scored) {
      if ((have.get(p.plan) ?? 0) >= (want.get(p.plan) ?? 0) || count() >= size) break;
      if (planFit(x.ans, p.plan)) add(x, p.plan);
    }
  }
  // 2) il resto: le carte migliori (spesso quelle che i giocatori mettono davvero)
  for (const x of scored) {
    if (count() >= size) break;
    add(x);
  }
  return { picks, plans };
}

/** Ricerche Scryfall di risposte da sideboard nei colori del mazzo. */
export function sideQueries(format: string, colors: Color[]): string[] {
  const id = colors.length ? `id<=${colors.join("").toLowerCase()}` : "id:c";
  const base = `f:${format} ${id} -t:land`;
  const q = [
    `${base} (o:"exile target card from a graveyard" or o:"exile all cards from" or o:"exile each opponent's graveyard" or o:"exile all graveyards" or o:"would be put into a graveyard") cmc<=3`,
    `${base} (o:"destroy target artifact" or o:"destroy target enchantment" or o:"artifact or enchantment" or o:"exile target artifact") cmc<=3`,
    `${base} (o:"destroy all creatures" or o:"damage to each creature" or o:"all creatures get -") cmc<=5`,
    `${base} (o:"protection from" or o:"spell you control" o:"counter target") cmc<=2`,
  ];
  if (colors.includes("U")) q.push(`${base} o:"counter target" cmc<=3`);
  if (colors.includes("B")) q.push(`${base} (o:"reveals their hand" or o:"target player discards" or o:"target opponent reveals") cmc<=2`);
  return q;
}

/** Carte del main dei mazzi più giocati (per capire cosa fanno). */
export function topMainNames(meta: MetaDetails): string[] {
  return [...new Set(topDecks(meta).flatMap((a) => a.main.map((s) => s.n)))];
}

/** Carte di sideboard dei mazzi del meta nei colori del mazzo (da scaricare). */
export function metaSideNames(meta: MetaDetails, colors: Color[]): string[] {
  const deck = new Set(colors);
  const out = new Set<string>();
  for (const a of meta.archetypes) {
    const cs = colorsOf(a.colors);
    if (cs.length && !cs.some((c) => deck.has(c))) continue;
    for (const s of a.side) out.add(s.n);
  }
  return [...out];
}

/** Scarica le candidate: sideboard del meta nei colori + ricerche Scryfall. */
export async function loadSidePool(format: string, colors: Color[], meta: MetaDetails, onStep?: (s: string) => void): Promise<CardInfo[]> {
  const { resolveCards, searchCards } = await import("./scryfall");
  const pool: CardInfo[] = [];
  const names = [...new Set([...metaSideNames(meta, colors), ...topMainNames(meta)])];
  if (names.length) {
    onStep?.(`Scarico le ${names.length} carte delle sideboard del meta…`);
    try {
      pool.push(...(await resolveCards(names)).cards.values());
    } catch {
      /* si va avanti con le ricerche */
    }
  }
  onStep?.("Cerco le risposte su Scryfall…");
  for (const q of sideQueries(format, colors)) {
    try {
      pool.push(...(await searchCards(q, { order: "edhrec", dir: "asc" })));
    } catch {
      /* una ricerca che non risponde non blocca le altre */
    }
    await new Promise((r) => setTimeout(r, 110));
  }
  return pool;
}

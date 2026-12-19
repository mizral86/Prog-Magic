// Generatore di mazzi Commander: dato il comandante e il Bracket scelto crea
// una lista di 100 carte (comandante compreso).
//
// Da dove vengono le carte:
//  - EDHREC (pagina del comandante): carte più giocate e con più sinergia;
//  - Scryfall: carte più giocate in Commander nei colori del comandante e
//    carte legate al suo tema (segnalini +1/+1, pedine, cimitero…), usate
//    per riempire i buchi e quando EDHREC non risponde.
//
// Regole del Bracket (vedi bracket.ts): Game Changers e fast mana entro i
// limiti, niente combo a 2 carte fino al Bracket 3, al massimo 1 turno extra
// fino al 3, niente distruzione di terre di massa sotto il 5. Nei Bracket alti
// il generatore aggiunge apposta Game Changers, tutor e (4-5) una combo, così
// il mazzo arriva davvero al livello scelto.

import { BracketN, identityFits, isExtraTurn, isMld, isTutor, LIMITS, mainRole } from "./bracket";
import { Combo, EdhrecCommander, FAST_MANA_GC, isHardCombo, key } from "./edh";
import { makeDeckCard } from "./decks";
import type { DeckCard } from "./decks";
import type { CardInfo, Color } from "./types";

export interface GenInput {
  commander: CardInfo;
  bracket: BracketN;
  edhrec: EdhrecCommander | null;
  /** Carte candidate con i dati Scryfall (EDHREC + Scryfall), senza doppioni. */
  pool: CardInfo[];
  /** Posizione nelle ricerche Scryfall per tema (0 = la più giocata). */
  themeRank: Map<string, number>;
  gcNames: Set<string>;
  combos: Combo[];
  /** Terre base già risolte (Plains, Island…, Wastes). */
  basics: Map<string, CardInfo>;
  /** 0 = lista "migliore"; valori più alti mescolano un po' le scelte. */
  variety: number;
}

export interface GenPick {
  card: CardInfo;
  role: string;
  why: string;
  qty: number;
}

export interface GenResult {
  cards: DeckCard[];
  picks: GenPick[];
  lands: number;
  basics: number;
  /** Note per l'utente (es. "EDHREC non raggiungibile"). */
  notes: string[];
  comboAdded?: Combo;
}

const BASIC_OF: Record<Color, string> = { W: "Plains", U: "Island", B: "Swamp", R: "Mountain", G: "Forest" };
export const BASIC_NAMES = [...Object.values(BASIC_OF), "Wastes"];

/** Terre che in un mazzo monocolore non servono (danno colori che non si usano). */
const MULTI_ONLY_LANDS = new Set(
  ["Command Tower", "Exotic Orchard", "Reflecting Pool", "Path of Ancestry", "Mana Confluence", "City of Brass", "Plaza of Harmony", "Opal Palace"].map(key),
);

const ROLE_WHY: Record<string, string> = {
  ramp: "ramp",
  draw: "pescata",
  removal: "rimozione",
  boardwipe: "spazzavia",
  counter: "counter",
  tutor: "tutor",
  land: "terra",
};

/** Quante carte di ogni ruolo cercare (minimi, il resto va alle carte più forti). */
function quotas(b: BracketN): Record<string, number> {
  return {
    ramp: b >= 4 ? 12 : 10,
    draw: 10,
    removal: b >= 3 ? 8 : 7,
    boardwipe: b === 5 ? 2 : 3,
  };
}

function isBasic(c: CardInfo): boolean {
  return /\bbasic\b/i.test(c.typeLine) && c.isLand;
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

export function generateDeck(inp: GenInput): GenResult {
  const { commander, bracket, edhrec, gcNames, combos } = inp;
  const lim = LIMITS[bracket];
  const ident = new Set<Color>(commander.colorIdentity);
  const notes: string[] = [];
  const rand = rnd(Math.floor(inp.variety * 7919) + 17);
  const cmdKey = key(commander.name);

  const isGc = (c: CardInfo) => gcNames.has(key(c.name)) || !!c.gameChanger;
  const incl = (c: CardInfo) => edhrec?.cards.get(key(c.name))?.inclusion ?? 0;
  const syn = (c: CardInfo) => edhrec?.cards.get(key(c.name))?.synergy ?? 0;

  // ---- candidate valide per colori, legalità e regole fisse del Bracket
  const seen = new Set<string>([cmdKey]);
  const cands: CardInfo[] = [];
  for (const c of inp.pool) {
    const k = key(c.name);
    if (seen.has(k)) continue;
    seen.add(k);
    if (isBasic(c)) continue;
    if (c.legalities && c.legalities.commander !== "legal") continue;
    if (!c.colorIdentity.every((x) => ident.has(x))) continue;
    // Distruzione terre di massa: vietata sotto il Bracket 5, e anche lì solo se è giocata con il comandante.
    if (isMld(c) && (!lim.mld || (edhrec?.cards.get(k)?.inclusion ?? 0) < 0.15)) continue;
    if (lim.gc === 0 && isGc(c)) continue;
    if (lim.fast === 0 && FAST_MANA_GC.has(k)) continue;
    if (c.isLand && ident.size <= 1 && MULTI_ONLY_LANDS.has(k)) continue;
    cands.push(c);
  }

  // ---- punteggio: quanto è giocata con il comandante, sinergia, popolarità generale
  const score = new Map<string, number>();
  for (const c of cands) {
    const k = key(c.name);
    let s = 0;
    if (edhrec?.cards.has(k)) {
      // Bracket bassi: più peso alla sinergia (mazzo a tema), alti: alla quota d'uso.
      const wSyn = bracket <= 2 ? 1.1 : bracket === 3 ? 0.8 : 0.5;
      s += 1 + incl(c) + wSyn * syn(c);
    }
    const tr = inp.themeRank.get(k);
    if (tr !== undefined) s += 0.55 * Math.max(0, 1 - tr / 350);
    if (c.edhrecRank) s += 0.25 * Math.max(0, 1 - c.edhrecRank / 4000);
    if (isGc(c)) s += [0, 0, 0, 0.35, 0.6, 1][bracket];
    if (isTutor(c)) s += [0, -0.25, -0.15, 0, 0.2, 0.45][bracket];
    if (isExtraTurn(c)) s += bracket <= 3 ? -0.3 : 0;
    // Curve: carte molto care pesano un po' di più nei Bracket alti (più veloci).
    if (!c.isLand && c.cmc >= 6) s -= bracket >= 4 ? 0.25 : 0.08;
    s += (rand() - 0.5) * 0.12 * (1 + inp.variety);
    score.set(k, s);
  }
  const sc = (c: CardInfo) => score.get(key(c.name)) ?? 0;

  // ---- stato della lista
  const chosen: GenPick[] = [];
  const chosenKeys = new Set<string>([cmdKey]);
  let gcCount = 0;
  let fastCount = 0;
  let extraCount = 0;

  const breaksRules = (c: CardInfo): boolean => {
    const k = key(c.name);
    if (isGc(c) && gcCount >= lim.gc) return true;
    if (FAST_MANA_GC.has(k) && fastCount >= lim.fast) return true;
    if (isExtraTurn(c) && extraCount >= lim.extra) return true;
    if (!lim.combos) {
      for (const cb of combos) {
        if (!isHardCombo(cb)) continue;
        const a = key(cb.a);
        const b = key(cb.b);
        if ((a === k && chosenKeys.has(b)) || (b === k && chosenKeys.has(a))) return true;
      }
    }
    return false;
  };

  const add = (c: CardInfo, role: string, why: string, qty = 1): boolean => {
    const k = key(c.name);
    if (chosenKeys.has(k) || breaksRules(c)) return false;
    chosenKeys.add(k);
    if (isGc(c)) gcCount++;
    if (FAST_MANA_GC.has(k)) fastCount++;
    if (isExtraTurn(c)) extraCount++;
    chosen.push({ card: c, role, why, qty });
    return true;
  };

  const whyOf = (c: CardInfo): string => {
    const e = edhrec?.cards.get(key(c.name));
    const parts: string[] = [];
    if (e) parts.push(`nel ${Math.round(e.inclusion * 100)}% dei mazzi su EDHREC`);
    else if (inp.themeRank.has(key(c.name))) parts.push("adatta al tema del comandante");
    else parts.push("molto giocata in Commander");
    if (isGc(c)) parts.push("Game Changer");
    return parts.join(" · ");
  };

  const spells = cands.filter((c) => !c.isLand).sort((a, b) => sc(b) - sc(a));
  const landCands = cands.filter((c) => c.isLand).sort((a, b) => sc(b) - sc(a));

  // ---- 1) Bracket 4-5: una combo a 2 carte nei colori del comandante
  let comboAdded: Combo | undefined;
  if (lim.combos) {
    const byKey = new Map(cands.map((c) => [key(c.name), c]));
    const possible = combos
      .filter((cb) => isHardCombo(cb) && identityFits(cb.identity, ident as Set<string>))
      .map((cb) => {
        const ca = key(cb.a) === cmdKey ? commander : byKey.get(key(cb.a));
        const cbb = key(cb.b) === cmdKey ? commander : byKey.get(key(cb.b));
        if (!ca || !cbb) return null;
        // Preferisce combo con il comandante o con carte già giocate con lui.
        const fit =
          (ca === commander || cbb === commander ? 2 : 0) +
          (ca === commander ? 0 : sc(ca)) +
          (cbb === commander ? 0 : sc(cbb)) +
          Math.log10(1 + cb.pop) / 3 +
          (rand() - 0.5) * 0.3 * inp.variety;
        return { cb, ca, cbb, fit };
      })
      .filter((x): x is NonNullable<typeof x> => !!x)
      .sort((a, b) => b.fit - a.fit);
    const wanted = bracket === 5 ? 2 : 1;
    let added = 0;
    for (const p of possible) {
      if (added >= wanted) break;
      const pieces = [p.ca, p.cbb].filter((c) => c !== commander);
      if (pieces.some((c) => chosenKeys.has(key(c.name)) || breaksRules(c))) continue;
      for (const c of pieces) {
        const other = c === p.ca ? p.cbb : p.ca;
        add(c, "combo", `combo con ${other.name}: ${p.cb.result || "infinita"}`);
      }
      comboAdded ??= p.cb;
      added++;
    }
    if (!comboAdded) notes.push("Nessuna combo a 2 carte trovata nei colori del comandante.");
  }

  // ---- 2) Bracket 3+: Game Changers fino al limite (i migliori per questo comandante)
  if (lim.gc > 0) {
    const want = bracket === 3 ? 3 : bracket === 4 ? 5 : 10;
    const gcs = spells.concat(landCands).filter(isGc).sort((a, b) => sc(b) - sc(a));
    for (const c of gcs) {
      if (gcCount >= Math.min(want, lim.gc)) break;
      add(c, mainRole(c) === "land" ? "land" : mainRole(c), whyOf(c));
    }
  }

  // ---- 3) quote per ruolo (ramp, pescate, rimozioni, spazzavia)
  for (const [role, n] of Object.entries(quotas(bracket))) {
    let have = chosen.filter((x) => mainRole(x.card) === role).length;
    for (const c of spells) {
      if (have >= n) break;
      if (mainRole(c) !== role) continue;
      if (add(c, role, whyOf(c))) have++;
    }
  }
  // Bracket 4-5: qualche tutor in più per trovare la combo.
  if (bracket >= 4) {
    let have = chosen.filter((x) => isTutor(x.card)).length;
    for (const c of spells) {
      if (have >= (bracket === 5 ? 6 : 3)) break;
      if (isTutor(c) && add(c, "tutor", whyOf(c))) have++;
    }
  }

  // ---- 4) numero di terre (formula di Karsten per Commander) e resto delle magie
  const targetLands = (nonland: GenPick[]): number => {
    const n = nonland.length || 1;
    const avg = nonland.reduce((s, x) => s + x.card.cmc, 0) / n;
    const cheap = nonland.filter((x) => x.card.cmc <= 2 && ["ramp", "draw"].includes(mainRole(x.card))).length;
    const raw = 31.42 + 3.13 * avg - 0.28 * cheap;
    // La formula sta un po' alta: un paio di terre in meno vanno bene (come nell'analisi).
    const lo = bracket === 5 ? 28 : 33;
    return Math.max(lo, Math.min(38, Math.round(raw) - 2));
  };
  const fill = (lands: number) => {
    for (const c of spells) {
      if (chosen.filter((x) => !x.card.isLand).length >= 99 - lands) break;
      add(c, mainRole(c), whyOf(c));
    }
  };
  let lands = targetLands(chosen.filter((x) => !x.card.isLand));
  fill(lands);
  lands = targetLands(chosen.filter((x) => !x.card.isLand));
  // Se con la curva vera servono più terre, si tolgono le magie più deboli
  // (mai combo, Game Changers o carte che coprono le quote).
  const nonlandNow = () => chosen.filter((x) => !x.card.isLand);
  while (nonlandNow().length > 99 - lands) {
    const weakest = nonlandNow()
      .filter((x) => x.role !== "combo" && !isGc(x.card))
      .sort((a, b) => sc(a.card) - sc(b.card))[0];
    if (!weakest) break;
    chosen.splice(chosen.indexOf(weakest), 1);
    chosenKeys.delete(key(weakest.card.name));
  }
  fill(lands);

  // ---- 5) terre: non base (più nei mazzi a più colori), poi base in proporzione ai simboli
  const landSlots = 99 - nonlandNow().length;
  const maxNonbasic = ident.size === 0 ? 8 : ident.size === 1 ? 9 : ident.size === 2 ? 16 : ident.size === 3 ? 22 : 26;
  for (const c of landCands) {
    if (chosen.filter((x) => x.card.isLand).length >= Math.min(maxNonbasic, landSlots)) break;
    // Senza dati EDHREC si prendono solo le terre molto giocate.
    if (!edhrec?.cards.has(key(c.name)) && (c.edhrecRank ?? 99999) > 600) continue;
    // Terre che danno (o cercano) solo colori fuori dal mazzo: inutili (es. Polluted Delta in mono rosso).
    if (c.producedMana.length && !c.producesColorless && !c.producedMana.some((x) => ident.has(x))) continue;
    // Nei mazzi a più colori le terre che non danno colori servono solo se giocate con il comandante.
    if (ident.size >= 2 && !c.producedMana.some((x) => ident.has(x)) && incl(c) < 0.2) continue;
    add(c, "land", whyOf(c));
  }
  let basicSlots = 99 - chosen.reduce((s, x) => s + x.qty, 0);
  const notesBasic: string[] = [];
  if (basicSlots > 0) {
    const cols = commander.colorIdentity;
    if (!cols.length) {
      const w = inp.basics.get("wastes");
      if (w) chosen.push({ card: w, role: "land", why: "terra base", qty: basicSlots });
    } else {
      // Simboli di mana per colore nelle magie (minimo 1 per colore dell'identità).
      const pips: Record<string, number> = {};
      for (const col of cols) pips[col] = 1;
      for (const x of chosen) for (const [col, n] of Object.entries(x.card.pips)) if (col in pips) pips[col] += (n ?? 0) * x.qty;
      for (const [col, n] of Object.entries(commander.pips)) if (col in pips) pips[col] += 2 * (n ?? 0);
      const tot = Object.values(pips).reduce((s, n) => s + n, 0);
      const alloc = cols.map((col) => ({ col, n: Math.floor((basicSlots * pips[col]) / tot), r: ((basicSlots * pips[col]) / tot) % 1 }));
      let left = basicSlots - alloc.reduce((s, a) => s + a.n, 0);
      for (const a of [...alloc].sort((x, y) => y.r - x.r)) {
        if (left <= 0) break;
        a.n++;
        left--;
      }
      for (const a of alloc) {
        const card = inp.basics.get(BASIC_OF[a.col].toLowerCase());
        if (card && a.n > 0) chosen.push({ card, role: "land", why: "terra base", qty: a.n });
        else if (!card) notesBasic.push(BASIC_OF[a.col]);
      }
    }
  }
  if (notesBasic.length) notes.push(`Terre base non trovate: ${notesBasic.join(", ")}.`);

  // Se mancano ancora carte (pochi candidati), carte con più copie consentite o altre base.
  basicSlots = 99 - chosen.reduce((s, x) => s + x.qty, 0);
  if (basicSlots > 0) notes.push(`Mancano ${basicSlots} carte: aggiungile tu dalla ricerca.`);

  if (!edhrec) notes.push("EDHREC non ha risposto: la lista usa le carte più giocate in Commander nei colori del comandante e quelle legate al suo tema, meno precise per questo comandante.");

  const cards: DeckCard[] = [
    { ...makeDeckCard(commander, "main", 1), commander: true },
    ...chosen.map((x) => makeDeckCard(x.card, "main", x.qty)),
  ];
  const basicsCount = chosen.filter((x) => isBasic(x.card)).reduce((s, x) => s + x.qty, 0);
  const landCount = chosen.filter((x) => x.card.isLand).reduce((s, x) => s + x.qty, 0);
  return { cards, picks: chosen, lands: landCount, basics: basicsCount, notes, comboAdded };
}

export { ROLE_WHY };

// ------------------------------------------------------------- temi (Scryfall)

/** Ricerche Scryfall legate a quello che fa il comandante (usate soprattutto senza EDHREC). */
export function themeQueries(c: CardInfo): string[] {
  const t = (c.oracleText || "").toLowerCase();
  const q: string[] = [];
  const add = (cond: boolean, s: string) => cond && q.push(s);
  add(/\+1\/\+1 counter/.test(t), 'o:"+1/+1 counter"');
  add(/create[^.]*token/.test(t), "o:create o:token");
  add(/sacrifice (a|another) (creature|permanent)/.test(t), 'o:"sacrifice a creature"');
  add(/graveyard/.test(t), "o:graveyard");
  add(/proliferate/.test(t), "(o:proliferate or o:counter)");
  add(/gains? life|whenever you gain life/.test(t), 'o:"gain life"');
  add(/instant or sorcery|noncreature spell/.test(t), "(t:instant or t:sorcery)");
  add(/artifact/.test(t), "t:artifact");
  add(/enchantment|aura/.test(t), "t:enchantment");
  add(/\bland(s)?\b.*(enters|play)|landfall/.test(t), "o:landfall");
  add(/draw (a|your second) card/.test(t), 'o:"draw a card"');
  add(/attack/.test(t), "o:attack t:creature");
  add(/equip|equipment/.test(t), "t:equipment");
  add(/dragon/.test(t) || /dragon/i.test(c.typeLine), "t:dragon");
  // Tipi di creatura citati nel testo (tribali: "Elves you control", "other Goblins"…).
  const tribal = t.match(/\b(other )?([a-z]+?)s? you control\b/g) ?? [];
  for (const m of tribal) {
    const w = m.replace(/^other /, "").replace(/s? you control$/, "");
    if (!["creature", "permanent", "land", "artifact", "enchantment", "token", "card", "spell", "nonland permanent"].includes(w) && w.length > 2)
      q.push(`t:${w}`);
  }
  return [...new Set(q)].slice(0, 3);
}

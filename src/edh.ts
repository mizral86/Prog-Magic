// Dati dai siti EDH per l'analisi Bracket dei mazzi Commander.
//
// - Commander Spellbook: combo a 2 carte. Il loro server non permette chiamate
//   dal browser, quindi le scarica ogni giorno la GitHub Action
//   (scripts/update-edh-combos.py → public/edh-combos.json).
// - EDHREC: carte giocate con un comandante (percentuale e sinergia) e carte
//   con più "Salt". I file json.edhrec.com si possono leggere dal browser.
// - Scryfall: lista ufficiale dei Game Changers (is:gamechanger).

import { searchCards } from "./scryfall";
import type { CardInfo } from "./types";

export interface Combo {
  a: string;
  b: string;
  /** Etichetta di Commander Spellbook: R Ruthless, S Spicy, P Powerful, O Oddball, C Core, E Exhibition, B Banned. */
  tag: string;
  identity: string;
  result: string;
  id: string;
  pop: number;
}

export const COMBO_TAG_LABEL: Record<string, string> = {
  R: "Ruthless",
  S: "Spicy",
  P: "Powerful",
  O: "Oddball",
  C: "Core",
  E: "Exhibition",
  B: "Banned",
};

/** Combo che per le regole del 14/12/2026 contano come "combo a 2 carte" (Bracket 4 o più). */
export function isHardCombo(c: Combo): boolean {
  return c.tag === "R" || c.tag === "S" || c.tag === "P";
}

export function comboUrl(c: { id: string }): string {
  return `https://commanderspellbook.com/combo/${encodeURIComponent(c.id)}/`;
}

let combosP: Promise<Combo[]> | null = null;
export function loadCombos(): Promise<Combo[]> {
  if (!combosP) {
    combosP = fetch(`${import.meta.env.BASE_URL}edh-combos.json`)
      .then((r) => (r.ok ? r.json() : { combos: [] }))
      .then((j: { combos?: [string, string, string, string, string, string, number][] }) =>
        (j.combos ?? []).map(([a, b, tag, identity, result, id, pop]) => ({ a, b, tag, identity, result, id, pop })),
      )
      .catch(() => {
        combosP = null;
        return [];
      });
  }
  return combosP;
}

/** Combo a 3 carte (ammesse fino al Bracket 3), le 15000 più giocate. */
export interface Combo3 {
  cards: [string, string, string];
  tag: string;
  identity: string;
  result: string;
  id: string;
  pop: number;
}

let combos3P: Promise<Combo3[]> | null = null;
export function loadCombos3(): Promise<Combo3[]> {
  if (!combos3P) {
    combos3P = fetch(`${import.meta.env.BASE_URL}edh-combos3.json`)
      .then((r) => (r.ok ? r.json() : { combos: [] }))
      .then((j: { combos?: [string, string, string, string, string, string, string, number][] }) =>
        (j.combos ?? []).map(([a, b, c, tag, identity, result, id, pop]) => ({ cards: [a, b, c] as [string, string, string], tag, identity, result, id, pop })),
      )
      .catch(() => {
        combos3P = null;
        return [];
      });
  }
  return combos3P;
}

/** Nome per i confronti: minuscolo, solo il fronte delle bifronti. */
export function key(name: string): string {
  return name.split(" // ")[0].trim().toLowerCase();
}

/** Indirizzo EDHREC di una carta/comandante: "Bolas's Citadel" → "bolass-citadel". */
export function edhrecSlug(name: string): string {
  return key(name)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export interface EdhrecCard {
  name: string;
  /** Quota dei mazzi del comandante che la giocano (0-1). */
  inclusion: number;
  synergy: number;
}

export interface EdhrecCommander {
  name: string;
  url: string;
  decks: number;
  salt?: number;
  cards: Map<string, EdhrecCard>;
}

type EdhJson = {
  container?: {
    json_dict?: {
      card?: { name?: string; num_decks?: number; salt?: number };
      cardlists?: { cardviews?: { name: string; num_decks?: number; potential_decks?: number; synergy?: number }[] }[];
    };
  };
};

const cmdCache = new Map<string, Promise<EdhrecCommander | null>>();

async function fetchCommander(name: string): Promise<EdhrecCommander | null> {
  const slug = edhrecSlug(name);
  const res = await fetch(`https://json.edhrec.com/pages/commanders/${slug}.json`);
  if (!res.ok) return null;
  const j = (await res.json()) as EdhJson;
  const d = j.container?.json_dict;
  if (!d?.cardlists) return null;
  const cards = new Map<string, EdhrecCard>();
  for (const l of d.cardlists) {
    for (const v of l.cardviews ?? []) {
      const k = key(v.name);
      if (cards.has(k)) continue;
      const pot = v.potential_decks || d.card?.num_decks || 0;
      cards.set(k, {
        name: v.name,
        inclusion: pot ? (v.num_decks ?? 0) / pot : 0,
        synergy: v.synergy ?? 0,
      });
    }
  }
  return {
    name: d.card?.name ?? name,
    url: `https://edhrec.com/commanders/${slug}`,
    decks: d.card?.num_decks ?? 0,
    salt: d.card?.salt,
    cards,
  };
}

/** Pagina EDHREC del comandante (prova ogni comandante, il primo che risponde). */
export function loadEdhrecCommander(names: string[]): Promise<EdhrecCommander | null> {
  const k = names.join("|");
  let p = cmdCache.get(k);
  if (!p) {
    p = (async () => {
      for (const n of names) {
        try {
          const r = await fetchCommander(n);
          if (r) return r;
        } catch {
          /* EDHREC non raggiungibile: si prova il prossimo */
        }
      }
      return null;
    })();
    cmdCache.set(k, p);
  }
  return p;
}

let saltP: Promise<Map<string, number>> | null = null;
/** Le 100 carte con più "Salt" su EDHREC (quelle che fanno arrabbiare il tavolo). */
export function loadSaltTop(): Promise<Map<string, number>> {
  if (!saltP) {
    saltP = fetch("https://json.edhrec.com/pages/top/salt.json")
      .then((r) => (r.ok ? (r.json() as Promise<EdhJson & { container?: { json_dict?: { cardlists?: { cardviews?: { name: string; salt?: number }[] }[] } } }>) : null))
      .then((j) => {
        const m = new Map<string, number>();
        for (const l of j?.container?.json_dict?.cardlists ?? [])
          for (const v of (l.cardviews ?? []) as { name: string; salt?: number }[]) if (v.salt) m.set(key(v.name), v.salt);
        return m;
      })
      .catch(() => {
        saltP = null;
        return new Map<string, number>();
      });
  }
  return saltP;
}

// Elenco di riserva (aggiornamento Wizards del 14/12/2026) se Scryfall non risponde.
const GC_FALLBACK = [
  "Ad Nauseam", "Ancient Tomb", "Aura Shards", "Bolas's Citadel", "Braids, Cabal Minion", "Chrome Mox",
  "Crop Rotation", "Cyclonic Rift", "Demonic Consultation", "Demonic Tutor", "Displacer Kitten",
  "Drannith Magistrate", "Enlightened Tutor", "Entomb", "Farewell", "Field of the Dead", "Fierce Guardianship",
  "Force of Will", "Gaea's Cradle", "Gamble", "Gemstone Caverns", "Gifts Ungiven", "Glacial Chasm",
  "Grand Arbiter Augustin IV", "Grim Monolith", "Griselbrand", "Humility", "Imperial Seal", "Intuition",
  "Jeska's Will", "Lion's Eye Diamond", "Mana Drain", "Mana Vault", "Mishra's Workshop", "Mox Amber",
  "Mox Diamond", "Mox Opal", "Mystical Tutor", "Narset, Parter of Veils", "Natural Order", "Necropotence",
  "Notion Thief", "Opposition Agent", "Orcish Bowmasters", "Rhystic Study", "Seedborn Muse", "Serra's Sanctum",
  "Smothering Tithe", "Survival of the Fittest", "Sylvan Primordial", "Tainted Pact", "Teferi's Protection",
  "Tergrid, God of Fright", "Thassa's Oracle", "The One Ring", "The Tabernacle at Pendrell Vale",
  "Underworld Breach", "Vampiric Tutor", "Worldly Tutor",
];

/** Game Changers che sono "Permanent Fast Mana": in Bracket 3 nessuno, in Bracket 4 al massimo 3. */
export const FAST_MANA_GC = new Set(
  [
    "Ancient Tomb", "Chrome Mox", "Gaea's Cradle", "Gemstone Caverns", "Grim Monolith", "Lion's Eye Diamond",
    "Mana Vault", "Mishra's Workshop", "Mox Amber", "Mox Diamond", "Mox Opal", "Serra's Sanctum",
  ].map(key),
);

let gcP: Promise<{ names: Set<string>; cards: CardInfo[] }> | null = null;
/** Tutti i Game Changers con i dati Scryfall (servono anche per i consigli "Sali"). */
export function loadGameChangers(): Promise<{ names: Set<string>; cards: CardInfo[] }> {
  if (!gcP) {
    gcP = searchCards("is:gamechanger", { order: "edhrec", dir: "asc" })
      .then((cards) => {
        if (cards.length < 30) throw new Error("lista incompleta");
        return { names: new Set(cards.map((c) => key(c.name))), cards };
      })
      .catch(() => {
        gcP = null;
        return { names: new Set(GC_FALLBACK.map(key)), cards: [] };
      });
  }
  return gcP;
}

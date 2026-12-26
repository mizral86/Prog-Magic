// Generatore di mazzi costruiti (Standard, Pioneer, Modern, Pauper, Legacy,
// Vintage): dato un archetipo (aggro, controllo, pedine…), e se si vuole
// alcune carte da includere e i colori, crea un mazzo da 60 carte con 15 di
// sideboard.
//
// Da dove vengono le carte:
//  - mazzi del meta del formato (public/meta/<formato>.json): le carte giocate
//    negli archetipi dello stesso stile e nei colori scelti valgono di più,
//    e le loro copie medie dicono quante metterne;
//  - Scryfall: ricerche legate all'archetipo e al tema delle carte scelte,
//    per riempire i buchi (e in formati o colori senza mazzi del meta).
//
// Ogni archetipo ha "posti" minimi per ruolo (creature economiche, rimozioni,
// counter…) e un punteggio che dice quanto una carta gli si adatta. Le terre
// seguono la formula di Karsten (come il riquadro "Terre e curva di mana").

import { rolesOf } from "./cardRoles";
import { makeDeckCard } from "./decks";
import type { DeckCard, Format } from "./decks";
import { key } from "./edh";
import type { MetaArchetypeStats, MetaDetails } from "./metagame";
import { metaSideboard, sideQueries } from "./metaSideboard";
import type { MetaSideResult } from "./metaSideboard";
import { COLORS } from "./types";
import type { CardInfo, Color } from "./types";

export type ConFormat = Extract<Format, "standard" | "pioneer" | "modern" | "pauper" | "legacy" | "vintage">;
export const CON_FORMATS: ConFormat[] = ["standard", "pioneer", "modern", "pauper", "legacy", "vintage"];

export type ArchId =
  | "aggro"
  | "burn"
  | "midrange"
  | "control"
  | "tempo"
  | "ramp"
  | "tokens"
  | "sacrifice"
  | "lifegain"
  | "artifacts"
  | "spells"
  | "graveyard"
  | "blink"
  | "bounce"
  | "tribal";

// ------------------------------------------------------------ ruoli delle carte

export type Tag =
  | "creature"
  | "cheapCreature"
  | "evasive"
  | "haste"
  | "flash"
  | "burn"
  | "removal"
  | "wipe"
  | "counter"
  | "draw"
  | "cantrip"
  | "ramp"
  | "token"
  | "anthem"
  | "sacOutlet"
  | "dies"
  | "lifegain"
  | "lifePayoff"
  | "artifact"
  | "artifactPayoff"
  | "spell"
  | "prowess"
  | "selfMill"
  | "reanimate"
  | "graveValue"
  | "discard"
  | "bigThreat"
  | "planeswalker"
  | "bounce"
  | "graveHate"
  | "artifactHate"
  | "blink"
  | "etb"
  | "selfBounce"
  | "typed";

/** Testo della carta in minuscolo (per le bifronti solo il fronte). */
function text(c: CardInfo): string {
  return (c.frontText ?? c.oracleText ?? "").toLowerCase();
}

function isCreature(c: CardInfo): boolean {
  return c.categories.includes("creature");
}

/** Plurale inglese grezzo dei tipi di creatura (Elf → elves). */
export function typePlural(t: string): string {
  const w = t.toLowerCase();
  if (w.endsWith("f")) return w.slice(0, -1) + "ves";
  if (w.endsWith("y") && !/[aeiou]y$/.test(w)) return w.slice(0, -1) + "ies";
  if (/(s|x|ch|sh)$/.test(w)) return w + "es";
  return w + "s";
}

/** Esilia un permanente e lo fa rientrare (Ephemerate, Flickerwisp, Soulherder…); non le rimozioni "finché non lascia il campo". */
function isBlink(t: string): boolean {
  return t.split("\n").some((p) => {
    const m = p.match(/\bexiles? (?:up to |any number of |another |target |one |two |three |each |all |a |x )([^.]*?)(?:[.,]| and) ?(.*)/);
    if (!m || /graveyard|\bcards?\b|leaves the battlefield/.test(m[1])) return false;
    // "Esilia. Se…, rientra" (Parting Gust) è prima di tutto una rimozione.
    if (/^if\b/.test(m[2])) return false;
    return /\breturns? (it|them|that card|those cards|the exiled cards?|that permanent|those permanents) to the battlefield/.test(m[2]) && !/leaves the battlefield/.test(m[2]);
  });
}

/** Effetto "quando entra" della carta stessa, che si ripete se rientra (non "se l'hai lanciata"). */
function hasEtb(t: string): boolean {
  for (const m of t.matchAll(/\bwhen(?:ever)? ([^.,\n]{1,60}?) enters(?: the battlefield)?(?: or [^.,\n]{1,40})?, ([^\n]*)/g)) {
    if (/^(a|an|another|one or more|the|each|enchanted|equipped) |you control/.test(m[1])) continue;
    if (/^(if (you cast it|it was (kicked|cast))|sacrifice|you lose|discard)/.test(m[2])) continue;
    return true;
  }
  return false;
}

/** Ruoli che servono al generatore (oltre a quelli di cardRoles). */
export function tagsOf(c: CardInfo, tribe?: string): Set<Tag> {
  const out = new Set<Tag>();
  const t = text(c);
  const r = rolesOf(c);
  const cre = isCreature(c);
  if (c.isLand) return out;
  if (cre) out.add("creature");
  if (cre && c.cmc <= 2) out.add("cheapCreature");
  if (cre && /\b(flying|menace|trample|shadow|can't be blocked|skulk|intimidate)\b/.test(t)) out.add("evasive");
  if (/\bhaste\b/.test(t)) out.add("haste");
  if (/\bflash\b/.test(t) || c.categories.includes("instant")) out.add("flash");
  if (/deals? (\d+|x|that much) damage to (any target|each opponent|target player|target opponent|any one target)/.test(t)) out.add("burn");
  // "Target creature card" (rianimazioni, ritorni in mano dal cimitero) non è una rimozione.
  const fromGrave = /target creature card/.test(t) && !/(destroy|exile) target|damage to (any|target)|gets -\d/.test(t);
  if ((r.has("removal") || r.has("creature-removal")) && !fromGrave) out.add("removal");
  if (r.has("boardwipe")) out.add("wipe");
  if (r.has("counter")) out.add("counter");
  if (r.has("carddraw") || /look at the top \w+ cards|\bsurveil \d|\bscry \d/.test(t)) out.add("draw");
  if (!cre && c.cmc <= 1 && /draw a card|\bscry \d|\bsurveil \d|look at the top/.test(t)) out.add("cantrip");
  // Ramp: solo carte economiche (molte creature grosse hanno "add {" nel testo ma non accelerano).
  if ((r.has("ramp") || c.manaAbility) && c.cmc <= 3) out.add("ramp");
  if (/create[^.]*token/.test(t)) out.add("token");
  if (/creatures you control get \+|other creatures you control get \+|for each creature you control/.test(t)) out.add("anthem");
  if (/sacrifice (a|another) (creature|permanent|artifact)[^.]*:/.test(t) || /^sacrifice (a|another) creature/m.test(t)) out.add("sacOutlet");
  if (/whenever (a|another|one or more)[^.]*(creature|permanent)[^.]*(dies|you control dies|is put into a graveyard)/.test(t) || /when [^.]* dies/.test(t)) out.add("dies");
  if (r.has("lifegain")) out.add("lifegain");
  if (/whenever you gain life|if you gained life|you've gained life/.test(t)) out.add("lifePayoff");
  if (c.categories.includes("artifact")) out.add("artifact");
  if (/\b(affinity for artifacts|improvise|metalcraft|artifacts you control|for each artifact|artifact spell|whenever an artifact)/.test(t)) out.add("artifactPayoff");
  if (c.categories.includes("instant") || c.categories.includes("sorcery")) out.add("spell");
  if (/\bprowess\b|whenever you cast (a|an|your first)? ?(noncreature|instant or sorcery)/.test(t)) out.add("prowess");
  if (/\bmill\b|\bsurveil\b|put the top [^.]* into your graveyard|discard (a|two) cards?, then draw|then discard/.test(t)) out.add("selfMill");
  if (/return (target|up to one target|a|all)[^.]*creature cards?[^.]* from (your|a) graveyard to the battlefield|put [^.]*creature card[^.]* from a graveyard onto the battlefield/.test(t)) out.add("reanimate");
  if (/\b(flashback|escape|unearth|delve|dredge|disturb|embalm|eternalize|jump-start|retrace)\b|from your graveyard/.test(t)) out.add("graveValue");
  if (r.has("discard") || /reveals? (their|his or her) hand[^.]*\. [^.]*discards?|target (player|opponent) discards/.test(t)) out.add("discard");
  if ((cre && (c.cmc >= 5 || (c.power ?? 0) >= 5)) || (c.categories.includes("planeswalker") && c.cmc >= 4)) out.add("bigThreat");
  if (c.categories.includes("planeswalker")) out.add("planeswalker");
  if (/returns? (?:up to \w+ (?:other )?|another |one or two |two |x )?target (?:[\w-]+ )?(?:creature|permanent|spell or|artifact|enchantment)[^.]* to (its|their) owners?'s? hands?/.test(t.replace(/target [^.]*? you control(?! or)/g, ""))) out.add("bounce");
  // Riprende in mano un proprio permanente (Kor Skyfisher, Nurturing Pixie…).
  if (/returns? [^.\n]*\b(you control|you own)\b[^.\n]* to (its|their) owner'?s?'? hands?/.test(t)) out.add("selfBounce");
  if (
    /exile (all |each |target |up to \w+ target )?(cards?|creature cards?) from (a|target player's|an opponent's|each opponent's|target opponent's|all|their)? ?graveyards?|exile (each opponent's|target player's|all|target opponent's) graveyards?|cards in graveyards can't|would be put into (a|an opponent's) graveyard[^.]*exile|exiles? (a|target) card from (a|their) graveyard/.test(t)
  )
    out.add("graveHate");
  if (r.has("artifact-enchant-hate")) out.add("artifactHate");
  if (isBlink(t)) {
    out.add("blink");
    // L'esilio temporaneo non è una rimozione (a meno che la carta non ne abbia anche una vera).
    if (!/destroy target|damage to (any|target)|gets -\d/.test(t)) out.delete("removal");
  }
  if (hasEtb(t)) out.add("etb");
  if (tribe) {
    const tl = c.typeLine.toLowerCase();
    const w = tribe.toLowerCase();
    if ((cre && (new RegExp(`\\b${w}\\b`).test(tl) || /\bchangeling\b/.test(t))) || new RegExp(`\\b(${w}|${typePlural(w)})\\b`).test(t))
      out.add("typed");
  }
  return out;
}

// ------------------------------------------------------------------ archetipi

interface Slot {
  tag: Tag;
  /** Copie minime da mettere con questo ruolo. */
  n: number;
}

export interface Archetype {
  id: ArchId;
  /** Archetipi combinati (uno solo se non è una combinazione). */
  ids?: ArchId[];
  label: string;
  emoji: string;
  desc: string;
  /** Colori se non ne sceglie l'utente e il meta non aiuta. */
  defaultColors: Color[];
  /** Nomi dei mazzi del meta che giocano in questo stile. */
  metaWords: RegExp;
  /** Terre minime/massime. */
  lands: [number, number];
  /** Costo massimo delle magie (oltre non si prendono). */
  maxCmc: number;
  /** Creature minime e massime (copie). */
  creatures: [number, number];
  slots: Slot[];
  /** Copie massime per ruolo (es. poche magie blink se mancano le creature da far rientrare). */
  caps?: Partial<Record<Tag, number>>;
  /** Ricerche Scryfall in più (si aggiungono formato e colori). */
  queries: (tribe?: string) => string[];
  /** Quanto una carta si adatta (circa da -2 a +2). */
  fit: (c: CardInfo, t: Set<Tag>) => number;
  /** Mazzo veloce: terre tappate penalizzate di più. */
  fast?: boolean;
}

const has = (t: Set<Tag>, ...xs: Tag[]) => xs.some((x) => t.has(x));

export const ARCHETYPES: Archetype[] = [
  {
    id: "aggro",
    label: "Aggro",
    emoji: "⚔️",
    desc: "Creature economiche che attaccano dal primo turno",
    defaultColors: ["R"],
    metaWords: /aggro|zoo|energy|humans|stompy|weenie|knights|heroic|hammer|landfall|madness|vehicles|red deck|mice|kuldotha|slivers|merfolk|goblins/i,
    lands: [19, 22],
    maxCmc: 4,
    creatures: [16, 30],
    slots: [
      { tag: "cheapCreature", n: 14 },
      { tag: "creature", n: 20 },
      { tag: "removal", n: 6 },
    ],
    queries: () => ["t:creature cmc<=2 pow>=2", "t:creature cmc<=3 (o:haste or o:flying or o:menace or o:trample)", '(o:"damage to any target" or o:"damage to target creature") cmc<=2'],
    fit: (c, t) =>
      (t.has("creature") ? 0.7 : 0) +
      (c.cmc <= 1 ? 0.6 : c.cmc <= 2 ? 0.5 : c.cmc === 3 ? 0.15 : -0.6) +
      (has(t, "haste", "evasive") ? 0.25 : 0) +
      (t.has("creature") && (c.power ?? 0) >= c.cmc + 1 ? 0.2 : 0) +
      (t.has("burn") ? 0.4 : 0) +
      (t.has("removal") && c.cmc <= 2 ? 0.3 : 0) +
      (t.has("counter") ? -0.6 : 0) +
      (t.has("wipe") ? -2 : 0) +
      (!t.has("creature") && t.has("draw") && !t.has("removal") ? -0.4 : 0),
    fast: true,
  },
  {
    id: "burn",
    label: "Burn",
    emoji: "🔥",
    desc: "Danni diretti all'avversario con magie economiche",
    defaultColors: ["R"],
    metaWords: /burn|sligh/i,
    lands: [18, 21],
    maxCmc: 3,
    creatures: [4, 16],
    slots: [
      { tag: "burn", n: 20 },
      { tag: "cheapCreature", n: 8 },
    ],
    queries: () => ['(o:"damage to any target" or o:"damage to each opponent" or o:"damage to target player" or o:"damage to target opponent") cmc<=3', "t:creature cmc<=2 (o:haste or o:prowess or o:damage)"],
    fit: (c, t) =>
      (t.has("burn") ? 1.2 : 0) +
      (t.has("creature") && c.cmc <= 2 && has(t, "haste", "prowess", "burn") ? 0.5 : 0) +
      (t.has("creature") && !has(t, "haste", "prowess", "burn") ? -0.2 : 0) +
      (c.cmc <= 1 ? 0.3 : c.cmc >= 3 ? -0.3 : 0) +
      (t.has("counter") ? -1 : 0) +
      (t.has("wipe") ? -2 : 0),
    fast: true,
  },
  {
    id: "midrange",
    label: "Midrange",
    emoji: "🛡️",
    desc: "Creature solide, rimozioni e un po' di vantaggio carte",
    defaultColors: ["B", "G"],
    metaWords: /midrange|jund|rock|blink|death|shadow|sultai|abzan|golgari|domain|beans|leyline|value|ponza|mardu/i,
    lands: [22, 25],
    maxCmc: 6,
    creatures: [12, 24],
    slots: [
      { tag: "removal", n: 8 },
      { tag: "creature", n: 14 },
      { tag: "draw", n: 2 },
    ],
    queries: () => ["(t:creature or t:planeswalker) cmc>=2 cmc<=4", '(o:"destroy target" or o:"exile target") cmc<=3', 'o:"target opponent" o:discard cmc<=2'],
    fit: (c, t) =>
      (t.has("creature") && c.cmc >= 2 && c.cmc <= 4 ? 0.5 : 0) +
      (t.has("removal") ? 0.6 : 0) +
      (t.has("discard") ? 0.3 : 0) +
      (t.has("planeswalker") ? 0.4 : 0) +
      (t.has("draw") ? 0.2 : 0) +
      (t.has("creature") && (t.has("draw") || t.has("removal") || t.has("token")) ? 0.3 : 0) +
      (c.cmc >= 6 ? -0.5 : 0) +
      (t.has("wipe") ? -0.3 : 0),
  },
  {
    id: "control",
    label: "Controllo",
    emoji: "🧊",
    desc: "Counter, rimozioni, spazzavia e pescate, poche minacce",
    defaultColors: ["W", "U"],
    metaWords: /control|stoneblade|draw-go|miracles/i,
    lands: [24, 27],
    maxCmc: 7,
    creatures: [0, 10],
    slots: [
      { tag: "removal", n: 8 },
      { tag: "counter", n: 6 },
      { tag: "draw", n: 6 },
      { tag: "wipe", n: 3 },
      { tag: "bigThreat", n: 3 },
    ],
    queries: () => ['o:"counter target spell"', '(o:"destroy all" or o:"exile all") (o:creatures or o:permanents)', '(t:instant or t:sorcery) o:draw cmc<=3', '(o:"exile target" or o:"destroy target") t:instant'],
    fit: (c, t) =>
      (c.categories.includes("instant") ? 0.35 : 0) +
      (t.has("counter") ? 0.7 : 0) +
      (t.has("removal") ? 0.6 : 0) +
      (t.has("draw") ? 0.6 : 0) +
      (t.has("wipe") ? 0.8 : 0) +
      (t.has("planeswalker") ? 0.4 : 0) +
      (t.has("creature") && !has(t, "draw", "removal", "bigThreat", "counter") ? -0.6 : 0) +
      (t.has("cheapCreature") && !has(t, "draw", "removal", "counter") ? -0.4 : 0),
  },
  {
    id: "tempo",
    label: "Tempo",
    emoji: "🌊",
    desc: "Creature evasive economiche protette da counter e rimbalzi",
    defaultColors: ["U", "R"],
    metaWords: /tempo|faeries|frog|delver|murktide|terror|cutter|flash/i,
    lands: [18, 22],
    maxCmc: 4,
    creatures: [8, 18],
    slots: [
      { tag: "creature", n: 10 },
      { tag: "counter", n: 6 },
      { tag: "cantrip", n: 6 },
      { tag: "removal", n: 4 },
    ],
    queries: () => ['t:creature cmc<=3 (o:flying or o:flash or o:"can\'t be blocked")', 'o:"counter target" cmc<=2', '(t:instant or t:sorcery) cmc<=1 (o:"draw a card" or o:scry or o:surveil)'],
    fit: (c, t) =>
      (t.has("creature") && t.has("evasive") && c.cmc <= 3 ? 0.7 : 0) +
      (t.has("flash") ? 0.4 : 0) +
      (t.has("counter") && c.cmc <= 2 ? 0.6 : 0) +
      (t.has("cantrip") ? 0.5 : 0) +
      (t.has("bounce") ? 0.3 : 0) +
      (t.has("removal") && c.cmc <= 2 ? 0.3 : 0) +
      (c.cmc >= 4 ? -0.6 : 0) +
      (t.has("wipe") ? -1 : 0),
    fast: true,
  },
  {
    id: "ramp",
    label: "Ramp",
    emoji: "🌳",
    desc: "Accelera il mana e lancia minacce enormi prima dell'avversario",
    defaultColors: ["G"],
    metaWords: /ramp|tron|titan|scapeshift|eldrazi|valakut|amulet|lands\b|cascade|big mana/i,
    lands: [23, 27],
    maxCmc: 10,
    creatures: [6, 22],
    slots: [
      { tag: "ramp", n: 10 },
      { tag: "bigThreat", n: 8 },
      { tag: "removal", n: 4 },
    ],
    queries: () => ['(o:"search your library for a basic land" or o:"search your library for up to two basic land" or o:"add {") -t:land cmc<=3', "(t:creature or t:planeswalker) cmc>=5", 't:creature o:"add {" cmc<=2'],
    fit: (c, t) =>
      (t.has("ramp") ? 0.9 : 0) +
      (t.has("bigThreat") ? 0.8 : 0) +
      (c.cmc >= 3 && c.cmc <= 4 && !has(t, "ramp", "removal") ? -0.2 : 0) +
      (t.has("cheapCreature") && !t.has("ramp") ? -0.4 : 0) +
      (t.has("removal") ? 0.2 : 0),
  },
  {
    id: "tokens",
    label: "Pedine",
    emoji: "🐝",
    desc: "Tante pedine e potenziamenti per tutta la squadra",
    defaultColors: ["W"],
    metaWords: /tokens?|go-?wide|rally|initiative|thopter|squadron/i,
    lands: [21, 24],
    maxCmc: 5,
    creatures: [8, 24],
    slots: [
      { tag: "token", n: 16 },
      { tag: "anthem", n: 6 },
      { tag: "removal", n: 4 },
    ],
    queries: () => ["o:create o:token cmc<=4", '(o:"creatures you control get +" or o:"for each creature you control")'],
    fit: (c, t) =>
      (t.has("token") ? 0.9 : 0) +
      (t.has("anthem") ? 0.8 : 0) +
      (t.has("removal") && c.cmc <= 3 ? 0.2 : 0) +
      (c.cmc >= 5 ? -0.4 : 0) +
      (t.has("wipe") ? -1.5 : 0),
  },
  {
    id: "sacrifice",
    label: "Sacrificio",
    emoji: "🩸",
    desc: "Sacrifica creature e pedine per prosciugare l'avversario",
    defaultColors: ["B", "R"],
    metaWords: /sacrifice|aristocrats|\bsac\b|cauldron|food|persist/i,
    lands: [22, 24],
    maxCmc: 5,
    creatures: [12, 26],
    slots: [
      { tag: "sacOutlet", n: 6 },
      { tag: "dies", n: 8 },
      { tag: "token", n: 8 },
      { tag: "removal", n: 4 },
    ],
    queries: () => ['(o:"sacrifice another creature" or o:"sacrifice a creature")', 'o:whenever o:dies', "o:create o:token cmc<=3"],
    fit: (c, t) =>
      (t.has("sacOutlet") ? 0.8 : 0) +
      (t.has("dies") ? 0.7 : 0) +
      (t.has("token") ? 0.4 : 0) +
      (t.has("reanimate") ? 0.3 : 0) +
      (t.has("cheapCreature") ? 0.2 : 0) +
      (c.cmc >= 5 ? -0.4 : 0) +
      (t.has("wipe") ? -1 : 0),
  },
  {
    id: "lifegain",
    label: "Guadagno vita",
    emoji: "💖",
    desc: "Guadagna vita e premia ogni punto guadagnato",
    defaultColors: ["W"],
    metaWords: /lifegain|life ?gain|soul sisters|pride|bats/i,
    lands: [21, 24],
    maxCmc: 5,
    creatures: [12, 26],
    slots: [
      { tag: "lifegain", n: 12 },
      { tag: "lifePayoff", n: 8 },
      { tag: "removal", n: 4 },
    ],
    queries: () => ['o:"whenever you gain life"', '(o:"gain" o:"life" or o:lifelink) t:creature cmc<=3'],
    fit: (c, t) =>
      (t.has("lifegain") ? 0.6 : 0) +
      (t.has("lifegain") && t.has("creature") ? 0.3 : 0) +
      (t.has("lifePayoff") ? 1.0 : 0) +
      (c.cmc >= 5 ? -0.4 : 0) +
      (t.has("wipe") ? -1.5 : 0),
  },
  {
    id: "artifacts",
    label: "Artefatti",
    emoji: "⚙️",
    desc: "Tanti artefatti economici e carte che ne approfittano",
    defaultColors: ["U"],
    metaWords: /affinity|artifact|shops|urza|thopter|construct|metalcraft|cutter|robots/i,
    lands: [18, 23],
    maxCmc: 5,
    creatures: [6, 22],
    slots: [
      { tag: "artifact", n: 20 },
      { tag: "artifactPayoff", n: 8 },
      { tag: "removal", n: 4 },
    ],
    queries: () => ["t:artifact cmc<=2 -t:land", '(o:affinity or o:improvise or o:metalcraft or o:"artifacts you control" or o:"for each artifact")'],
    fit: (c, t) =>
      (t.has("artifact") ? 0.6 : 0) +
      (t.has("artifactPayoff") ? 1.0 : 0) +
      (t.has("artifact") && c.cmc <= 1 ? 0.3 : 0) +
      (!t.has("artifact") && !t.has("artifactPayoff") && !t.has("removal") ? -0.3 : 0) +
      (c.cmc >= 5 ? -0.3 : 0) +
      (t.has("artifactHate") || t.has("wipe") ? -1 : 0),
  },
  {
    id: "spells",
    label: "Magie (prowess)",
    emoji: "✨",
    desc: "Istantanei e stregonerie economici con creature che crescono",
    defaultColors: ["U", "R"],
    metaWords: /prowess|lessons|spells|storm|wizards|kiln|izzet|phoenix/i,
    lands: [18, 22],
    maxCmc: 4,
    creatures: [6, 16],
    slots: [
      { tag: "prowess", n: 10 },
      { tag: "cantrip", n: 8 },
      { tag: "burn", n: 6 },
    ],
    queries: () => ['t:creature (o:prowess or o:"noncreature spell" or o:"instant or sorcery spell") cmc<=3', '(t:instant or t:sorcery) cmc<=2 (o:"draw a card" or o:damage)'],
    fit: (c, t) =>
      (t.has("prowess") ? 1.0 : 0) +
      (t.has("spell") && c.cmc <= 2 ? 0.5 : 0) +
      (t.has("cantrip") ? 0.5 : 0) +
      (t.has("burn") ? 0.3 : 0) +
      (t.has("creature") && !t.has("prowess") ? -0.4 : 0) +
      (c.cmc >= 4 ? -0.5 : 0) +
      (t.has("wipe") ? -1 : 0),
    fast: true,
  },
  {
    id: "graveyard",
    label: "Cimitero",
    emoji: "⚰️",
    desc: "Riempie il cimitero e rianima o rigioca le carte da lì",
    defaultColors: ["B"],
    metaWords: /reanimat|dredge|graveyard|living end|goryo|hogaak|necro|neobrand|frog|delirium|phoenix|unearth/i,
    lands: [20, 24],
    maxCmc: 8,
    creatures: [8, 24],
    slots: [
      { tag: "selfMill", n: 10 },
      { tag: "graveValue", n: 10 },
      { tag: "removal", n: 4 },
    ],
    queries: () => ["(o:mill or o:surveil or o:\"into your graveyard\")", 'o:"from your graveyard" o:battlefield', "(o:flashback or o:escape or o:unearth or o:delve)"],
    fit: (_c, t) =>
      (t.has("selfMill") ? 0.7 : 0) +
      (t.has("reanimate") ? 1.0 : 0) +
      (t.has("graveValue") ? 0.6 : 0) +
      (t.has("bigThreat") ? 0.2 : 0) +
      (t.has("graveHate") ? -1.5 : 0) +
      (t.has("wipe") ? -0.5 : 0),
  },
  {
    id: "blink",
    label: "Blink",
    emoji: "💫",
    desc: "Esilia e fa rientrare le tue creature per riusare gli effetti quando entrano",
    defaultColors: ["W", "U"],
    // Non "ephemerate": in Pauper è un mazzo Tron, con tutt'altre carte.
    metaWords: /blink|flicker|soulherder|yorion/i,
    lands: [21, 25],
    maxCmc: 5,
    creatures: [16, 28],
    slots: [
      { tag: "blink", n: 8 },
      { tag: "etb", n: 16 },
      { tag: "removal", n: 6 },
    ],
    caps: { blink: 14 },
    queries: () => [
      'o:exile (o:"return it to the battlefield" or o:"return that card to the battlefield" or o:"return them to the battlefield" or o:"return those cards to the battlefield") -o:"leaves the battlefield"',
      't:creature o:/when [^.]* enters/ (o:draw or o:exile or o:destroy or o:return or o:create or o:search) cmc<=5',
    ],
    fit: (c, t) =>
      (t.has("blink") ? 1.1 : 0) +
      (t.has("etb") && t.has("creature") ? 0.6 : 0) +
      (t.has("etb") && has(t, "draw", "removal", "token", "bounce", "discard") ? 0.6 : 0) +
      (t.has("removal") && c.cmc <= 2 ? 0.3 : 0) +
      (t.has("creature") && !has(t, "etb", "blink") ? -0.5 : 0) +
      (c.cmc >= 5 && !t.has("etb") ? -0.3 : 0) +
      (t.has("wipe") ? -1 : 0),
  },
  {
    id: "bounce",
    label: "Bounce",
    emoji: "🪃",
    desc: "Rimbalza in mano i permanenti: i tuoi per rigiocarli, i suoi per rallentarlo",
    defaultColors: ["W", "U"],
    metaWords: /bounce|pixie|skyfisher/i,
    lands: [20, 23],
    maxCmc: 5,
    creatures: [12, 26],
    slots: [
      { tag: "selfBounce", n: 8 },
      { tag: "bounce", n: 8 },
      { tag: "etb", n: 12 },
      { tag: "removal", n: 4 },
    ],
    caps: { selfBounce: 12, bounce: 12 },
    queries: () => [
      'o:/return [^.]*you control[^.]* to (its|their) owner/ cmc<=4',
      'o:/return [^.]*target [^.]* to (its|their) owner/ cmc<=4',
      '(t:creature or t:enchantment or t:artifact) o:/when [^.]* enters/ (o:draw or o:exile or o:destroy or o:create) cmc<=3',
    ],
    fit: (c, t) =>
      (t.has("selfBounce") ? 1.1 : 0) +
      (t.has("bounce") ? 0.8 : 0) +
      (t.has("etb") && c.cmc <= 3 ? 0.5 : 0) +
      (t.has("etb") && has(t, "draw", "removal", "token", "discard") ? 0.3 : 0) +
      (t.has("removal") && c.cmc <= 2 ? 0.2 : 0) +
      (t.has("creature") && !has(t, "etb", "bounce", "selfBounce") ? -0.4 : 0) +
      (c.cmc >= 4 ? -0.4 : 0) +
      (t.has("wipe") ? -1 : 0),
  },
  {
    id: "tribal",
    label: "Tribale",
    emoji: "🧝",
    desc: "Un tipo di creatura (Elfi, Goblin, Tritoni…) e i suoi signori",
    defaultColors: [],
    metaWords: /(?!)/,
    lands: [20, 23],
    maxCmc: 5,
    creatures: [18, 32],
    slots: [
      { tag: "typed", n: 22 },
      { tag: "removal", n: 4 },
    ],
    queries: (tribe) => (tribe ? [`t:${tribe}`, `(o:${tribe.toLowerCase()} or o:${typePlural(tribe)})`] : []),
    fit: (c, t) =>
      (t.has("typed") && t.has("creature") ? 1.2 : 0) +
      (t.has("typed") && !t.has("creature") ? 0.9 : 0) +
      (t.has("anthem") ? 0.2 : 0) +
      (t.has("creature") && !t.has("typed") ? -0.4 : 0) +
      (c.cmc >= 5 ? -0.4 : 0) +
      (t.has("wipe") ? -2 : 0),
  },
];

export function archetype(id: ArchId): Archetype {
  return ARCHETYPES.find((a) => a.id === id) ?? ARCHETYPES[0];
}

/** Colori tipici di alcuni tipi di creatura (per il Tribale senza colori scelti). */
const TRIBE_COLORS: Record<string, Color[]> = {
  elf: ["G"],
  goblin: ["R"],
  merfolk: ["U"],
  zombie: ["B"],
  vampire: ["B"],
  human: ["W"],
  angel: ["W"],
  dragon: ["R"],
  spirit: ["W", "U"],
  faerie: ["U", "B"],
  knight: ["W"],
  wizard: ["U"],
  soldier: ["W"],
  cat: ["W"],
  sliver: ["W", "U", "B", "R", "G"],
  dinosaur: ["R", "G"],
  pirate: ["U", "R"],
  rat: ["B"],
  squirrel: ["B", "G"],
  rogue: ["U", "B"],
  dwarf: ["R"],
  eldrazi: [],
  beast: ["G"],
  warrior: ["R"],
};

// --------------------------------------------------------------- mazzi del meta

/** L'archetipo (o uno di quelli combinati) è `id`. */
export function isA(arch: Archetype, id: ArchId): boolean {
  return (arch.ids ?? [arch.id]).includes(id);
}

/** Quanto un mazzo del meta somiglia all'archetipo scelto (0-1); con più archetipi conta il più vicino. */
export function styleSim(a: Pick<MetaArchetypeStats, "name">, arch: Archetype, tribe?: string): number {
  return Math.max(...(arch.ids ?? [arch.id]).map((id) => styleSimOne(a, archetype(id), tribe)));
}

function styleSimOne(a: Pick<MetaArchetypeStats, "name">, arch: Archetype, tribe?: string): number {
  if (arch.id === "tribal") {
    if (!tribe) return 0.3;
    const w = tribe.toLowerCase();
    return new RegExp(`\\b(${w}|${typePlural(w)})\\b`, "i").test(a.name) ? 1 : 0.3;
  }
  if (arch.metaWords.test(a.name)) return 1;
  // Stili vicini: un mazzo aggro gioca spesso le stesse carte di un burn, ecc.
  const near: Partial<Record<ArchId, ArchId[]>> = {
    aggro: ["burn", "tokens", "tempo"],
    burn: ["aggro", "spells"],
    tempo: ["spells", "aggro"],
    spells: ["tempo", "burn"],
    midrange: ["control", "sacrifice"],
    control: ["midrange"],
    tokens: ["aggro", "sacrifice"],
    sacrifice: ["tokens", "midrange"],
    lifegain: ["aggro", "tokens"],
    graveyard: ["sacrifice"],
    blink: ["midrange", "bounce"],
    bounce: ["blink", "tempo"],
  };
  for (const n of near[arch.id] ?? []) if (archetype(n).metaWords.test(a.name)) return 0.6;
  return 0.3;
}

/**
 * Più archetipi insieme (es. Aggro + Pedine, Sacrificio + Cimitero): i posti
 * per ruolo si dividono, il punteggio di una carta è la media con un premio
 * per quelle ottime per uno dei due, terre e curva stanno in mezzo.
 */
export function combineArchetypes(ids: ArchId[]): Archetype {
  const list = [...new Set(ids)].map(archetype);
  if (list.length <= 1) return list[0] ?? ARCHETYPES[0];
  const k = list.length;
  const slots = new Map<Tag, number>();
  for (const a of list) for (const s of a.slots) slots.set(s.tag, Math.max(slots.get(s.tag) ?? 0, Math.round((s.n * 1.4) / k)));
  const avg = (f: (a: Archetype) => number) => Math.round(list.reduce((s, a) => s + f(a), 0) / k);
  return {
    id: list[0].id,
    ids: list.map((a) => a.id),
    label: list.map((a) => a.label).join(" + "),
    emoji: list.map((a) => a.emoji).join(""),
    desc: list.map((a) => a.desc).join(" · "),
    defaultColors: [...new Set(list.flatMap((a) => a.defaultColors))].slice(0, 2),
    metaWords: new RegExp(list.map((a) => a.metaWords.source).join("|"), "i"),
    lands: [avg((a) => a.lands[0]), avg((a) => a.lands[1])],
    maxCmc: Math.max(...list.map((a) => a.maxCmc)),
    creatures: [Math.min(...list.map((a) => a.creatures[0])), Math.max(...list.map((a) => a.creatures[1]))],
    slots: [...slots].map(([tag, n]) => ({ tag, n })),
    caps: Object.assign({}, ...list.map((a) => a.caps)),
    queries: (tribe) => [...new Set(list.flatMap((a) => a.queries(tribe)))],
    fit: (c, t) => {
      const fs = list.map((a) => a.fit(c, t));
      return 0.6 * (fs.reduce((s, x) => s + x, 0) / k) + 0.4 * Math.max(...fs);
    },
    fast: list.every((a) => a.fast),
  };
}

function colorsOf(s: string): Color[] {
  return COLORS.filter((c) => s.includes(c));
}

/** Peso di un mazzo del meta per i colori del mazzo da generare. */
function colorWeight(a: Pick<MetaArchetypeStats, "colors">, deck: Set<Color>): number {
  const cs = colorsOf(a.colors);
  if (!cs.length) return 0.5; // incolore: va con tutto, ma è un mazzo di altro tipo (es. Eldrazi, Shops)
  if (cs.every((c) => deck.has(c))) return 1;
  if (cs.some((c) => deck.has(c))) return 0.45;
  return 0;
}

// --------------------------------------------------------------------- colori

export interface ColorChoice {
  colors: Color[];
  /** Perché questi colori (frase per l'utente). */
  why: string;
}

/**
 * Colori del mazzo: quelli scelti; altrimenti quelli delle carte da includere
 * (allargati a un mazzo del meta dello stesso stile che li contiene); altrimenti
 * quelli del mazzo del meta più giocato in questo stile; altrimenti i colori
 * tipici dell'archetipo.
 */
export function chooseColors(opts: {
  arch: Archetype;
  chosen: Color[];
  include: CardInfo[];
  meta: MetaDetails | null;
  tribe?: string;
  /** Colori più frequenti del tipo di creatura su Scryfall (Tribale). */
  tribeColors?: Color[];
}): ColorChoice {
  const { arch, chosen, include, meta, tribe } = opts;
  if (chosen.length) return { colors: COLORS.filter((c) => chosen.includes(c)), why: "scelti da te" };
  const inc = new Set<Color>();
  for (const c of include) for (const col of c.isLand ? [] : c.colorIdentity) inc.add(col);
  const styled = (meta?.archetypes ?? [])
    .filter((a) => styleSim(a, arch, tribe) >= 1 && colorsOf(a.colors).length > 0 && colorsOf(a.colors).length <= 3)
    .sort((a, b) => b.share - a.share);
  if (inc.size) {
    const m = styled.find((a) => [...inc].every((c) => a.colors.includes(c)));
    if (m) return { colors: colorsOf(m.colors), why: `dalle tue carte e dal mazzo del meta ${m.name}` };
    return { colors: COLORS.filter((c) => inc.has(c)), why: "dalle carte che hai scelto" };
  }
  if (styled[0]) return { colors: colorsOf(styled[0].colors), why: `come ${styled[0].name}, il mazzo ${arch.label} più giocato` };
  if (isA(arch, "tribal") && tribe) {
    const t = TRIBE_COLORS[tribe.toLowerCase()] ?? opts.tribeColors;
    if (t?.length) return { colors: t, why: `colori tipici dei ${tribe}` };
  }
  return { colors: arch.defaultColors.length ? arch.defaultColors : ["W"], why: `colori tipici di un mazzo ${arch.label}` };
}

// ------------------------------------------------------------------ generatore

export interface IncludeCard {
  card: CardInfo;
  qty: number;
}

export interface ConInput {
  format: ConFormat;
  arch: Archetype;
  tribe?: string;
  colors: Color[];
  include: IncludeCard[];
  meta: MetaDetails | null;
  /** Carte candidate (Scryfall), senza doppioni. */
  pool: CardInfo[];
  /** Posizione nelle ricerche Scryfall per archetipo/tema (0 = la prima). */
  queryRank: Map<string, number>;
  /** Terre base (chiave: nome minuscolo). */
  basics: Map<string, CardInfo>;
  /** 0 = lista "migliore"; più alto = scelte un po' mescolate. */
  variety: number;
}

export interface ConPick {
  card: CardInfo;
  qty: number;
  why: string;
  /** Gruppo per la lista: creature, rimozioni… */
  group: string;
}

export interface ConResult {
  main: ConPick[];
  side: ConPick[];
  cards: DeckCard[];
  lands: number;
  colors: Color[];
  /** Mazzo del meta con più carte in comune (se ce n'è uno). */
  closest?: { name: string; share: number; overlap: number };
  /** Piani del meta a cui risponde la sideboard. */
  sidePlans?: MetaSideResult["plans"];
  notes: string[];
}

const BASIC_OF: Record<Color, string> = { W: "Plains", U: "Island", B: "Swamp", R: "Mountain", G: "Forest" };
export const CON_BASICS = Object.values(BASIC_OF);

function rnd(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

function isBasic(c: CardInfo): boolean {
  return c.isLand && /\bbasic\b/i.test(c.typeLine);
}

function legalIn(c: CardInfo, f: ConFormat): "legal" | "restricted" | null {
  const l = c.legalities?.[f];
  if (!c.legalities) return "legal";
  return l === "legal" ? "legal" : l === "restricted" ? "restricted" : null;
}

function isLegendary(c: CardInfo): boolean {
  return /\blegendary\b/i.test(c.typeLine);
}

export const GROUP_LABEL: Record<string, string> = {
  creature: "Creature",
  planeswalker: "Planeswalker",
  removal: "Rimozioni",
  burn: "Danni diretti",
  counter: "Counter",
  draw: "Pescate",
  other: "Altre magie",
  land: "Terre",
};
export const GROUP_ORDER = ["creature", "planeswalker", "burn", "removal", "counter", "draw", "other", "land"];

function groupOf(c: CardInfo, t: Set<Tag>): string {
  if (c.isLand) return "land";
  if (t.has("creature")) return "creature";
  if (t.has("planeswalker")) return "planeswalker";
  if (t.has("counter")) return "counter";
  if (t.has("burn")) return "burn";
  if (t.has("removal") || t.has("wipe")) return "removal";
  if (t.has("draw") || t.has("cantrip")) return "draw";
  return "other";
}

function roleWhy(c: CardInfo, t: Set<Tag>, arch: Archetype): string {
  if (t.has("creature")) {
    const extra = t.has("typed") && isA(arch, "tribal") ? "del tipo scelto" : t.has("lifePayoff") && isA(arch, "lifegain") ? "premia il guadagno di vita" : t.has("prowess") && isA(arch, "spells") ? "cresce con le magie" : t.has("artifactPayoff") && isA(arch, "artifacts") ? "sfrutta gli artefatti" : t.has("sacOutlet") && isA(arch, "sacrifice") ? "sacrifica" : t.has("blink") && isA(arch, "blink") ? "fa rientrare le tue carte" : t.has("selfBounce") && isA(arch, "bounce") ? "riprende in mano una tua carta" : t.has("bounce") && isA(arch, "bounce") ? "rimbalza in mano" : t.has("etb") && (isA(arch, "blink") || isA(arch, "bounce")) ? "effetto quando entra" : t.has("ramp") ? "accelera il mana" : "";
    return `creatura a ${c.cmc} mana${extra ? ` · ${extra}` : ""}`;
  }
  if (t.has("planeswalker")) return "planeswalker";
  if (t.has("typed")) return "del tipo scelto";
  if (t.has("reanimate")) return "rianima";
  if (t.has("blink") && isA(arch, "blink")) return "fa rientrare le tue carte";
  if (t.has("selfBounce") && isA(arch, "bounce")) return "riprende in mano una tua carta";
  if (t.has("bounce") && isA(arch, "bounce")) return "rimbalza in mano";
  if (t.has("wipe")) return "spazzavia";
  if (t.has("counter")) return "counter";
  if (t.has("burn")) return "danni diretti";
  if (t.has("removal")) return "rimozione";
  if (t.has("lifePayoff")) return "premia il guadagno di vita";
  if (t.has("artifactPayoff")) return "sfrutta gli artefatti";
  if (t.has("prowess")) return "cresce con le magie";
  if (t.has("sacOutlet")) return "sacrifica";
  if (t.has("dies")) return "effetto quando muore";
  if (t.has("reanimate")) return "rianima";
  if (t.has("token")) return "crea pedine";
  if (t.has("anthem")) return "potenzia la squadra";
  if (t.has("ramp")) return "accelera il mana";
  if (t.has("cantrip")) return "magia economica che pesca";
  if (t.has("draw")) return "pescata";
  if (t.has("selfMill")) return "riempie il cimitero";
  if (t.has("graveValue")) return "si gioca dal cimitero";
  if (t.has("lifegain")) return "guadagna vita";
  if (t.has("discard")) return "fa scartare l'avversario";
  return "adatta all'archetipo";
}

/** Terre consigliate per 60 carte (formula di Karsten, come in deckStats). */
export function karstenLands(spells: { card: CardInfo; qty: number }[]): number {
  const n = spells.reduce((s, x) => s + x.qty, 0) || 1;
  const avg = spells.reduce((s, x) => s + x.card.cmc * x.qty, 0) / n;
  const cheap = spells.filter((x) => x.card.cmc <= 2 && (x.card.manaAbility || /draw (a|two|three) cards?|look at the top \w+ cards|\bsurveil \d|search your library for (a|up to \w+) basic land/.test(text(x.card)))).reduce((s, x) => s + x.qty, 0);
  return Math.round(19.59 + 1.9 * avg - 0.28 * cheap);
}

/** Colori di mana che una terra dà al mazzo (fetch comprese). */
function landColors(c: CardInfo, deck: Set<Color>): Color[] {
  return c.producedMana.filter((x) => deck.has(x));
}

export function generateConstructed(inp: ConInput): ConResult {
  const { format, arch, tribe, meta } = inp;
  const deck = new Set<Color>(inp.colors);
  const notes: string[] = [];
  const rand = rnd(Math.floor(inp.variety * 7919) + 31);

  // ---- carte dei mazzi del meta: quota pesata per stile, colori e diffusione
  const metaMain = new Map<string, { w: number; copies: number; cw: number; best?: string; bestP: number }>();
  const metaSide = new Map<string, { w: number; copies: number; cw: number }>();
  const usable = (meta?.archetypes ?? []).map((a) => ({ a, w: styleSim(a, arch, tribe) * colorWeight(a, deck) * (0.4 + 0.6 * Math.min(1, a.share / 0.06)) }));
  for (const { a, w } of usable) {
    if (w <= 0) continue;
    for (const s of a.main) {
      const k = key(s.n);
      const e = metaMain.get(k) ?? { w: 0, copies: 0, cw: 0, bestP: 0 };
      e.w += s.p * w;
      e.copies += s.a * s.p * w;
      e.cw += s.p * w;
      if (s.p * w > e.bestP) {
        e.bestP = s.p * w;
        e.best = a.name;
      }
      metaMain.set(k, e);
    }
    for (const s of a.side) {
      const k = key(s.n);
      const e = metaSide.get(k) ?? { w: 0, copies: 0, cw: 0 };
      e.w += s.p * w;
      e.copies += s.a * s.p * w;
      e.cw += s.p * w;
      metaSide.set(k, e);
    }
  }
  const metaOf = (c: CardInfo) => metaMain.get(key(c.name));
  const metaPct = (c: CardInfo): { name: string; pct: number } | null => {
    const k = key(c.name);
    let best: { name: string; pct: number } | null = null;
    let bestW = 0;
    for (const { a, w } of usable) {
      if (w <= 0) continue;
      const s = a.main.find((x) => key(x.n) === k);
      if (s && s.p * w > bestW) {
        bestW = s.p * w;
        best = { name: a.name, pct: Math.round(s.p * 100) };
      }
    }
    return best;
  };

  // ---- candidate: legali, nei colori, entro il costo massimo
  const includeKeys = new Set(inp.include.map((x) => key(x.card.name)));
  const tags = new Map<string, Set<Tag>>();
  const tagOf = (c: CardInfo) => {
    const k = key(c.name);
    let t = tags.get(k);
    if (!t) tags.set(k, (t = tagsOf(c, tribe)));
    return t;
  };
  const seen = new Set<string>();
  const spells: CardInfo[] = [];
  const landCands: CardInfo[] = [];
  for (const c of inp.pool) {
    const k = key(c.name);
    if (seen.has(k) || includeKeys.has(k)) continue;
    seen.add(k);
    if (isBasic(c) || !legalIn(c, format)) continue;
    if (c.isLand && !/\/\//.test(c.name)) {
      landCands.push(c);
      continue;
    }
    if (!c.colorIdentity.every((x) => deck.has(x))) continue;
    // Costo massimo: le carte del meta molto giocate passano lo stesso (es. Murktide).
    if (c.cmc > arch.maxCmc && (metaOf(c)?.w ?? 0) < 0.6) continue;
    spells.push(c);
  }

  // ---- temi delle carte scelte: le candidate che condividono le parole chiave valgono di più
  const incTags = new Set<Tag>();
  for (const x of inp.include) for (const t of tagOf(x.card)) incTags.add(t);
  const themeTags: Tag[] = ["token", "sacOutlet", "dies", "lifePayoff", "artifactPayoff", "prowess", "selfMill", "reanimate", "graveValue", "typed", "anthem", "blink", "selfBounce"];

  const score = new Map<string, number>();
  for (const c of spells) {
    const t = tagOf(c);
    const m = metaOf(c);
    let s = arch.fit(c, t);
    if (m) s += 1.6 * Math.min(1.5, m.w);
    const qr = inp.queryRank.get(key(c.name));
    if (qr !== undefined) s += 0.45 * Math.max(0, 1 - qr / 175);
    if (c.edhrecRank) s += 0.2 * Math.max(0, 1 - c.edhrecRank / 15000);
    for (const tt of themeTags) if (incTags.has(tt) && t.has(tt)) s += 0.35;
    // Carte a più colori: un po' meno, se il mazzo ne ha di più (non bloccano nulla però).
    if (c.colorIdentity.length >= 2 && deck.size >= 2) s += 0.05;
    s += (rand() - 0.5) * 0.25 * (1 + 2 * inp.variety);
    score.set(key(c.name), s);
  }
  const sc = (c: CardInfo) => score.get(key(c.name)) ?? 0;
  spells.sort((a, b) => sc(b) - sc(a));

  // ---- copie per carta
  const copiesOf = (c: CardInfo, room: number): number => {
    if (legalIn(c, format) === "restricted") return 1;
    const m = metaOf(c);
    const t = tagOf(c);
    let n = 4;
    if (m && m.cw > 0.15) n = Math.round(m.copies / m.cw);
    else if (isLegendary(c)) n = t.has("planeswalker") ? 2 : 2;
    else if (t.has("wipe")) n = isA(arch, "control") ? 3 : 2;
    else if (c.cmc >= 5 && !isA(arch, "ramp")) n = 2;
    else if (c.cmc >= 6) n = 3;
    else if (sc(c) < 0.8) n = 3;
    return Math.max(1, Math.min(4, n, room));
  };

  // ---- lista
  const main: ConPick[] = [];
  const mainKeys = new Set<string>();
  const count = (pred: (p: ConPick) => boolean = () => true) => main.filter(pred).reduce((s, p) => s + p.qty, 0);
  const spellCount = () => count((p) => !p.card.isLand);
  const creatureCount = () => count((p) => tagOf(p.card).has("creature"));

  for (const x of inp.include) {
    const k = key(x.card.name);
    if (mainKeys.has(k)) continue;
    mainKeys.add(k);
    const t = tagOf(x.card);
    main.push({ card: x.card, qty: x.qty, why: "scelta da te", group: groupOf(x.card, t) });
  }

  const whyOf = (c: CardInfo): string => {
    const mp = metaPct(c);
    const role = roleWhy(c, tagOf(c), arch);
    return mp && mp.pct >= 25 ? `${role} · nel ${mp.pct}% delle liste ${mp.name}` : role;
  };

  const add = (c: CardInfo, budget: number): boolean => {
    const k = key(c.name);
    if (mainKeys.has(k)) return false;
    const room = budget - spellCount();
    if (room <= 0) return false;
    const t = tagOf(c);
    if (t.has("creature") && creatureCount() >= arch.creatures[1]) return false;
    let capRoom = room;
    for (const [tag, max] of Object.entries(arch.caps ?? {}) as [Tag, number][])
      if (t.has(tag)) capRoom = Math.min(capRoom, max - count((p) => tagOf(p.card).has(tag)));
    if (capRoom <= 0) return false;
    const q = copiesOf(c, capRoom);
    mainKeys.add(k);
    main.push({ card: c, qty: q, why: whyOf(c), group: groupOf(c, t) });
    return true;
  };

  const fillSpells = (budget: number) => {
    // 1) posti minimi per ruolo
    for (const slot of arch.slots) {
      for (const c of spells) {
        if (count((p) => tagOf(p.card).has(slot.tag)) >= slot.n) break;
        if (!tagOf(c).has(slot.tag)) continue;
        // In un posto per ruolo non si prendono carte che non c'entrano con l'archetipo.
        if (arch.fit(c, tagOf(c)) < -0.3) continue;
        add(c, budget);
      }
    }
    // 2) creature minime
    for (const c of spells) {
      if (creatureCount() >= arch.creatures[0]) break;
      if (tagOf(c).has("creature")) add(c, budget);
    }
    // 3) il resto: le carte con il punteggio più alto
    for (const c of spells) {
      if (spellCount() >= budget) break;
      if (sc(c) < -0.5) continue;
      add(c, budget);
    }
    // Pochi candidati: si aumentano le copie di quelle già scelte.
    for (const p of main) {
      if (spellCount() >= budget) break;
      if (p.card.isLand || legalIn(p.card, format) === "restricted" || includeKeys.has(key(p.card.name))) continue;
      p.qty = Math.min(4, p.qty + (budget - spellCount()));
    }
  };

  const clampLands = (n: number) => Math.max(arch.lands[0], Math.min(arch.lands[1], n));
  let lands = clampLands(Math.round((arch.lands[0] + arch.lands[1]) / 2));
  const incLands = inp.include.filter((x) => x.card.isLand).reduce((s, x) => s + x.qty, 0);
  fillSpells(60 - lands);
  lands = clampLands(karstenLands(main.filter((p) => !p.card.isLand)));
  lands = Math.max(lands, incLands);
  // Troppe magie per le terre giuste: si tolgono copie delle più deboli (mai quelle scelte).
  while (spellCount() > 60 - lands) {
    const weakest = main
      .filter((p) => !p.card.isLand && !includeKeys.has(key(p.card.name)))
      .sort((a, b) => sc(a.card) - sc(b.card))[0];
    if (!weakest) break;
    const over = spellCount() - (60 - lands);
    if (weakest.qty > over) weakest.qty -= over;
    else {
      main.splice(main.indexOf(weakest), 1);
      mainKeys.delete(key(weakest.card.name));
    }
  }
  fillSpells(60 - lands);

  // ---- terre non base
  const landSlots = 60 - spellCount();
  const nonbasicMax = deck.size <= 1 ? 6 : deck.size === 2 ? Math.round(landSlots * 0.45) : Math.round(landSlots * 0.65);
  const landScore = (c: CardInfo): number => {
    const m = metaOf(c);
    const cols = landColors(c, deck);
    let s = (m ? 1.8 * Math.min(1.5, m.w) : 0) + 0.3 * cols.length;
    if (c.entersTapped) s -= arch.fast ? 0.9 : 0.35;
    const qr = inp.queryRank.get(key(c.name));
    if (qr !== undefined) s += 0.3 * Math.max(0, 1 - qr / 175);
    if (c.edhrecRank) s += 0.15 * Math.max(0, 1 - c.edhrecRank / 5000);
    // Terre che danno anche colori fuori dal mazzo (City of Brass…): meglio una doppia vera.
    if (c.producedMana.some((x) => !deck.has(x))) s -= 0.25;
    if (isA(arch, "tribal") && /choose a creature type/.test(text(c))) s += 1;
    return s + (rand() - 0.5) * 0.15 * (1 + inp.variety);
  };
  const goodLands = landCands
    .filter((c) => {
      const cols = landColors(c, deck);
      const off = c.producedMana.filter((x) => !deck.has(x));
      const m = metaOf(c);
      // Tribale: terre che scelgono un tipo di creatura (Cavern of Souls, Unclaimed Territory…).
      if (isA(arch, "tribal") && /choose a creature type/.test(text(c))) return true;
      if (deck.size <= 1) {
        // Monocolore: solo terre speciali molto giocate nel meta (non servono doppie).
        return (m?.w ?? 0) >= 0.5 && (cols.length > 0 || c.producesColorless || c.producedMana.length === 0) && off.length === 0;
      }
      // Più colori: terre che danno almeno due dei colori del mazzo, o terre speciali del meta.
      if (cols.length >= 2) return true;
      return (m?.w ?? 0) >= 0.6 && off.length === 0;
    })
    .sort((a, b) => landScore(b) - landScore(a));
  const nonbasics = (): number => count((p) => p.card.isLand && !isBasic(p.card));
  for (const c of goodLands) {
    if (nonbasics() >= Math.min(nonbasicMax, landSlots)) break;
    const k = key(c.name);
    if (mainKeys.has(k)) continue;
    const m = metaOf(c);
    const room = Math.min(nonbasicMax, landSlots) - nonbasics();
    const q = Math.max(1, Math.min(4, room, m && m.cw > 0.15 ? Math.round(m.copies / m.cw) : 4, legalIn(c, format) === "restricted" ? 1 : 4));
    mainKeys.add(k);
    const mp = metaPct(c);
    main.push({ card: c, qty: q, why: mp && mp.pct >= 25 ? `terra · nel ${mp.pct}% delle liste ${mp.name}` : landColors(c, deck).length >= 2 ? `terra doppia (${landColors(c, deck).join("")})` : "terra speciale", group: "land" });
  }

  // ---- terre base in proporzione ai simboli di mana
  let basicSlots = 60 - count();
  const missingBasics: string[] = [];
  if (basicSlots > 0) {
    const cols = COLORS.filter((c) => deck.has(c));
    const pips: Record<string, number> = {};
    for (const col of cols) pips[col] = 1;
    for (const p of main) for (const [col, n] of Object.entries(p.card.pips)) if (col in pips) pips[col] += (n ?? 0) * p.qty;
    // Le terre non base coprono già una parte dei colori.
    for (const p of main) if (p.card.isLand) for (const col of landColors(p.card, deck)) pips[col] = Math.max(1, pips[col] - p.qty * 0.6);
    const tot = Object.values(pips).reduce((s, n) => s + n, 0) || 1;
    const alloc = cols.map((col) => ({ col, n: Math.floor((basicSlots * pips[col]) / tot), r: ((basicSlots * pips[col]) / tot) % 1 }));
    let left = basicSlots - alloc.reduce((s, a) => s + a.n, 0);
    for (const a of [...alloc].sort((x, y) => y.r - x.r)) {
      if (left <= 0) break;
      a.n++;
      left--;
    }
    for (const a of alloc) {
      if (a.n <= 0) continue;
      const card = inp.basics.get(BASIC_OF[a.col].toLowerCase());
      if (card) main.push({ card, qty: a.n, why: "terra base", group: "land" });
      else missingBasics.push(BASIC_OF[a.col]);
    }
  }
  if (missingBasics.length) notes.push(`Terre base non trovate: ${missingBasics.join(", ")}.`);
  basicSlots = 60 - count();
  if (basicSlots > 0) notes.push(`Mancano ${basicSlots} carte: aggiungile tu dalla ricerca.`);
  if (count() > 60) notes.push(`Il mazzo ha ${count()} carte: le carte che hai scelto sono tante, togline qualcuna.`);

  // ---- sideboard: carte del meta (side) e risposte ai piani più comuni
  const side: ConPick[] = [];
  const sideKeys = new Set<string>();
  const sideCount = () => side.reduce((s, p) => s + p.qty, 0);
  const sideCands = inp.pool.filter((c) => {
    const k = key(c.name);
    return !c.isLand && !mainKeys.has(k) && legalIn(c, format) && c.colorIdentity.every((x) => deck.has(x));
  });
  const sideKind = (c: CardInfo): string | null => {
    const t = tagOf(c);
    if (t.has("graveHate")) return "grave";
    if (t.has("artifactHate")) return "artifact";
    if (t.has("wipe")) return "wipe";
    if (t.has("counter")) return "counter";
    if (t.has("discard")) return "discard";
    if (t.has("removal")) return "removal";
    if (t.has("lifegain") && !t.has("creature")) return "life";
    return null;
  };
  const sideScore = (c: CardInfo): number => {
    const m = metaSide.get(key(c.name));
    let s = m ? 2 * Math.min(1.5, m.w) : 0;
    if (sideKind(c)) s += 0.5;
    if (c.cmc <= 2) s += 0.3;
    if (c.cmc >= 5) s -= 0.6;
    const qr = inp.queryRank.get(key(c.name));
    if (qr !== undefined) s += 0.2 * Math.max(0, 1 - qr / 175);
    if (c.edhrecRank) s += 0.15 * Math.max(0, 1 - c.edhrecRank / 15000);
    return s + (rand() - 0.5) * 0.2 * (1 + inp.variety);
  };
  const sortedSide = sideCands.filter((c) => sideKind(c) || metaSide.has(key(c.name))).sort((a, b) => sideScore(b) - sideScore(a));
  const SIDE_WHY: Record<string, string> = {
    grave: "contro i mazzi cimitero",
    artifact: "contro artefatti e incantesimi",
    wipe: "contro i mazzi con tante creature",
    counter: "contro combo e controllo",
    discard: "contro combo e controllo",
    removal: "rimozione in più",
    life: "contro i mazzi aggressivi",
  };
  const perKind = new Map<string, number>();
  const addSide = (c: CardInfo, maxPerKind: number) => {
    const k = key(c.name);
    if (sideKeys.has(k) || sideCount() >= 15) return;
    const kind = sideKind(c) ?? "meta";
    if ((perKind.get(kind) ?? 0) >= maxPerKind) return;
    const m = metaSide.get(k);
    const q = legalIn(c, format) === "restricted" ? 1 : Math.max(1, Math.min(m && m.cw > 0.15 ? Math.round(m.copies / m.cw) : 2, 4, 15 - sideCount()));
    sideKeys.add(k);
    perKind.set(kind, (perKind.get(kind) ?? 0) + q);
    const mp = m ? Math.round(Math.min(1, m.w) * 100) : 0;
    side.push({ card: c, qty: q, why: SIDE_WHY[kind] ?? (mp ? "giocata in sideboard nel meta" : "sideboard"), group: "side" });
  };
  let sidePlans: MetaSideResult["plans"] | undefined;
  if (meta) {
    // Con i mazzi del meta: risposte ai piani più giocati in questo momento.
    const infos = new Map(inp.pool.map((c) => [key(c.name), c]));
    const r = metaSideboard({ format, colors: inp.colors, meta, pool: inp.pool, infos, mainKeys, variety: inp.variety });
    for (const p of r.picks) side.push({ ...p, group: "side" });
    sidePlans = r.plans;
  } else {
    // Prima un po' di varietà (al massimo 4 copie per tipo di risposta), poi il resto.
    for (const c of sortedSide) addSide(c, 4);
    for (const c of sortedSide) addSide(c, 15);
  }
  if (sideCount() < 15) notes.push(`Sideboard di ${sideCount()} carte: completala tu.`);

  // ---- mazzo del meta più simile
  let closest: ConResult["closest"];
  for (const { a } of usable) {
    const byKey = new Map(a.main.map((s) => [key(s.n), s.p]));
    let overlap = 0;
    for (const p of main) if (!isBasic(p.card)) overlap += byKey.get(key(p.card.name)) ?? 0;
    const tot = a.main.filter((s) => s.p >= 0.5).length || 1;
    const ratio = overlap / tot;
    if (ratio >= 0.35 && (!closest || ratio > closest.overlap)) closest = { name: a.name, share: a.share, overlap: ratio };
  }
  if (!meta) notes.push("Mazzi del meta non disponibili: la lista usa solo le carte trovate su Scryfall per questo archetipo.");

  const sortPicks = (xs: ConPick[]) =>
    xs.sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) || a.card.cmc - b.card.cmc || a.card.name.localeCompare(b.card.name));
  sortPicks(main);
  side.sort((a, b) => a.card.cmc - b.card.cmc || a.card.name.localeCompare(b.card.name));

  const cards: DeckCard[] = [...main.map((p) => makeDeckCard(p.card, "main", p.qty)), ...side.map((p) => makeDeckCard(p.card, "side", p.qty))];
  return {
    main,
    side,
    cards,
    lands: count((p) => p.card.isLand),
    colors: COLORS.filter((c) => deck.has(c)),
    closest,
    sidePlans,
    notes,
  };
}

/** Ricerche Scryfall per l'archetipo (formato e colori compresi). */
export function conQueries(format: ConFormat, colors: Color[], arch: Archetype, tribe: string | undefined, themes: string[]): string[] {
  const id = colors.length ? `id<=${colors.join("").toLowerCase()}` : "id:c";
  const base = `f:${format} ${id}`;
  return [
    `${base} -t:land`,
    `${base} t:land -t:basic`,
    ...arch.queries(tribe).map((q) => `${base} -t:land ${q}`),
    ...themes.map((q) => `${base} -t:land ${q}`),
    ...sideQueries(format, colors),
  ];
}

/** Nomi delle carte dei mazzi del meta che possono servire per questi colori. */
export function metaNamesFor(meta: MetaDetails | null, colors: Color[]): string[] {
  const deck = new Set(colors);
  const out = new Set<string>();
  for (const a of meta?.archetypes ?? []) {
    if (colorWeight(a, deck) <= 0) continue;
    for (const s of a.main) out.add(s.n);
    for (const s of a.side) out.add(s.n);
  }
  return [...out];
}

const PAIR_NAMES: Record<string, string> = {
  WU: "Azorius", UB: "Dimir", BR: "Rakdos", RG: "Gruul", WG: "Selesnya", WB: "Orzhov", UR: "Izzet", BG: "Golgari", WR: "Boros", UG: "Simic",
  WUB: "Esper", UBR: "Grixis", BRG: "Jund", WRG: "Naya", WUG: "Bant", WBG: "Abzan", WUR: "Jeskai", UBG: "Sultai", WBR: "Mardu", URG: "Temur",
};
const MONO_NAMES: Record<Color, string> = { W: "Bianco", U: "Blu", B: "Nero", R: "Rosso", G: "Verde" };

/** Nome dei colori: "Mono Rosso", "Boros", "Esper", "4 colori". */
export function colorsName(colors: Color[]): string {
  const cs = COLORS.filter((c) => colors.includes(c));
  if (cs.length === 0) return "Incolore";
  if (cs.length === 1) return `Mono ${MONO_NAMES[cs[0]]}`;
  return PAIR_NAMES[cs.join("")] ?? `${cs.length} colori`;
}

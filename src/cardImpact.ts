// Cosa porta una carta in un mazzo preciso: chiusura della partita, risposte,
// carte in più, protezione e sinergie con le altre carte. Si legge dal testo
// Oracle, quindi vale anche per le carte che nessuno gioca nei tornei.
//
// I punti servono a confrontare ciò che entra con ciò che esce: non sono una
// percentuale di vittoria. Provati sui mazzi del meta: le carte che i giocatori
// scelgono davvero valgono di più di carte a caso negli stessi colori.

import { tagsOf, typePlural } from "./constructedGen";
import { answersOf } from "./metaSideboard";
import { hasAltCost } from "./similar";
import type { CardInfo } from "./types";

export type Axis = "close" | "answer" | "cards" | "protect" | "synergy";
export const AXES: Axis[] = ["close", "answer", "cards", "protect", "synergy"];

/** Temi con chi li alimenta ("dà") e chi ne approfitta ("vuole"). */
export type Theme =
  | "life" | "counters" | "enters" | "dies" | "grave" | "spells" | "artifacts"
  | "enchantments" | "etb" | "draw" | "lands" | "discard" | "fatties" | "tribe";

export interface CardInDeck {
  card: CardInfo;
  qty: number;
}

export interface Impact {
  /** Punti per copia su ogni asse (0-3). */
  axes: Record<Axis, number>;
  /** Punti totali per copia, tolto quanto pesa il costo. */
  value: number;
  /** Tema con più carte collegate, e quante copie del mazzo lo usano. */
  theme?: { id: Theme; partners: number };
}

interface Traits {
  gives: Set<Theme>;
  wants: Set<Theme>;
  /** Tipi di creatura della carta e tipi che premia. */
  types: string[];
  likes: string;
}

function text(c: CardInfo): string {
  // Tra parentesi c'è solo la spiegazione delle abilità ("esplora"…).
  return (c.frontText ?? c.oracleText ?? "").toLowerCase();
}

const has = (c: CardInfo, k: string) => c.typeLine.toLowerCase().includes(k);

function traitsOf(c: CardInfo): Traits {
  const t = text(c);
  const tags = tagsOf(c);
  const cre = c.categories.includes("creature");
  const gives = new Set<Theme>();
  const wants = new Set<Theme>();
  const add = (th: Theme, g: boolean, w: boolean) => {
    if (g) gives.add(th);
    if (w) wants.add(th);
  };
  add("life", /\blifelink\b|\byou gain (\d+|x|that much|twice)? ?life|you gain life equal/.test(t), /whenever you gain life|if you (?:gained|'ve gained)|you've gained|life you gained|gained life this turn|gained and lost life/.test(t));
  add("counters", /\+1\/\+1 counter|\bexplores?\b/.test(t), /with (?:a|one or more|\w+) \+1\/\+1 counters? on|counters? (?:are|is|would be) put on|\bproliferate\b|has a \+1\/\+1 counter/.test(t));
  add("enters", cre || tags.has("token"), /whenever [^.]*\b(?:another|a|one or more) [^.]*(?:creature|permanent)s?[^.]*\benters?\b/.test(t));
  add("dies", tags.has("token") || /when(?:ever)? (?:this creature|~|[^.,]{1,40}) dies/.test(t) || tags.has("sacOutlet"), tags.has("sacOutlet") || /whenever (?:[^.]* or )?(?:another|a|one or more) [^.]*(?:creature|permanent)s?[^.]*(?:dies?|sacrificed?)\b|whenever you sacrifice/.test(t));
  add("grave", tags.has("selfMill"), tags.has("graveValue") || tags.has("reanimate") || /in your graveyard|\bdelirium\b|\bthreshold\b/.test(t));
  add("spells", tags.has("spell"), tags.has("prowess") || /(?:instant|sorcery|noncreature)[^.]*(?:spells? you cast|cards? in your graveyard)|\bmagecraft\b/.test(t));
  add("artifacts", tags.has("artifact") || /\b(?:treasure|food|clue|blood|map|artifact)[^.]* tokens?\b/.test(t), tags.has("artifactPayoff"));
  add("enchantments", has(c, "enchantment"), /\bconstellation\b|\beerie\b|enchantments? you control|whenever an? enchantment|enchantment spell/.test(t));
  add("etb", tags.has("etb"), tags.has("blink") || tags.has("selfBounce"));
  add("draw", tags.has("draw") && /\bdraw/.test(t), /whenever you draw|second card each turn|cards? you've drawn/.test(t));
  add("lands", /search your library for [^.]*land|additional land|land card[^.]* onto the battlefield/.test(t), /\blandfall\b|whenever a land you control enters/.test(t));
  add("discard", /\bdiscard (?:a|two|one or more|your hand|x) ?cards?\b|\bconnive|then discard/.test(t), /whenever you discard|\bmadness\b|discarded (?:a card|this turn)/.test(t));
  add("fatties", cre && c.cmc >= 6, tags.has("reanimate"));
  const sub = c.typeLine.split(" // ")[0].split("—")[1] ?? "";
  return { gives, wants, types: cre ? sub.trim().toLowerCase().split(/\s+/).filter(Boolean) : [], likes: t };
}

/** La carta `a` premia le creature del tipo di `b`? */
function likesType(a: Traits, b: Traits): boolean {
  return b.types.some((ty) => new RegExp(`\\b(?:${typePlural(ty)}|(?:another|other|target|a|an|each|it's an?) ${ty})\\b(?! (?:creature )?tokens?)`).test(a.likes));
}

const EVASION = /\b(?:flying|menace|trample|shadow|skulk)\b|can't be blocked/;

function closePower(c: CardInfo): number {
  const t = text(c);
  const own = t.replace(/create[^.]*\./g, "").replace(/"[^"]*"/g, "");
  let n = 0;
  if (/you win the game|loses the game/.test(t)) n += 3;
  const again = "(?:whenever|at the beginning)[^.]*";
  const drain = "(?:each opponent|target opponent|target player|that player|defending player) loses|damage to (?:each opponent|target opponent|any target|target player|that player)";
  if (new RegExp(again + "(?:" + drain + ")").test(t)) n += 2;
  else if (new RegExp(drain).test(t)) n += 1;
  if (c.categories.includes("creature") && !/\bdefender\b|this creature can't attack/.test(own)) {
    const p = c.power ?? 0;
    if (EVASION.test(own)) n += p >= 3 ? 1.75 : p >= 1 ? 1 : 0;
    else if (p >= 5) n += 1.5;
    else if (p >= 3) n += 0.75;
    if (/\bdouble strike\b/.test(own)) n += 1;
    if (/^[^.\n]*\bhaste\b/m.test(own)) n += 0.5;
    if (/\+1\/\+1 counters? on (?:this creature|it\b)|\bprowess\b/.test(own)) n += 0.75;
  }
  if (/creatures you control get \+\d|additional combat/.test(t)) n += 1.5;
  if (/create[^.]*tokens?/.test(t) && /creature token/.test(t)) n += 0.75;
  if (c.categories.includes("planeswalker")) n += 1;
  return Math.min(3, n);
}

function answerPower(c: CardInfo): number {
  const a = answersOf(c);
  const tags = tagsOf(c);
  let n = 0;
  // Esiliano un permanente avversario senza dire "distruggi creatura".
  const exile = /exiles? (?:up to one )?target (?:nonland permanent|creature|permanent)[^.]* (?:an opponent controls|you don't control)|opponent (?:exiles|sacrifices) a creature/.test(text(c));
  // "Bersaglio" da solo non basta: potrebbe potenziare o proteggere le proprie creature.
  const kills = /(?:destroy|exile) (?:up to \w+ )?(?:another |other )?target (?!cards?\b|[^.]*graveyard)|deals? [^.]*damage to (?:any target|(?:up to \w+ )?(?:another )?target (?:\w+ )?(?:creature|planeswalker))|target [^.]*gets -|fights?\b/.test(text(c).replace(/target [^.,]*you (?:control|own)/g, ""));
  if (a.has("wipe") && !c.categories.includes("creature")) n += 2;
  if (a.has("cheapRemoval")) n += 2;
  else if ((tags.has("removal") && kills) || exile) n += c.cmc <= 2 ? 2 : 1.5;
  if (a.has("counter")) n += 2;
  if (a.has("discard") || /look at target opponent's hand/.test(text(c))) n += 1.5;
  if (a.has("graveHate")) n += 0.5;
  if (a.has("artifactHate") && !n) n += 0.75;
  if (tags.has("bounce")) n += 0.75;
  return Math.min(3, n);
}

function cardPower(c: CardInfo): number {
  const t = text(c);
  const tags = tagsOf(c);
  let n = 0;
  if (/draw (?:two|three|four|x|that many) cards|draws? two cards/.test(t)) n += 2;
  else if (/(?:whenever|at the beginning)[^.]*\bdraw a card/.test(t)) n += 1.75;
  else if (/\bdraw a card/.test(t)) n += 1;
  else if (tags.has("draw")) n += 0.5;
  if (/exile the top[^]*you may (?:play|cast)/.test(t)) n += 1.25;
  if (/put (?:it|that card|one of them|them) into your hand/.test(t)) n += 1;
  if (tags.has("reanimate")) n += 1.5;
  else if (/from your graveyard to your hand|cast (?:this card|it) from your graveyard|\bflashback\b|\bescape\b/.test(t)) n += 0.75;
  if (tags.has("ramp")) n += 1;
  return Math.min(3, n);
}

function protectPower(c: CardInfo): number {
  const t = text(c);
  let n = 0;
  if (/opponents can't cast|opponents? can cast spells only|can't be countered/.test(t)) n += 1;
  if (/(?:you control|target creature|you|enchanted creature)[^.]*(?:gains?|have|has|get)[^.]*\b(?:hexproof|indestructible|ward|protection from)/.test(t)) n += 1;
  else if (/\b(?:hexproof|indestructible|ward)\b/.test(t)) n += 0.5;
  return Math.min(1.5, n);
}

/** Punti tolti per ogni mana oltre il costo medio del mazzo. */
const HEAVY = 0.8;
/** Peso degli assi: tarato confrontando le carte vere dei mazzi con carte a caso. */
const WEIGHT: Record<Axis, number> = { close: 0.8, answer: 1.6, cards: 0.8, protect: 0.8, synergy: 1.2 };
/** Da quanti punti una carta "conta" per un asse (si contano le copie). */
export const COUNTS: Record<Axis, number> = { close: 1.5, answer: 1.5, cards: 1, protect: 1, synergy: 1.5 };

/** Un mazzo letto una volta: poi si può chiedere cosa vale ogni carta lì dentro. */
export function deckImpact(deck: CardInDeck[]): (card: CardInfo) => Impact {
  const cards = deck.filter((d) => !d.card.isLand && d.qty > 0).map((d) => ({ ...d, tr: traitsOf(d.card) }));
  const total = cards.reduce((s, d) => s + d.qty, 0) || 1;
  const avg = cards.reduce((s, d) => s + d.qty * d.card.cmc, 0) / total;
  return (card) => {
    const me = traitsOf(card);
    const by = new Map<Theme, number>();
    let linked = 0;
    for (const d of cards) {
      if (d.card.name === card.name) continue;
      // Una carta che dà e vuole lo stesso tema si conta una volta sola.
      const themes = new Set<Theme>();
      for (const th of me.gives) if (d.tr.wants.has(th)) themes.add(th);
      for (const th of me.wants) if (d.tr.gives.has(th)) themes.add(th);
      if (likesType(me, d.tr) || likesType(d.tr, me)) themes.add("tribe");
      for (const th of themes) by.set(th, (by.get(th) ?? 0) + d.qty);
      if (themes.size) linked += d.qty;
    }
    const others = total - (cards.find((d) => d.card.name === card.name)?.qty ?? 0) || 1;
    const best = [...by].sort((a, b) => b[1] - a[1])[0];
    const axes: Record<Axis, number> = {
      close: closePower(card),
      answer: answerPower(card),
      cards: cardPower(card),
      protect: protectPower(card),
      synergy: Math.min(3, (linked / others) * 5),
    };
    // Una carta cara pesa: entra tardi. I costi alternativi dimezzano il peso.
    const heavy = Math.max(0, card.cmc - Math.max(2, avg)) * (hasAltCost(card) ? HEAVY / 2 : HEAVY);
    const value = AXES.reduce((s, a) => s + axes[a] * WEIGHT[a], 0) - heavy;
    return { axes, value, theme: best ? { id: best[0], partners: best[1] } : undefined };
  };
}

/** Quante copie del mazzo alimentano ogni tema e quante ne approfittano. */
export function themeCounts(deck: CardInDeck[]): Map<Theme, { gives: number; wants: number }> {
  const out = new Map<Theme, { gives: number; wants: number }>();
  for (const d of deck) {
    const tr = traitsOf(d.card);
    for (const th of new Set([...tr.gives, ...tr.wants])) {
      const e = out.get(th) ?? { gives: 0, wants: 0 };
      if (tr.gives.has(th)) e.gives += d.qty;
      if (tr.wants.has(th)) e.wants += d.qty;
      out.set(th, e);
    }
  }
  return out;
}

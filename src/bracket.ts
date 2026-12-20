// Bracket dei mazzi Commander (regole Wizards aggiornate il 14/12/2026).
//
//  1 Exhibition   – a tema, nessun Game Changer
//  2 Battlecruiser – nessun Game Changer, niente combo a 2 carte, max 1 turno extra, niente distruzione terre di massa
//  3 Clash        – fino a 3 Game Changers, nessuno di fast mana; il resto come il 2
//  4 High-Power   – fino a 6 Game Changers (max 3 di fast mana), combo e turni extra ammessi, niente distruzione terre di massa
//  5 Unlimited    – nessun limite (cEDH)
//
// Il Bracket 1 non si riconosce dalle carte (dipende dal tema): l'analisi
// parte dal 2 e lo dice. Le combo vengono da Commander Spellbook, le
// percentuali d'uso da EDHREC (vedi edh.ts).

import { rolesOf } from "./cardRoles";
import type { SavedDeck, DeckCard } from "./decks";
import { deckCommanders } from "./decks";
import { Combo, Combo3, EdhrecCommander, FAST_MANA_GC, isHardCombo, key } from "./edh";
import type { CardInfo } from "./types";
import { tr } from "./i18n";

/** Data dell'aggiornamento Wizards su cui si basano le regole qui sotto. */
export const RULES_DATE: [string, string] = ["14/12/2026", "12/14/2026"];

export type BracketN = 1 | 2 | 3 | 4 | 5;

export const BRACKETS: { n: BracketN; name: string; turns: string; desc: string }[] = [
  { n: 1, name: "Exhibition", turns: tr("~9 turni", "~9 turns"), desc: tr("Mazzi a tema, prima la storia poi la vittoria.", "Themed decks: the story comes first, winning second.") },
  { n: 2, name: "Battlecruiser", turns: tr("~8 turni", "~8 turns"), desc: tr("Partite lunghe e graduali, poca pressione nei primi turni.", "Long, gradual games with little pressure in the early turns.") },
  { n: 3, name: "Clash", turns: tr("~7 turni", "~7 turns"), desc: tr("Più interazione, coerenza e potenza, ma niente combo veloci.", "More interaction, consistency and power, but no fast combos.") },
  { n: 4, name: "High-Power", turns: tr("~5 turni", "~5 turns"), desc: tr("Mazzi esplosivi e rifiniti: combo e turni extra ammessi.", "Explosive, tuned decks: combos and extra turns allowed.") },
  { n: 5, name: "Unlimited", turns: "cEDH", desc: tr("Nessun limite: il massimo della potenza, cEDH compreso.", "No limits: maximum power, cEDH included.") },
];

/** Limiti di ogni Bracket. */
export const LIMITS: Record<BracketN, { gc: number; fast: number; combos: boolean; extra: number; mld: boolean }> = {
  1: { gc: 0, fast: 0, combos: false, extra: 1, mld: false },
  2: { gc: 0, fast: 0, combos: false, extra: 1, mld: false },
  3: { gc: 3, fast: 0, combos: false, extra: 1, mld: false },
  4: { gc: 6, fast: 3, combos: true, extra: 99, mld: false },
  5: { gc: 99, fast: 99, combos: true, extra: 99, mld: true },
};

// Distruzione di terre di massa: esempi Wizards e simili, più il testo oracle.
const MLD_NAMES = new Set(
  [
    "Armageddon", "Ravages of War", "Ruination", "Blood Moon", "Magus of the Moon", "Back to Basics",
    "Winter Orb", "Static Orb", "Rising Waters", "Hokori, Dust Drinker", "Tangle Wire", "Jokulhaups",
    "Obliterate", "Decree of Annihilation", "Devastation", "Catastrophe", "Sunder", "Boom // Bust",
    "Global Ruin", "Cataclysm", "Wildfire", "Destructive Force", "Impending Disaster", "Epicenter",
    "Thoughts of Ruin", "Burning of Xinye", "Keldon Firebombers", "Worldfire", "Apocalypse", "Upheaval",
    "Death Cloud", "Myojin of Infinite Rage", "Contamination", "Infernal Darkness", "Mana Vapors",
  ].map(key),
);
const MLD_RE =
  /destroy all (nonbasic )?lands|destroy all permanents|each player sacrifices (all|half|\w+) lands|lands don't untap|nonbasic lands are (mountains|islands|swamps|forests|plains)|return all lands|exile all lands/;

const EXTRA_RE = /takes? an extra turn|extra turn after this one/;

export function isExtraTurn(c: CardInfo): boolean {
  return EXTRA_RE.test((c.oracleText || "").toLowerCase());
}

export function isMld(c: CardInfo): boolean {
  return MLD_NAMES.has(key(c.name)) || MLD_RE.test((c.oracleText || "").toLowerCase());
}

/** Tutor: cerca nel grimorio una carta che non sia (solo) una terra. */
export function isTutor(c: CardInfo): boolean {
  if (c.isLand) return false;
  const t = (c.oracleText || "").toLowerCase();
  const re = /search your library for ([^.]*?)\bcards?\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    if (!/\bland\b|basic|plains|island|swamp|mountain|forest/.test(m[1])) return true;
  }
  return false;
}

export interface BracketCheck {
  id: "gc" | "fast" | "combo" | "extra" | "mld" | "tutor" | "speed" | "salt";
  ok: "ok" | "warn" | "bad" | "info";
  label: string;
  value: string;
  note?: string;
  cards?: string[];
}

export interface NearCombo {
  combo: Combo;
  have: string;
  missing: string;
}

export interface NearCombo3 {
  combo: Combo3;
  have: [string, string];
  missing: string;
}

export interface BracketResult {
  n: BracketN;
  /** "basso"/"alto" dentro il Bracket, se è chiaro. */
  pos: "" | "basso" | "alto";
  gc: string[];
  fast: string[];
  combos: Combo[];
  softCombos: Combo[];
  near: NearCombo[];
  /** Combo a 3 carte già complete nel mazzo e quelle a cui manca una carta (ammesse fino al Bracket 3). */
  combos3: Combo3[];
  near3: NearCombo3[];
  extra: string[];
  mld: string[];
  tutors: string[];
  salty: { name: string; salt: number }[];
  setupTurns: number;
  ramp: number;
  draw: number;
  avgCmc: number;
  /** Cosa tiene il mazzo almeno a questo Bracket. */
  why: string[];
  checks: BracketCheck[];
  /** Quota delle carte (non terre) che EDHREC vede nei mazzi di questo comandante. */
  edhrecShare?: number;
}

export interface BracketInput {
  deck: SavedDeck;
  infos: Map<string, CardInfo>;
  gcNames: Set<string>;
  combos: Combo[];
  combos3?: Combo3[];
  salt?: Map<string, number>;
  edhrec?: EdhrecCommander | null;
}

function identityOf(deck: SavedDeck): Set<string> {
  const cmd = deckCommanders(deck);
  const src = cmd.length ? cmd : deck.cards.filter((c) => c.board === "main");
  return new Set(src.flatMap((c) => c.colorIdentity ?? []));
}

export function identityFits(identity: string, deckId: Set<string>): boolean {
  return identity
    .replace(/C/g, "")
    .split("")
    .every((c) => deckId.has(c));
}

/** Nomi (chiave) delle carte del main, comandanti compresi. */
export function mainNames(deck: SavedDeck): string[] {
  return deck.cards.filter((c) => c.board === "main").map((c) => c.name);
}

export function analyzeBracket(inp: BracketInput, names?: string[]): BracketResult {
  const { deck, infos, gcNames, combos } = inp;
  const list = names ?? mainNames(deck);
  const keys = new Set(list.map(key));
  const info = (n: string) => infos.get(key(n));
  const gc = list.filter((n) => gcNames.has(key(n)) || info(n)?.gameChanger);
  const fast = gc.filter((n) => FAST_MANA_GC.has(key(n)));
  const extra: string[] = [];
  const mld: string[] = [];
  const tutors: string[] = [];
  let ramp = 0;
  let draw = 0;
  let cmcSum = 0;
  let spells = 0;
  for (const n of list) {
    const c = info(n);
    if (!c) continue;
    if (isExtraTurn(c)) extra.push(n);
    if (isMld(c)) mld.push(n);
    if (isTutor(c)) tutors.push(n);
    if (!c.isLand) {
      const r = rolesOf(c);
      if (r.has("ramp")) ramp++;
      if (r.has("carddraw")) draw++;
      cmcSum += c.cmc;
      spells++;
    }
  }
  const avgCmc = spells ? cmcSum / spells : 3;

  const inDeck = combos.filter((c) => keys.has(key(c.a)) && keys.has(key(c.b)));
  const hard = inDeck.filter(isHardCombo);
  const soft = inDeck.filter((c) => !isHardCombo(c) && c.tag !== "B");
  const did = identityOf(deck);
  const near: NearCombo[] = [];
  for (const c of combos) {
    if (!isHardCombo(c)) continue;
    const ha = keys.has(key(c.a));
    const hb = keys.has(key(c.b));
    if (ha === hb) continue;
    if (!identityFits(c.identity, did)) continue;
    near.push({ combo: c, have: ha ? c.a : c.b, missing: ha ? c.b : c.a });
  }

  const combos3: Combo3[] = [];
  const near3: NearCombo3[] = [];
  for (const c of inp.combos3 ?? []) {
    const has = c.cards.filter((x) => keys.has(key(x)));
    if (has.length === 3) combos3.push(c);
    else if (has.length === 2 && near3.length < 200 && identityFits(c.identity, did)) {
      const missing = c.cards.find((x) => !keys.has(key(x)))!;
      // Se la carta che manca fa anche una combo a 2 carte con il mazzo, non va bene sotto il Bracket 4.
      if (near.some((x) => key(x.missing) === key(missing))) continue;
      near3.push({ combo: c, have: [has[0], has[1]], missing });
    }
  }

  let n: BracketN = 2;
  const why: string[] = [];
  if (gc.length > 0) n = 3;
  if (gc.length > 3 || fast.length > 0 || hard.length > 0 || extra.length > 1) n = 4;
  if (gc.length > 6 || fast.length > 3 || mld.length > 0) n = 5;
  if (mld.length) why.push(tr(`distruzione di terre di massa (${mld.join(", ")})`, `mass land destruction (${mld.join(", ")})`));
  if (gc.length > 6) why.push(tr(`${gc.length} Game Changers (più di 6)`, `${gc.length} Game Changers (more than 6)`));
  if (fast.length > 3) why.push(tr(`${fast.length} Game Changers di fast mana (più di 3)`, `${fast.length} fast mana Game Changers (more than 3)`));
  if (n >= 4) {
    if (hard.length) why.push(hard.length === 1 ? tr("1 combo a 2 carte", "1 two-card combo") : tr(`${hard.length} combo a 2 carte`, `${hard.length} two-card combos`));
    if (fast.length && fast.length <= 3) why.push(tr(`fast mana tra i Game Changers (${fast.join(", ")})`, `fast mana among the Game Changers (${fast.join(", ")})`));
    if (gc.length > 3 && gc.length <= 6) why.push(tr(`${gc.length} Game Changers (più di 3)`, `${gc.length} Game Changers (more than 3)`));
    if (extra.length > 1) why.push(tr(`${extra.length} carte con turni extra`, `${extra.length} extra-turn cards`));
  }
  if (n === 3) why.push(gc.length === 1 ? "1 Game Changer" : `${gc.length} Game Changers`);

  let setup = 9.5 - 0.15 * ramp - 0.25 * tutors.length - 0.3 * gc.length - 0.6 * hard.length - 0.4 * fast.length + (avgCmc - 3);
  setup = Math.max(4, Math.min(10, Math.round(setup)));

  let pos: BracketResult["pos"] = "";
  if (n === 2) pos = tutors.length >= 4 || near.length >= 3 || setup <= 7 ? "alto" : setup >= 9 ? "basso" : "";
  if (n === 3) pos = gc.length <= 1 && setup >= 8 ? "basso" : gc.length === 3 && (tutors.length >= 5 || setup <= 6) ? "alto" : "";
  if (n === 4) pos = gc.length <= 4 && hard.length <= 1 && fast.length === 0 && setup >= 6 ? "basso" : gc.length >= 6 || fast.length >= 2 ? "alto" : "";

  const salt = inp.salt ?? new Map<string, number>();
  const salty = list
    .map((nm) => ({ name: nm, salt: salt.get(key(nm)) ?? 0 }))
    .filter((x) => x.salt > 0)
    .sort((a, b) => b.salt - a.salt);

  const lim3 = LIMITS[Math.min(n, 4) as BracketN];
  const checks: BracketCheck[] = [
    {
      id: "gc",
      ok: gc.length > LIMITS[4].gc ? "bad" : gc.length > lim3.gc ? "warn" : "ok",
      label: "Game Changers",
      value: n <= 4 && LIMITS[n].gc > 0 && LIMITS[n].gc < 99 ? `${gc.length} / ${LIMITS[n].gc}` : String(gc.length),
      note:
        n <= 2
          ? tr("nessuno ammesso fino al Bracket 2", "none allowed up to Bracket 2")
          : n === 3
            ? tr("massimo 3 in Bracket 3", "at most 3 in Bracket 3")
            : n === 4
              ? tr("massimo 6 in Bracket 4", "at most 6 in Bracket 4")
              : tr("più di 6: Bracket 5", "more than 6: Bracket 5"),
      cards: gc,
    },
    {
      id: "fast",
      ok: fast.length === 0 ? "ok" : fast.length > 3 ? "bad" : "warn",
      label: tr("Fast mana tra i Game Changers", "Fast mana among the Game Changers"),
      value: String(fast.length),
      note: tr("nessuno fino al Bracket 3, massimo 3 in Bracket 4", "none up to Bracket 3, at most 3 in Bracket 4"),
      cards: fast,
    },
    {
      id: "combo",
      ok: hard.length ? "warn" : near.length ? "info" : "ok",
      label: tr("Combo a 2 carte", "Two-card combos"),
      value: String(hard.length),
      note: hard.length
        ? hard.map((c) => `${c.a} + ${c.b}`).join(" · ")
        : near.length
          ? n <= 3
            ? tr(
                `${near.length} carte da non aggiungere: creerebbero una combo vietata fino al Bracket 3 (elenco sotto)`,
                `${near.length} cards not to add: they would make a combo banned up to Bracket 3 (list below)`,
              )
            : tr(`${near.length} a una carta di distanza (elenco sotto)`, `${near.length} one card away (list below)`)
          : soft.length
            ? tr(`${soft.length} combo lente o deboli, non contano`, `${soft.length} slow or weak combos, they don't count`)
            : tr("nessuna combo trovata da Commander Spellbook", "no combos found by Commander Spellbook"),
      cards: hard.length ? [...new Set(hard.flatMap((c) => [c.a, c.b]))] : undefined,
    },
    {
      id: "extra",
      ok: extra.length > 1 ? "warn" : "ok",
      label: tr("Turni extra", "Extra turns"),
      value: String(extra.length),
      note: tr("massimo 1 carta fino al Bracket 3", "at most 1 card up to Bracket 3"),
      cards: extra.length ? extra : undefined,
    },
    {
      id: "mld",
      ok: mld.length ? "bad" : "ok",
      label: tr("Distruzione terre di massa", "Mass land destruction"),
      value: String(mld.length),
      note: mld.length ? tr("ammessa solo in Bracket 5", "allowed only in Bracket 5") : undefined,
      cards: mld.length ? mld : undefined,
    },
    {
      id: "tutor",
      ok: "info",
      label: "Tutor",
      value: String(tutors.length),
      note: (() => {
        const g = tutors.filter((t) => gc.includes(t)).length;
        return g
          ? g === 1
            ? tr("1 è un Game Changer", "1 is a Game Changer")
            : tr(`${g} sono Game Changers`, `${g} are Game Changers`)
          : tr("nessun limite, ma rendono il mazzo più costante", "no limit, but they make the deck more consistent");
      })(),
      cards: tutors.length ? tutors : undefined,
    },
    {
      id: "speed",
      ok: "info",
      label: tr("Velocità stimata", "Estimated speed"),
      value: tr(`~${setup} turni`, `~${setup} turns`),
      note: tr(
        `${ramp} ramp · costo medio ${avgCmc.toFixed(1).replace(".", ",")} · ${draw} pescate`,
        `${ramp} ramp · average cost ${avgCmc.toFixed(1)} · ${draw} card draw`,
      ),
    },
  ];
  if (salty.length)
    checks.push({
      id: "salt",
      ok: "info",
      label: tr("Carte che fanno arrabbiare il tavolo", "Cards that make the table angry"),
      value: String(salty.length),
      note: tr("tra le 100 con più Salt su EDHREC: meglio dirlo prima di giocare", "among the 100 saltiest on EDHREC: better mention them before playing"),
      cards: salty.map((s) => s.name),
    });

  let edhrecShare: number | undefined;
  if (inp.edhrec) {
    const nonland = list.filter((nm) => !info(nm)?.isLand && !deckCommanders(deck).some((c) => c.name === nm));
    if (nonland.length) edhrecShare = nonland.filter((nm) => inp.edhrec!.cards.has(key(nm))).length / nonland.length;
  }

  return { n, pos, gc, fast, combos: hard, softCombos: soft, near, combos3, near3, extra, mld, tutors, salty, setupTurns: setup, ramp, draw, avgCmc, why, checks, edhrecShare };
}

// ---------------------------------------------------------------- consigli

export interface Move {
  kind: "swap" | "add" | "cut";
  /** Carta del mazzo da togliere. */
  out?: string;
  /** Carta da aggiungere. */
  add?: string;
  why: string;
  /** Altre carte possibili al posto di `add`. */
  more?: string[];
}

function inclusion(edh: EdhrecCommander | null | undefined, n: string): number {
  return edh?.cards.get(key(n))?.inclusion ?? 0;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

export function usageNote(edh: EdhrecCommander | null | undefined, n: string): string | undefined {
  const c = edh?.cards.get(key(n));
  if (!edh || !c) return undefined;
  const cmd = edh.name.split(",")[0];
  return tr(`nel ${pct(c.inclusion)} dei mazzi ${cmd} su EDHREC`, `in ${pct(c.inclusion)} of ${cmd} decks on EDHREC`);
}

/** Carte da togliere per scendere al Bracket `target`, con il motivo. */
export function cutsForTarget(r: BracketResult, inp: BracketInput, target: BracketN): { name: string; why: string }[] {
  const lim = LIMITS[target];
  const cmd = new Set(deckCommanders(inp.deck).map((c) => key(c.name)));
  const out = new Map<string, string>();
  const add = (n: string, why: string) => {
    if (!cmd.has(key(n)) && !out.has(n)) out.set(n, why);
  };
  if (!lim.mld) r.mld.forEach((n) => add(n, tr("distruzione di terre di massa: solo Bracket 5", "mass land destruction: Bracket 5 only")));
  if (!lim.combos) {
    // Per ogni combo basta togliere un pezzo: quello che sta in più combo,
    // altrimenti quello meno giocato con il comandante.
    const count = new Map<string, number>();
    for (const c of r.combos) for (const n of [c.a, c.b]) count.set(n, (count.get(n) ?? 0) + 1);
    for (const c of r.combos) {
      if ([c.a, c.b].some((n) => out.has(n))) continue;
      const pieces = [c.a, c.b].filter((n) => !cmd.has(key(n)));
      if (!pieces.length) continue;
      pieces.sort((x, y) => (count.get(y)! - count.get(x)!) || inclusion(inp.edhrec, x) - inclusion(inp.edhrec, y));
      const other = pieces[0] === c.a ? c.b : c.a;
      add(
        pieces[0],
        tr(`fa una combo a 2 carte con ${other} (${c.result || "infinita"})`, `makes a two-card combo with ${other} (${c.result || "infinite"})`),
      );
    }
  }
  if (r.extra.length > lim.extra) {
    const sorted = [...r.extra].sort((a, b) => inclusion(inp.edhrec, b) - inclusion(inp.edhrec, a));
    sorted.slice(lim.extra).forEach((n) => add(n, tr(`turno extra: massimo ${lim.extra} fino al Bracket 3`, `extra turn: at most ${lim.extra} up to Bracket 3`)));
  }
  const fastLeft = r.fast.filter((n) => !out.has(n));
  if (fastLeft.length > lim.fast) {
    const sorted = [...fastLeft].sort((a, b) => inclusion(inp.edhrec, b) - inclusion(inp.edhrec, a));
    sorted.slice(lim.fast).forEach((n) => add(
        n,
        lim.fast
          ? tr(`Game Changer di fast mana: massimo ${lim.fast}`, `fast mana Game Changer: at most ${lim.fast}`)
          : tr("Game Changer di fast mana: non ammesso", "fast mana Game Changer: not allowed"),
      ),
    );
  }
  const gcLeft = r.gc.filter((n) => !out.has(n));
  if (gcLeft.length > lim.gc) {
    const sorted = [...gcLeft].sort((a, b) => inclusion(inp.edhrec, b) - inclusion(inp.edhrec, a));
    sorted.slice(lim.gc).forEach((n) => add(
        n,
        lim.gc
          ? tr(`Game Changer: massimo ${lim.gc} nel Bracket ${target}`, `Game Changer: at most ${lim.gc} in Bracket ${target}`)
          : tr(`Game Changer: nessuno nel Bracket ${target}`, `Game Changer: none in Bracket ${target}`),
      ),
    );
  }
  return [...out].map(([name, why]) => ({ name, why }));
}

/** Ruolo principale di una carta, per scegliere un sostituto che fa la stessa cosa. */
export function mainRole(c: CardInfo): string {
  if (isTutor(c)) return "tutor";
  if (isExtraTurn(c)) return "extra";
  const r = rolesOf(c);
  if (r.has("boardwipe")) return "boardwipe";
  if (r.has("counter")) return "counter";
  if (r.has("removal") || r.has("creature-removal")) return "removal";
  if (r.has("ramp")) return "ramp";
  if (r.has("carddraw")) return "draw";
  if (c.isLand) return "land";
  if (c.categories.includes("creature")) return "creature";
  return c.categories[0] ?? "other";
}

export const ROLE_LABEL: Record<string, string> = {
  tutor: "tutor",
  extra: tr("turno extra", "extra turn"),
  boardwipe: tr("spazzavia", "board wipe"),
  counter: "counter",
  removal: tr("rimozione", "removal"),
  ramp: "ramp",
  draw: tr("pescata", "card draw"),
  land: tr("terra", "land"),
  creature: tr("creatura", "creature"),
};

/** Sceglie i sostituti dal pool (di solito le carte EDHREC del comandante). */
export function pickReplacements(
  orig: CardInfo,
  pool: CardInfo[],
  inp: BracketInput,
  exclude: Set<string>,
): CardInfo[] {
  const role = mainRole(orig);
  const kind = orig.categories[0];
  return pool
    .filter((c) => !exclude.has(key(c.name)))
    .map((c) => {
      let s = 0;
      if (mainRole(c) === role) s += 10;
      if (c.categories[0] === kind) s += 3;
      if (c.cmc <= orig.cmc) s += 2;
      else if (c.cmc <= orig.cmc + 1) s += 1;
      else s -= 2;
      s += 6 * inclusion(inp.edhrec, c.name);
      return { c, s };
    })
    .filter((x) => x.s >= 9)
    .sort((a, b) => b.s - a.s)
    .map((x) => x.c);
}

/** Carte che possono entrare senza alzare il Bracket: niente Game Changer, combo, turni extra, MLD. */
export function safeForTarget(c: CardInfo, inp: BracketInput, target: BracketN, deckKeys: Set<string>): boolean {
  const lim = LIMITS[target];
  const k = key(c.name);
  if (c.legalities && c.legalities.commander !== "legal") return false;
  // Si usa per i sostituti quando si scende: un Game Changer al posto di un'altra carta
  // ne aumenta il conto (es. Demonic Tutor → Vampiric Tutor), quindi mai.
  if (inp.gcNames.has(k) || c.gameChanger) return false;
  if (!lim.mld && isMld(c)) return false;
  if (lim.extra <= 1 && isExtraTurn(c)) return false;
  if (!lim.combos) {
    for (const cb of inp.combos) {
      if (!isHardCombo(cb)) continue;
      if ((key(cb.a) === k && deckKeys.has(key(cb.b))) || (key(cb.b) === k && deckKeys.has(key(cb.a)))) return false;
    }
  }
  return true;
}

/** Carte del mazzo più sacrificabili (meno giocate con il comandante su EDHREC). */
export function weakestCards(
  deck: SavedDeck,
  infos: Map<string, CardInfo>,
  inp: BracketInput,
  keep: Set<string>,
  n: number,
): { name: string; why: string }[] {
  const cmd = new Set(deckCommanders(deck).map((c) => key(c.name)));
  const comboPieces = new Set(inp.combos.filter(isHardCombo).flatMap((c) => [key(c.a), key(c.b)]));
  const cands = deck.cards
    .filter((c: DeckCard) => c.board === "main" && !c.isLand && !cmd.has(key(c.name)) && !keep.has(key(c.name)))
    .filter((c) => !inp.gcNames.has(key(c.name)))
    .map((c) => {
      const i = infos.get(key(c.name));
      const incl = inclusion(inp.edhrec, c.name);
      const syn = inp.edhrec?.cards.get(key(c.name))?.synergy ?? 0;
      const role = i ? mainRole(i) : "other";
      // Le rimozioni e il ramp servono sempre: si tagliano per ultimi.
      const keepBonus = role === "removal" || role === "ramp" || role === "boardwipe" ? 0.25 : 0;
      const combo = comboPieces.has(key(c.name)) ? 1 : 0;
      return { c, score: incl + syn * 0.5 + keepBonus + combo - c.cmc * 0.02, incl, syn };
    })
    .sort((a, b) => a.score - b.score);
  return cands.slice(0, n).map(({ c, incl, syn }) => ({
    name: c.name,
    why: inp.edhrec
      ? incl
        ? tr(
            `poco giocata con questo comandante (${pct(incl)} dei mazzi${syn < 0 ? ", sinergia negativa" : ""})`,
            `rarely played with this commander (${pct(incl)} of decks${syn < 0 ? ", negative synergy" : ""})`,
          )
        : tr("non compare tra le carte EDHREC di questo comandante", "not among this commander's EDHREC cards")
      : tr(`costo ${c.cmc}, ruolo poco centrale`, `cost ${c.cmc}, minor role`),
  }));
}

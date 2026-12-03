// Simulatore INTERATTIVO semplificato a 2 giocatori.
//
// Gioca davvero le partite: punti vita, terre + ramp, creature e combattimento,
// e gli effetti chiave dedotti dai RUOLI/numeri delle carte:
//   - creature (forza/costituzione), attacco e blocco
//   - rimozione mirata (uccide la miglior creatura avversaria)
//   - spazzavia (distrugge tutte le creature)
//   - burn (danno diretto al giocatore)
//   - counter (reattivo, sul turno avversario)
//   - pescata extra, guadagno vita, ramp
//   - fasi del turno: stappo, mantenimento, pescata, principale 1,
//     combattimento, principale 2, finale (con i trigger "all'inizio del
//     mantenimento / della pescata / della sottofase finale" più semplici)
//
// SEMPLIFICAZIONI: niente abilità attivate, trigger con condizioni ("if…")
// ignorati, planeswalker approssimati a creature (costituzione
// = lealtà). Il mana colorato è verificato in modo approssimato. Produce una
// win-rate REALE nei limiti di questo modello, non una simulazione di MTG
// completa.

import { tr } from "../i18n";
import { CardInfo, Color, COLORS } from "../types";
import { rolesOf } from "../cardRoles";

export interface BattleConfig {
  games: number;
  maxTurns: number;
  startLife: number;
  handSize: number;
  seed?: number;
}

export const DEFAULT_BATTLE: BattleConfig = {
  games: 2000,
  maxTurns: 24,
  startLife: 20,
  handSize: 7,
};

// Riga del log d'esempio: testo leggibile + eventuali carte citate (per le
// miniature) + flag intestazione (turno/esito).
export interface BattleLogLine {
  text: string;
  cards?: string[];
  head?: boolean;
  /** Fase del turno in cui è successo. */
  phase?: PhaseId;
  /** Dettaglio: mostrato solo con il log dettagliato. */
  extra?: boolean;
}

/** Fasi del turno simulate, in ordine. */
export type PhaseId =
  | "untap"
  | "upkeep"
  | "draw"
  | "main1"
  | "combat"
  | "main2"
  | "end";
export const PHASE_LABEL: Record<PhaseId, string> = {
  untap: "Stappo",
  upkeep: "Mantenimento",
  draw: "Pescata",
  main1: "Principale 1",
  combat: "Combattimento",
  main2: "Principale 2",
  end: tr("Finale", "End"),
};

/** Una partita di esempio da mostrare (scelta in proporzione alle vittorie). */
export interface BattleScenario {
  winner: "A" | "B" | "draw";
  /** Chi ha iniziato (on the play). */
  onPlay: "A" | "B";
  turns: number;
  lines: BattleLogLine[];
}

export interface BattleResult {
  games: number;
  winsA: number;
  winsB: number;
  draws: number;
  winRateA: number; // vittorie A / partite decise
  avgTurns: number;
  avgLifeA: number;
  avgLifeB: number;
  sampleLog: BattleLogLine[];
  /** 3 partite di esempio: quante vinte da A/B in proporzione alla win-rate. */
  scenarios: BattleScenario[];
  /** Vittorie di A quando inizia e quando pesca (partite decise). */
  play: {
    aPlayWins: number;
    aPlayGames: number;
    aDrawWins: number;
    aDrawGames: number;
  };
}

/** Nei testi del log i giocatori sono segnaposto, la UI mette i nomi dei mazzi. */
export const TOKEN_A = "⟦A⟧";
export const TOKEN_B = "⟦B⟧";

// ---------------------------------------------------------------------------
// Profilo di gioco derivato da una carta.
// ---------------------------------------------------------------------------
interface Profile {
  name: string;
  cmc: number;
  pips: Partial<Record<Color, number>>;
  isLand: boolean;
  entersTapped: boolean;
  producedMana: Color[];
  manaAbility?: CardInfo["manaAbility"];
  isCreature: boolean;
  isPlaneswalker: boolean;
  power: number;
  toughness: number;
  removal: boolean;
  boardwipe: boolean;
  counter: boolean;
  burn: number;
  draw: number;
  lifegain: number;
  /** Toglie una carta non terra dalla mano avversaria (Thoughtseize, Salt Vampire). */
  handAttack: boolean;
  /** …e l'avversario pesca una carta al suo posto. */
  handAttackDraw: boolean;
  /** Istantaneo o stregoneria (va al cimitero dopo la risoluzione). */
  isSpell: boolean;
  /** L'avversario perde vita (drain). */
  drain: number;
  /** Trigger su ogni propria creatura che entra (dopo che questo è in campo). */
  onAllyEnterGain: number;
  onAllyEnterDrain: number;
  flying: boolean;
  reach: boolean;
  lifelink: boolean;
  deathtouch: boolean;
  vigilance: boolean;
  /** Attacco improvviso / doppio attacco: infligge danno prima. */
  firstStrike: boolean;
  doubleStrike: boolean;
  /** Ascesa: con 10+ permanenti ottieni la benedizione della città. */
  ascend: boolean;
  /** Energia ottenuta quando entra / si risolve ("you get {E}{E}"). */
  energy: number;
  /** "Paga quanta energia vuoi: infligge altrettanti danni" (Galvanic Discharge). */
  energyDamage: boolean;
  /** Energia per ogni altra propria creatura che entra (Guide of Souls). */
  onAllyEnterEnergy: number;
  /** "Ogni volta che attacchi, puoi pagare N energia": segnalini +1/+1 e
   * volare su una creatura attaccante (Guide of Souls). */
  attackEnergy?: { cost: number; plus: number; flying: boolean };
  /** "Quando infligge danno da combattimento a un giocatore" (Ragavan):
   * Tesori, pescate, esilia la prima carta avversaria e puoi lanciarla. */
  onHit?: { treasure: number; draw: number; exileCast: boolean };
  /** Prospero: +1/+1 a ogni magia non creatura lanciata. */
  prowess: boolean;
  /** Rapidità: attacca il turno in cui entra. */
  haste: boolean;
  /** Lampo: creatura lanciata nel turno avversario (fine turno). */
  flash: boolean;
  /** Difensore: non può attaccare. */
  defender: boolean;
  /** Potenziamento a una creatura (es. Crescita Mutagena: +2). */
  pump: number;
  /** Abilità "all'inizio del mantenimento / pescata / sottofase finale". */
  phaseTrig: PhaseTrigger[];
  /** Tipi base della terra (Plains, Swamp…) e se è una terra base. */
  landTypes: string[];
  basic: boolean;
  /** Terra che si sacrifica per cercarne un'altra (Marsh Flats, Evolving Wilds). */
  fetch?: FetchSpec;
  /** Fa uscire e rientrare una propria creatura (Ephemerate). */
  blink: boolean;
  /** Il blink non può colpire sé stessa ("another target creature"). */
  blinkOther: boolean;
  /** Cerca una creatura nel mazzo e la mette in mano (Recruiter of the Guard). */
  tutor?: { stat: "t" | "p" | "cmc" | "any"; max: number };
  /** Rimbalzo: si rilancia gratis al prossimo mantenimento. */
  rebound: boolean;
  isInstant: boolean;
  /** Vita persa da chi la lancia (Thoughtseize: 2). */
  selfLoss: number;
  /** Shockland: entra stappata pagando questa vita, altrimenti tappata. */
  shockLife: number;
  /** Ciclo pagando vita (Street Wraith: 2). */
  lifeCycle: number;
  /** Mishra's Bauble: costa 0, si sacrifica, pesca al prossimo mantenimento. */
  bauble: boolean;
  /** "Scarta N carte, poi pesca": prima si scarta (Fear of Missing Out). */
  rummage?: number;
  /** Delirio: al primo attacco stappa una creatura e c'è un combattimento in più. */
  extraCombat?: boolean;
  /** Emptiness (Vacuità): con {W}{W} rianima, con {B}{B} segnalini -1/-1; evoca. */
  emptiness?: { reanimMv: number; minus: number; evokeCmc: number };
  /** Terra che quando entra sorveglia N (Shadowy Backstreet). */
  surveil: number;
  /** Tipi di carta (per il cimitero: goyf). */
  types: string[];
  isToken: boolean;
  /** Entra con N segnalini -1/-1. */
  minusCounters: number;
  /** Perde un segnalino -1/-1 quando carte permanenti vanno nel tuo cimitero. */
  shrinkOnGy: boolean;
  /** Forza = tipi di carta nel tuo cimitero ("own") o in tutti ("all"). */
  goyf?: "own" | "all";
  goyfPlus: number;
  /** La rimozione esilia (non manda al cimitero). */
  exiles: boolean;
  /** Macina N quando la lanci ("when you cast this spell, mill three"). */
  castMill: number;
  /** Macina N quando entra / si risolve. */
  mill: number;
  /** Bonus con N+ carte nel tuo cimitero (+2/+0 con sette o più). */
  gyBonus?: { n: number; p: number; t: number };
  /** Esilia il cimitero di un giocatore (Boggart Trawler). */
  exileGy: boolean;
  /** Emperor of Bones: a inizio combattimento esilia una carta da un
   * cimitero; adattarsi la rimette in campo (con rapidità, fino a fine turno). */
  emperor?: { cmc: number; pips: Partial<Record<Color, number>>; n: number };
  /** Si lancia dal cimitero con bestow raccogliendo indizi (Detective's Phoenix). */
  gyBestow?: {
    cmc: number;
    pips: Partial<Record<Color, number>>;
    evidence: number;
    power: number;
    toughness: number;
    flying: boolean;
    haste: boolean;
  };
  /** "Quando entra" esilia un altro permanente fino alla prossima sottofase
   * finale (Flickerwisp). */
  tempExile?: TempExile;
  /** Lo stesso quando attacca (Phelia). */
  attackTempExile?: TempExile;
}

interface TempExile {
  /** Può colpire le terre ("target permanent"). */
  lands: boolean;
  /** Può colpire le creature. */
  creatures: boolean;
}

interface FetchSpec {
  /** Tipi cercabili (vuoto = qualsiasi terra base). */
  types: string[];
  basicOnly: boolean;
  tapped: boolean;
  life: number;
}

const LAND_TYPES = ["plains", "island", "swamp", "mountain", "forest"];

// Abilità innescata all'inizio di una fase. `whose`: di chi deve essere il
// turno ("you" = di chi controlla la carta, "opp" = dell'avversario, "each" =
// di chiunque). Gli effetti "that player" colpiscono il giocatore di turno.
interface PhaseTrigger {
  when: "upkeep" | "draw" | "end";
  whose: "you" | "opp" | "each";
  draw: number;
  thatDraw: number;
  gain: number;
  loseSelf: number;
  /** L'avversario di chi controlla la carta perde vita (danni o perdita). */
  drain: number;
  thatLose: number;
  token?: {
    n: number;
    power: number;
    toughness: number;
    name: string;
    flying: boolean;
    lifelink: boolean;
  };
  /** Rivela la prima carta e la metti in mano, perdi vita pari al suo costo (Bob). */
  revealToHand: boolean;
  /** Solo "se hai guadagnato vita in questo turno" (Ocelot Pride). */
  ifGained?: boolean;
  /** "Poi se hai la benedizione della città, per ogni pedina che controlli
   * entrata in questo turno, crea una pedina copia di essa." */
  blessingCopy?: boolean;
  loseRevealedCmc: boolean;
}

const COLOR_WORDS = /\b(white|blue|black|red|green|colorless|and)\b/g;
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

function parsePhaseTrigger(line: string): PhaseTrigger | null {
  const m = line.match(
    /^at the beginning of (your|each|each player's|each opponent's|the|that player's) (upkeep|draw step|end step)(?: of [^,]+)?, (.*)$/,
  );
  if (!m) return null;
  let body = m[3];
  // "Se hai guadagnato vita in questo turno": la simulazione lo sa.
  const gained = body.match(/^if you(?:'ve)? gained (?:life|\d+ or more life) this turn, (.*)$/);
  if (gained) body = gained[1];
  // Altre condizioni ("if you control…"): non sappiamo valutarle, meglio non inventare.
  if (/^if /.test(body)) return null;
  const whose: PhaseTrigger["whose"] =
    m[1] === "your" ? "you" : m[1] === "each opponent's" ? "opp" : "each";
  const when: PhaseTrigger["when"] =
    m[2] === "upkeep" ? "upkeep" : m[2] === "draw step" ? "draw" : "end";
  const n = (re: RegExp) => {
    const x = body.match(re);
    return x ? wordNum(x[1] ?? x[2]) : 0;
  };
  const t: PhaseTrigger = {
    when,
    whose,
    draw: Math.min(
      3,
      n(
        new RegExp(
          `(?:^|you |may |then |and |, )draws? ${NUM} (?:additional )?cards?`,
        ),
      ),
    ),
    thatDraw: n(new RegExp(`that player draws ${NUM} (?:additional )?cards?`)),
    gain: n(/(?:^|you |may |and |, |then )gain (\d+) life/),
    loseSelf: n(/you lose (\d+) life/) + n(/deals? (\d+) damage to you\b/),
    drain:
      n(
        /each opponent loses (\d+) life|target (?:opponent|player) loses (\d+) life/,
      ) +
      n(
        /deals? (\d+) damage to (?:each opponent|any target|target opponent|target player|target creature or player)/,
      ),
    thatLose:
      n(/that player loses (\d+) life/) +
      n(/deals? (\d+) damage to that player/),
    revealToHand:
      /(?:reveal|look at) the top card of your library[^.]*put (?:that card|it) into your hand/.test(
        body,
      ),
    loseRevealedCmc:
      /lose life equal to its (?:mana value|converted mana cost)/.test(body),
    ifGained: !!gained,
    blessingCopy:
      /if you have the city's blessing, for each token you control that entered(?: the battlefield)? this turn, create a token that's a copy of it/.test(
        body,
      ),
  };
  const tk = body.match(
    new RegExp(
      `create ${NUM} (?:tapped )?(\\d+)/(\\d+) ([a-z ]+?) (?:artifact )?creature tokens?([^.]*)`,
    ),
  );
  if (tk) {
    const kind = tk[4]
      .replace(COLOR_WORDS, "")
      .trim()
      .split(/\s+/)
      .map(cap)
      .join(" ");
    t.token = {
      n: wordNum(tk[1]),
      power: parseInt(tk[2], 10),
      toughness: parseInt(tk[3], 10),
      name: `Pedina ${kind || "creatura"}`,
      flying: /^ with [^.]*flying/.test(tk[5]),
      lifelink: /^ with [^.]*lifelink/.test(tk[5]),
    };
  }
  const any =
    t.draw ||
    t.thatDraw ||
    t.gain ||
    t.loseSelf ||
    t.drain ||
    t.thatLose ||
    t.token ||
    t.revealToHand;
  return any ? t : null;
}

function wordNum(w: string): number {
  const map: Record<string, number> = {
    a: 1,
    an: 1,
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
  };
  return map[w] ?? (parseInt(w, 10) || 0);
}

// Divide il testo Oracle nelle sue abilità e tiene solo quelle che fanno
// qualcosa "subito": il testo di istantanei/stregonerie e le abilità "quando
// entra" dei permanenti. Le abilità innescate ("ogni volta che…", "all'inizio
// di…") e quelle attivate ("{T}: …") NON si risolvono al lancio.
function splitAbilities(card: CardInfo): { now: string; all: string[] } {
  const name = card.name.toLowerCase();
  const lines = (card.oracleText || "")
    .toLowerCase()
    .split(/\n+/)
    .map((l) => l.split(name).join("this").trim())
    .filter(Boolean);
  const isSpell =
    card.categories.includes("instant") || card.categories.includes("sorcery");
  const now: string[] = [];
  for (const l of lines) {
    if (/^(whenever|at the beginning|at end of)/.test(l)) continue;
    if (/^[^"]*?\{[^}]+\}[^"]*?:/.test(l) || /^[a-z ,]+—/.test(l)) continue; // attivate / parole chiave con costo
    if (isSpell) {
      now.push(l);
      continue;
    }
    const etb = l.match(
      /^when (?:this [a-z]+|this) enters(?: the battlefield)?(?: or [^,]+)?, (.*)$/,
    );
    if (etb) now.push(etb[1]);
  }
  return { now: now.join("\n"), all: lines };
}

const NUM = "(\\d+|a|an|one|two|three|four)";
const kw = (all: string[], k: string) =>
  all.some((l) => new RegExp(`^(?:[a-z ]+, )*${k}(?:,|$| \\()`).test(l));

function profileOf(card: CardInfo): Profile {
  const { now: text, all } = splitAbilities(card);
  const roles = rolesOf({ ...card, oracleText: text });
  const isCreature = card.categories.includes("creature");
  const isPlaneswalker = card.categories.includes("planeswalker");

  const burnM = text.match(
    /deals? (\d+) damage to (any target|target player|target opponent|each opponent|target creature or player|target planeswalker or player)/,
  );
  const burn = burnM ? parseInt(burnM[1], 10) : 0;

  // Pesca chi lancia solo con "draw" (2a persona): "that player draws",
  // "target opponent draws" fanno pescare qualcun altro.
  const dM = text.match(
    new RegExp(`(?:^|you |may |then |and |, )draw ${NUM} cards?`, "m"),
  );
  const draw = dM ? Math.min(4, wordNum(dM[1])) : 0;
  const pumpM = text.match(
    /target creature(?: you control)? gets \+(\d+)\/\+(\d+)/,
  );
  const pump = !isCreature && pumpM ? parseInt(pumpM[1], 10) : 0;
  const prowess =
    isCreature &&
    (kw(all, "prowess") ||
      all.some((l) =>
        /^whenever you cast a noncreature spell, this [a-z ]*gets \+1\/\+1/.test(
          l,
        ),
      ));
  // "you gain N life" / "gain N life": "its controller gains 3 life"
  // (Swords to Plowshares) fa guadagnare l'avversario, non chi lancia.
  const lgM = text.match(/(?:^|you |and |, |then )gain (\d+) life/m);
  const lifegain = lgM ? parseInt(lgM[1], 10) : 0;
  const drM = text.match(
    /each opponent loses (\d+) life|target (?:opponent|player) loses (\d+) life/,
  );
  const drain = drM ? parseInt(drM[1] ?? drM[2], 10) : 0;
  const allText = all.join("\n");
  const slM = text.match(/(?:^|\. |, |and |then )you lose (\d+) life/m);
  const shockM = card.isLand
    ? all
        .join("\n")
        .match(
          /you may pay (\d+) life\. if you don't, it enters (?:the battlefield )?tapped/,
        )
    : null;
  const cycM = all.join("\n").match(/(?:^|\n)cycling—pay (\d+) life/);

  // Trigger "ogni volta che una creatura che controlli entra" (Case of the
  // Uneaten Feast, Soul Warden…): vita guadagnata / persa dall'avversario.
  let onAllyEnterGain = 0;
  let onAllyEnterDrain = 0;
  let onAllyEnterEnergy = 0;
  for (const l of all) {
    const m = l.match(
      /^whenever (?:a|another) (?:nontoken )?creature(?: you control)? enters(?: the battlefield)?(?: under your control)?, (.*)$/,
    );
    if (!m) continue;
    const g = m[1].match(/you gain (\d+) life/);
    if (g) onAllyEnterGain += parseInt(g[1], 10);
    const d = m[1].match(/each opponent loses (\d+) life/);
    if (d) onAllyEnterDrain += parseInt(d[1], 10);
    const e = m[1].match(/(?:you )?get ((?:\{e\})+)/);
    if (e && /^another /.test(l.replace(/^whenever /, "")))
      onAllyEnterEnergy += e[1].length / 3;
  }

  // Planeswalker approssimato: forza 3, costituzione = lealtà (o 4).
  const power = isPlaneswalker ? 3 : (card.power ?? 0);
  const toughness = isPlaneswalker
    ? (card.loyalty ?? 4)
    : (card.toughness ?? 0);

  // Fetchland: "{T}, Pay 1 life, Sacrifice this: Search your library for a
  // Plains or Swamp card, put it onto the battlefield…".
  let fetch: FetchSpec | undefined;
  if (card.isLand)
    for (const l of all) {
      const m = l.match(
        /sacrifice this(?: land)?[^:]*: search your library for (?:a|an|up to one) ([^.]*?) cards?,? (?:and )?put (?:it|that card) onto the battlefield( tapped)?/,
      );
      if (!m) continue;
      const types = LAND_TYPES.filter((t) =>
        new RegExp(`\\b${t}\\b`).test(m[1]),
      );
      if (types.length === 0 && !/\bland\b/.test(m[1])) continue;
      const life = l.match(/pay (\d+) life/);
      fetch = {
        types,
        basicOnly: /\bbasic\b/.test(m[1]),
        tapped: !!m[2],
        life: life ? parseInt(life[1], 10) : 0,
      };
      break;
    }
  // Blink: "exile target creature you control, then return it to the battlefield".
  const blinkM = text.match(
    /exile (?:up to \w+ )?(another |other )?target [^.]*?(?:creature|permanent)s? you (?:control|own)[^.]*?return/,
  );
  const tutM = text.match(
    /search your library for an? creature card(?: with (toughness|power|mana value) (\d+) or less)?[^.]*?(?:put it|put that card|put them) into your hand/,
  );
  const tutor = tutM
    ? {
        stat: (tutM[1] === "toughness"
          ? "t"
          : tutM[1] === "power"
            ? "p"
            : tutM[1]
              ? "cmc"
              : "any") as "t" | "p" | "cmc" | "any",
        max: tutM[2] ? parseInt(tutM[2], 10) : 99,
      }
    : undefined;

  // Esilio temporaneo (Flickerwisp, Phelia): torna all'inizio della prossima
  // sottofase finale.
  const tempOf = (l: string): TempExile | undefined => {
    const m = l.match(
      /exile (?:up to one )?(?:another|other|up to one other) target ([a-z ]*?)(permanent|creature)[^.]*\.(?: at the beginning of the next end step,)? return (?:that card|it|the exiled card)[^.]*(?:next end step|under its owner's control)/,
    );
    if (!m || !/next end step/.test(l)) return undefined;
    return {
      lands: m[2] === "permanent" && !/nonland/.test(m[1]),
      creatures:
        !/(artifact|enchantment)$/.test(m[1].trim()) || m[2] === "creature",
    };
  };
  const tempExile = tempOf(text);
  let attackTempExile: TempExile | undefined;
  for (const l of all) {
    const m = l.match(/^whenever this(?: creature)? attacks, (.*)$/);
    if (m) attackTempExile = tempOf(m[1]) ?? attackTempExile;
  }

  return {
    tempExile,
    attackTempExile,
    name: card.name,
    cmc: card.cmc,
    pips: card.pips,
    isLand: card.isLand,
    entersTapped: card.entersTapped,
    producedMana: card.producedMana,
    manaAbility: card.manaAbility,
    isCreature: isCreature || isPlaneswalker,
    isPlaneswalker,
    power,
    toughness,
    removal:
      !roles.has("boardwipe") &&
      (roles.has("creature-removal") || roles.has("removal")) &&
      burn === 0 &&
      pump === 0 &&
      !blinkM,
    boardwipe: roles.has("boardwipe"),
    counter: roles.has("counter"),
    burn,
    draw,
    lifegain,
    handAttack:
      /(target (opponent|player)|that player)[^.]*(reveals|hand)[^.]*\.?[^.]*(choose|discards?|exiles?)[^.]*(nonland|card)/.test(
        text,
      ) && /(discards|exiles) (that|the chosen) card/.test(text),
    handAttackDraw: /that player [^.]*then draws a card/.test(text),
    isSpell:
      card.categories.includes("instant") ||
      card.categories.includes("sorcery"),
    drain,
    onAllyEnterGain,
    onAllyEnterDrain,
    prowess,
    pump,
    haste: isCreature && kw(all, "haste"),
    flash: isCreature && kw(all, "flash"),
    defender: isCreature && kw(all, "defender"),
    flying: isCreature && kw(all, "flying"),
    reach: isCreature && kw(all, "reach"),
    lifelink: isCreature && kw(all, "lifelink"),
    deathtouch: isCreature && kw(all, "deathtouch"),
    vigilance: isCreature && kw(all, "vigilance"),
    firstStrike: isCreature && kw(all, "first strike"),
    doubleStrike: isCreature && kw(all, "double strike"),
    ascend: all.some((l) => /^ascend\b/.test(l)),
    energy: (text.match(/you get ((?:\{e\})+)/)?.[1].length ?? 0) / 3,
    onAllyEnterEnergy,
    energyDamage:
      /pay any amount of \{e\}[^.]*\.[^.]*deals that much damage/.test(text),
    attackEnergy: (() => {
      for (const l of all) {
        const m = l.match(
          /^whenever you attack, you may pay ((?:\{e\})+)\. when you do, put (\w+) \+1\/\+1 counters?( and a flying counter)? on target attacking creature/,
        );
        if (m)
          return {
            cost: m[1].length / 3,
            plus: wordNum(m[2]),
            flying: !!m[3],
          };
      }
      return undefined;
    })(),
    onHit: (() => {
      for (const l of all) {
        const m = l.match(
          /^whenever this [a-z ]*?deals combat damage to (?:a player|an opponent), (.*)$/,
        );
        if (!m) continue;
        const tr = m[1].match(new RegExp(`create ${NUM} treasure tokens?`));
        const dr = m[1].match(new RegExp(`(?:^|you |and )draw ${NUM} cards?`));
        const r = {
          treasure: tr ? wordNum(tr[1]) : 0,
          draw: dr ? wordNum(dr[1]) : 0,
          exileCast:
            /exile the top card of (?:that player's|their) library\. (?:until end of turn|until the end of your next turn|this turn),? you may (?:cast|play) (?:that card|it)/.test(
              m[1],
            ),
        };
        if (r.treasure || r.draw || r.exileCast) return r;
      }
      return undefined;
    })(),
    phaseTrig: all
      .map(parsePhaseTrigger)
      .filter((x): x is PhaseTrigger => x !== null),
    landTypes: LAND_TYPES.filter((t) =>
      new RegExp(`\\b${t}\\b`, "i").test(card.typeLine),
    ),
    basic: /\bbasic\b/i.test(card.typeLine),
    fetch,
    blink: !!blinkM,
    blinkOther: !!blinkM?.[1],
    tutor,
    rebound: kw(all, "rebound"),
    isInstant: card.categories.includes("instant"),
    selfLoss: slM ? parseInt(slM[1], 10) : 0,
    shockLife: shockM ? parseInt(shockM[1], 10) : 0,
    surveil: card.isLand
      ? parseInt(text.match(/surveil (\d+)/)?.[1] ?? "0", 10)
      : 0,
    types: card.categories.filter((c) => c !== "other"),
    isToken: false,
    minusCounters: (() => {
      const m = allText.match(
        /enters (?:the battlefield )?with (\w+) -1\/-1 counters?/,
      );
      return m ? wordNum(m[1]) : 0;
    })(),
    shrinkOnGy:
      /whenever one or more (?:permanent )?cards are put into your graveyard[^,]*, remove a -1\/-1 counter/.test(
        allText,
      ),
    goyf: /power is equal to the number of card types among cards in all graveyards/.test(
      allText,
    )
      ? "all"
      : /power is equal to the number of card types among cards in your graveyard/.test(
            allText,
          )
        ? "own"
        : undefined,
    goyfPlus: parseInt(
      allText.match(/toughness is equal to that number plus (\d+)/)?.[1] ?? "0",
      10,
    ),
    exiles: /exile (?:up to one )?(?:another |other )?target/.test(text),
    castMill: wordNum(
      allText.match(/when you cast this spell, (?:you )?mill (\w+)/)?.[1] ??
        "0",
    ),
    mill: wordNum(
      text.match(/(?:^|, |\. |then )(?:you )?mill (\w+)/m)?.[1] ?? "0",
    ),
    gyBonus: (() => {
      const m = allText.match(
        /as long as (?:there are )?(\w+) or more cards (?:are )?in your graveyard, this(?: creature)? gets \+(\d+)\/\+(\d+)/,
      );
      return m
        ? { n: wordNum(m[1]), p: parseInt(m[2], 10), t: parseInt(m[3], 10) }
        : undefined;
    })(),
    exileGy:
      /exile (?:target player's|each opponent's|target opponent's) graveyard/.test(
        text,
      ),
    emperor: (() => {
      if (
        !/at the beginning of combat on your turn, exile up to one target card from a graveyard/.test(
          allText,
        )
      )
        return undefined;
      const m = allText.match(/((?:\{[^}]+\})+): adapt (\d+)/);
      if (
        !m ||
        !/counters are put on this, put a creature card exiled with this onto the battlefield/.test(
          allText,
        )
      )
        return undefined;
      const pips: Partial<Record<Color, number>> = {};
      let cmc = 0;
      for (const sym of m[1].match(/\{([^}]+)\}/g) ?? []) {
        const v = sym.slice(1, -1).toUpperCase();
        if (/^\d+$/.test(v)) cmc += parseInt(v, 10);
        else {
          cmc++;
          if ("WUBRG".includes(v))
            pips[v as Color] = (pips[v as Color] ?? 0) + 1;
        }
      }
      return { cmc, pips, n: parseInt(m[2], 10) };
    })(),
    gyBestow: (() => {
      if (!/from your graveyard using its bestow ability/.test(allText))
        return undefined;
      const costM = allText.match(/bestow\W*((?:\{[^}]+\})+)/);
      const ev = allText.match(/collect evidence (\d+)/);
      const en = allText.match(
        /enchanted creature gets \+(\d+)\/\+(\d+)(?: and has ([a-z, ]+))?/,
      );
      if (!costM || !en) return undefined;
      const pips: Partial<Record<Color, number>> = {};
      let cmc = 0;
      for (const sym of costM[1].match(/\{([^}]+)\}/g) ?? []) {
        const v = sym.slice(1, -1).toUpperCase();
        if (/^\d+$/.test(v)) cmc += parseInt(v, 10);
        else {
          cmc++;
          if ("WUBRG".includes(v))
            pips[v as Color] = (pips[v as Color] ?? 0) + 1;
        }
      }
      return {
        cmc,
        pips,
        evidence: ev ? parseInt(ev[1], 10) : 0,
        power: parseInt(en[1], 10),
        toughness: parseInt(en[2], 10),
        flying: /flying/.test(en[3] ?? ""),
        haste: /haste/.test(en[3] ?? ""),
      };
    })(),
    lifeCycle: cycM ? parseInt(cycM[1], 10) : 0,
    bauble:
      /sacrifice this (?:artifact|card)[^.]*: look at the top card of target player's library/.test(
        allText,
      ) &&
      /draw a card at the beginning of the next turn's upkeep/.test(allText),
    rummage: (() => {
      const m = text.match(/discard (\w+) cards?, then draw/);
      return m ? wordNum(m[1]) : undefined;
    })(),
    extraCombat:
      /additional combat phase/.test(allText) &&
      /four or more card types among cards in your graveyard/.test(allText),
    emptiness: (() => {
      const ww = allText.match(
        /if \{w\}\{w\} was spent to cast it, return target creature card with mana value (\w+) or less from your graveyard to the battlefield/,
      );
      const bb = allText.match(
        /if \{b\}\{b\} was spent to cast it, put (\w+) -1\/-1 counters? on up to one target creature/,
      );
      if (!ww || !bb) return undefined;
      const ev = allText.match(/evoke ((?:\{[^}]+\})+)/);
      return {
        reanimMv: wordNum(ww[1]),
        minus: wordNum(bb[1]),
        evokeCmc: ev ? (ev[1].match(/\{/g) ?? []).length : 99,
      };
    })(),
  };
}

// Profilo di una pedina creatura creata da un'abilità.
function tokenProfile(
  name: string,
  power: number,
  toughness: number,
  flying: boolean,
  lifelink = false,
): Profile {
  return {
    name,
    cmc: 0,
    pips: {},
    isLand: false,
    entersTapped: false,
    producedMana: [],
    isCreature: true,
    isPlaneswalker: false,
    power,
    toughness,
    removal: false,
    boardwipe: false,
    counter: false,
    burn: 0,
    draw: 0,
    lifegain: 0,
    handAttack: false,
    handAttackDraw: false,
    isSpell: false,
    drain: 0,
    onAllyEnterGain: 0,
    onAllyEnterDrain: 0,
    flying,
    reach: false,
    lifelink,
    deathtouch: false,
    vigilance: false,
    firstStrike: false,
    doubleStrike: false,
    ascend: false,
    energy: 0,
    energyDamage: false,
    onAllyEnterEnergy: 0,
    prowess: false,
    haste: false,
    flash: false,
    defender: false,
    pump: 0,
    phaseTrig: [],
    landTypes: [],
    basic: false,
    blink: false,
    blinkOther: false,
    rebound: false,
    isInstant: false,
    selfLoss: 0,
    shockLife: 0,
    lifeCycle: 0,
    bauble: false,
    surveil: 0,
    types: [],
    isToken: true,
    minusCounters: 0,
    shrinkOnGy: false,
    goyfPlus: 0,
    exiles: false,
    castMill: 0,
    mill: 0,
    exileGy: false,
  };
}

// ---------------------------------------------------------------------------
// RNG
// ---------------------------------------------------------------------------
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle<T>(arr: T[], rng: () => number) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

// ---------------------------------------------------------------------------
// Stato
// ---------------------------------------------------------------------------
interface Land {
  colors: Color[];
  enteredTapped: boolean;
  enteredThisTurn: boolean;
  /** Fetchland non ancora sacrificata: non produce mana. */
  fetch?: Profile;
}
interface ManaPerm {
  colors: Color[];
  amount: number;
  sick: boolean;
}
interface Creature {
  p: Profile;
  sick: boolean;
  tapped: boolean;
  damage: number;
  /** Bonus fino a fine turno (prospero, potenziamenti). */
  pump: number;
  /** Segnalini -1/-1 (Moonshadow entra con sei). */
  counters: number;
  owner: Player;
  /** Carta attaccata con bestow (Detective's Phoenix) e i suoi bonus. */
  aura?: Profile;
  /** Segnalini +1/+1 (adattarsi). */
  plus: number;
  /** Carte esiliate da Emperor of Bones. */
  exiledWith?: Profile[];
  /** Rianimata da Emperor: sacrificata a fine turno (esiliata: finalità). */
  leavesAtEnd?: boolean;
  /** Mezzo-turno in cui è entrata (MATCH.turn). */
  born: number;
  /** Segnalino volare (Guide of Souls). */
  flyCounter?: boolean;
}
// Forza/costituzione base: i "goyf" contano i tipi di carta nel cimitero.
const basePw = (c: Creature) =>
  c.p.goyf
    ? gyTypes(c.p.goyf === "all" ? [c.owner, c.owner.foe!] : [c.owner])
    : c.p.power;
const baseTg = (c: Creature) =>
  c.p.goyf
    ? gyTypes(c.p.goyf === "all" ? [c.owner, c.owner.foe!] : [c.owner]) +
      c.p.goyfPlus
    : c.p.toughness;
const gyB = (c: Creature, k: "p" | "t") =>
  c.p.gyBonus && c.owner.graveyard.length >= c.p.gyBonus.n ? c.p.gyBonus[k] : 0;
const pw = (c: Creature) =>
  basePw(c) +
  c.pump -
  c.counters +
  c.plus +
  gyB(c, "p") +
  (c.aura?.gyBestow?.power ?? 0);
const tg = (c: Creature) =>
  baseTg(c) +
  c.pump -
  c.counters +
  c.plus +
  gyB(c, "t") +
  (c.aura?.gyBestow?.toughness ?? 0);
const flies = (c: Creature) =>
  c.p.flying || !!c.flyCounter || !!c.aura?.gyBestow?.flying;
function gyTypes(ps: Player[]): number {
  const t = new Set<string>();
  for (const p of ps)
    for (const c of p.graveyard) for (const x of c.types) t.add(x);
  return t.size;
}
function newCreature(p: Profile, owner: Player, sick: boolean): Creature {
  return {
    p,
    sick,
    tapped: false,
    damage: 0,
    pump: 0,
    counters: p.minusCounters,
    plus: 0,
    owner,
    born: MATCH.turn,
  };
}

// Detective's Phoenix dal cimitero: con bestow si attacca a una propria
// creatura (+2/+2, volare, rapidità) esiliando dal cimitero carte con valore di
// mana totale pari ad almeno N (raccogliere indizi). Ritorna il mana speso.
function castFromGraveyard(
  me: Player,
  opp: Player,
  manaLeft: number,
  src: Record<Color, number>,
  log: Log,
): number {
  let spent = 0;
  for (const ph of me.graveyard.filter((c) => c.gyBestow)) {
    const b = ph.gyBestow!;
    if (me.creatures.length === 0) break;
    if (b.cmc > manaLeft - spent) continue;
    if (COLORS.some((c) => (b.pips[c] ?? 0) > src[c])) continue;
    // Indizi: le carte più costose prima, così se ne esiliano meno.
    const others = me.graveyard
      .filter((c) => c !== ph)
      .sort((x, y) => y.cmc - x.cmc);
    const ex: Profile[] = [];
    let tot = 0;
    for (const c of others) {
      if (tot >= b.evidence) break;
      if (c.cmc <= 0) continue;
      ex.push(c);
      tot += c.cmc;
    }
    if (tot < b.evidence) continue;
    // Bersaglio: la creatura che ne guadagna di più (meglio se può attaccare).
    const target = [...me.creatures]
      .filter((c) => !c.aura)
      .sort(
        (x, y) =>
          Number(!y.sick || b.haste) * 10 +
          pw(y) -
          (Number(!x.sick || b.haste) * 10 + pw(x)),
      )[0];
    if (!target) break;
    me.graveyard = me.graveyard.filter((c) => c !== ph && !ex.includes(c));
    target.aura = ph;
    if (b.haste) target.sick = false;
    spent += b.cmc;
    say(
      log,
      `${me.name} lancia ${ph.name} dal cimitero con bestow su ${target.p.name} (esilia ${ex.map((c) => c.name).join(", ")} per raccogliere indizi ${b.evidence}): ora ${pw(target)}/${tg(target)}${b.flying ? ", volare" : ""}${b.haste ? ", rapidità" : ""}`,
      [ph.name, target.p.name],
    );
  }
  void opp;
  return spent;
}

// Emptiness (Vacuità): pagata con {B}{B} mette segnalini -1/-1 su una
// creatura avversaria (rimozione), pagata con {W}{W} rimette in campo una
// creatura di valore di mana basso dal proprio cimitero. Lanciata per intero
// (con {W}{W} e {B}{B}) fa entrambe le cose e resta in campo; evocata per 2 fa
// una sola delle due e viene sacrificata.
function evokeStep(me: Player, opp: Player, tm: TurnMana, log: Log) {
  for (let i = me.hand.length - 1; i >= 0; i--) {
    const card = me.hand[i];
    const e = card.emptiness;
    if (!e) continue;
    const kill = [...opp.creatures]
      .filter((c) => tg(c) <= e.minus)
      .sort((a, b) => pw(b) + tg(b) + etbValue(b.p) - (pw(a) + tg(a) + etbValue(a.p)))[0];
    const back = me.graveyard
      .filter((c) => c.isCreature && !c.isToken && c.cmc <= e.reanimMv)
      .sort((a, b) => etbValue(b, opp) * 2 + b.power - (etbValue(a, opp) * 2 + a.power))[0];
    const backV = back ? etbValue(back, opp) * 2 + back.power : 0;
    const canW = tm.src.W >= 2;
    const canB = tm.src.B >= 2;
    // Lanciata per intero: 6 mana, le modalità che le fonti permettono.
    const full = card.cmc <= tm.left && COLORS.every((c) => (card.pips[c] ?? 0) <= tm.src[c]);
    let useB = false;
    let useW = false;
    let evoke = false;
    if (full) {
      useB = canB && !!kill;
      useW = canW && !!back;
    } else if (e.evokeCmc <= tm.left) {
      // Evocata: la modalità che vale di più tra quelle pagabili.
      const vB = canB && kill ? 4 + pw(kill) + tg(kill) + etbValue(kill.p) : 0;
      const vW = canW && back && backV >= 3 ? 2 + backV : 0;
      if (vB === 0 && vW === 0) continue;
      evoke = true;
      if (vB >= vW) useB = true;
      else useW = true;
    } else continue;
    me.hand.splice(i, 1);
    tm.left -= evoke ? e.evokeCmc : card.cmc;
    const paid = [useW ? "{W}{W}" : "", useB ? "{B}{B}" : ""].filter(Boolean).join(" e ");
    say(
      log,
      evoke
        ? `${me.name} evoca ${card.name} pagando ${paid}`
        : paid
          ? `${me.name} lancia ${card.name} (${card.power}/${card.toughness}) pagando ${paid}`
          : `${me.name} lancia ${card.name} (${card.power}/${card.toughness})`,
      [card.name],
    );
    const self = newCreature(card, me, true);
    me.creatures.push(self);
    allyEnters(me, opp, card, log);
    if (useB && kill && opp.creatures.includes(kill)) {
      kill.counters += e.minus;
      say(log, `${card.name}: ${e.minus} segnalini -1/-1 su ${kill.p.name}`, [card.name, kill.p.name]);
      if (tg(kill) <= 0) {
        opp.creatures.splice(opp.creatures.indexOf(kill), 1);
        say(log, `${kill.p.name} muore`, [kill.p.name]);
        creaturesLeave(opp, [kill], log);
      }
    }
    if (useW && back && me.graveyard.includes(back)) {
      me.graveyard.splice(me.graveyard.indexOf(back), 1);
      const c = newCreature(back, me, true);
      me.creatures.push(c);
      say(log, `${card.name}: ${back.name} torna in campo dal cimitero`, [card.name, back.name]);
      allyEnters(me, opp, back, log);
      effects(back, me, opp, log, c);
    }
    if (evoke && me.creatures.includes(self)) {
      me.creatures.splice(me.creatures.indexOf(self), 1);
      say(log, `${card.name} viene sacrificata (evocata)`, [card.name]);
      creaturesLeave(me, [self], log);
    }
  }
}

// Macina: le prime N carte del mazzo vanno nel cimitero.
function millCards(me: Player, src: Profile, n: number, log: Log) {
  const milled = me.library.splice(me.top, n);
  if (milled.length === 0) return;
  say(
    log,
    `${src.name}: ${me.name} macina ${milled.map((c) => c.name).join(", ")} (cimitero: ${me.graveyard.length + milled.length} carte)`,
    [src.name, ...milled.map((c) => c.name)],
  );
  toGraveyard(me, milled, log);
}

// Emperor of Bones, a inizio combattimento: esilia una carta da un cimitero.
// Se conviene (e c'è il mana per adattarsi) rimette in campo una creatura
// esiliata, con rapidità, che se ne va a fine turno: Solitude che esilia un
// avversario, Boggart Trawler che esilia un cimitero… Altrimenti toglie
// all'avversario la carta più utile del suo cimitero (Detective's Phoenix, le
// carte per raccogliere indizi).
function emperorStep(me: Player, opp: Player, tm: TurnMana, log: Log) {
  for (const em of [...me.creatures]) {
    const e = em.p.emperor;
    if (!e || !me.creatures.includes(em)) continue;
    em.exiledWith ??= [];
    const canAdapt =
      em.plus === 0 &&
      e.cmc <= tm.left &&
      COLORS.every((c) => (e.pips[c] ?? 0) <= tm.src[c]);
    const reanimValue = (c: Profile) =>
      c.isCreature && !c.isPlaneswalker
        ? etbValue(c, opp) * 2 +
          (c.removal && opp.creatures.length > 0 ? 6 : 0) +
          (c.exileGy && opp.graveyard.length >= 3 ? 4 : 0) +
          c.power / 2
        : -1;
    // Contro goyf e delirio conta togliere un tipo di carta che c'è una
    // volta sola nel cimitero avversario.
    const typeCount = opp.graveyard.length
      ? (() => {
          const usesTypes =
            opp.creatures.some((c) => c.p.goyf || c.p.extraCombat) ||
            opp.graveyard.some((c) => c.goyf || c.extraCombat);
          return usesTypes ? gyTypes([opp]) : 0;
        })()
      : 0;
    const typeLoss = (c: Profile) => {
      if (typeCount === 0) return 0;
      const saved = opp.graveyard;
      opp.graveyard = [...saved];
      opp.graveyard.splice(opp.graveyard.indexOf(c), 1);
      const after = gyTypes([opp]);
      opp.graveyard = saved;
      return typeCount - after > 0 ? (typeCount >= 4 && after < 4 ? 5 : 2) : 0;
    };
    const denyValue = (c: Profile) =>
      (c.gyBestow ? 8 : c.isCreature ? 1 + Math.max(0, etbValue(c)) : 0.5) + typeLoss(c);
    type Pick = {
      card: Profile;
      from: Player | null;
      v: number;
      reanimate: boolean;
    };
    const picks: Pick[] = [];
    if (canAdapt) {
      for (const c of em.exiledWith)
        picks.push({ card: c, from: null, v: reanimValue(c), reanimate: true });
      for (const g of [me, opp])
        for (const c of g.graveyard)
          picks.push({ card: c, from: g, v: reanimValue(c), reanimate: true });
    }
    for (const c of opp.graveyard)
      picks.push({ card: c, from: opp, v: denyValue(c), reanimate: false });
    const best = picks
      .filter((x) => x.v >= (x.reanimate ? 1.5 : 0.5))
      .sort((a, b) => b.v - a.v)[0];
    if (!best) continue;
    if (best.from) {
      best.from.graveyard.splice(best.from.graveyard.indexOf(best.card), 1);
      em.exiledWith.push(best.card);
      say(
        log,
        `${em.p.name}: inizio combattimento, esilia ${best.card.name} dal cimitero di ${best.from.name}`,
        [em.p.name, best.card.name],
      );
    }
    if (!best.reanimate) continue;
    // Adattarsi: segnalini +1/+1 → la creatura esiliata entra con rapidità.
    tm.left -= e.cmc;
    em.plus += e.n;
    em.exiledWith.splice(em.exiledWith.indexOf(best.card), 1);
    const back = newCreature(best.card, me, false);
    back.leavesAtEnd = true;
    allyEnters(me, opp, best.card, log);
    me.creatures.push(back);
    say(
      log,
      `${em.p.name} si adatta (${pw(em)}/${tg(em)}): ${best.card.name} entra con rapidità fino a fine turno`,
      [em.p.name, best.card.name],
    );
    effects(best.card, me, opp, log, back);
  }
  me.manaLeft = tm.left;
}

// Creature che lasciano il campo: vanno al cimitero (se non esiliate) e un
// eventuale bestow attaccato (Detective's Phoenix) torna creatura.
function creaturesLeave(
  owner: Player,
  cs: Creature[],
  log: Log,
  exiled = false,
) {
  if (!exiled)
    toGraveyard(
      owner,
      cs.map((c) => c.p),
      log,
    );
  for (const c of cs)
    if (c.aura) {
      const ph = newCreature(c.aura, owner, !c.aura.haste);
      owner.creatures.push(ph);
      say(
        log,
        `${c.aura.name} resta in campo come creatura (${pw(ph)}/${tg(ph)})`,
        [c.aura.name],
      );
    }
}

// Una carta finisce nel cimitero (le pedine no). Se è una carta permanente,
// Moonshadow e simili perdono un segnalino -1/-1.
function toGraveyard(owner: Player, cards: Profile[], log: Log) {
  const real = cards.filter((c) => !c.isToken);
  if (real.length === 0) return;
  owner.graveyard.push(...real);
  if (!real.some((c) => c.types.some((t) => PERMANENT_TYPES.has(t)))) return;
  for (const c of owner.creatures)
    if (c.p.shrinkOnGy && c.counters > 0) {
      c.counters--;
      say(log, `${c.p.name} perde un segnalino -1/-1 (ora ${pw(c)}/${tg(c)})`, [
        c.p.name,
      ]);
    }
}
const PERMANENT_TYPES = new Set([
  "land",
  "creature",
  "artifact",
  "enchantment",
  "planeswalker",
  "battle",
]);
interface Player {
  name: string;
  library: Profile[];
  top: number;
  hand: Profile[];
  lands: Land[];
  manaPerms: ManaPerm[];
  creatures: Creature[];
  /** Permanenti non creatura con abilità innescate (es. Case of the Uneaten Feast). */
  statics: Profile[];
  life: number;
  /** Mulligan fatti all'inizio. */
  mulls: number;
  /** Mana rimasto stappato dopo la propria fase principale (per il lampo). */
  manaLeft: number;
  srcLeft: Record<Color, number>;
  /** Il mazzo ha creature con prospero: le magie non creatura si tengono per loro. */
  prowessDeck: boolean;
  /** Magie con rimbalzo da rilanciare al prossimo mantenimento. */
  rebound: Profile[];
  /** Bauble in campo, non ancora sacrificate. */
  baubles: Profile[];
  /** Carte da pescare al prossimo mantenimento (Bauble). */
  delayedDraw: number;
  rng: () => number;
  /** Mana extra di questo momento (una terra stappata da Flickerwisp). */
  bonusMana: number;
  graveyard: Profile[];
  /** Ultimo mezzo-turno in cui ha guadagnato vita (MATCH.turn). */
  gainedTurn: number;
  /** Benedizione della città (Ascesa): resta per tutta la partita. */
  blessing: boolean;
  /** Segnalini energia. */
  energy: number;
  /** Pedine Tesoro (si sacrificano per un mana di qualsiasi colore). */
  treasures: number;
  /** Carte avversarie esiliate che si possono lanciare in questo turno (Ragavan). */
  exiled: Profile[];
  foe?: Player;
}

function countLands(hand: Profile[]): number {
  let n = 0;
  for (const c of hand) if (c.isLand) n++;
  return n;
}

function mulliganHand(
  deck: Profile[],
  cfg: BattleConfig,
  rng: () => number,
): { hand: Profile[]; library: Profile[]; mulls: number } {
  let library: Profile[] = [];
  let hand: Profile[] = [];
  let mulls = 0;
  while (true) {
    library = deck.slice();
    shuffle(library, rng);
    hand = library.splice(0, cfg.handSize);
    const lands = countLands(hand);
    if (mulls >= 3) break;
    if (lands >= 2 && lands <= 5 && (mulls >= 2 || colorsOk(hand))) break;
    mulls++;
  }
  // bottoming: rimetti in fondo `mulls` carte (le più costose / terre in eccesso)
  const idx = hand.map((_, i) => i);
  const lands = countLands(hand);
  idx.sort((a, b) => bottomScore(hand[a], lands) - bottomScore(hand[b], lands));
  const toBottom = idx.slice(0, mulls).sort((a, b) => b - a);
  for (const i of toBottom) library.push(...hand.splice(i, 1));
  return { hand, library, mulls };
}
// La mano ha i colori per le sue magie? Se ha almeno 2 magie colorate economiche
// e nessuna è lanciabile con i colori delle sue terre (es. Broodscale senza
// una fonte verde), conviene il mulligan.
function colorsOk(hand: Profile[]): boolean {
  const have = new Set<Color>();
  for (const c of hand)
    if (c.isLand) for (const col of c.producedMana) have.add(col);
  let colored = 0;
  let castable = 0;
  for (const c of hand) {
    if (c.isLand || c.cmc > 4) continue;
    const need = COLORS.filter((col) => (c.pips[col] ?? 0) > 0);
    if (need.length === 0) continue;
    colored++;
    if (need.every((col) => have.has(col))) castable++;
  }
  return colored < 2 || castable > 0;
}

function bottomScore(c: Profile, lands: number): number {
  if (c.isLand) return lands > 3 ? 0 : 100;
  return 50 - c.cmc;
}

function newPlayer(
  name: string,
  deck: Profile[],
  cfg: BattleConfig,
  rng: () => number,
): Player {
  const { hand, library, mulls } = mulliganHand(deck, cfg, rng);
  return {
    mulls,
    manaLeft: 0,
    srcLeft: { W: 0, U: 0, B: 0, R: 0, G: 0 },
    name,
    library,
    top: 0,
    hand,
    lands: [],
    manaPerms: [],
    creatures: [],
    statics: [],
    life: cfg.startLife,
    prowessDeck: deck.filter((c) => c.prowess).length >= 4,
    rebound: [],
    baubles: [],
    delayedDraw: 0,
    rng,
    bonusMana: 0,
    graveyard: [],
    gainedTurn: -1,
    blessing: false,
    energy: 0,
    treasures: 0,
    exiled: [],
  };
}

// Guadagna vita (e ricorda il turno: "se hai guadagnato vita in questo turno").
function gainLife(p: Player, n: number) {
  if (n <= 0) return;
  p.life += n;
  p.gainedTurn = MATCH.turn;
}

// Permanenti controllati (terre, creature, artefatti/incantesimi in campo).
function permanents(p: Player): number {
  return (
    p.lands.length +
    p.creatures.length +
    p.statics.length +
    p.manaPerms.length +
    p.baubles.length +
    p.treasures
  );
}

// Ascesa: con un permanente con ascesa e 10+ permanenti si ottiene la
// benedizione della città, per il resto della partita.
function checkAscend(p: Player, log: Log) {
  if (p.blessing || permanents(p) < 10) return;
  const src = [...p.statics, ...p.creatures.map((c) => c.p)].find(
    (x) => x.ascend,
  );
  if (!src) return;
  p.blessing = true;
  say(
    log,
    `${p.name} ottiene la benedizione della città (${permanents(p)} permanenti, ${src.name})`,
    [src.name],
  );
}

// Pesca; ritorna false se il mazzo è finito (deck out).
function draw(p: Player): boolean {
  if (p.top >= p.library.length) return false;
  p.hand.push(p.library[p.top++]);
  return true;
}

// Mana disponibile questo turno + fonti per colore.
function mana(p: Player): { total: number; src: Record<Color, number> } {
  const src: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  let total = 0;
  for (const l of p.lands) {
    if (l.fetch) continue;
    if (l.enteredTapped && l.enteredThisTurn) continue;
    total++;
    for (const c of l.colors) src[c]++;
  }
  for (const mp of p.manaPerms) {
    if (mp.sick) continue;
    total += mp.amount;
    for (const c of mp.colors) src[c] += mp.amount;
  }
  return { total, src };
}

function canAfford(
  p: Profile,
  manaLeft: number,
  src: Record<Color, number>,
): boolean {
  if (p.cmc > manaLeft) return false;
  for (const c of COLORS) {
    const need = p.pips[c] ?? 0;
    if (need > 0 && src[c] < need) return false;
  }
  return true;
}

function deckColors(deck: Profile[]): Color[] {
  const s = new Set<Color>();
  for (const c of deck) {
    if (c.isLand) for (const col of c.producedMana) s.add(col);
    for (const col of COLORS) if ((c.pips[col] ?? 0) > 0) s.add(col);
  }
  return COLORS.filter((c) => s.has(c));
}

// ---------------------------------------------------------------------------
// Logging (solo per la partita di esempio)
// ---------------------------------------------------------------------------
type Log = {
  on: boolean;
  lines: BattleLogLine[];
  /** Fase in corso e indice della prima riga scritta in questa fase. */
  phase?: PhaseId;
  mark?: number;
};
function say(log: Log, text: string, cards?: string[], head?: boolean) {
  if (log.on)
    log.lines.push({ text, cards, head, phase: head ? undefined : log.phase });
}
/** Riga di dettaglio: si vede solo con il log dettagliato. */
function detail(log: Log, text: string) {
  if (log.on) log.lines.push({ text, phase: log.phase, extra: true });
}
function enterPhase(log: Log, id: PhaseId) {
  if (!log.on) return;
  endPhase(log);
  log.phase = id;
  log.mark = log.lines.length;
}
// Chiude la fase: se non è successo nulla lo scrive (solo nel dettagliato).
function endPhase(log: Log) {
  if (!log.on || !log.phase) return;
  if (log.lines.length === log.mark)
    log.lines.push({
      text: "niente da segnalare",
      phase: log.phase,
      extra: true,
    });
  log.phase = undefined;
}

// ---------------------------------------------------------------------------
// Abilità innescate all'inizio di mantenimento, pescata e sottofase finale.
// ---------------------------------------------------------------------------
// "⟦A⟧ 12, ⟦B⟧ 9" sempre nello stesso ordine.
const A_FIRST = (x: Player, y: Player) =>
  (x.name === TOKEN_A ? [x, y] : [y, x])
    .map((p) => `${p.name} ${p.life}`)
    .join(", ");

function phaseTriggers(
  when: PhaseTrigger["when"],
  active: Player,
  other: Player,
  log: Log,
) {
  for (const owner of [active, other]) {
    const foe = owner === active ? other : active;
    checkAscend(owner, log);
    const sources = [...owner.statics, ...owner.creatures.map((c) => c.p)];
    for (const src of sources)
      for (const t of src.phaseTrig) {
        if (t.when !== when) continue;
        if (t.whose === "you" && owner !== active) continue;
        if (t.whose === "opp" && owner === active) continue;
        if (t.ifGained && owner.gainedTurn !== MATCH.turn) {
          detail(
            log,
            `${src.name}: ${owner.name} non ha guadagnato vita in questo turno, niente effetto`,
          );
          continue;
        }
        const mine: string[] = []; // effetti su chi controlla la carta
        const others: string[] = []; // effetti sull'altro giocatore
        const on = (p: Player, txt: string) =>
          p === owner ? mine.push(txt) : others.push(`${p.name} ${txt}`);
        if (t.revealToHand && owner.top < owner.library.length) {
          const c = owner.library[owner.top++];
          owner.hand.push(c);
          on(owner, `mette in mano ${c.name}`);
          if (t.loseRevealedCmc && c.cmc > 0) {
            owner.life -= c.cmc;
            on(owner, `perde ${c.cmc} vita`);
          }
        }
        if (t.draw > 0) {
          let k = 0;
          for (; k < t.draw && draw(owner); k++);
          if (k > 0) on(owner, `pesca ${k === 1 ? "una carta" : `${k} carte`}`);
        }
        if (t.thatDraw > 0) {
          let k = 0;
          for (; k < t.thatDraw && draw(active); k++);
          if (k > 0)
            on(active, `pesca ${k === 1 ? "una carta" : `${k} carte`}`);
        }
        if (t.gain > 0) {
          gainLife(owner, t.gain);
          on(owner, `guadagna ${t.gain} vita`);
        }
        if (t.loseSelf > 0) {
          owner.life -= t.loseSelf;
          on(owner, `perde ${t.loseSelf} vita`);
        }
        if (t.drain > 0) {
          foe.life -= t.drain;
          on(foe, `perde ${t.drain} vita`);
        }
        if (t.thatLose > 0) {
          active.life -= t.thatLose;
          on(active, `perde ${t.thatLose} vita`);
        }
        if (t.token) {
          const tp = tokenProfile(
            t.token.name,
            t.token.power,
            t.token.toughness,
            t.token.flying,
            t.token.lifelink,
          );
          for (let k = 0; k < t.token.n; k++) {
            allyEnters(owner, foe, tp, log);
            owner.creatures.push(newCreature(tp, owner, true));
          }
          on(
            owner,
            `crea ${t.token.n > 1 ? `${t.token.n} ` : ""}${t.token.name} ${t.token.power}/${t.token.toughness}`,
          );
        }
        if (t.blessingCopy) {
          checkAscend(owner, log);
          if (owner.blessing) {
            // Le pedine entrate in questo turno (copie create ora escluse).
            const fresh = owner.creatures.filter(
              (c) => c.p.isToken && c.born === MATCH.turn,
            );
            for (const c of fresh) {
              allyEnters(owner, foe, c.p, log);
              owner.creatures.push(newCreature(c.p, owner, true));
            }
            if (fresh.length > 0)
              on(
                owner,
                `copia ${fresh.length === 1 ? "la pedina entrata" : `le ${fresh.length} pedine entrate`} in questo turno (benedizione della città)`,
              );
          }
        }
        if (mine.length + others.length > 0) {
          const parts = [
            ...(mine.length ? [`${owner.name} ${mine.join(", ")}`] : []),
            ...others,
          ];
          say(
            log,
            `${src.name}: ${parts.join("; ")} (vita ${A_FIRST(active, other)})`,
            [src.name],
          );
        }
      }
  }
}

// ---------------------------------------------------------------------------
// Fase principale: gioca terra + lancia magie (con counter reattivi avversari).
// ---------------------------------------------------------------------------
// Mana del turno, condiviso tra le due fasi principali (e i counter avversari).
interface TurnMana {
  left: number;
  src: Record<Color, number>;
  oppLeft: number;
  oppSrc: Record<Color, number>;
  landPlayed: boolean;
}

// Ciclo pagando vita (Street Wraith): la carta si scambia con una nuova. Si fa
// dopo aver lanciato le creature della prima fase principale, così una carta
// permanente nel cimitero toglie già un segnalino a Moonshadow.
function cycleForLife(me: Player, log: Log) {
  for (let i = me.hand.length - 1; i >= 0; i--) {
    const c = me.hand[i];
    if (c.lifeCycle <= 0 || me.life <= c.lifeCycle + 4) continue;
    me.hand.splice(i, 1);
    me.life -= c.lifeCycle;
    const drew = draw(me) ? me.hand[me.hand.length - 1] : null;
    say(
      log,
      `${me.name} cicla ${c.name} (paga ${c.lifeCycle} vita)${drew ? ` e pesca ${drew.name}` : ""}`,
      drew ? [c.name, drew.name] : [c.name],
    );
    toGraveyard(me, [c], log);
  }
  // Mishra's Bauble: costa 0. Con Moonshadow si sacrifica subito (un altro
  // segnalino in meno), altrimenti resta in campo e si sacrifica alla fine
  // del turno avversario, così la carta si pesca nel proprio mantenimento.
  for (let i = me.hand.length - 1; i >= 0; i--) {
    const c = me.hand[i];
    if (!c.bauble) continue;
    me.hand.splice(i, 1);
    me.baubles.push(c);
    say(log, `${me.name} lancia ${c.name} (0 mana)`, [c.name]);
  }
  if (me.creatures.some((c) => c.p.shrinkOnGy && c.counters > 0))
    sacBaubles(me, log);
}

function sacBaubles(me: Player, log: Log) {
  for (const b of me.baubles.splice(0)) {
    const target = me.foe ?? me;
    const top = target.library[target.top];
    say(
      log,
      `${me.name} sacrifica ${b.name}: guarda la prima carta di ${target.name}${top ? ` (${top.name})` : ""} e pescherà al prossimo mantenimento`,
      top ? [b.name, top.name] : [b.name],
    );
    me.delayedDraw++;
    toGraveyard(me, [b], log);
  }
}

function startTurnMana(me: Player, opp: Player, log: Log): TurnMana {
  // Gioca una terra (preferisci una che aggiunge un colore mancante, untapped).
  const landPlayed = playLand(me, opp, log);
  const { total, src } = mana(me);
  const o = mana(opp);
  if (log.on)
    detail(
      log,
      `${me.name} ha ${total} mana disponibile, ${me.hand.length} carte in mano`,
    );
  return { left: total, src, oppLeft: o.total, oppSrc: o.src, landPlayed };
}

// Cosa conviene lanciare DOPO il combattimento (seconda fase principale):
// creature senza rapidità (non attaccano comunque), burn che non serve a
// liberare la strada (dopo i danni del combattimento può finire una creatura
// ferita o il giocatore), pescate e vita.
function betterInMain2(c: Profile, opp: Player, landPlayed: boolean) {
  if (c.manaAbility || c.removal || c.boardwipe || c.pump > 0) return false;
  if (c.isCreature)
    return (
      !c.haste &&
      !c.shrinkOnGy && // Moonshadow prima, poi si ciclano Street Wraith e fetch
      !c.castMill && // macina subito: il cimitero serve già in questo turno
      !c.emperor && // esilia e rianima già all'inizio di questo combattimento
      !(c.onAllyEnterGain > 0 || c.onAllyEnterDrain > 0)
    );
  if (c.burn > 0) return opp.life > c.burn && bestBurnTarget(opp, c.burn) < 0;
  if (c.draw > 0) return landPlayed; // senza terra giocata, pesca subito
  return c.lifegain > 0 || c.drain > 0;
}

function mainPhase(
  me: Player,
  opp: Player,
  myColors: Color[],
  log: Log,
  tm: TurnMana,
  second: boolean,
) {
  if (second && !tm.landPlayed) {
    // Una pescata può aver portato la terra che mancava.
    tm.landPlayed = playLand(me, opp, log);
    if (tm.landPlayed) {
      const l = me.lands[me.lands.length - 1];
      if (!l.enteredTapped) {
        tm.left++;
        for (const c of l.colors) tm.src[c]++;
      }
    }
  }
  const src = tm.src;
  let manaLeft = tm.left;
  // Fonti di colore contando i Tesori (qualsiasi colore).
  const withTreasures = () => {
    if (me.treasures === 0) return src;
    const s2 = { ...src };
    for (const c of COLORS) s2[c] += me.treasures;
    return s2;
  };
  const oppMana = { src: tm.oppSrc };
  let oppManaLeft = tm.oppLeft;

  // Creature con lampo per cui si tiene il mana aperto (fine turno avversario).
  const held = new Set<Profile>();
  let reserved = 0;
  // Con una rimozione istantanea in mano si tiene aperto il suo mana per il
  // turno avversario (se c'è già una minaccia o il mana non è poco).
  const push = me.hand.find(instantRemoval);
  if (
    push &&
    (opp.creatures.length > 0 || manaLeft >= 2) &&
    manaLeft >= push.cmc
  ) {
    held.add(push);
    reserved += push.cmc;
  }
  while (true) {
    // scegli la magia migliore lanciabile
    let best = -1;
    let bestScore = 0;
    for (let i = 0; i < me.hand.length; i++) {
      const c = me.hand[i];
      if (c.isLand || c.counter || held.has(c)) continue; // i counter si tengono
      if (c.bauble) continue; // si lancia dopo, con il ciclo
      if (c.emptiness) continue; // evocata o lanciata in evokeStep
      // Blink istantaneo: si tiene per rispondere a una rimozione o per la
      // fine del turno avversario.
      if (c.blink && c.isInstant && !c.isCreature) continue;
      // Rimozione istantanea (Fatal Push): si usa nel turno avversario.
      if (instantRemoval(c)) continue;
      if (!canAfford(c, manaLeft - reserved + me.treasures, withTreasures()))
        continue;
      if (holdForProwess(c, me, opp)) continue;
      const s = spellScore(c, me, opp);
      if (s > bestScore) {
        bestScore = s;
        best = i;
      }
    }
    if (best === -1) {
      // Una fetch ancora in campo: si sacrifica ora se il suo mana permette di
      // lanciare qualcosa.
      if (
        me.lands.some((l) => l.fetch) &&
        me.hand.some(
          (c) =>
            !c.isLand &&
            !c.counter &&
            !held.has(c) &&
            !instantRemoval(c) &&
            !(c.blink && c.isInstant && !c.isCreature) &&
            c.cmc > 0 &&
            c.cmc <= manaLeft - reserved + 1 &&
            spellScore(c, me, opp) > 5,
        )
      ) {
        const r = crackFetch(me, log, "now");
        if (r?.ready) {
          manaLeft++;
          for (const col of r.colors) src[col]++;
          continue;
        }
      }
      break;
    }
    // Lampo: la scelta migliore è una creatura con lampo, quindi si tiene il
    // mana per lanciarla a fine turno avversario (le altre magie usano il resto).
    if (me.hand[best].flash) {
      // …a meno che una magia più costosa usi meglio il mana di questo turno
      // (al turno 3 Flickerwisp invece di tenere 2 mana per Phelia).
      const f = me.hand[best];
      let alt = -1;
      for (let i = 0; i < me.hand.length; i++) {
        const c = me.hand[i];
        if (c.isLand || c.flash || c.counter || held.has(c)) continue;
        if (c.blink && c.isInstant && !c.isCreature) continue;
        if (c.cmc <= f.cmc || !canAfford(c, manaLeft - reserved, src)) continue;
        if (manaLeft - reserved - c.cmc >= f.cmc) continue; // c'è posto per entrambe
        const sc = spellScore(c, me, opp);
        if (
          sc >= bestScore - 10 &&
          (alt < 0 || sc > spellScore(me.hand[alt], me, opp))
        )
          alt = i;
      }
      if (alt < 0) {
        held.add(f);
        reserved += f.cmc;
        continue;
      }
      best = alt;
    }
    // La migliore va lanciata dopo il combattimento: tieni il mana per lei.
    if (!second && betterInMain2(me.hand[best], opp, tm.landPlayed)) break;

    const spell = me.hand.splice(best, 1)[0];
    // Mana che manca (o colore che manca): si sacrificano Tesori.
    let sac = Math.max(0, spell.cmc - (manaLeft - reserved));
    if (sac === 0 && !canAfford(spell, manaLeft - reserved, src)) sac = 1;
    if (sac > 0) {
      me.treasures -= sac;
      manaLeft += sac;
      say(
        log,
        `${me.name} sacrifica ${sac === 1 ? "un Tesoro" : `${sac} Tesori`} per lanciare ${spell.name}`,
      );
    }
    const fromExile = me.exiled.indexOf(spell);
    if (fromExile >= 0) {
      me.exiled.splice(fromExile, 1);
      say(log, `${me.name} lancia ${spell.name} esiliata dall'avversario`, [
        spell.name,
      ]);
    }
    manaLeft -= spell.cmc;

    // Prospero: si attiva al lancio, anche se poi la magia viene neutralizzata.
    if (!spell.isCreature) {
      const pumped = me.creatures.filter((c) => c.p.prowess);
      for (const c of pumped) c.pump += 1;
      if (pumped.length > 0)
        say(
          log,
          `${me.name}: prospero +1/+1 a ${pumped.map((c) => c.p.name).join(", ")}`,
        );
    }

    // L'avversario può neutralizzare?
    if (
      worthCountering(spell) &&
      tryOppCounter(opp, oppMana.src, oppManaLeft, spell)
    ) {
      oppManaLeft -= counterCost(opp);
      toGraveyard(me, [spell], log);
      say(log, `${me.name} prova ${spell.name}, ${opp.name} la neutralizza`, [
        spell.name,
      ]);
      continue;
    }

    resolve(spell, me, opp, myColors, log);
    manaLeft += me.bonusMana;
    me.bonusMana = 0;
  }
  tm.left = manaLeft;
  tm.oppLeft = oppManaLeft;
  me.manaLeft = manaLeft;
  me.srcLeft = src;
}

// Una propria creatura entra: si attivano i trigger "ogni volta che una
// creatura che controlli entra" dei permanenti già in campo.
function allyEnters(me: Player, opp: Player, entering: Profile, log: Log) {
  const sources = [...me.statics, ...me.creatures.map((c) => c.p)];
  for (const src of sources) {
    const got: string[] = [];
    if (src.onAllyEnterGain > 0) {
      gainLife(me, src.onAllyEnterGain);
      got.push(`guadagna ${src.onAllyEnterGain} vita`);
    }
    if (src.onAllyEnterEnergy > 0) {
      me.energy += src.onAllyEnterEnergy;
      got.push(
        `ottiene ${src.onAllyEnterEnergy} energia (totale ${me.energy})`,
      );
    }
    if (got.length > 0)
      say(
        log,
        `${me.name} ${got.join(" e ")} (${src.name}: entra ${entering.name})`,
        [src.name],
      );
    if (src.onAllyEnterDrain > 0) {
      opp.life -= src.onAllyEnterDrain;
      say(
        log,
        `${opp.name} perde ${src.onAllyEnterDrain} vita (${src.name}: entra ${entering.name})`,
        [src.name],
      );
    }
  }
}

// Fine del turno avversario: chi non è di turno lancia le creature con lampo
// e i blink istantanei col mana che ha lasciato stappato.
function instantRemoval(c: Profile): boolean {
  return c.isInstant && !c.isCreature && c.removal;
}

// Mana per una magia istantanea nel turno avversario: se non basta, sacrifica
// una fetch per avere una terra stappata.
function instantMana(me: Player, c: Profile, log: Log): boolean {
  if (canAfford(c, me.manaLeft, me.srcLeft)) return true;
  const src2 = { ...me.srcLeft };
  if (!me.lands.some((l) => l.fetch)) return false;
  // Proviamo: la fetch dà 1 mana del colore che serve (se lo trova).
  if (c.cmc > me.manaLeft + 1) return false;
  const r = crackFetch(me, log, "now");
  if (!r?.ready) return false;
  me.manaLeft++;
  for (const col of r.colors) src2[col]++;
  me.srcLeft = src2;
  return canAfford(c, me.manaLeft, me.srcLeft);
}

// L'avversario ha appena lanciato una creatura: chi non è di turno può
// rispondere con una rimozione istantanea, se la minaccia vale la pena.
function reactRemoval(
  def: Player,
  att: Player,
  threat: Creature,
  log: Log,
  why = `Nel turno di ${att.name}, ${def.name} risponde:`,
): boolean {
  if (pw(threat) + tg(threat) < 3 && etbValue(threat.p) <= 0 && !flies(threat))
    return false;
  const i = def.hand.findIndex(instantRemoval);
  if (i < 0) return false;
  if (!instantMana(def, def.hand[i], log)) return false;
  const spell = def.hand.splice(i, 1)[0];
  def.manaLeft -= spell.cmc;
  say(log, why);
  MATCH.prefer = threat;
  effects(spell, def, att, log);
  MATCH.prefer = null;
  toGraveyard(def, [spell], log);
  return true;
}

function flashStep(me: Player, opp: Player, myColors: Color[], log: Log) {
  // Rimozioni istantanee rimaste: a fine turno sulle creature avversarie.
  while (opp.creatures.length > 0) {
    const i = me.hand.findIndex(instantRemoval);
    if (i < 0 || !instantMana(me, me.hand[i], log)) break;
    const spell = me.hand.splice(i, 1)[0];
    me.manaLeft -= spell.cmc;
    say(log, `Fine turno di ${opp.name}, ${me.name} ha mana stappato:`);
    effects(spell, me, opp, log);
    toGraveyard(me, [spell], log);
  }
  // Una fetch in campo: se il suo mana serve per una creatura con lampo o un
  // blink la si usa ora, altrimenti si sacrifica comunque (terra tappata,
  // magari con sorveglia) per assottigliare il mazzo.
  if (MATCH.inEnd && me.baubles.length > 0) sacBaubles(me, log);
  if (me.lands.some((l) => l.fetch)) {
    const wants = me.hand.some(
      (c) =>
        (c.flash || (c.blink && c.isInstant && blinkTarget(c, me, opp))) &&
        !canAfford(c, me.manaLeft, me.srcLeft) &&
        c.cmc <= me.manaLeft + 1,
    );
    const r = crackFetch(me, log, wants ? "now" : "lazy");
    if (r?.ready) {
      me.manaLeft++;
      me.srcLeft = { ...me.srcLeft };
      for (const col of r.colors) me.srcLeft[col]++;
    }
  }
  while (true) {
    let i = me.hand.findIndex(
      (c) => c.flash && canAfford(c, me.manaLeft, me.srcLeft),
    );
    if (i === -1)
      i = me.hand.findIndex(
        (c) =>
          c.blink &&
          c.isInstant &&
          !c.isCreature &&
          canAfford(c, me.manaLeft, me.srcLeft) &&
          blinkTarget(c, me, opp) !== null,
      );
    if (i === -1) return;
    const spell = me.hand.splice(i, 1)[0];
    me.manaLeft -= spell.cmc;
    say(log, `Fine turno di ${opp.name}, ${me.name} ha mana stappato:`);
    resolve(spell, me, opp, myColors, log);
    me.manaLeft += me.bonusMana;
    me.bonusMana = 0;
  }
}

// Le creature pronte ad attaccare questo turno (non appena lanciate).
function readyAttackers(me: Player): Creature[] {
  return me.creatures.filter((c) => !c.sick && !c.tapped);
}

// Un mazzo prospero tiene le magie non creatura finché non ha una creatura con
// prospero che può attaccare, così le usa per potenziarla. Eccezioni: burn
// letale o che uccide una creatura che conta, rimozioni, ramp, mano piena.
function holdForProwess(c: Profile, me: Player, opp: Player): boolean {
  if (c.pump > 0) return readyAttackers(me).length === 0; // serve qualcuno da potenziare
  if (
    !me.prowessDeck ||
    c.isCreature ||
    c.manaAbility ||
    c.removal ||
    c.boardwipe
  )
    return false;
  if (c.burn > 0 && (opp.life <= c.burn || bestBurnTarget(opp, c.burn) >= 0))
    return false;
  if (me.hand.length >= 7) return false;
  return !readyAttackers(me).some((x) => x.p.prowess);
}

function playLand(me: Player, opp: Player, log: Log): boolean {
  const current = new Set<Color>();
  for (const l of me.lands) for (const c of l.colors) current.add(c);
  const needed = new Set<Color>();
  for (const c of me.hand)
    if (!c.isLand)
      for (const col of COLORS) if ((c.pips[col] ?? 0) > 0) needed.add(col);
  const landScore = (c: Profile, tapped: boolean) => {
    let add = 0;
    for (const col of c.producedMana)
      if (!current.has(col) && needed.has(col)) add++;
    return add * 3 + (tapped ? 0 : 1) + c.producedMana.length * 0.1;
  };

  let best = -1;
  let bestScore = -Infinity;
  let bestFetch = -1; // indice nel mazzo della terra che la fetch cercherà
  for (let i = 0; i < me.hand.length; i++) {
    const c = me.hand[i];
    if (!c.isLand) continue;
    let score: number;
    let fi = -1;
    if (c.fetch) {
      fi = fetchTarget(me, c.fetch, landScore);
      // Senza niente da cercare la fetch non produce mana: ultima scelta.
      score =
        fi >= 0
          ? landScore(
              me.library[fi],
              c.fetch.tapped || me.library[fi].entersTapped,
            ) + 0.05
          : -5;
    } else score = landScore(c, c.entersTapped);
    if (score > bestScore) {
      bestScore = score;
      best = i;
      bestFetch = fi;
    }
  }
  if (best < 0) return false;
  const land = me.hand.splice(best, 1)[0];
  if (land.fetch) {
    // La fetch si cala e si sacrifica quando serve: nel proprio turno se il
    // mana serve subito, altrimenti alla fine del turno avversario.
    me.lands.push({
      colors: [],
      enteredTapped: false,
      enteredThisTurn: true,
      fetch: land,
    });
    say(
      log,
      `${me.name} gioca ${land.name}${bestFetch < 0 ? " (nessuna terra da cercare)" : ""}`,
      [land.name],
    );
    return true;
  }
  const shock = shockPays(me, opp, land);
  const tapped = land.entersTapped || (land.shockLife > 0 && !shock);
  if (shock) me.life -= land.shockLife;
  me.lands.push({
    colors: land.producedMana,
    enteredTapped: tapped,
    enteredThisTurn: true,
  });
  say(
    log,
    `${me.name} gioca ${land.name}${tapped ? " (tappata)" : ""}${shock ? ` (paga ${land.shockLife} vita per averla stappata)` : ""}`,
    [land.name],
  );
  if (land.surveil > 0) surveil(me, land, log);
  return true;
}

// Sorveglia 1: la prima carta del mazzo va nel cimitero se non serve (una terra
// quando ce ne sono già abbastanza, una magia troppo costosa per ora).
function surveil(me: Player, src: Profile, log: Log) {
  if (me.top >= me.library.length) return;
  const c = me.library[me.top];
  const lands = me.lands.length + countLands(me.hand);
  const bin = c.isLand ? lands >= 5 : lands < 3 ? true : c.cmc > lands + 2;
  if (bin) {
    me.library.splice(me.top, 1);
    toGraveyard(me, [c], log);
    say(
      log,
      `${src.name}: ${me.name} sorveglia e mette ${c.name} nel cimitero`,
      [src.name, c.name],
    );
  } else
    say(log, `${src.name}: ${me.name} sorveglia e lascia ${c.name} in cima`, [
      src.name,
    ]);
}

// Sacrifica una fetch già in campo e cerca la terra. "now": il mana serve
// subito (terra stappata, anche pagando una shockland); "lazy": a fine turno
// avversario, meglio una terra che entra tappata senza costi (con sorveglia).
// Ritorna i colori del mana disponibile subito, o null.
function crackFetch(
  me: Player,
  log: Log,
  mode: "now" | "lazy",
): { ready: boolean; colors: Color[] } | null {
  const li = me.lands.findIndex((l) => l.fetch);
  if (li < 0) return null;
  const f = me.lands[li].fetch!;
  const current = new Set<Color>();
  for (const l of me.lands) for (const c of l.colors) current.add(c);
  const needed = new Set<Color>();
  for (const c of me.hand)
    if (!c.isLand)
      for (const col of COLORS) if ((c.pips[col] ?? 0) > 0) needed.add(col);
  const canShock = (c: Profile) => c.shockLife > 0 && me.life > c.shockLife + 3;
  const score = (c: Profile) => {
    let add = 0;
    for (const col of c.producedMana)
      if (!current.has(col) && needed.has(col)) add++;
    let v = add * 3 + c.producedMana.length * 0.5;
    if (mode === "now") {
      const ready =
        !f.fetch!.tapped &&
        !c.entersTapped &&
        (c.shockLife === 0 || canShock(c));
      v += ready ? 10 : 0;
      if (c.shockLife > 0) v -= 0.5; // a parità meglio non pagare vita
    } else {
      v += c.surveil > 0 ? 2 : 0; // tanto entra tappata: sorveglia gratis
      if (c.shockLife > 0) v += 0.2; // entra tappata senza pagare
    }
    return v;
  };
  const fi = fetchTarget(me, f.fetch!, (c) => score(c));
  if (fi < 0) return null;
  const found = me.library.splice(fi, 1)[0];
  shuffleFrom(me);
  me.life -= f.fetch!.life;
  const shock =
    mode === "now" &&
    found.shockLife > 0 &&
    !f.fetch!.tapped &&
    canShock(found);
  if (shock) me.life -= found.shockLife;
  const tapped =
    f.fetch!.tapped || found.entersTapped || (found.shockLife > 0 && !shock);
  toGraveyard(me, [f], log);
  me.lands[li] = {
    colors: found.producedMana,
    enteredTapped: tapped,
    enteredThisTurn: true,
  };
  say(
    log,
    `${me.name} sacrifica ${f.name}${f.fetch!.life ? ` (paga ${f.fetch!.life} vita)` : ""}: cerca ${found.name}${tapped ? " (tappata)" : ""}${shock ? ` (paga ${found.shockLife} vita per averla stappata)` : ""}`,
    [f.name, found.name],
  );
  if (found.surveil > 0) surveil(me, found, log);
  return { ready: !tapped, colors: found.producedMana };
}

// Shockland: si pagano le vite solo se, stappata, permette di lanciare
// subito una magia che altrimenti non si potrebbe lanciare.
function shockPays(me: Player, opp: Player, land: Profile): boolean {
  if (land.shockLife <= 0 || me.life <= land.shockLife + 3) return false;
  const { total, src } = mana(me);
  const src2 = { ...src };
  for (const c of land.producedMana) src2[c]++;
  // solo magie che l'IA lancerebbe davvero (non un Ephemerate senza bersagli)
  const useful = me.hand.filter(
    (c) =>
      !c.isLand &&
      !c.counter &&
      c.cmc > 0 &&
      (c.flash || spellScore(c, me, opp) > 5) &&
      !(c.blink && !c.isCreature && !blinkTarget(c, me, opp)),
  );
  // Con un mana in più si lancia di più? (anche due magie da 1 invece di una:
  // Guide of Souls + Ocelot Pride al turno 2)
  return castValue(useful, total + 1, src2) > castValue(useful, total, src);
}

// Quanto mana si riesce a spendere bene con `total` mana (scelta golosa dalle
// magie più costose).
function castValue(
  cards: Profile[],
  total: number,
  src: Record<Color, number>,
): number {
  let left = total;
  let used = 0;
  for (const c of [...cards].sort((a, b) => b.cmc - a.cmc))
    if (canAfford(c, left, src)) {
      left -= c.cmc;
      used += c.cmc;
    }
  return used;
}

// La terra migliore che una fetch può cercare nel mazzo (indice, o -1).
function fetchTarget(
  me: Player,
  f: FetchSpec,
  score: (c: Profile, tapped: boolean) => number,
): number {
  let bi = -1;
  let bs = -Infinity;
  for (let i = me.top; i < me.library.length; i++) {
    const c = me.library[i];
    if (!c.isLand || c.fetch) continue;
    if (f.basicOnly && !c.basic) continue;
    if (f.types.length > 0 && !c.landTypes.some((t) => f.types.includes(t)))
      continue;
    if (f.types.length === 0 && !c.basic) continue; // "basic land card"
    const sc = score(c, f.tapped || c.entersTapped);
    if (sc > bs) {
      bs = sc;
      bi = i;
    }
  }
  return bi;
}

// Mescola la parte di mazzo non ancora pescata (dopo una ricerca).
function shuffleFrom(p: Player) {
  const rest = p.library.splice(p.top);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(p.rng() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  p.library.push(...rest);
}

// Punteggio euristico di priorità per lanciare una magia.
// Emperor of Bones vale di più contro chi usa il cimitero: ogni turno può
// togliere Detective's Phoenix, le carte di Nethergoyf o il delirio (e se
// l'avversario lo rimuove, ha speso una rimozione).
function emperorBonus(opp: Player): number {
  const usesGy =
    opp.creatures.some((c) => c.p.goyf || c.p.extraCombat || c.p.gyBonus) ||
    opp.graveyard.some((c) => c.gyBestow || c.goyf || c.extraCombat) ||
    opp.graveyard.length >= 3;
  return usesGy ? 20 : 6;
}

function spellScore(c: Profile, me: Player, opp: Player): number {
  if (c.blink && !c.isCreature) {
    // Solo sulle proprie creature con un "quando entra" che vale la pena.
    const t = blinkTarget(c, me, opp);
    return t ? 30 + etbValue(t.p, opp) : 0;
  }
  if (c.manaAbility) return 95 - me.lands.length; // ramp presto
  if (c.burn > 0 && opp.life <= c.burn) return 1000; // burn letale
  if (c.boardwipe) {
    return opp.creatures.length >= 3 &&
      opp.creatures.length > me.creatures.length
      ? 90
      : 0;
  }
  if (c.removal) return opp.creatures.length > 0 ? 70 + biggest(opp) : 0;
  // Creature: conta anche il "quando entra" (Recruiter of the Guard al turno 3).
  if (c.isCreature)
    return (
      40 +
      // Forza/costituzione vere: Moonshadow entra 1/1, i goyf contano il cimitero.
      (c.goyf
        ? gyTypes([me, opp]) * 2 + c.goyfPlus
        : c.power + c.toughness - 2 * c.minusCounters) +
      etbValue(c, opp) * 2 +
      (c.attackTempExile ? 3 : 0) +
      (c.emperor ? emperorBonus(opp) : 0) +
      // Con lampo è meglio tenere il mana aperto che lanciare una magia minore.
      (c.flash ? 6 : 0)
    );
  if (c.burn > 0) return 20 + c.burn;
  if (c.drain > 0) return 22 + c.drain;
  if (c.handAttack && !c.isCreature)
    return opp.hand.some((x) => !x.isLand) ? 45 : 0;
  if (!c.isSpell && (c.onAllyEnterGain > 0 || c.onAllyEnterDrain > 0))
    // prima delle creature, così i loro ingressi la attivano
    return me.hand.some((x) => x.isCreature) ? 60 : 20;
  if (!c.isSpell && c.phaseTrig.length > 0) return 30; // es. Phyrexian Arena
  if (c.lifegain > 0) return me.life < 10 ? 35 : 6;
  if (c.draw > 0) return 15;
  if (c.pump > 0) return 12;
  return 5;
}

function biggest(p: Player): number {
  let m = 0;
  for (const c of p.creatures) m = Math.max(m, pw(c) + tg(c));
  return m;
}

// Miglior creatura avversaria uccidibile con `dmg` danni (costituzione <= dmg),
// scegliendo quella con più forza; -1 se nessuna vale la pena (forza < 2).
function bestBurnTarget(opp: Player, dmg: number): number {
  let bi = -1;
  let bestPow = 1;
  for (let i = 0; i < opp.creatures.length; i++) {
    const c = opp.creatures[i];
    if (tg(c) - c.damage <= dmg && pw(c) > bestPow) {
      bestPow = pw(c);
      bi = i;
    }
  }
  return bi;
}

function worthCountering(spell: Profile): boolean {
  return (
    spell.isCreature ||
    spell.boardwipe ||
    spell.removal ||
    spell.draw >= 2 ||
    spell.cmc >= 4
  );
}
function counterCost(opp: Player): number {
  const c = opp.hand.find((x) => x.counter);
  return c ? c.cmc : 2;
}
function tryOppCounter(
  opp: Player,
  src: Record<Color, number>,
  manaLeft: number,
  _spell: Profile,
): boolean {
  const idx = opp.hand.findIndex(
    (x) => x.counter && canAfford(x, manaLeft, src),
  );
  if (idx === -1) return false;
  opp.graveyard.push(...opp.hand.splice(idx, 1));
  return true;
}

function resolve(
  spell: Profile,
  me: Player,
  opp: Player,
  myColors: Color[],
  log: Log,
  fromRebound = false,
) {
  // "Quando lanci questa magia, macina N" (prima che si risolva).
  if (spell.castMill > 0 && !fromRebound)
    millCards(me, spell, spell.castMill, log);
  // Effetti di mana (ramp).
  if (spell.manaAbility?.kind === "permanent") {
    me.manaPerms.push({
      colors: spell.manaAbility.colors,
      amount: spell.manaAbility.amount,
      sick: spell.manaAbility.isCreature,
    });
    say(log, `${me.name} lancia ${spell.name} (mana)`, [spell.name]);
    return;
  }
  if (spell.manaAbility?.kind === "fetch") {
    for (let k = 0; k < spell.manaAbility.amount; k++)
      me.lands.push({
        colors: myColors,
        enteredTapped: true,
        enteredThisTurn: true,
      });
    say(
      log,
      `${me.name} lancia ${spell.name} (+${spell.manaAbility.amount} terra)`,
      [spell.name],
    );
    return;
  }

  if (spell.boardwipe) {
    const n = me.creatures.length + opp.creatures.length;
    const mine = me.creatures;
    const theirs = opp.creatures;
    me.creatures = [];
    opp.creatures = [];
    creaturesLeave(me, mine, log);
    creaturesLeave(opp, theirs, log);
    toGraveyard(me, [spell], log);
    say(
      log,
      `${me.name} lancia ${spell.name}: spazzavia (${n} creature distrutte)`,
      [spell.name],
    );
    return;
  }

  if (spell.isCreature) {
    // La creatura entra, poi si risolvono le sue abilità "quando entra".
    allyEnters(me, opp, spell, log);
    const born = newCreature(spell, me, !spell.haste);
    me.creatures.push(born);
    say(
      log,
      `${me.name} lancia ${spell.name} (${pw(born)}/${tg(born)}${born.counters ? `, ${born.counters} segnalini -1/-1` : ""})`,
      [spell.name],
    );
    const entered = me.creatures[me.creatures.length - 1];
    effects(spell, me, opp, log, entered);
    if (me.creatures.includes(entered)) reactRemoval(opp, me, entered, log);
    return;
  }

  if (spell.blink) {
    const t = blinkTarget(spell, me, opp);
    if (!t) {
      say(
        log,
        `${me.name} lancia ${spell.name}, ma non ha creature da far rientrare`,
        [spell.name],
      );
    } else {
      say(
        log,
        `${me.name} ${fromRebound ? "rilancia (rimbalzo)" : "lancia"} ${spell.name} su ${t.p.name}: esce e rientra`,
        [spell.name, t.p.name],
      );
      flicker(t, me, opp, log);
    }
  } else if (fromRebound) {
    say(log, `${me.name} rilancia ${spell.name} (rimbalzo)`, [spell.name]);
  }
  effects(spell, me, opp, log);
  if (!spell.isSpell) {
    // Resta in campo (conta per l'ascesa); con trigger li attiva poi.
    me.statics.push(spell);
    if (
      spell.onAllyEnterGain > 0 ||
      spell.onAllyEnterDrain > 0 ||
      spell.phaseTrig.length > 0
    )
      say(log, `${me.name} lancia ${spell.name}`, [spell.name]);
  }
  if (spell.rebound && !fromRebound) me.rebound.push(spell);
  else if (spell.isSpell) toGraveyard(me, [spell], log);
}

// Effetti di una magia o dell'abilità "quando entra" di una creatura
// (`self` = la creatura appena entrata).
function effects(
  p: Profile,
  me: Player,
  opp: Player,
  log: Log,
  self?: Creature,
) {
  const who = self
    ? `${me.name}: ${p.name} entra e`
    : `${me.name} lancia ${p.name}:`;
  if (p.energy > 0) {
    me.energy += p.energy;
    say(log, `${who} ottiene ${p.energy} energia (totale ${me.energy})`, [
      p.name,
    ]);
  }
  if (p.energyDamage && opp.creatures.length > 0) {
    // Paga solo l'energia che serve per uccidere la creatura migliore.
    const need = (c: Creature) => tg(c) - c.damage;
    const ok = opp.creatures
      .filter((c) => need(c) <= me.energy)
      .sort((a, b) => pw(b) + tg(b) - (pw(a) + tg(a)));
    const target =
      MATCH.prefer && ok.includes(MATCH.prefer) ? MATCH.prefer : ok[0];
    if (target) {
      const n = Math.max(1, tg(target) - target.damage);
      me.energy -= n;
      if (!saveWithBlink(opp, me, target, p, log)) {
        opp.creatures.splice(opp.creatures.indexOf(target), 1);
        say(
          log,
          `${who} paga ${n} energia, ${n} danni uccidono ${target.p.name} (energia ${me.energy})`,
          [p.name, target.p.name],
        );
        creaturesLeave(opp, [target], log);
      }
    }
  } else if (p.removal && opp.creatures.length > 0) {
    // colpisci la miglior creatura avversaria
    // (o quella scelta da chi risponde, es. l'attaccante)
    let bi = MATCH.prefer ? opp.creatures.indexOf(MATCH.prefer) : -1;
    if (bi < 0) {
      bi = 0;
      for (let i = 1; i < opp.creatures.length; i++)
        if (
          pw(opp.creatures[i]) + tg(opp.creatures[i]) >
          pw(opp.creatures[bi]) + tg(opp.creatures[bi])
        )
          bi = i;
    }
    const target = opp.creatures[bi];
    if (!saveWithBlink(opp, me, target, p, log)) {
      opp.creatures.splice(opp.creatures.indexOf(target), 1);
      say(log, `${who} rimuove ${target.p.name}`, [p.name, target.p.name]);
      creaturesLeave(opp, [target], log, p.exiles);
    }
  }
  if (p.burn > 0) {
    // Il burn può uccidere una creatura avversaria invece di andare in faccia,
    // se non è già letale e c'è un bersaglio che vale la pena.
    const ti = bestBurnTarget(opp, p.burn);
    if (opp.life > p.burn && ti >= 0) {
      const dead = opp.creatures.splice(ti, 1)[0];
      creaturesLeave(opp, [dead], log);
      say(log, `${who} ${p.burn} danni uccidono ${dead.p.name}`, [
        p.name,
        dead.p.name,
      ]);
    } else {
      opp.life -= p.burn;
      say(log, `${who} ${p.burn} danni (${opp.name} a ${opp.life})`, [p.name]);
    }
  }
  if (p.pump > 0) {
    const ready = readyAttackers(me);
    const t = ready.sort((a, b) => pw(b) - pw(a))[0];
    if (t) {
      t.pump += p.pump;
      say(log, `${who} +${p.pump} a ${t.p.name}`, [p.name, t.p.name]);
    }
  }
  if (p.rummage && p.draw > 0) {
    // Scarta prima di pescare: la carta che serve meno (o che rende di più
    // dal cimitero, come Detective's Phoenix).
    const gone: Profile[] = [];
    for (let k = 0; k < p.rummage && me.hand.length > 0; k++) {
      const lands = countLands(me.hand);
      let wi = 0;
      const score = (c: Profile) => (c.gyBestow ? -50 : bottomScore(c, lands));
      for (let i = 1; i < me.hand.length; i++)
        if (score(me.hand[i]) < score(me.hand[wi])) wi = i;
      gone.push(...me.hand.splice(wi, 1));
    }
    if (gone.length > 0) {
      say(log, `${me.name} scarta ${gone.map((c) => c.name).join(", ")} con ${p.name}`, [
        p.name,
        ...gone.map((c) => c.name),
      ]);
      toGraveyard(me, gone, log);
    }
  }
  if (p.draw > 0) {
    for (let k = 0; k < p.draw; k++) draw(me);
    say(log, `${me.name} pesca ${p.draw} con ${p.name}`, [p.name]);
  }
  if (p.tutor) {
    const i = tutorTarget(me, p.tutor);
    if (i >= 0) {
      const c = me.library.splice(i, 1)[0];
      shuffleFrom(me);
      me.hand.push(c);
      say(log, `${p.name}: ${me.name} cerca ${c.name} e la mette in mano`, [
        p.name,
        c.name,
      ]);
    }
  }
  if (p.handAttack) {
    let bi = -1;
    let bs = -Infinity;
    for (let i = 0; i < opp.hand.length; i++) {
      if (opp.hand[i].isLand) continue;
      const sc = threatOf(opp.hand[i], opp);
      if (sc > bs) {
        bs = sc;
        bi = i;
      }
    }
    if (bi >= 0) {
      const lost = opp.hand.splice(bi, 1)[0];
      if (!p.exiles) toGraveyard(opp, [lost], log);
      say(log, `${p.name}: ${opp.name} perde ${lost.name} dalla mano`, [
        p.name,
        lost.name,
      ]);
      if (p.handAttackDraw && draw(opp))
        say(log, `${opp.name} pesca una carta (${p.name})`);
    }
  }
  if (p.drain > 0) {
    opp.life -= p.drain;
    say(
      log,
      `${opp.name} perde ${p.drain} vita (${p.name}, vita ${opp.life})`,
      [p.name],
    );
  }
  if (p.mill > 0) millCards(me, p, p.mill, log);
  if (p.exileGy && opp.graveyard.length > 0) {
    const n = opp.graveyard.length;
    opp.graveyard = [];
    say(log, `${p.name}: esilia il cimitero di ${opp.name} (${n} carte)`, [
      p.name,
    ]);
  }
  if (p.lifegain > 0) {
    gainLife(me, p.lifegain);
    say(log, `${me.name} guadagna ${p.lifegain} vita (${p.name})`, [p.name]);
  }
  if (p.selfLoss > 0) {
    me.life -= p.selfLoss;
    say(
      log,
      `${me.name} perde ${p.selfLoss} vita (${p.name}, vita ${me.life})`,
      [p.name],
    );
  }
  if (self && p.tempExile) tempExile(p, p.tempExile, me, opp, log, self);
  // Creatura con blink all'ingresso (es. Restoration Angel): fa rientrare
  // un'altra propria creatura.
  if (self && p.blink) {
    const t = blinkTarget(p, me, opp, self);
    if (t) {
      say(log, `${p.name}: ${t.p.name} esce e rientra`, [p.name, t.p.name]);
      flicker(t, me, opp, log);
    }
  }
}

// Quanto è pericolosa una carta nella mano avversaria (per Thoughtseize):
// rimozioni e interazione prima, poi le magie che potrà lanciare presto; quelle
// troppo costose per le sue terre (Emrakul al turno 2) contano poco.
function threatOf(c: Profile, owner: Player): number {
  let v = Math.min(c.cmc, 6);
  if (c.removal || c.boardwipe || c.counter) v += 4;
  if (c.isCreature) v += (c.power + c.toughness) / 3 + etbValue(c);
  if (c.cmc > owner.lands.length + 3) v *= 0.3;
  return v;
}

// La creatura migliore da cercare con un tutor (la più forte tra le ammesse).
function tutorTarget(me: Player, t: NonNullable<Profile["tutor"]>): number {
  let bi = -1;
  let bs = -Infinity;
  for (let i = me.top; i < me.library.length; i++) {
    const c = me.library[i];
    if (!c.isCreature || c.isPlaneswalker) continue;
    const v =
      t.stat === "t"
        ? c.toughness
        : t.stat === "p"
          ? c.power
          : t.stat === "cmc"
            ? c.cmc
            : 0;
    if (v > t.max) continue;
    const sc = etbValue(c) * 3 + c.power + c.toughness;
    if (sc > bs) {
      bs = sc;
      bi = i;
    }
  }
  return bi;
}

// Quanto vale far rientrare questa creatura (cioè rifare il suo "quando entra").
function etbValue(c: Profile, opp?: Player): number {
  let v = 0;
  if (c.removal) v += opp && opp.creatures.length === 0 ? 0 : 6;
  if (c.burn > 0) v += 2 + c.burn;
  v += c.draw * 3;
  if (c.tutor) v += 4;
  if (c.handAttack) v += opp && !opp.hand.some((x) => !x.isLand) ? 0 : 3;
  v += c.drain + c.lifegain * 0.5;
  if (c.tempExile) v += 2; // Flickerwisp: rientrando esilia di nuovo qualcosa
  return v;
}

// La propria creatura su cui conviene usare un blink (null se nessuna).
function blinkTarget(
  spell: Profile,
  me: Player,
  opp: Player,
  self?: Creature,
): Creature | null {
  let best: Creature | null = null;
  let bv = 0;
  for (const c of me.creatures) {
    if (c === self || (spell.blinkOther && c.p === spell)) continue;
    const v = etbValue(c.p, opp);
    if (v > bv) {
      bv = v;
      best = c;
    }
  }
  return best;
}

// La creatura esce e rientra: è un nuovo oggetto (senza danni né bonus, con
// la malattia da evocazione) e il suo "quando entra" si attiva di nuovo.
function flicker(c: Creature, me: Player, opp: Player, log: Log) {
  const i = me.creatures.indexOf(c);
  if (i < 0) return;
  me.creatures.splice(i, 1);
  allyEnters(me, opp, c.p, log);
  const back = newCreature(c.p, me, !c.p.haste);
  me.creatures.push(back);
  effects(c.p, me, opp, log, back);
}

// ---------------------------------------------------------------------------
// Esilio temporaneo (Flickerwisp, Phelia): il permanente torna all'inizio
// della prossima sottofase finale.
// ---------------------------------------------------------------------------
interface Pending {
  owner: Player;
  creature?: Profile;
  land?: Land;
  /** Numero del mezzo-turno nella cui sottofase finale torna. */
  at: number;
}
// Stato della partita in corso (le partite si giocano una alla volta).
const MATCH = {
  turn: 0,
  inEnd: false,
  pending: [] as Pending[],
  /** Bersaglio scelto per una rimozione in risposta (null = la migliore). */
  prefer: null as Creature | null,
};

function tempExile(
  src: Profile,
  te: TempExile,
  me: Player,
  opp: Player,
  log: Log,
  self: Creature,
  attacking?: Set<Creature>,
) {
  // Se succede durante una sottofase finale, torna in quella del turno dopo:
  // una terra avversaria esiliata ora gli manca per tutto il suo turno.
  const at = MATCH.turn + (MATCH.inEnd ? 1 : 0);
  type Opt = { v: number; run: () => void };
  const opts: Opt[] = [];
  if (te.creatures) {
    for (const c of me.creatures) {
      if (c === self || attacking?.has(c)) continue;
      const v = etbValue(c.p, opp);
      if (v > 0)
        opts.push({
          v: v + 1,
          run: () => {
            me.creatures.splice(me.creatures.indexOf(c), 1);
            MATCH.pending.push({ owner: me, creature: c.p, at });
            say(
              log,
              `${src.name} esilia ${c.p.name} di ${me.name}: rientrerà a fine turno`,
              [src.name, c.p.name],
            );
          },
        });
    }
    // In attacco: toglie di mezzo il bloccante migliore per questo combattimento.
    if (attacking)
      for (const c of opp.creatures) {
        if (c.tapped) continue;
        const v = (pw(c) + tg(c)) / 2 - etbValue(c.p);
        if (v > 0)
          opts.push({
            v,
            run: () => {
              opp.creatures.splice(opp.creatures.indexOf(c), 1);
              MATCH.pending.push({ owner: opp, creature: c.p, at });
              say(
                log,
                `${src.name} esilia ${c.p.name} di ${opp.name} fino a fine turno`,
                [src.name, c.p.name],
              );
            },
          });
      }
  }
  if (te.lands) {
    // Nella sottofase finale: una terra avversaria resta fuori per il suo turno.
    if (MATCH.inEnd && opp.lands.length > 0)
      opts.push({
        v: 3 + (opp.lands.length <= 3 ? 2 : 0),
        run: () => {
          const i = opp.lands.findIndex((l) => l.colors.length > 0);
          const land = opp.lands.splice(i >= 0 ? i : 0, 1)[0];
          MATCH.pending.push({ owner: opp, land, at });
          say(
            log,
            `${src.name} esilia una terra di ${opp.name}: gli mancherà per tutto il suo turno`,
            [src.name],
          );
        },
      });
    // Una propria terra già usata torna stappata: un mana in più adesso
    // (serve solo se c'è qualcosa di economico da lanciare, es. Ephemerate).
    if (
      me.lands.length > 0 &&
      me.hand.some((c) => !c.isLand && c.cmc > 0 && c.cmc <= 2)
    )
      opts.push({
        v: 1,
        run: () => {
          let li = me.lands.length - 1;
          while (li > 0 && me.lands[li].fetch) li--;
          const land = me.lands[li];
          me.lands.splice(li, 1);
          MATCH.pending.push({ owner: me, land, at });
          me.bonusMana++;
          say(
            log,
            `${src.name} fa uscire e rientrare (a fine turno) una terra di ${me.name}: un mana in più adesso`,
            [src.name],
          );
        },
      });
  }
  opts.sort((a, b) => b.v - a.v);
  if (opts.length > 0) opts[0].run();
  else detail(log, `${src.name}: nessun bersaglio utile`);
}

// Sottofase finale: tornano i permanenti esiliati fino a ora.
function returnPending(A: Player, B: Player, log: Log) {
  const due = MATCH.pending.filter((x) => x.at <= MATCH.turn);
  MATCH.pending = MATCH.pending.filter((x) => x.at > MATCH.turn);
  for (const x of due) {
    const foe = x.owner === A ? B : A;
    if (x.land) {
      x.owner.lands.push({
        ...x.land,
        enteredTapped: false,
        enteredThisTurn: false,
      });
      detail(log, `Torna in campo una terra di ${x.owner.name}`);
    }
    if (x.creature) {
      const back = newCreature(x.creature, x.owner, !x.creature.haste);
      allyEnters(x.owner, foe, x.creature, log);
      x.owner.creatures.push(back);
      say(log, `${x.creature.name} torna in campo (${x.owner.name})`, [
        x.creature.name,
      ]);
      effects(x.creature, x.owner, foe, log, back);
    }
  }
}

// Una rimozione colpisce `target` di `owner`: se ha un blink istantaneo e il
// mana lasciato stappato, lo usa in risposta e la rimozione va a vuoto.
function saveWithBlink(
  owner: Player,
  caster: Player,
  target: Creature,
  removal: Profile,
  log: Log,
): boolean {
  const i = owner.hand.findIndex(
    (c) =>
      c.blink &&
      c.isInstant &&
      !c.blinkOther &&
      canAfford(c, owner.manaLeft, owner.srcLeft),
  );
  if (i < 0) return false;
  const b = owner.hand.splice(i, 1)[0];
  owner.manaLeft -= b.cmc;
  say(
    log,
    `${owner.name} risponde a ${removal.name} con ${b.name}: ${target.p.name} esce e rientra, la rimozione va a vuoto`,
    [b.name, target.p.name],
  );
  flicker(target, owner, caster, log);
  if (b.rebound) owner.rebound.push(b);
  else toGraveyard(owner, [b], log);
  return true;
}

// ---------------------------------------------------------------------------
// Combattimento
// ---------------------------------------------------------------------------
// Decide se una creatura debba attaccare, evitando attacchi suicidi.
// Può `b` bloccare `a`? (volare: solo creature con volare o raggiungere)
const canBlock = (b: Creature, a: Creature) =>
  !flies(a) || flies(b) || b.p.reach;
// Danno di un attaccante non bloccato (doppio attacco: due volte).
const hits = (a: Creature) => pw(a) * (a.p.doubleStrike ? 2 : 1);

// Scontro tra attaccante e bloccante con attacco improvviso / doppio attacco:
// chi colpisce per primo e uccide non subisce danni.
function duel(a: Creature, b: Creature) {
  const first = (c: Creature) => c.p.firstStrike || c.p.doubleStrike;
  const regular = (c: Creature) => !first(c) || c.p.doubleStrike;
  const taken = new Map<Creature, number>([
    [a, 0],
    [b, 0],
  ]);
  const dealt = new Map<Creature, number>([
    [a, 0],
    [b, 0],
  ]);
  const deadly = new Map<Creature, boolean>([
    [a, false],
    [b, false],
  ]);
  const dies = (c: Creature) =>
    deadly.get(c)! || taken.get(c)! >= tg(c) - c.damage;
  const strike = (x: Creature, y: Creature) => {
    const n = Math.max(0, pw(x));
    if (n === 0) return;
    taken.set(y, taken.get(y)! + n);
    dealt.set(x, dealt.get(x)! + n);
    if (x.p.deathtouch) deadly.set(y, true);
  };
  // Primo passo: solo chi ha attacco improvviso o doppio attacco.
  if (first(a)) strike(a, b);
  if (first(b)) strike(b, a);
  const aDeadFirst = dies(a);
  const bDeadFirst = dies(b);
  // Secondo passo: i sopravvissuti senza attacco improvviso (o con doppio).
  if (!aDeadFirst && regular(a)) strike(a, b);
  if (!bDeadFirst && regular(b)) strike(b, a);
  return {
    aDies: dies(a),
    bDies: dies(b),
    aDealt: dealt.get(a)!,
    bDealt: dealt.get(b)!,
    aTaken: taken.get(a)!,
    bTaken: taken.get(b)!,
  };
}

function shouldAttack(
  a: Creature,
  blockers: Creature[],
  def: Player,
  teamCount: number,
  teamPower: number,
): boolean {
  if (blockers.length === 0) return true; // nessun bloccante
  if (def.life <= teamPower) return true; // spinta per la vittoria / corsa
  // un bloccante uccide A e sopravvive? allora è un attacco svantaggioso
  const able = blockers.filter((b) => canBlock(b, a));
  if (able.length === 0) return true; // nessuno può bloccarla (es. volare)
  const badBlock = able.some((b) => {
    const d = duel(a, b);
    return d.aDies && !d.bDies;
  });
  if (!badBlock) return true; // attacco sicuro
  // rischioso: attacca solo se possiamo sommergere i bloccanti (più attaccanti)
  return teamCount > blockers.length;
}

function combat(att: Player, def: Player, log: Log) {
  // Le creature senza forza (Wall of Omens) e con difensore non attaccano.
  const potential = att.creatures.filter(
    (c) => !c.sick && !c.tapped && pw(c) > 0 && !c.p.defender,
  );
  if (potential.length === 0) {
    if (att.creatures.length > 0)
      detail(log, `${att.name} non ha creature pronte ad attaccare`);
    return;
  }
  let blockers = def.creatures.filter((c) => !c.tapped);
  const teamPower = potential.reduce((s, c) => s + hits(c), 0);
  let attackers = potential.filter((a) =>
    shouldAttack(a, blockers, def, potential.length, teamPower),
  );
  if (attackers.length === 0) {
    detail(
      log,
      `${att.name} non attacca: i bloccanti avversari sono troppo forti`,
    );
    return;
  }
  for (const a of attackers) if (!a.p.vigilance) a.tapped = true;
  // "Ogni volta che attacchi, puoi pagare energia" (Guide of Souls):
  // segnalini +1/+1 e volare sull'attaccante che ne guadagna di più.
  for (const src of att.creatures.map((c) => c.p)) {
    const ae = src.attackEnergy;
    if (!ae || att.energy < ae.cost) continue;
    const t = [...attackers].sort(
      (x, y) =>
        (ae.flying && !flies(y) ? 2 : 0) +
        pw(y) -
        ((ae.flying && !flies(x) ? 2 : 0) + pw(x)),
    )[0];
    if (!t) break;
    att.energy -= ae.cost;
    t.plus += ae.plus;
    if (ae.flying) t.flyCounter = true;
    say(
      log,
      `${att.name} paga ${ae.cost} energia (${src.name}): ${t.p.name} prende ${ae.plus} segnalini +1/+1${ae.flying ? " e volare" : ""} (${pw(t)}/${tg(t)}, energia ${att.energy})`,
      [src.name, t.p.name],
    );
  }
  // Trigger "quando attacca" (Phelia): esilio temporaneo prima dei blocchi.
  const attSet = new Set(attackers);
  for (const a of attackers)
    if (a.p.attackTempExile)
      tempExile(a.p, a.p.attackTempExile, att, def, log, a, attSet);
  // Rimozione istantanea sull'attaccante più forte (Fatal Push su Moonshadow
  // che attacca): niente danni.
  const big = [...attackers]
    .filter((a) => att.creatures.includes(a))
    .sort((a, b) => pw(b) - pw(a))[0];
  if (big && def.hand.some(instantRemoval))
    reactRemoval(
      def,
      att,
      big,
      log,
      `${att.name} attacca con ${big.p.name}, ${def.name} risponde:`,
    );
  attackers = attackers.filter((a) => att.creatures.includes(a));
  if (attackers.length === 0) return;
  blockers = blockers.filter((b) => def.creatures.includes(b));
  const usedBlocker = new Set<Creature>();
  const blockOf = new Map<Creature, Creature>();

  const sorted = [...attackers].sort((a, b) => pw(b) - pw(a));

  // 1) blocchi favorevoli: uccidi l'attaccante e sopravvivi
  for (const a of sorted) {
    const b = blockers.find((x) => {
      if (usedBlocker.has(x) || !canBlock(x, a)) return false;
      const d = duel(a, x);
      return d.aDies && !d.bDies;
    });
    if (b) {
      usedBlocker.add(b);
      blockOf.set(a, b);
    }
  }
  // 2) chump se il danno non bloccato è letale
  let unblocked = sorted.filter((a) => !blockOf.has(a));
  let dmg = unblocked.reduce((s, a) => s + hits(a), 0);
  if (dmg >= def.life) {
    const avail = blockers
      .filter((b) => !usedBlocker.has(b))
      .sort((a, b) => pw(a) + tg(a) - (pw(b) + tg(b)));
    const bigFirst = [...unblocked].sort((a, b) => hits(b) - hits(a));
    for (const a of bigFirst) {
      if (dmg < def.life) break;
      const bi = avail.findIndex((x) => canBlock(x, a));
      if (bi === -1) continue;
      const b = avail.splice(bi, 1)[0];
      usedBlocker.add(b);
      blockOf.set(a, b);
      dmg -= hits(a);
    }
  }

  // risoluzione danni
  let faceDamage = 0;
  const dead: Creature[] = [];
  let attLink = 0;
  let defLink = 0;
  for (const a of attackers) {
    const b = blockOf.get(a);
    if (b) {
      const d = duel(a, b);
      if (d.bDies) dead.push(b);
      if (d.aDies) dead.push(a);
      b.damage += d.bTaken;
      a.damage += d.aTaken;
      if (a.p.lifelink) attLink += d.aDealt;
      if (b.p.lifelink) defLink += d.bDealt;
    } else {
      faceDamage += hits(a);
      if (a.p.lifelink) attLink += hits(a);
    }
  }
  if (faceDamage > 0) def.life -= faceDamage;
  // "Quando infligge danno da combattimento a un giocatore" (Ragavan).
  const hitters = attackers.filter(
    (a) => !blockOf.has(a) && a.p.onHit && pw(a) > 0,
  );
  gainLife(att, attLink);
  gainLife(def, defLink);
  att.creatures = att.creatures.filter((c) => !dead.includes(c));
  def.creatures = def.creatures.filter((c) => !dead.includes(c));
  if (log.on) {
    const names = attackers.map((a) => `${a.p.name} ${pw(a)}/${tg(a)}`);
    say(
      log,
      `${att.name} attacca con ${names.join(", ")}`,
      attackers.map((a) => a.p.name),
    );
    for (const [a, b] of blockOf) {
      const res = [
        dead.includes(a) ? `muore ${a.p.name}` : "",
        dead.includes(b) ? `muore ${b.p.name}` : "",
      ]
        .filter(Boolean)
        .join(", ");
      say(
        log,
        `${def.name} blocca ${a.p.name} con ${b.p.name}${res ? `: ${res}` : ""}`,
        [b.p.name],
      );
    }
    if (faceDamage > 0)
      say(log, `${faceDamage} danni a ${def.name} (vita ${def.life})`);
    if (attLink > 0)
      say(
        log,
        `${att.name} guadagna ${attLink} vita (legame vitale, vita ${att.life})`,
      );
    if (defLink > 0)
      say(
        log,
        `${def.name} guadagna ${defLink} vita (legame vitale, vita ${def.life})`,
      );
  }
  for (const a of hitters) {
    const h = a.p.onHit!;
    const got: string[] = [];
    if (h.treasure > 0) {
      att.treasures += h.treasure;
      got.push(
        h.treasure === 1 ? "crea un Tesoro" : `crea ${h.treasure} Tesori`,
      );
    }
    if (h.draw > 0) {
      let k = 0;
      for (; k < h.draw && draw(att); k++);
      if (k > 0) got.push(k === 1 ? "pesca una carta" : `pesca ${k} carte`);
    }
    const cards = [a.p.name];
    if (h.exileCast && def.top < def.library.length) {
      const c = def.library[def.top++];
      cards.push(c.name);
      if (c.isLand) got.push(`esilia ${c.name} (terra: non si può lanciare)`);
      else {
        att.exiled.push(c);
        att.hand.push(c);
        got.push(`esilia ${c.name} dal grimorio di ${def.name} (può lanciarla in questo turno)`);
      }
    }
    if (got.length > 0)
      say(log, `${a.p.name} colpisce: ${att.name} ${got.join(", ")}`, cards);
  }
  creaturesLeave(
    att,
    dead.filter((c) => c.owner === att),
    log,
  );
  creaturesLeave(
    def,
    dead.filter((c) => c.owner === def),
    log,
  );
}

// ---------------------------------------------------------------------------
// Una partita. Ritorna 'A' | 'B' | 'draw' + vita finale + turni.
// ---------------------------------------------------------------------------
function playMatch(
  deckA: Profile[],
  deckB: Profile[],
  colorsA: Color[],
  colorsB: Color[],
  cfg: BattleConfig,
  rng: () => number,
  log: Log,
): {
  winner: "A" | "B" | "draw";
  lifeA: number;
  lifeB: number;
  turns: number;
  startA: boolean;
} {
  const A = newPlayer(TOKEN_A, deckA, cfg, rng);
  const B = newPlayer(TOKEN_B, deckB, cfg, rng);
  const startA = rng() < 0.5;
  say(
    log,
    `${startA ? TOKEN_A : TOKEN_B} inizia (on the play), ${startA ? TOKEN_B : TOKEN_A} pesca. Vita ${cfg.startLife} a testa.`,
    undefined,
    true,
  );
  if (log.on)
    for (const p of startA ? [A, B] : [B, A]) {
      const names = p.hand.map((c) => c.name);
      const mull = p.mulls > 0 ? ` (mulligan a ${p.hand.length})` : "";
      say(log, `Mano iniziale di ${p.name}${mull}: ${names.join(", ")}`, names);
    }

  let turn = 0;
  let activeIsA = startA;
  A.foe = B;
  B.foe = A;
  MATCH.turn = 0;
  MATCH.inEnd = false;
  MATCH.pending = [];
  while (turn < cfg.maxTurns * 2) {
    turn++;
    MATCH.turn = turn;
    const me = activeIsA ? A : B;
    const opp = activeIsA ? B : A;
    const myColors = activeIsA ? colorsA : colorsB;
    const turnNo = Math.ceil(turn / 2);

    // Qualcuno è a 0 vita (o meno): la partita finisce subito.
    const over = () => {
      if (A.life > 0 && B.life > 0) return null;
      endPhase(log);
      const winner: "A" | "B" | "draw" =
        A.life <= 0 && B.life <= 0 ? "draw" : A.life <= 0 ? "B" : "A";
      say(
        log,
        winner === "draw"
          ? `Entrambi a 0 vita: pareggio al turno ${turnNo}.`
          : `${winner === "A" ? A.name : B.name} vince al turno ${turnNo}.`,
        undefined,
        true,
      );
      return { winner, lifeA: A.life, lifeB: B.life, turns: turnNo, startA };
    };

    endPhase(log);
    say(
      log,
      `Turno ${turnNo} · ${me.name} (vita ${me.life}, avversario ${opp.life})`,
      undefined,
      true,
    );

    // Stappo
    enterPhase(log, "untap");
    for (const l of me.lands) l.enteredThisTurn = false;
    for (const mp of me.manaPerms) mp.sick = false;
    for (const c of me.creatures) {
      c.sick = false;
      c.tapped = false;
    }
    if (log.on && me.lands.length + me.creatures.length > 0)
      detail(
        log,
        `${me.name} stappa ${me.lands.length} ${me.lands.length === 1 ? "terra" : "terre"}${me.creatures.length ? ` e ${me.creatures.length} ${me.creatures.length === 1 ? "creatura" : "creature"}` : ""}`,
      );

    // Mantenimento
    enterPhase(log, "upkeep");
    phaseTriggers("upkeep", me, opp, log);
    // Pescate ritardate di Mishra's Bauble (di chiunque l'abbia sacrificata).
    for (const p of [me, opp])
      for (; p.delayedDraw > 0; p.delayedDraw--)
        if (draw(p))
          say(
            log,
            `${p.name} pesca ${p.hand[p.hand.length - 1].name} (Bauble)`,
            [p.hand[p.hand.length - 1].name],
          );
    // Rimbalzo: le magie esiliate si rilanciano gratis.
    for (const sp of me.rebound.splice(0))
      if (!sp.blink || blinkTarget(sp, me, opp))
        resolve(sp, me, opp, myColors, log, true);
    let end = over();
    if (end) return end;

    // Pescata (salta la primissima di chi inizia)
    enterPhase(log, "draw");
    const isFirstEver = turn === 1 && startA === activeIsA;
    if (isFirstEver)
      detail(log, `${me.name} inizia: niente pescata al primo turno`);
    else {
      if (!draw(me)) {
        say(
          log,
          `${me.name} non può pescare: perde per deck out.`,
          undefined,
          true,
        );
        endPhase(log);
        return {
          winner: activeIsA ? "B" : "A",
          lifeA: A.life,
          lifeB: B.life,
          turns: turnNo,
          startA,
        };
      }
      say(log, `${me.name} pesca ${me.hand[me.hand.length - 1].name}`, [
        me.hand[me.hand.length - 1].name,
      ]);
    }
    phaseTriggers("draw", me, opp, log);
    if ((end = over())) return end;

    // Prima fase principale, combattimento, seconda fase principale
    enterPhase(log, "main1");
    const tm = startTurnMana(me, opp, log);
    evokeStep(me, opp, tm, log);
    mainPhase(me, opp, myColors, log, tm, false);
    checkAscend(me, log);
    if ((end = over())) return end;
    cycleForLife(me, log);
    // Con Moonshadow in campo la fetch si sacrifica subito: un'altra carta
    // permanente nel cimitero, un altro segnalino in meno.
    if (
      me.creatures.some((c) => c.p.shrinkOnGy && c.counters > 0) &&
      me.lands.some((l) => l.fetch)
    ) {
      const r = crackFetch(me, log, "lazy");
      if (r?.ready) {
        tm.left++;
        for (const col of r.colors) tm.src[col]++;
      }
    }
    tm.left -= castFromGraveyard(me, opp, tm.left, tm.src, log);
    me.manaLeft = tm.left;
    if ((end = over())) return end;
    enterPhase(log, "combat");
    emperorStep(me, opp, tm, log);
    combat(me, opp, log);
    if ((end = over())) return end;
    // Delirio (Fear of Missing Out): se ha attaccato e nel cimitero ci sono 4
    // tipi di carta, stappa la creatura più forte e si combatte di nuovo.
    const fomo = me.creatures.find((c) => c.p.extraCombat && c.tapped);
    if (fomo && gyTypes([me]) >= 4) {
      const un = me.creatures
        .filter((c) => c.tapped && !c.sick)
        .sort((a, b) => pw(b) - pw(a))[0];
      if (un) un.tapped = false;
      say(
        log,
        `${fomo.p.name} (delirio): stappa ${un ? un.p.name : "nessuna creatura"}, combattimento aggiuntivo`,
        [fomo.p.name],
      );
      combat(me, opp, log);
      if ((end = over())) return end;
    }
    enterPhase(log, "main2");
    mainPhase(me, opp, myColors, log, tm, true);
    checkAscend(me, log);
    if ((end = over())) return end;

    // Sottofase finale: trigger, lampo dell'avversario, poi finiscono i
    // bonus "fino a fine turno" e i danni sulle creature.
    enterPhase(log, "end");
    MATCH.inEnd = true;
    returnPending(A, B, log);
    phaseTriggers("end", me, opp, log);
    // Le creature rianimate da Emperor of Bones se ne vanno (finalità: esilio).
    for (const c of me.creatures.filter((x) => x.leavesAtEnd)) {
      me.creatures.splice(me.creatures.indexOf(c), 1);
      say(
        log,
        `${c.p.name} viene sacrificata ed esiliata (segnalino finalità)`,
        [c.p.name],
      );
    }
    if ((end = over())) return end;
    flashStep(opp, me, activeIsA ? colorsB : colorsA, log);
    MATCH.inEnd = false;
    const all = [...me.creatures, ...opp.creatures];
    if (all.some((c) => c.pump > 0))
      detail(log, "Finiscono i bonus fino a fine turno");
    for (const c of all) {
      c.pump = 0;
      c.damage = 0;
    }
    // Le carte esiliate da Ragavan non lanciate restano in esilio.
    for (const c of me.exiled.splice(0)) {
      const i = me.hand.indexOf(c);
      if (i >= 0) me.hand.splice(i, 1);
    }
    if (me.hand.length > 7) {
      const n = me.hand.length - 7;
      // Scarta prima le terre in eccesso e le magie più costose.
      for (let k = 0; k < n; k++) {
        const lands = countLands(me.hand);
        let wi = 0;
        for (let i = 1; i < me.hand.length; i++)
          if (bottomScore(me.hand[i], lands) < bottomScore(me.hand[wi], lands))
            wi = i;
        toGraveyard(me, me.hand.splice(wi, 1), log);
      }
      say(log, `${me.name} scarta ${n} carte (massimo 7 in mano)`);
    }
    activeIsA = !activeIsA;
  }
  endPhase(log);

  // Turni esauriti: decide la vita.
  const winner = A.life > B.life ? "A" : B.life > A.life ? "B" : "draw";
  say(
    log,
    winner === "draw"
      ? `Limite turni: pareggio (${TOKEN_A} ${A.life}, ${TOKEN_B} ${B.life}).`
      : `Limite turni: vince ${winner === "A" ? TOKEN_A : TOKEN_B} ai punti (${TOKEN_A} ${A.life}, ${TOKEN_B} ${B.life}).`,
    undefined,
    true,
  );
  return { winner, lifeA: A.life, lifeB: B.life, turns: cfg.maxTurns, startA };
}

// ---------------------------------------------------------------------------
// Esecuzione di molte partite.
// ---------------------------------------------------------------------------
export function runBattle(
  deckA: CardInfo[],
  deckB: CardInfo[],
  cfg: BattleConfig,
  onProgress?: (p: number) => void,
): BattleResult {
  const rng = mulberry32(cfg.seed ?? (Math.random() * 2 ** 32) >>> 0);
  const profA = deckA.map(profileOf);
  const profB = deckB.map(profileOf);
  const colorsA = deckColors(profA);
  const colorsB = deckColors(profB);

  let winsA = 0;
  let winsB = 0;
  let draws = 0;
  let turnsSum = 0;
  let lifeASum = 0;
  let lifeBSum = 0;
  const samples: BattleScenario[] = [];
  const LOGGED = 400;
  let aPlayWins = 0,
    aPlayGames = 0,
    aDrawWins = 0,
    aDrawGames = 0;

  const every = Math.max(1, Math.floor(cfg.games / 40));

  for (let g = 0; g < cfg.games; g++) {
    // Registra il log delle prime partite: tra queste si scelgono gli esempi.
    const tryLog = g < LOGGED;
    const log: Log = { on: tryLog, lines: [] };
    const r = playMatch(profA, profB, colorsA, colorsB, cfg, rng, log);
    if (r.winner === "A") winsA++;
    else if (r.winner === "B") winsB++;
    else draws++;
    turnsSum += r.turns;
    lifeASum += r.lifeA;
    lifeBSum += r.lifeB;
    if (r.winner !== "draw") {
      if (r.startA) {
        aPlayGames++;
        if (r.winner === "A") aPlayWins++;
      } else {
        aDrawGames++;
        if (r.winner === "A") aDrawWins++;
      }
    }
    if (tryLog)
      samples.push({
        winner: r.winner,
        onPlay: r.startA ? "A" : "B",
        turns: r.turns,
        lines: log.lines,
      });
    if (onProgress && g % every === 0) onProgress(g / cfg.games);
  }
  if (onProgress) onProgress(1);

  const decided = winsA + winsB;
  const winRateA = decided > 0 ? winsA / decided : 0.5;
  const scenarios = pickScenarios(samples, winRateA, cfg.maxTurns);
  return {
    games: cfg.games,
    winsA,
    winsB,
    draws,
    winRateA,
    avgTurns: turnsSum / cfg.games,
    avgLifeA: lifeASum / cfg.games,
    avgLifeB: lifeBSum / cfg.games,
    sampleLog: scenarios[0]?.lines ?? [],
    scenarios,
    play: { aPlayWins, aPlayGames, aDrawWins, aDrawGames },
  };
}

// Sceglie 3 partite "medie": tante vinte da A quanto dice la win-rate (60% → 2
// su 3), alternando chi inizia, con durata vicina alla media delle vittorie di
// quel mazzo.
function pickScenarios(
  samples: BattleScenario[],
  winRateA: number,
  maxTurns: number,
): BattleScenario[] {
  const decisive = samples.filter(
    (s) => s.winner !== "draw" && s.turns < maxTurns,
  );
  const pool = decisive.length > 0 ? decisive : samples;
  let nA = Math.round(winRateA * 3);
  if (!pool.some((s) => s.winner === "A")) nA = 0;
  if (!pool.some((s) => s.winner === "B")) nA = 3;
  const plan: ("A" | "B")[] = [];
  const first: "A" | "B" = nA >= 2 ? "A" : "B";
  const second: "A" | "B" = first === "A" ? "B" : "A";
  const nFirst = first === "A" ? nA : 3 - nA;
  for (let i = 0; i < nFirst; i++) plan.push(first);
  for (let i = nFirst; i < 3; i++) plan.push(second);

  const used = new Set<BattleScenario>();
  const out: BattleScenario[] = [];
  const countFor: Record<string, number> = {};
  for (const w of plan) {
    const k = countFor[w] ?? 0;
    countFor[w] = k + 1;
    const wins = pool.filter((s) => s.winner === w);
    const list = wins.length > 0 ? wins : pool;
    const avg =
      list.reduce((t, s) => t + s.turns, 0) / Math.max(1, list.length);
    // Prima partita: il vincitore inizia; seconda: pesca; e così via.
    const wantPlay: "A" | "B" = k % 2 === 0 ? w : w === "A" ? "B" : "A";
    const pick = (arr: BattleScenario[]) =>
      arr
        .filter((s) => !used.has(s))
        .sort((x, y) => Math.abs(x.turns - avg) - Math.abs(y.turns - avg))[0];
    const s =
      pick(list.filter((x) => x.onPlay === wantPlay)) ??
      pick(list) ??
      pick(samples);
    if (!s) break;
    used.add(s);
    out.push(s);
  }
  return out;
}

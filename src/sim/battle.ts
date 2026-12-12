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
  /** Sottotipi (Cat, Warrior, Avatar…), dal tipo della carta. */
  subtypes?: string[];
  /** Colori della carta (per "permanente rosso", "carta bianca"). */
  colors?: Color[];
  /** "Quando entra" / alla risoluzione crea pedine creatura. */
  makeToken?: TokenSpec;
  /** Bifronte modale con retro terra: la faccia magia (Witch Enchanter). */
  spellSide?: Profile;
  /** Terra che entra tappata salvo condizioni (Arena of Glory, Courtyard). */
  tappedUnless?: { types: string[]; maxOtherLands: number };
  /** Scatto (Ragavan): costo alternativo, rapidità, torna in mano. */
  dash?: { cmc: number; pips: Partial<Record<Color, number>> };
  /** Mobilitare N: quando attacca crea N guerrieri 1/1 tappati e attaccanti. */
  mobilize?: number;
  /** "I tuoi avversari non possono lanciare magie durante il tuo turno". */
  silenceOpp?: boolean;
  /** Sacrificalo: gli avversari non lanciano magie non creatura (Ranger-Captain). */
  sacSilence?: boolean;
  /** "Sacrifica una creatura: 1 danno a qualsiasi bersaglio" (Goblin Bombardment). */
  sacDamage?: number;
  /** Quando altri Gatti muoiono si trasforma in planeswalker (Ajani). */
  catFlip?: { loyalty: number };
  /** "Quando entra o attacca, scegli uno" (Captain Kirk). */
  modal?: {
    loot: boolean;
    token?: TokenSpec;
    teamPump: number;
    allIfEmpty: boolean;
  };
  /** Pedine per ogni carta non terra scartata (Seasoned Pyromancer). */
  rummageTokens?: TokenSpec;
  /** Dal cimitero: paga ed esilia per creare pedine (Seasoned Pyromancer). */
  gyTokens?: { cmc: number; pips: Partial<Record<Color, number>>; token: TokenSpec };
  /** Danni a una creatura = N × creature che controlli (Thraben Charm). */
  scaledDamage?: number;
  /** Distrugge un incantesimo / artefatto avversario. */
  destroyEnch?: { artifacts: boolean };
  /** Terre non base diventano Montagne (Blood Moon). */
  bloodMoon?: boolean;
  /** Attiva {2}{W},{T}: guerrieri 1/1 quando attacchi (Dalkovan Encampment). */
  encamp?: { cmc: number; n: number };
  /** {R},{T}, stremare: la creatura lanciata ha rapidità (Arena of Glory). */
  arena?: boolean;
  /** Evocare esiliando una carta del colore dalla mano (Solitude). */
  pitch?: Color;
  /** La rimozione fa guadagnare vita al controllore pari alla forza (Solitude). */
  removalLife?: boolean;
  /** Rimozione limitata per valore di mana (Fatal Push: 2, con rivolta 4). */
  removalMv?: { mv: number; revolt: number };
  /** Imminente: costo ridotto, entra con N segnalini tempo (Overlord). */
  impending?: { n: number; cmc: number; pips: Partial<Record<Color, number>> };
  /** Quando entra o attacca: macina N e riprendi una creatura dal cimitero. */
  millReturn?: number;
  /** Leggendaria: una sola con lo stesso nome per giocatore. */
  legendary?: boolean;
  /** Il nome usato nel testo per sé stessa (planeswalker trasformato). */
  backName?: string;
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
  /** Meccaniche dei mazzi meta (lette dal testo, vedi addMetaAbilities). */
  meta?: MetaAbilities;
}

interface TokenSpec {
  n: number;
  power: number;
  toughness: number;
  name: string;
  subtypes: string[];
  flying: boolean;
  lifelink: boolean;
  colors: Color[];
  /** Entrano tappate e attaccanti. */
  attacking?: boolean;
}

const COLOR_OF: Record<string, Color> = {
  white: "W",
  blue: "U",
  black: "B",
  red: "R",
  green: "G",
};
// "create two 1/1 red Warrior creature tokens…" → pedine.
function parseToken(text: string): TokenSpec | undefined {
  const tk = text.match(
    new RegExp(
      `(?<!for each [^.]*)create ${NUM} (tapped )?(\\d+)/(\\d+) ([a-z ]+?) (?:artifact )?creature tokens?([^.]*)`,
    ),
  );
  if (!tk) return undefined;
  const words = tk[5].trim().split(/\s+/);
  const colors = words.filter((w) => COLOR_OF[w]).map((w) => COLOR_OF[w]);
  const kinds = words.filter((w) => !COLOR_OF[w] && w !== "and" && w !== "colorless");
  return {
    n: wordNum(tk[1]),
    power: parseInt(tk[3], 10),
    toughness: parseInt(tk[4], 10),
    name: `Pedina ${kinds.map(cap).join(" ") || "creatura"}`,
    subtypes: kinds,
    flying: /^ with [^.]*flying/.test(tk[6]),
    lifelink: /^ with [^.]*lifelink/.test(tk[6]),
    colors,
    attacking: /attacking/.test(tk[6]),
  };
}
const pipsOf = (cost: string) => {
  const pips: Partial<Record<Color, number>> = {};
  let cmc = 0;
  for (const m of cost.matchAll(/\{([^}]+)\}/g)) {
    const x = m[1];
    if (/^\d+$/.test(x)) cmc += parseInt(x, 10);
    else {
      cmc++;
      const c = x.toUpperCase().split("/")[0] as Color;
      if ((COLORS as string[]).includes(c)) pips[c] = (pips[c] ?? 0) + 1;
    }
  }
  return { cmc, pips };
};

interface TempExile {
  /** Può colpire le terre ("target permanent"). */
  lands: boolean;
  /** Può colpire le creature. */
  creatures: boolean;
  /** Può colpire anche permanenti non creatura (incantesimi, Overlord imminente). */
  others?: boolean;
  /** Bonus quando il permanente torna sotto il tuo controllo (Phelia: +1/+1). */
  plusOnReturn?: boolean;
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
  // Nomi con cui la carta parla di sé: intero, per faccia, abbreviato
  // ("Ajani" per "Ajani, Nacatl Pariah", "Captain Kirk" per "Captain James T. Kirk").
  const names = new Set<string>();
  for (const face of card.name.toLowerCase().split(" // ")) {
    names.add(face);
    if (face.includes(",")) names.add(face.split(",")[0]);
    const w = face.split(" ");
    if (w.length > 2 && !face.includes(",")) names.add(`${w[0]} ${w[w.length - 1]}`);
  }
  const byLength = [...names].sort((a, b) => b.length - a.length);
  const lines = (card.oracleText || "")
    .toLowerCase()
    .split(/\n+/)
    .map((l) => byLength.reduce((x, n) => x.split(n).join("this"), l).trim())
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

// Bifronti modali con retro terra (Witch Enchanter // Witch-Blessed Meadow):
// in mano sono una terra che si può anche lanciare come magia.
export function profileOf(card: CardInfo): Profile {
  const faces = card.typeLine.split(" // ");
  if (
    card.layout === "modal_dfc" &&
    card.frontText !== undefined &&
    faces.length === 2 &&
    !/\bland\b/i.test(faces[0]) &&
    /\bland\b/i.test(faces[1])
  ) {
    const backText = (card.oracleText || "").slice(card.frontText.length).trim();
    const spell = profileOfCard({
      ...card,
      name: card.name.split(" // ")[0],
      typeLine: faces[0],
      categories: card.categories.filter((c) => c !== "land"),
      isLand: false,
      producedMana: [],
      manaAbility: undefined,
      oracleText: card.frontText,
      entersTapped: false,
    });
    const land = profileOfCard({
      ...card,
      typeLine: faces[1],
      categories: ["land"],
      isLand: true,
      oracleText: backText,
      entersTapped:
        /enters (the battlefield )?tapped/.test(backText.toLowerCase()) &&
        !/you may pay|unless/.test(backText.toLowerCase()),
    });
    land.cmc = 0;
    land.pips = {};
    land.spellSide = spell;
    return land;
  }
  return profileOfCard(card);
}

function profileOfCard(card: CardInfo): Profile {
  const { now: text, all } = splitAbilities(card);
  const roles = rolesOf({ ...card, oracleText: text });
  // Bifronti trasformabili (Ajani): conta il fronte.
  const front = card.typeLine.split(" // ")[0].toLowerCase();
  const isCreature = card.categories.includes("creature") && front.includes("creature");
  const isPlaneswalker =
    card.categories.includes("planeswalker") && front.includes("planeswalker");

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
      others: m[2] === "permanent",
      plusOnReturn: /if it entered under your control, put a \+1\/\+1 counter on this/.test(l),
    };
  };
  const tempExile = tempOf(text);
  let attackTempExile: TempExile | undefined;
  for (const l of all) {
    const m = l.match(/^whenever this(?: creature)? attacks, (.*)$/);
    if (m) attackTempExile = tempOf(m[1]) ?? attackTempExile;
  }

  const prof: Profile = {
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
        !/counters are put on this(?: creature)?, put a creature card exiled with this(?: creature)? onto the battlefield/.test(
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
  addAbilities(prof, card, text, all);
  addMetaAbilities(prof, card, text, all);
  if (card.name.includes(" // ")) prof.backName = card.name.split(" // ")[1];
  return prof;
}

// Abilità aggiunte per le carte di Boros Energy e Orzhov Blink (ma lette dal
// testo Oracle, quindi valgono per tutte le carte con lo stesso testo).
function addAbilities(
  prof: Profile,
  card: CardInfo,
  text: string,
  all: string[],
) {
  const allText = all.join("\n");
  const tl = card.typeLine.split(" // ")[0].toLowerCase();
  prof.subtypes = tl.includes("—")
    ? tl.split("—")[1].trim().split(/\s+/)
    : [];
  prof.colors = card.colors;
  if (/\blegendary\b/.test(tl)) prof.legendary = true;
  if (!/for each [^.]*create/.test(text)) prof.makeToken = parseToken(text);
  // Terre: "enters tapped unless you control a Mountain" / "two or fewer other lands".
  if (card.isLand) {
    const u = allText.match(
      /enters (?:the battlefield )?tapped unless you control (?:a|an) ([a-z]+)(?: or (?:a|an) ([a-z]+))?/,
    );
    const few = allText.match(
      /enters (?:the battlefield )?tapped unless you control (\w+) or fewer other lands/,
    );
    if (u)
      prof.tappedUnless = {
        types: [u[1], u[2]].filter(Boolean).map((x) => x.toLowerCase()),
        maxOtherLands: -1,
      };
    else if (few)
      prof.tappedUnless = { types: [], maxOtherLands: wordNum(few[1]) };
    if (/\{r\}, \{t\}, exert this[^:]*: add \{r\}\{r\}/.test(allText) && /gains haste/.test(allText))
      prof.arena = true;
    const en = allText.match(
      /((?:\{[^}]+\})+), \{t\}: whenever you attack this turn, create (\w+) 1\/1 [a-z ]*creature tokens? that are tapped and attacking/,
    );
    if (en) prof.encamp = { cmc: pipsOf(en[1]).cmc + 1, n: wordNum(en[2]) };
  }
  const dash = allText.match(/(?:^|\n)dash ((?:\{[^}]+\})+)/);
  if (dash && prof.isCreature) prof.dash = pipsOf(dash[1]);
  const mob = allText.match(/(?:^|\n)mobilize (\d+)/);
  if (mob) prof.mobilize = parseInt(mob[1], 10);
  if (/your opponents can't cast spells during your turn/.test(allText))
    prof.silenceOpp = true;
  if (/sacrifice this[^:]*: your opponents can't cast noncreature spells this turn/.test(allText))
    prof.sacSilence = true;
  const sd = allText.match(/(?:^|\n)sacrifice a creature: this deals (\d+) damage to any target/);
  if (sd) prof.sacDamage = parseInt(sd[1], 10);
  if (/whenever one or more other cats you control die, you may exile this, then return (?:him|her|it|them) to the battlefield transformed/.test(allText))
    prof.catFlip = { loyalty: card.loyalty ?? 3 };
  const md = allText.match(/(?:^|\n)whenever this enters or attacks, choose one\.( if you have no cards in hand, choose one or more instead\.)?/);
  if (md) {
    const modes = all.filter((l) => /^•/.test(l)).join("\n");
    prof.modal = {
      loot: /discard a card, then draw a card/.test(modes),
      token: parseToken(modes),
      teamPump: (() => {
        const m = modes.match(/creatures you control get \+(\d+)\/\+0 until end of turn/);
        return m ? parseInt(m[1], 10) : 0;
      })(),
      allIfEmpty: !!md[1],
    };
  }
  const rt = text.match(/for each nonland card discarded this way, (create [^.]*)/);
  if (rt) prof.rummageTokens = parseToken(rt[1].replace(/^create a /, "create one "));
  const gt = allText.match(
    /((?:\{[^}]+\})+), exile this from your graveyard: (create [^.]*)/,
  );
  if (gt) {
    const tok = parseToken(gt[2]);
    if (tok) prof.gyTokens = { ...pipsOf(gt[1]), token: tok };
  }
  const sc = text.match(/deals damage equal to (twice|three times)? ?the number of creatures you control to target creature/);
  if (sc) {
    prof.scaledDamage = sc[1] === "twice" ? 2 : sc[1] ? 3 : 1;
    prof.removal = true;
  }
  if (/destroy target (?:artifact or )?enchantment/.test(text)) {
    prof.destroyEnch = { artifacts: /artifact or enchantment/.test(text) };
    // Witch Enchanter non è una rimozione di creature.
    if (!prof.scaledDamage && !/target creature|target (?:nonland )?permanent/.test(text))
      prof.removal = false;
  }
  if (/(?:^|\n)nonbasic lands are mountains/.test(allText)) prof.bloodMoon = true;
  const pe = allText.match(/(?:^|\n)evoke—exile an? (white|blue|black|red|green) card from your hand/);
  if (pe) prof.pitch = COLOR_OF[pe[1]];
  if (/that creature's controller gains life equal to its power/.test(text))
    prof.removalLife = true;
  const pm = text.match(/destroy target creature if it has mana value (\d+) or less/);
  if (pm) {
    const rv = allText.match(/mana value (\d+) or less instead if a permanent you controlled left the battlefield this turn/);
    prof.removalMv = { mv: parseInt(pm[1], 10), revolt: rv ? parseInt(rv[1], 10) : parseInt(pm[1], 10) };
  }
  // Emptiness: i suoi effetti dipendono dal mana speso (evokeStep), non è una
  // rimozione quando entra in altro modo (Emperor of Bones, blink).
  if (prof.emptiness) prof.removal = false;
  const imp = allText.match(/(?:^|\n)impending (\d+)—((?:\{[^}]+\})+)/);
  if (imp) prof.impending = { n: parseInt(imp[1], 10), ...pipsOf(imp[2]) };
  const mr = allText.match(/whenever this(?: permanent| creature)? enters or attacks, mill (\w+) cards?, then you may return a [a-z-]* ?creature card[^.]*from your graveyard to your hand/);
  if (mr) prof.millReturn = wordNum(mr[1]);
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
    subtypes: name.replace(/^Pedina /, "").toLowerCase().split(" "),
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
  /** Terra base (Blood Moon non la cambia) e tipi (Mountain, Plains…). */
  basic?: boolean;
  types?: string[];
  /** Carta della terra (abilità attivate: Arena of Glory, Dalkovan). */
  card?: Profile;
  /** Stremata/tappata fino a questo mezzo-turno compreso. */
  frozenUntil?: number;
}
interface ManaPerm {
  colors: Color[];
  amount: number;
  sick: boolean;
  /** È un artefatto (conta per affinità e Costrutti). */
  art?: boolean;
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
  /** Carte dell'avversario tra quelle esiliate da Emperor of Bones. */
  exiledOpp?: Set<Profile>;
  /** Carta dell'avversario rianimata da Emperor: con un blink torna a lui. */
  stolen?: boolean;
  /** Mezzo-turno in cui è entrata (MATCH.turn). */
  born: number;
  /** Segnalino volare (Guide of Souls). */
  flyCounter?: boolean;
  /** Lanciata con scatto: torna in mano a fine turno. */
  dashed?: boolean;
  /** Va sacrificata a inizio della prossima sottofase finale (mobilitare). */
  sacAtEnd?: boolean;
  /** Bonus di sola forza fino a fine turno (Slickshot Show-Off). */
  pumpP?: number;
  /** Equipaggiamenti attaccati. */
  gear?: Profile[];
  /** Veicolo equipaggiato: il profilo originale (torna tra i permanenti a fine turno). */
  vehicleOf?: Profile;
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
  metaP(c) +
  basePw(c) +
  c.pump -
  c.counters +
  c.plus +
  gyB(c, "p") +
  (c.aura?.gyBestow?.power ?? 0);
const tg = (c: Creature) =>
  metaT(c) +
  baseTg(c) +
  c.pump -
  c.counters +
  c.plus +
  gyB(c, "t") +
  (c.aura?.gyBestow?.toughness ?? 0);
const flies = (c: Creature) =>
  c.p.flying ||
  (!!c.p.meta?.delirium?.flying && gyTypes([c.owner]) >= 4) || !!c.flyCounter || !!c.aura?.gyBestow?.flying;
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
    if (!card) continue;
    const e = card.emptiness;
    if (!e) continue;
    const kill = [...opp.creatures]
      .filter((c) => tg(c) <= e.minus)
      // La minaccia più pericolosa (Ragavan prima di Guide of Souls), non la
      // somma di forza e costituzione.
      .sort((a, b) => priorityThreat(b) + tg(b) / 2 - (priorityThreat(a) + tg(a) / 2))[0];
    const back = me.graveyard
      .filter((c) => c.isCreature && !c.isToken && c.cmc <= e.reanimMv)
      .sort((a, b) => etbValue(b, opp) * 2 + b.power - (etbValue(a, opp) * 2 + a.power))[0];
    const backV = back ? etbValue(back, opp) * 2 + back.power : 0;
    // Una fetch ancora da sacrificare dà il mana che manca (turno 2: Godless
    // Shrine + Marsh Flats → {B}{B} per evocare Vacuità su Ragavan).
    const fetchMana = !moon() && me.lands.some((l) => l.fetch) ? 1 : 0;
    const canW = tm.src.W + fetchMana >= 2;
    const canB = tm.src.B + fetchMana >= 2;
    // Lanciata per intero: 6 mana, le modalità che le fonti permettono.
    const full = card.cmc <= tm.left && COLORS.every((c) => (card.pips[c] ?? 0) <= tm.src[c]);
    let useB = false;
    let useW = false;
    let evoke = false;
    if (full) {
      useB = canB && !!kill;
      useW = canW && !!back;
    } else if (e.evokeCmc <= tm.left + fetchMana) {
      // Evocata: la modalità che vale di più tra quelle pagabili.
      const vB = canB && kill ? 4 + pw(kill) + tg(kill) + profileThreat(kill.p) : 0;
      // Rianimare un tutor (Recruiter of the Guard → Solitude) vale una
      // creatura più una carta: spesso meglio dei -1/-1 su una pedina o Ocelot.
      // Flickerwisp rianimato blinka la stessa Vacuità prima del sacrificio:
      // resta in campo come 3/5. Emperor of Bones con altri 2 mana rianima
      // a sua volta.
      const wispSave = !!back?.tempExile?.creatures;
      const vW =
        canW && back && backV >= 3
          ? 2 + backV + (back.tutor ? 5 : 0) + (wispSave ? 6 : 0) + (back.emperor && tm.left - e.evokeCmc >= 2 ? 4 : 0)
          : 0;
      // Una rimozione istantanea più economica in mano (Fatal Push da 1) che
      // toglie lo stesso bersaglio: non si spendono due carte (evoca) per una.
      const cheaper =
        vB > 0 &&
        !!kill &&
        me.hand.some(
          (c) =>
            c !== card &&
            instantRemoval(c) &&
            c.cmc < e.evokeCmc &&
            canAfford(c, tm.left + fetchMana, tm.src) &&
            canRemove(c, me, kill),
        );
      const vB2 = cheaper ? 0 : vB;
      if (vB2 === 0 && vW === 0) continue;
      evoke = true;
      if (vB2 >= vW) useB = true;
      else useW = true;
      const col: Color = useB ? "B" : "W";
      if (tm.left < e.evokeCmc || tm.src[col] < 2) {
        const r = crackFetch(me, log, "now");
        if (!r?.ready) continue;
        tm.left++;
        for (const c of r.colors) tm.src[c]++;
        if (tm.left < e.evokeCmc || tm.src[col] < 2) continue;
      }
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
      if (evoke && back.tempExile?.creatures && me.creatures.includes(self)) {
        // Flickerwisp esilia Vacuità in risposta al sacrificio dell'evoca:
        // torna a fine turno come creatura 3/5 (senza mana speso, niente
        // modalità) invece di finire nel cimitero.
        me.creatures.splice(me.creatures.indexOf(self), 1);
        MATCH.pending.push({ owner: me, creature: card, at: MATCH.turn + (MATCH.inEnd ? 1 : 0) });
        say(
          log,
          `${back.name} esilia ${card.name} prima del sacrificio: rientrerà a fine turno come creatura`,
          [back.name, card.name],
        );
        effects({ ...back, tempExile: undefined }, me, opp, log, c);
      } else effects(back, me, opp, log, c);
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
    // Una carta già esiliata con un "quando entra" (Solitude) si tiene per la
    // fine del turno avversario: lì resta in campo fino alla nostra sottofase
    // finale (vedi emperorEndStep). Qui si rianima solo dal cimitero.
    const reanimValue = (c: Profile) => emperorValue(c, opp);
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
      // Le carte esiliate nei turni precedenti si rianimano anche ora; una
      // con "quando entra" senza bersagli adesso aspetta il turno avversario.
      for (const c of em.exiledWith)
        if ((etbValue(c, opp) <= 0 && !c.removal) || (c.removal && opp.creatures.length > 0))
          picks.push({ card: c, from: null, v: reanimValue(c), reanimate: true });
      for (const g of [me, opp])
        for (const c of g.graveyard)
          picks.push({ card: c, from: g, v: reanimValue(c), reanimate: true });
    }
    for (const c of opp.graveyard)
      picks.push({ card: c, from: opp, v: denyValue(c), reanimate: false });
    // Si mette da parte una creatura con un "quando entra" (anche avversaria)
    // da rianimare a velocità istantanea nel turno avversario.
    for (const g of [me, opp])
      for (const c of g.graveyard)
        if (c.isCreature && !c.isPlaneswalker && !c.emptiness && etbValue(c, opp) > 0)
          picks.push({ card: c, from: g, v: emperorValue(c, opp) * 0.6, reanimate: false });
    // Rianimare solo per attaccare (sacrificata a fine turno) non vale 2 mana.
    const best = picks
      .filter((x) => x.v >= (x.reanimate ? 3 : 0.5))
      .sort((a, b) => b.v - a.v)[0];
    if (!best) continue;
    if (best.from) {
      best.from.graveyard.splice(best.from.graveyard.indexOf(best.card), 1);
      em.exiledWith.push(best.card);
      if (best.from === opp) (em.exiledOpp ??= new Set()).add(best.card);
      say(
        log,
        `${em.p.name}: inizio combattimento, esilia ${best.card.name} dal cimitero di ${best.from.name}`,
        [em.p.name, best.card.name],
      );
    } else {
      // Rianima una carta esiliata in un turno precedente: il trigger di
      // inizio combattimento esilia comunque un'altra carta dal cimitero.
      const deny = opp.graveyard
        .map((c) => ({ c, v: denyValue(c) }))
        .filter((x) => x.v >= 0.5)
        .sort((a, b) => b.v - a.v)[0];
      if (deny) {
        opp.graveyard.splice(opp.graveyard.indexOf(deny.c), 1);
        em.exiledWith.push(deny.c);
        (em.exiledOpp ??= new Set()).add(deny.c);
        say(
          log,
          `${em.p.name}: inizio combattimento, esilia ${deny.c.name} dal cimitero di ${opp.name}`,
          [em.p.name, deny.c.name],
        );
      }
    }
    if (!best.reanimate) continue;
    tm.left -= e.cmc;
    for (const c of COLORS) tm.src[c] -= e.pips[c] ?? 0;
    emperorAdapt(me, opp, em, best.card, log);
  }
  me.manaLeft = tm.left;
}

// Quanto vale rimettere in campo una carta con Emperor of Bones (-1 = no).
function emperorValue(c: Profile, opp: Player): number {
  // Vacuità rimessa in campo senza essere lanciata: nessun effetto.
  const etb = c.emptiness ? 0 : etbValue(c, opp);
  return c.isCreature && !c.isPlaneswalker
    ? etb * 2 +
        (c.removal && opp.creatures.length > 0 ? 6 : 0) +
        (c.exileGy && opp.graveyard.length >= 3 ? 4 : 0) +
        c.power / 2
    : -1;
}

// Emperor of Bones si adatta a velocità istantanea: alla fine del turno
// avversario rimette in campo una creatura esiliata con lui (Solitude che
// esilia una creatura, anche dell'avversario). Il sacrificio è "all'inizio
// della prossima sottofase finale": quella di questo turno è già iniziata,
// quindi resta in campo per tutto il nostro turno.
function emperorEndStep(me: Player, opp: Player, log: Log) {
  for (const em of [...me.creatures]) {
    const e = em.p.emperor;
    if (!e || em.plus > 0 || !em.exiledWith?.length) continue;
    if (e.cmc > me.manaLeft || !COLORS.every((c) => (e.pips[c] ?? 0) <= me.srcLeft[c])) continue;
    const pick = em.exiledWith
      .map((c) => ({ c, v: emperorValue(c, opp) }))
      .sort((a, b) => b.v - a.v)[0];
    if (!pick || pick.v < 4) continue;
    spendMana(me, e.cmc);
    const src = { ...me.srcLeft };
    for (const c of COLORS) src[c] -= e.pips[c] ?? 0;
    me.srcLeft = src;
    say(log, `Fine turno di ${opp.name}, ${me.name} ha mana stappato:`);
    emperorAdapt(me, opp, em, pick.c, log);
  }
}

// Mana da tenere aperto per adattare Emperor of Bones nel turno avversario.
function emperorReserve(me: Player, opp: Player): number {
  for (const em of me.creatures) {
    const e = em.p.emperor;
    if (!e || em.plus > 0) continue;
    if (em.exiledWith?.some((c) => emperorValue(c, opp) >= 4)) return e.cmc;
  }
  return 0;
}

// Adattarsi (Emperor of Bones): segnalini +1/+1 → una creatura esiliata con
// lui entra con rapidità e segnalino finalità; si sacrifica alla prossima
// sottofase finale (anche nel turno avversario, se usata per bloccare).
function emperorAdapt(me: Player, opp: Player, em: Creature, card: Profile, log: Log): Creature {
  em.plus += em.p.emperor!.n;
  em.exiledWith!.splice(em.exiledWith!.indexOf(card), 1);
  const back = newCreature(card, me, false);
  back.leavesAtEnd = true;
  back.stolen = em.exiledOpp?.has(card) ?? false;
  em.exiledOpp?.delete(card);
  allyEnters(me, opp, card, log);
  me.creatures.push(back);
  say(
    log,
    `${em.p.name} si adatta (${pw(em)}/${tg(em)}): ${card.name} entra con rapidità e segnalino finalità fino alla prossima sottofase finale`,
    [em.p.name, card.name],
  );
  effects(card, me, opp, log, back);
  return back;
}

// Nel turno avversario, prima dei blocchi: chi ha Emperor of Bones e 2 mana
// aperti può adattarsi per rimettere in campo un bloccante esiliato prima.
function emperorBlock(def: Player, att: Player, attackers: Creature[], log: Log): Creature[] {
  const out: Creature[] = [];
  for (const em of def.creatures) {
    const e = em.p.emperor;
    if (!e || em.plus > 0 || !em.exiledWith?.length) continue;
    if (e.cmc > def.manaLeft || !COLORS.every((c) => (e.pips[c] ?? 0) <= def.srcLeft[c])) continue;
    const cands = em.exiledWith.filter((c) => c.isCreature && !c.isPlaneswalker);
    if (!cands.length) continue;
    const dmg = attackers.reduce((s, a) => s + hits(a), 0);
    // Vale la pena se il bloccante uccide un attaccante o se i danni sono tanti.
    const score = (c: Profile) => {
      const tmp = newCreature(c, def, false);
      const kills = attackers.some((a) => canBlock(tmp, a) && duel(a, tmp).aDies);
      return (kills ? 10 : 0) + (c.emptiness ? 0 : etbValue(c, att) * 2) + c.toughness + (dmg * 2 >= def.life ? 5 : 0);
    };
    const pick = cands.sort((a, b) => score(b) - score(a))[0];
    if (score(pick) < 10) continue;
    spendMana(def, e.cmc);
    const src = { ...def.srcLeft };
    for (const c of COLORS) src[c] -= e.pips[c] ?? 0;
    def.srcLeft = src;
    say(log, `${att.name} attacca, ${def.name} risponde:`);
    out.push(emperorAdapt(def, att, em, pick, log));
  }
  return out;
}

// Creature che lasciano il campo: vanno al cimitero (se non esiliate) e un
// eventuale bestow attaccato (Detective's Phoenix) torna creatura.
function creaturesLeave(
  owner: Player,
  cs: Creature[],
  log: Log,
  exiled = false,
) {
  if (cs.length > 0) owner.leftTurn = MATCH.turn;
  // Segnalino finalità (rianimate da Emperor of Bones): se morirebbero
  // vengono esiliate, niente cimitero e niente "quando muore".
  if (!exiled) {
    const fin = cs.filter((c) => c.leavesAtEnd);
    for (const c of fin)
      detail(log, `${c.p.name} ha un segnalino finalità: viene esiliata invece di andare al cimitero`);
    if (fin.length) cs = cs.filter((c) => !c.leavesAtEnd);
  }
  if (!exiled)
    toGraveyard(
      owner,
      cs.map((c) => c.vehicleOf ?? c.p),
      log,
    );
  if (!exiled) metaDies(owner, cs, log);
  // Ajani: quando altri Gatti muoiono si esilia e torna trasformato.
  if (!exiled && cs.some(isCat))
    for (const a of owner.creatures.filter((c) => c.p.catFlip && !cs.includes(c))) {
      // Il trigger di trasformazione si può rispondere: una rimozione
      // istantanea (o Solitude evocata) toglie Ajani prima che torni
      // planeswalker. Vale per ogni creatura che si trasforma così.
      const opp = MATCH.players.find((p) => p !== owner);
      // Solo nel turno di chi controlla Ajani (Galvanic Discharge sul proprio
      // Gatto, blocchi nel suo attacco): nel nostro turno la mano è già in uso.
      if (opp && !MATCH.flipResponse && MATCH.active === owner) {
        MATCH.flipResponse = true;
        reactRemoval(
          opp,
          owner,
          a,
          log,
          `${a.p.name.split(" // ")[0]} sta per trasformarsi, ${opp.name} risponde:`,
        );
        MATCH.flipResponse = false;
        if (!owner.creatures.includes(a)) continue;
      }
      owner.creatures.splice(owner.creatures.indexOf(a), 1);
      const back = (a.p.backName ?? a.p.name.split(" // ")[1] ?? a.p.name).trim();
      const twin = owner.walkers.find((w) => w.name === back);
      if (twin && twin.loyalty >= a.p.catFlip!.loyalty) {
        // Regola delle leggende: resta l'Ajani planeswalker già in campo.
        toGraveyard(owner, [a.p], log);
        say(log, `Regola delle leggende: ${back} è già in campo, il nuovo va al cimitero`, [a.p.name]);
        continue;
      }
      if (twin) owner.walkers.splice(owner.walkers.indexOf(twin), 1);
      owner.walkers.push({ p: a.p, name: back, loyalty: a.p.catFlip!.loyalty });
      say(
        log,
        `Muore un Gatto: ${a.p.name.split(" // ")[0]} si esilia e torna trasformato in ${back} (fedeltà ${a.p.catFlip!.loyalty})`,
        [a.p.name],
      );
    }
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
  /** Planeswalker in campo (Ajani trasformato). */
  walkers: { p: Profile; name: string; loyalty: number }[];
  /** Permanenti con imminente (Overlord): non creature finché ha segnalini. */
  impending: { p: Profile; n: number }[];
  /** Ultimo mezzo-turno in cui un suo permanente ha lasciato il campo (rivolta). */
  leftTurn: number;
  /** Non può lanciare magie non creatura in questo mezzo-turno (Ranger-Captain). */
  noncreatureLock: number;
  /** Guerrieri da creare quando attacca in questo mezzo-turno (Dalkovan). */
  attackTokens: { turn: number; n: number };
  foe?: Player;
  /** Meccaniche dei mazzi meta. */
  spellsTurn?: number;
  spellsN?: number;
  silencedTurn?: number;
  noAttackTurn?: number;
  munitions?: number;
  imprinted?: Profile;
  flashback?: Set<Profile>;
  /** Turni extra (Time Walk, Emrakul). */
  extraTurns?: number;
  /** Doomsday risolta: Thassa's Oracle vince nel prossimo turno. */
  doomTurn?: number;
  /** Segnalini fardello di The One Ring. */
  burden?: number;
  /** Il monarca pesca una carta in più a fine turno. */
  monarch?: boolean;
  sagas?: Map<Land, number>;
  /** Turno in cui il mazzo tempesta va "all in". */
  goOff?: number;
  /** Pedine artefatto senza mana (Lander, Blood, Clue, Map, Food). */
  trinkets?: number;
  /** Veicoli: turno di ingresso, rapidità (Greasefang), tornano in mano a fine turno. */
  vehBorn?: Map<Profile, number>;
  vehHaste?: Set<Profile>;
  vehReturn?: Set<Profile>;
  /** Capitoli delle saghe incantesimo (Fable). */
  enchSagas?: Map<Profile, number>;
  /** Scarti in questo turno (Monument to Endurance). */
  discardTurn?: number;
  discardN?: number;
}

function countLands(hand: Profile[]): number {
  let n = 0;
  for (const c of hand) if (c.isLand || c.meta?.landGrant) n++;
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
    // Mazzi quasi senza terre (Balustrade Spy): contano le creature mana da 1.
    const fewLands = deck.filter((c) => c.isLand).length < 10;
    const lands = countLands(hand) + (fewLands ? hand.filter((c) => c.isCreature && c.manaAbility && c.cmc <= 2).length : 0);
    if (mulls >= 3) break;
    if (lands >= 2 && lands <= 5 && (mulls >= 2 || fewLands || colorsOk(hand))) break;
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
    walkers: [],
    impending: [],
    leftTurn: -1,
    noncreatureLock: -1,
    attackTokens: { turn: -1, n: 0 },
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
    p.treasures +
    p.walkers.length +
    p.impending.length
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
    // Sotto Blood Moon anche la fetch è una Montagna.
    if (l.fetch && !moon()) continue;
    if (l.enteredTapped && l.enteredThisTurn) continue;
    if (l.frozenUntil !== undefined && l.frozenUntil >= MATCH.turn) continue;
    const lm = moon() && !l.basic ? 1 : (l.card?.meta?.landMana ?? 1);
    total += lm;
    for (const c of landColors(l)) src[c] += lm;
  }
  for (const mp of p.manaPerms) {
    if (mp.sick) continue;
    total += mp.amount;
    for (const c of mp.colors) src[c] += mp.amount;
  }
  total += tronBonus(p);
  return { total, src };
}

function canAfford(
  p: { cmc: number; pips: Partial<Record<Color, number>> },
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
  const paid = landSearch(me, log);
  const landPlayed = playLand(me, opp, log);
  const { total: t0, src } = mana(me);
  const total = t0 - paid;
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
function betterInMain2(c: Profile, opp: Player, landPlayed: boolean, me?: Player) {
  if (c.manaAbility || c.removal || c.boardwipe || c.pump > 0) return false;
  if (me && attackBlinkReady(c, me, opp)) return false;
  // Rapidità per tutti / mana in più / Tomb Raider: prima del combattimento.
  if (c.meta?.bushwhack || c.meta?.rallyHaste || c.meta?.etbMana || c.meta?.tombRaider || c.meta?.ouro) return false;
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

// Attaccare subito con questa creatura è sicuro? (nessun bloccante la uccide)
function safeAttack(c: Profile, opp: Player): boolean {
  const fake = newCreature(c, opp, false);
  return !opp.creatures.some(
    (b) => !b.tapped && canBlock(b, fake) && duel(fake, b).aDies,
  );
}

// Arena of Glory: {R},{T}, stremala: la creatura appena lanciata ha rapidità
// (la terra non si stappa nel prossimo turno).
function arenaHaste(
  me: Player,
  opp: Player,
  c: Creature,
  src: Record<Color, number>,
  log: Log,
) {
  if (!c.sick || c.p.haste || pw(c) <= 0 || c.p.defender) return;
  const l = me.lands.find(
    (x) =>
      x.card?.arena &&
      !(moon() && !x.basic) &&
      !(x.enteredTapped && x.enteredThisTurn) &&
      !(x.frozenUntil !== undefined && x.frozenUntil >= MATCH.turn),
  );
  if (!l || src.R < 2) return;
  const trig = !!(c.p.mobilize || c.p.modal || c.p.millReturn || c.p.onHit);
  if (!trig && !safeAttack(c.p, opp)) return;
  l.frozenUntil = MATCH.turn + 2;
  c.sick = false;
  say(log, `${me.name} usa ${l.card!.name} stremandola: ${c.p.name} ha rapidità`, [
    l.card!.name,
    c.p.name,
  ]);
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
        for (const c of landColors(l)) tm.src[c]++;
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
  if (me.silencedTurn === MATCH.turn) {
    me.manaLeft = manaLeft;
    me.srcLeft = src;
    return;
  }
  stormPlan(me, opp, manaLeft + me.treasures, log);

  // Creature con lampo per cui si tiene il mana aperto (fine turno avversario).
  const held = new Set<Profile>();
  let reserved = 0;
  const plan = holdPlan(me, opp, manaLeft);
  if (plan.push) held.add(plan.push);
  reserved += plan.reserved;
  while (true) {
    // scegli la magia migliore lanciabile
    let best = -1;
    let bestScore = 0;
    let bestMode = "normal" as "normal" | "dash" | "impending";
    for (let i = 0; i < me.hand.length; i++) {
      // Bifronte con retro terra rimasta in mano: si lancia la faccia magia.
      const c = me.hand[i].spellSide ?? me.hand[i];
      if (c.isLand || c.counter || held.has(c)) continue; // i counter si tengono
      if (c.bauble) continue; // si lancia dopo, con il ciclo
      if (c.meta?.noCast || c.meta?.chant) continue; // Living End; Orim's Chant nel turno avversario
      if (chaliced(c, me)) continue; // Chalice of the Void la neutralizzerebbe
      if (c.meta?.hogaak) continue; // si lancia con convocare e scavare
      if (c.meta?.sacCost && !hasFodder(me, c.meta.sacCost)) continue;
      if (c.emptiness) continue; // evocata o lanciata in evokeStep
      // Blink istantaneo: si tiene per rispondere a una rimozione o per la
      // fine del turno avversario.
      if (c.blink && c.isInstant && !c.isCreature) continue;
      // Rimozione istantanea (Fatal Push): si usa nel turno avversario.
      // (Un "scegli uno" senza bersagli validi si usa per un altro modo.)
      // Rimozione esiliata da Ragavan: va lanciata ora, se ha un bersaglio.
      if (instantRemoval(c) && me.exiled.includes(c) && !opp.creatures.some((t) => canRemove(c, me, t))) continue;
      if (instantRemoval(c) && !me.exiled.includes(c) && !(c.meta?.chooseOne && opp.creatures.length > 0 && !opp.creatures.some((t) => canRemove(c, me, t)))) continue;
      // Solitude: meglio tenerla per il lampo / l'evocazione.
      if (c.pitch && c.flash) continue;
      // Leggendaria già in campo: la seconda copia non si lancia.
      if (c.legendary && (me.creatures.some((x) => x.p.name === c.name) || me.statics.some((x) => x.name === c.name))) continue;
      // Flickerwisp sulla propria terra: la terra torna stappata, quindi il
      // mana tenuto per Fatal Push/Ephemerate resta disponibile.
      const landTrick =
        c.tempExile?.lands && reserved > 0 && me.lands.length > 0 &&
        me.hand.some((x) => x !== c && !x.isLand && x.cmc > 0 && x.cmc <= 2)
          ? 1
          : 0;
      const avail = manaLeft - reserved + me.treasures + landTrick;
      MATCH.manaNow = avail;
      let mode = "normal" as "normal" | "dash" | "impending";
      const srcTrick = () => {
        const s2 = withTreasures();
        if (!landTrick) return s2;
        const s3 = { ...s2 };
        for (const col of COLORS) s3[col] += 1;
        return s3;
      };
      if (!canAfford(effCost(c, me), avail, srcTrick())) {
        // Imminente (Overlord): costo ridotto, entra senza essere creatura.
        if (c.impending && canAfford(c.impending, avail, withTreasures()))
          mode = "impending";
        else continue;
      } else if (
        c.impending &&
        canAfford(c.impending, avail, withTreasures()) &&
        impendingBlink(me)
      )
        // Con Phelia/Flickerwisp pronti: Overlord imminente costa poco, fa
        // subito value (macina e riprende) e il blink lo fa tornare 5/5
        // con un altro "quando entra".
        mode = "impending";
      if (
        c.dash &&
        !second &&
        me.lands.length >= 2 &&
        canAfford(c.dash, avail, withTreasures()) &&
        safeAttack(c, opp)
      )
        mode = "dash";
      if (holdForProwess(c, me, opp)) continue;
      let s = spellScore(c, me, opp);
      // Overlord imminente presto (turno 2-3) dà un vantaggio enorme: prima
      // di Emperor e delle altre creature da 2-3 mana.
      if (mode === "impending")
        s *= impendingBlink(me) ? 1.25 : etbValue(c, opp) > 0 ? (me.lands.length <= 3 ? 1.3 : 1.1) : 0.85;
      if (mode === "dash") s += 5;
      if (s > bestScore) {
        bestScore = s;
        best = i;
        bestMode = mode;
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
            // Overlord con imminente costa {1}{B}: conta il costo ridotto.
            // Contano anche i Tesori (Ragavan).
            Math.min(c.cmc, c.impending?.cmc ?? c.cmc) <= manaLeft - reserved + me.treasures + 1 &&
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
    if (
      me.hand[best].flash &&
      !wispImpending(me.hand[best], me) &&
      !(!second && attackBlinkReady(me.hand[best], me, opp)) &&
      !(second && wispUntap(me.hand[best], me))
    ) {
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
        reserved += effCost(f, me).cmc;
        continue;
      }
      best = alt;
      bestMode = "normal" as typeof bestMode;
    }
    // La migliore va lanciata dopo il combattimento: tieni il mana per lei.
    if (
      !second &&
      bestMode !== "dash" &&
      betterInMain2(me.hand[best].spellSide ?? me.hand[best], opp, tm.landPlayed, me)
    )
      break;

    const picked = me.hand.splice(best, 1)[0];
    const spell = picked.spellSide ?? picked;
    const cost =
      bestMode === "dash"
        ? spell.dash!
        : bestMode === "impending"
          ? spell.impending!
          : effCost(spell, me);
    const lifePay = bestMode === "normal" ? effCost(spell, me).life : 0;
    if (lifePay > 0) {
      me.life -= lifePay;
      detail(log, `${me.name} paga ${lifePay} vita per il mana phyrexiano di ${spell.name}`);
    }
    // Flickerwisp con la terra: per lanciarlo si usa anche il mana tenuto, che
    // torna con la terra (bonusMana) e viene di nuovo riservato.
    let trickHold = 0;
    if (spell.tempExile?.lands && reserved > 0 && cost.cmc > manaLeft - reserved && cost.cmc <= manaLeft) {
      trickHold = cost.cmc - (manaLeft - reserved);
      reserved -= trickHold;
    }
    // Mana che manca (o colore che manca): si sacrificano Tesori.
    let sac = Math.max(0, cost.cmc - (manaLeft - reserved));
    if (sac === 0 && !canAfford(cost, manaLeft - reserved, src)) sac = 1;
    if (sac > 0) {
      me.treasures -= sac;
      me.leftTurn = MATCH.turn;
      manaLeft += sac;
      for (let k = 0; k < sac; k++) onSacrifice(me, opp, true, true, log);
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
    manaLeft -= cost.cmc;
    // Le terre usate non danno più il loro colore: con Snow-Covered Mountain
    // e Dalkovan Encampment c'è un solo {W}, non due Guide of Souls.
    for (const c of COLORS)
      src[c] = Math.max(0, Math.min(src[c] - (cost.pips[c] ?? 0), manaLeft));

    onCast(spell, me, opp, myColors, log);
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

    if (bestMode === "impending") {
      me.impending.push({ p: spell, n: spell.impending!.n });
      say(
        log,
        `${me.name} lancia ${spell.name} con imminente: ${spell.impending!.n} segnalini tempo, non è ancora una creatura`,
        [spell.name],
      );
      if (spell.millReturn) millReturn(spell, me, log);
      checkAscend(me, log);
      continue;
    }
    if (spell.meta?.xCounters || spell.meta?.xBurn || spell.meta?.xTokens) {
      MATCH.xPay = Math.max(0, manaLeft - reserved);
      manaLeft -= MATCH.xPay;
    }
    const before = new Set(me.creatures);
    resolve(spell, me, opp, myColors, log);
    MATCH.xPay = 0;
    if (spell.meta?.ritual) {
      me.bonusMana += spell.meta.ritual;
      src.R += spell.meta.ritual;
      say(log, `${me.name} lancia ${spell.name}: +${spell.meta.ritual} mana (tempesta ${stormCount(me)})`, [spell.name]);
    }
    const born = me.creatures.find((c) => c.p === spell && !before.has(c));
    if (born && bestMode === "dash") {
      born.sick = false;
      born.dashed = true;
      say(log, `${spell.name} è lanciata con scatto: rapidità, torna in mano a fine turno`, [
        spell.name,
      ]);
    } else if (born && !second) arenaHaste(me, opp, born, src, log);
    manaLeft += me.bonusMana;
    me.bonusMana = 0;
    if (trickHold) reserved += Math.min(trickHold, Math.max(0, manaLeft));
  }
  tm.left = manaLeft;
  tm.oppLeft = oppManaLeft;
  me.manaLeft = manaLeft;
  me.srcLeft = src;
}

// Una propria creatura entra: si attivano i trigger "ogni volta che una
// creatura che controlli entra" dei permanenti già in campo.
function allyEnters(me: Player, opp: Player, entering: Profile, log: Log) {
  // Regola delle leggende: con due permanenti leggendari con lo stesso nome
  // se ne tiene uno solo (qui quello che entra).
  if (entering.legendary) {
    const old = me.creatures.find((c) => c.p.name === entering.name);
    if (old) {
      me.creatures.splice(me.creatures.indexOf(old), 1);
      say(log, `Regola delle leggende: ${me.name} tiene il nuovo ${entering.name}, l'altro va al cimitero`, [
        entering.name,
      ]);
      creaturesLeave(me, [old], log);
    }
  }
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
// Mana speso fuori dalla fase principale (risposte, lampo, blink): le fonti
// di colore non possono superare il mana rimasto.
function spendMana(p: Player, n: number) {
  p.manaLeft -= n;
  if (!p.srcLeft) return;
  const s2 = { ...p.srcLeft };
  for (const c of COLORS) s2[c] = Math.max(0, Math.min(s2[c], p.manaLeft));
  p.srcLeft = s2;
}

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
  why = MATCH.active === def
    ? `${def.name} risponde:`
    : `Nel turno di ${(MATCH.active ?? att).name}, ${def.name} risponde:`,
): boolean {
  if (pw(threat) + tg(threat) < 3 && etbValue(threat.p) <= 0 && !flies(threat))
    return false;
  if (!canCastNow(def)) {
    // Solo creature (Ranger-Captain): Solitude evocata si può ancora.
    return tryPitch(def, att, threat, log, why);
  }
  const i = def.hand.findIndex((c) => instantRemoval(c) && canRemove(c, def, threat));
  if (i < 0 || !instantMana(def, def.hand[i], log))
    return tryPitch(def, att, threat, log, why);
  const spell = def.hand.splice(i, 1)[0];
  spendMana(def, spell.cmc);
  say(log, why);
  MATCH.prefer = threat;
  effects(spell, def, att, log);
  MATCH.prefer = null;
  toGraveyard(def, [spell], log);
  return true;
}

// Rispondendo a una creatura appena lanciata la rimozione va sulla minaccia
// peggiore tra quelle in campo, non per forza su quella nuova (Fatal Push su
// Ragavan già in campo invece che su Guide of Souls appena lanciata).
function bestReactTarget(def: Player, att: Player, entered: Creature): Creature {
  const spell = def.hand.find((c) => instantRemoval(c));
  if (!spell) return entered;
  let best = entered;
  for (const t of att.creatures)
    if (t !== best && canRemove(spell, def, t) && priorityThreat(t) > priorityThreat(best)) best = t;
  return best;
}

function tryPitch(
  def: Player,
  att: Player,
  threat: Creature,
  log: Log,
  why: string,
): boolean {
  const card = def.hand.find((c) => c.pitch && c.removal);
  if (!card) return false;
  // Con Fatal Push (o altra rimozione istantanea) che toglie la minaccia non
  // si spendono due carte per Solitude.
  if (pushCovers(def, att, threat)) return false;
  const combo = comboReady(def, att);
  // Ajani che sta per trasformarsi non si può aspettare: da planeswalker
  // Solitude non lo prende più.
  if (combo === "wait" && !MATCH.flipResponse) return false;
  if (!pitchWorthy(threat) && combo !== "go") return false;
  return pitchEvoke(def, att, card, log, threat, why);
}

// Una propria creatura stappata blocca e uccide la minaccia restando viva
// (Emperor of Bones 2/2 contro Ocelot Pride 1/1): Solitude non serve.
function blockerCovers(me: Player, t: Creature, tm?: TurnMana): boolean {
  if (pw(t) > 2 || flies(t)) return false;
  // Chi fa valore senza attaccare (si trasforma, dà energia, zittisce le
  // magie) va tolto comunque.
  if (t.p.catFlip || t.p.silenceOpp || t.p.attackEnergy || t.p.onAllyEnterEnergy || t.p.mobilize)
    return false;
  // Ocelot Pride fa pedine a fine turno se il suo controllore guadagna vita:
  // con Guide of Souls o legame vitale in campo è un motore, non un 1/1.
  if (
    t.p.phaseTrig.some((x) => x.token) &&
    t.owner.creatures.some((o) => o !== t && (o.p.lifelink || o.p.onAllyEnterEnergy))
  )
    return false;
  // Nella propria fase principale conta anche una creatura in mano che
  // possiamo lanciare ora (Emperor of Bones 2/2 contro Ocelot Pride): Solitude
  // resta per il turno avversario se serve davvero.
  const fromHand = tm
    ? me.hand
        .filter((c) => c.isCreature && !c.pitch && canAfford(c, tm.left, tm.src))
        .map((c) => newCreature(c, me, true))
    : [];
  return [...me.creatures, ...fromHand].some(
    (b) => !b.p.isPlaneswalker && b !== t && canBlock(b, t) && (() => {
      const d = duel(t, b);
      return d.aDies && !d.bDies;
    })(),
  );
}

// In mano c'è una rimozione istantanea che toglie questa creatura: Solitude
// evocata (due carte) non serve, a meno di rischiare di morire.
function pushCovers(me: Player, opp: Player, t: Creature): boolean {
  if (!me.hand.some((c) => instantRemoval(c) && canRemove(c, me, t))) return false;
  const dmg = opp.creatures.reduce((s, c) => s + pw(c), 0);
  return dmg * 2 < me.life;
}

// Solitude + Ephemerate: con un blink istantaneo in mano conviene evocare
// Solitude quando l'avversario ha almeno 2 creature da togliere: la prima con
// l'ingresso, la seconda con Ephemerate in risposta al sacrificio, e una terza
// col rimbalzo al proprio mantenimento (prima della pescata).
function comboBlink(me: Player): Profile | undefined {
  if (!me.hand.some((c) => c.pitch && c.removal)) return undefined;
  return me.hand.find((c) => c.blink && c.isInstant && !c.isCreature);
}
const comboTarget = (t: Creature) => pitchWorthy(t) || (!t.p.isToken && pw(t) >= 1);
function comboReady(me: Player, opp: Player): "go" | "wait" | null {
  const b = comboBlink(me);
  if (!b) return null;
  const ok = canAfford(b, me.manaLeft, me.srcLeft);
  if (ok && opp.creatures.filter(comboTarget).length >= 2) return "go";
  // Si aspetta il secondo pezzo (o il mana per Ephemerate) solo se non si
  // rischia troppo.
  const dmg = opp.creatures.reduce((s, c) => s + pw(c), 0);
  if (dmg * 3 >= me.life) return null;
  if (opp.creatures.some((t) => pw(t) + tg(t) >= 7 || t.plus >= 3)) return null;
  return "wait";
}

function flashStep(me: Player, opp: Player, myColors: Color[], log: Log) {
  // Nel turno di chi ha Voice of Victory non si lancia niente.
  if (!canCastNow(me, true)) return;
  // Rimozioni istantanee rimaste: a fine turno sulle creature avversarie.
  while (opp.creatures.length > 0 && canCastNow(me)) {
    const i = me.hand.findIndex(
      (c) => instantRemoval(c) && opp.creatures.some((t) => canRemove(c, me, t)),
    );
    if (i < 0 || !instantMana(me, me.hand[i], log)) break;
    const spell = me.hand.splice(i, 1)[0];
    spendMana(me, spell.cmc);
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
      (c) =>
        c.flash &&
        canAfford(effCost(c, me), me.manaLeft, me.srcLeft) &&
        !(c.meta?.xCounters && me.manaLeft - effCost(c, me).cmc < 2) &&
        !(c.legendary && me.creatures.some((x) => x.p.name === c.name)),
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
    spendMana(me, effCost(spell, me).cmc);
    if (spell.meta?.xCounters) {
      MATCH.xPay = Math.max(0, me.manaLeft);
      spendMana(me, MATCH.xPay);
    }
    say(log, `Fine turno di ${opp.name}, ${me.name} ha mana stappato:`);
    resolve(spell, me, opp, myColors, log);
    MATCH.xPay = 0;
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
  for (const l of me.lands) for (const c of landColors(l)) current.add(c);
  const needed = new Set<Color>();
  for (const c of me.hand)
    if (!c.isLand)
      for (const col of COLORS) if ((c.pips[col] ?? 0) > 0) needed.add(col);
  const landScore = (c: Profile, tapped: boolean) => {
    let add = 0;
    for (const col of c.producedMana)
      if (!current.has(col) && needed.has(col)) add++;
    // Bifronte con retro terra: meglio tenerla come magia se ci sono altre
    // terre o abbastanza terre in campo.
    const mdfc = c.spellSide
      ? me.lands.length >= 4 && c.spellSide.cmc <= me.lands.length + 1
        ? -20
        : -2.5
      : 0;
    const tron =
      c.meta?.tron && !me.lands.some((l) => (l.card?.subtypes ?? []).join() === (c.subtypes ?? []).join())
        ? 4
        : 0;
    return add * 3 + (tapped ? 0 : 1) + c.producedMana.length * 0.1 + mdfc + tron;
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
              c.fetch.tapped || willTap(me, me.library[fi]),
            ) + 0.05
          : -5;
    } else score = landScore(c, willTap(me, c));
    if (c.spellSide && score < -10) continue;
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
      basic: false,
      types: [],
      card: land,
    });
    say(
      log,
      `${me.name} gioca ${land.name}${bestFetch < 0 ? " (nessuna terra da cercare)" : ""}`,
      [land.name],
    );
    return true;
  }
  const untap = me.statics.some((s) => s.meta?.untappedLands);
  const shock = !untap && shockPays(me, opp, land);
  const tapped = !untap && (willTap(me, land) || (land.shockLife > 0 && !shock));
  if (shock) me.life -= land.shockLife;
  me.lands.push({
    colors: land.producedMana,
    enteredTapped: tapped,
    enteredThisTurn: true,
    basic: land.basic,
    types: land.landTypes,
    card: land,
  });
  say(
    log,
    `${me.name} gioca ${land.name}${tapped ? " (tappata)" : ""}${shock ? ` (paga ${land.shockLife} vita per averla stappata)` : ""}`,
    [land.name],
  );
  if (land.surveil > 0) surveil(me, land, log);
  if (land.meta?.sacTwoLands) sacTwoLands(me, land, log);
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
  if (moon()) return null; // sotto Blood Moon la fetch è una Montagna
  const li = me.lands.findIndex((l) => l.fetch);
  if (li < 0) return null;
  const f = me.lands[li].fetch!;
  const current = new Set<Color>();
  for (const l of me.lands) for (const c of landColors(l)) current.add(c);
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
        !willTap(me, c) &&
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
    f.fetch!.tapped || willTap(me, found) || (found.shockLife > 0 && !shock);
  toGraveyard(me, [f], log);
  me.leftTurn = MATCH.turn;
  me.lands[li] = {
    colors: found.producedMana,
    enteredTapped: tapped,
    enteredThisTurn: true,
    basic: found.basic,
    types: found.landTypes,
    card: found,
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
// Mana tenuto aperto per il turno avversario: rimozione istantanea (Fatal
// Push), blink con Solitude (Ephemerate), adattarsi di Emperor of Bones.
// Usato dalla fase principale e per decidere se pagare vita per una terra
// stappata (shockPays).
function holdPlan(
  me: Player,
  opp: Player,
  manaLeft: number,
): { push?: Profile; blink?: Profile; reserved: number } {
  let reserved = 0;
  let held: Profile | undefined;
  // Voice of Victory (o simili) in campo avversario: nel suo turno non si
  // possono lanciare magie, quindi non si tiene mana per Push/Ephemerate
  // (resta solo l'adattarsi di Emperor, che è un'abilità).
  if (opp.creatures.some((c) => c.p.silenceOpp)) {
    const empRes = emperorReserve(me, opp);
    return { reserved: empRes > 0 && manaLeft >= empRes ? empRes : 0 };
  }
  // Con una rimozione istantanea in mano si tiene aperto il suo mana per il
  // turno avversario (se c'è già una minaccia o il mana non è poco).
  // Il mana conta anche una fetch ancora da sacrificare: al turno 1 in pescata
  // contro Ragavan si tiene Fatal Push invece di sacrificare la fetch per
  // Thoughtseize. Se c'è una minaccia si tiene la rimozione che la toglie.
  const fetchMana = !moon() && me.lands.some((l) => l.fetch) ? 1 : 0;
  const potential = manaLeft + fetchMana;
  const threats = opp.creatures;
  // Le carte esiliate da Ragavan si lanciano solo in questo turno: non si
  // tiene il mana per loro.
  const removals = me.hand.filter((c) => instantRemoval(c) && !me.exiled.includes(c));
  const push =
    removals.find((c) => c.cmc <= potential && threats.some((t) => canRemove(c, me, t))) ??
    removals[0];
  // Un imminente con valore all'ingresso (Overlord a {1}{B}: macina e
  // riprende) che usa tutto il mana vale più di tenere Push per una pedina o
  // una creatura senza abilità: si tiene Push solo contro una minaccia vera.
  const bigThreat = !!push && threats.some((t) => canRemove(push, me, t) && priorityThreat(t) >= 5);
  const proactive = me.hand.some(
    (c) => c.impending && etbValue(c, opp) > 0 && c.impending.cmc <= potential && c.impending.cmc > potential - (push?.cmc ?? 0),
  );
  if (
    push &&
    !(proactive && !bigThreat) &&
    (threats.some((t) => canRemove(push, me, t)) || potential >= 2) &&
    potential >= push.cmc
  ) {
    held = push;
    reserved += push.cmc;
  }
  // Emperor of Bones con Solitude (o simili) esiliata: 2 mana per adattarsi
  // a fine turno avversario.
  // Solitude + Ephemerate in mano: si tiene il mana del blink.
  const cb = comboBlink(me);
  let blink: Profile | undefined;
  if (cb && manaLeft - reserved >= cb.cmc) {
    blink = cb;
    reserved += cb.cmc;
  }
  const empRes = emperorReserve(me, opp);
  if (empRes > 0 && manaLeft - reserved >= empRes) reserved += empRes;
  return { push: held, blink, reserved };
}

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
  // Guide of Souls + Ocelot Pride al turno 2). Il mana tenuto aperto per il
  // turno avversario (Fatal Push, Ephemerate con Solitude) conta una volta
  // sola: se le altre terre bastano a tenerlo, pagare vita non serve (Witch-
  // Blessed Meadow stappata al turno 3 e poi niente lanciato perché i 3 mana
  // erano Recruiter da 3 ma uno andava tenuto per Ephemerate).
  const plan = holdPlan(me, opp, total + 1);
  const main = useful.filter((c) => c !== plan.push && c !== plan.blink);
  const R = plan.reserved;
  const value = (n: number, sr: Record<Color, number>) =>
    castValue(main, Math.max(0, n - R), sr) + Math.min(R, n);
  return value(total + 1, src2) > value(total, src);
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
  for (const c of [...cards].sort((a, b) => b.cmc - a.cmc)) {
    if (canAfford(c, left, src)) {
      left -= c.cmc;
      used += c.cmc;
    } else if (c.impending && canAfford(c.impending, left, src)) {
      // Overlord con imminente ({1}{B}): pagare 3 vita per Boggart Bog
      // stappata al turno 2 vale la pena se così lo si lancia.
      left -= c.impending.cmc;
      used += c.impending.cmc;
    }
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
  const ms = metaScore(c, me, opp);
  if (ms !== undefined) return ms;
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
  if (c.bloodMoon) {
    // Conviene se l'avversario ha molte terre non base e a noi restano i
    // colori che servono (le nostre non base diventano Montagne).
    const nb = (p: Player) => p.lands.filter((l) => !l.basic).length;
    const keep = new Set<Color>(["R"]);
    for (const l of me.lands) if (l.basic) for (const x of l.colors) keep.add(x);
    const lost = me.hand.some(
      (x) => !x.isLand && COLORS.some((col) => (x.pips[col] ?? 0) > 0 && !keep.has(col)),
    );
    const v = nb(opp) * 9 - (lost ? 12 : nb(me) * 2);
    return nb(opp) >= 2 && v > 0 ? 35 + v : 0;
  }
  if (c.sacDamage) return me.creatures.length >= 2 ? 45 : 18;
  if (c.removal)
    return opp.creatures.some((t) => canRemove(c, me, t)) ? 70 + biggest(opp) : 0;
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
      // Emperor of Bones rende quando può subito adattarsi e rianimare (turno
      // 4: lancio + {1}{B}); prima vale meno di un Overlord imminente.
      (c.emperor && me.lands.length < c.cmc + 2 ? -8 : 0) +
      (wispImpending(c, me) ? 25 : 0) +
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
    !!spell.meta?.bigCast ||
    spell.isCreature ||
    spell.boardwipe ||
    spell.removal ||
    spell.draw >= 2 ||
    spell.cmc >= 4
  );
}
function counterCost(opp: Player): number {
  void opp;
  return MATCH.counterPaid;
}
// Il counter può bersagliare questa magia?
function counterOk(c: Profile, spell: Profile): boolean {
  switch (c.meta?.counterKind) {
    case "noncreature": return !spell.isCreature;
    case "creature": return spell.isCreature;
    case "instSorc": return spell.isSpell && !spell.isCreature;
    case "instant": return spell.isInstant && !spell.isCreature;
    case "mv1": return spell.cmc === 1;
  }
  return true;
}
// Si paga una carta per neutralizzare gratis solo le magie che contano.
function worthPitch(spell: Profile): boolean {
  return spell.cmc >= 3 || !!spell.meta?.bigCast || spell.boardwipe;
}
function tryOppCounter(
  opp: Player,
  src: Record<Color, number>,
  manaLeft: number,
  _spell: Profile,
): boolean {
  if (!canCastNow(opp)) return false;
  MATCH.counterPaid = 0;
  const idx = opp.hand.findIndex(
    (x) => x.counter && counterOk(x, _spell) && canAfford(x, manaLeft, src),
  );
  if (idx === -1) {
    // Force of Will / Force of Negation: gratis esiliando una carta blu.
    const pi = opp.hand.findIndex(
      (x) => x.counter && x.meta?.pitchCounter && counterOk(x, _spell) && worthPitch(_spell) &&
        opp.hand.some((y) => y !== x && (y.colors ?? []).includes("U")),
    );
    if (pi === -1) return false;
    const f = opp.hand.splice(pi, 1)[0];
    const bi = opp.hand
      .map((y, i) => ({ y, i }))
      .filter(({ y }) => (y.colors ?? []).includes("U"))
      .sort((a, b) => Number(!!a.y.counter) - Number(!!b.y.counter) || a.y.cmc - b.y.cmc)[0].i;
    opp.hand.splice(bi, 1);
    if (f.meta!.pitchCounter === "always") opp.life -= 1;
    opp.graveyard.push(f);
    return true;
  }
  MATCH.counterPaid = opp.hand[idx].cmc;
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
  if (spell.types.includes("artifact")) artifactEnters(me, spell, log);
  if (spell.meta?.livingEnd) return livingEnd(me, opp, spell, log);
  if (spell.meta?.wish) return wishFor(me, spell, log);
  if (spell.meta?.pastInFlames) pastInFlames(me, spell, log);
  if (spell.meta?.imprint) imprint(me, spell, log);
  // Effetti di mana (ramp).
  if (spell.manaAbility?.kind === "permanent") {
    me.manaPerms.push({
      colors: spell.manaAbility.colors,
      amount: spell.manaAbility.amount,
      sick: spell.manaAbility.isCreature,
      art: spell.types.includes("artifact"),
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
    if (me.creatures.includes(entered)) reactRemoval(opp, me, bestReactTarget(opp, me, entered), log);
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
    say(
      log,
      `${me.name} lancia ${spell.name}${spell.bloodMoon ? ": le terre non base diventano Montagne" : ""}`,
      [spell.name],
    );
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
  if (p.meta?.chooseOne && !p.meta.modeChosen) return effects(pickMode(p, me, opp), me, opp, log, self);
  if (p.meta?.metalcraft && artCount(me) >= 3) return effects({ ...p, burn: p.meta.metalcraft, meta: { ...p.meta, metalcraft: undefined } }, me, opp, log, self);
  const who = self
    ? `${me.name}: ${p.name} entra e`
    : `${me.name} lancia ${p.name}:`;
  let pendingTokens = 0;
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
      if (!saveWithBlink(opp, me, target, p, log) && !bombard(opp, me, target, log)) {
        opp.creatures.splice(opp.creatures.indexOf(target), 1);
        say(
          log,
          `${who} paga ${n} energia, ${n} danni uccidono ${target.p.name} (energia ${me.energy})`,
          [p.name, target.p.name],
        );
        creaturesLeave(opp, [target], log);
      }
    }
  } else if (p.scaledDamage) {
    // Thraben Charm: danni = 2 × creature che controlli, oppure distrugge un
    // incantesimo se non c'è una creatura da uccidere.
    const n = p.scaledDamage * me.creatures.length;
    const t = opp.creatures
      .filter((c) => n > 0 && tg(c) - c.damage <= n)
      .sort((a, b) => threatOf(b.p, opp) - threatOf(a.p, opp))[0];
    const tt = MATCH.prefer && opp.creatures.includes(MATCH.prefer) && tg(MATCH.prefer) - MATCH.prefer.damage <= n ? MATCH.prefer : t;
    if (tt) {
      if (!saveWithBlink(opp, me, tt, p, log) && !bombard(opp, me, tt, log)) {
        opp.creatures.splice(opp.creatures.indexOf(tt), 1);
        say(log, `${who} ${n} danni uccidono ${tt.p.name}`, [p.name, tt.p.name]);
        creaturesLeave(opp, [tt], log);
      }
    } else if (p.destroyEnch) destroyEnchantment(p, me, opp, log);
  } else if (p.removal && opp.creatures.length > 0) {
    // colpisci la miglior creatura avversaria
    // (o quella scelta da chi risponde, es. l'attaccante)
    const ok = opp.creatures.filter(
      (c) => canRemove(p, me, c) && !(self && c === self),
    );
    let target =
      MATCH.prefer && ok.includes(MATCH.prefer) ? MATCH.prefer : undefined;
    if (!target)
      target = ok.sort(
        (a, b) =>
          pw(b) + tg(b) + (b.p.onHit ? 3 : 0) - (pw(a) + tg(a) + (a.p.onHit ? 3 : 0)),
      )[0];
    if (!target) {
      if (p.removalMv)
        say(log, `${who} nessun bersaglio con valore di mana abbastanza basso`, [p.name]);
    } else if (!saveWithBlink(opp, me, target, p, log)) {
      // Con Goblin Bombardment la creatura si sacrifica in risposta.
      if (!bombard(opp, me, target, log)) {
        opp.creatures.splice(opp.creatures.indexOf(target), 1);
        if (p.meta?.bounce) {
          if (!target.p.isToken) opp.hand.push(target.vehicleOf ?? target.p);
          say(log, `${who} fa tornare in mano ${target.p.name}`, [p.name, target.p.name]);
        } else {
          say(log, `${who} rimuove ${target.p.name}`, [p.name, target.p.name]);
          if (p.removalLife && pw(target) > 0) {
            gainLife(opp, pw(target));
            say(log, `${opp.name} guadagna ${pw(target)} vita (${p.name}, vita ${opp.life})`);
          }
          creaturesLeave(opp, [target], log, p.exiles);
        }
      }
    }
  } else if (p.destroyEnch) {
    destroyEnchantment(p, me, opp, log);
  }
  if (p.makeToken) makeTokens(me, opp, p.makeToken, log, p.name);
  if (self && p.modal) modalTrigger(p, me, opp, log);
  if (self && p.millReturn) millReturn(p, me, log);
  if (p.burn > 0) {
    // Il burn può uccidere una creatura avversaria invece di andare in faccia,
    // se non è già letale e c'è un bersaglio che vale la pena.
    const ti = bestBurnTarget(opp, p.burn);
    if (opp.life > p.burn && ti >= 0 && bombard(opp, me, opp.creatures[ti], log)) {
      // sacrificata in risposta (Goblin Bombardment): il burn va a vuoto
    } else if (opp.life > p.burn && ti >= 0) {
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
      // Imparare: si scarta solo un Veicolo da rianimare o una terra di troppo.
      if (p.meta?.optLoot && !me.hand.some((c) => (c.meta?.vehicle && reanimatorDeck(me)) || (c.isLand && lands + me.lands.length > 5)))
        break;
      let wi = 0;
      const score = (c: Profile) =>
        c.gyBestow ? -50 : c.meta?.vehicle && c.cmc >= 6 && reanimatorDeck(me) ? -60 : bottomScore(c, lands);
      for (let i = 1; i < me.hand.length; i++)
        if (score(me.hand[i]) < score(me.hand[wi])) wi = i;
      gone.push(...me.hand.splice(wi, 1));
    }
    if (p.rummageTokens) {
      const n = gone.filter((c) => !c.isLand).length;
      if (n > 0) pendingTokens = n;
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
    const got: string[] = [];
    for (let k = 0; k < p.draw; k++) if (draw(me)) got.push(me.hand[me.hand.length - 1].name);
    say(
      log,
      `${me.name} pesca ${got.length === 1 ? "una carta" : `${got.length} carte`} con ${p.name}${got.length ? `: ${got.join(", ")}` : ""}`,
      [p.name, ...got],
    );
  }
  if (pendingTokens > 0 && p.rummageTokens)
    makeTokens(me, opp, p.rummageTokens, log, p.name, pendingTokens);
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
      // La minaccia più pericolosa, meglio se la nostra mano non ha già una
      // risposta (con Fatal Push in mano si lascia Ragavan e si prende Ajani).
      // Senza risposta né bloccanti, chi colpisce presto (Ragavan) va tolto
      // per primo: ogni colpo gli dà carte e tesori.
      const c = opp.hand[i];
      let sc = threatOf(c, opp) * answerFactor(me, c);
      if (c.onHit && !canAnswer(me, c) && me.creatures.length === 0) sc += 6;
      if (sc > bs) {
        bs = sc;
        bi = i;
      }
    }
    if (bi >= 0) {
      const seen = opp.hand.map((c) => c.name).join(", ");
      const lost = opp.hand.splice(bi, 1)[0];
      if (!p.exiles) toGraveyard(opp, [lost], log);
      say(log, `${p.name}: ${opp.name} perde ${lost.name} dalla mano (mano vista: ${seen})`, [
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
  metaEffects(p, me, opp, log, self);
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
// Quanto vale una creatura per le sue abilità (oltre a forza/costituzione).
function profileThreat(p: Profile): number {
  let v = 0;
  if (p.catFlip) v += 8;
  if (p.onHit) v += 7;
  if (p.silenceOpp) v += 7;
  if (p.attackEnergy || p.onAllyEnterEnergy) v += 5;
  if (p.ascend || p.phaseTrig.some((x) => x.token)) v += 5;
  if (p.modal || p.mobilize || p.millReturn) v += 4;
  if (p.prowess || p.lifelink || p.flying) v += 3;
  return v;
}

function threatOf(c: Profile, owner: Player): number {
  let v = Math.min(c.cmc, 6);
  if (c.removal || c.boardwipe || c.counter) v += 4;
  if (c.isCreature) v += (c.power + c.toughness) / 3 + etbValue(c) + profileThreat(c);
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
  if (c.makeToken) v += (c.makeToken.n * (c.makeToken.power + c.makeToken.toughness)) / 2;
  if (c.modal) v += 3;
  if (c.millReturn) v += 3;
  if (c.rummageTokens) v += 2;
  if (c.destroyEnch && opp)
    v += opp.statics.some((x) => x.types.includes("enchantment") || x.types.includes("artifact")) || opp.impending.length ? 6 : 0;
  return v;
}

// Flickerwisp in mano con un proprio permanente imminente (Overlord): va
// lanciato nella propria fase principale, così l'Overlord rientra a fine
// turno come creatura 5/5 e rifà il suo "quando entra".
// Dopo il combattimento: Flickerwisp fa rientrare stappata (a fine turno) una
// creatura propria che ha attaccato e ha un "quando entra" (Overlord).
function wispUntap(c: Profile, me: Player): boolean {
  return (
    !!c.isCreature &&
    !!c.tempExile?.creatures &&
    !c.attackTempExile &&
    me.creatures.some((x) => x.tapped && wispWorth(x))
  );
}

function wispImpending(c: Profile, me: Player): boolean {
  return !!c.isCreature && !!c.tempExile?.others && me.impending.some((im) => im.p.isCreature);
}

// Creatura con un "quando entra" da rifare (Flickerwisp) e in campo una
// creatura pronta ad attaccare che la fa uscire e rientrare quando attacca
// (Phelia): va lanciata prima del combattimento, così Phelia la esilia,
// rientra a fine turno (esiliando una terra avversaria per tutto il suo
// turno) e Phelia prende il segnalino +1/+1.
function attackBlinkReady(c: Profile, me: Player, opp: Player): boolean {
  if (!c.isCreature || c.isPlaneswalker || etbValue(c, opp) <= 0) return false;
  return me.creatures.some(
    (x) => x.p.attackTempExile?.creatures && !x.sick && !x.tapped && pw(x) > 0 && x.p !== c,
  );
}

// C'è un modo di far uscire e rientrare un permanente non creatura (Overlord
// imminente): Phelia in campo o Flickerwisp/Phelia in mano.
function impendingBlink(me: Player): boolean {
  return (
    me.creatures.some((c) => c.p.attackTempExile?.others) ||
    me.hand.some((c) => c.isCreature && (c.tempExile?.others || c.attackTempExile?.others))
  );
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
    if (c.stolen) continue; // tornerebbe all'avversario
    // Rianimata da Emperor of Bones: il blink la salva dal sacrificio.
    const v = etbValue(c.p, opp) + (c.leavesAtEnd ? pw(c) + tg(c) + 2 : 0);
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
  me.leftTurn = MATCH.turn;
  // Rianimata da Emperor of Bones con una carta avversaria: torna al
  // proprietario. Una propria invece rientra senza segnalino finalità e resta.
  if (c.stolen) [me, opp] = [opp, me];
  else if (c.leavesAtEnd)
    say(log, `${c.p.name} rientra come nuovo oggetto: niente più segnalino finalità, resta in campo`, [c.p.name]);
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
  /** Permanente non creatura (Blood Moon, Goblin Bombardment). */
  perm?: Profile;
  /** Phelia: +1/+1 se il permanente torna sotto il controllo di chi l'ha esiliato. */
  bonusTo?: Creature;
  /** Numero del mezzo-turno nella cui sottofase finale torna. */
  at: number;
}
// Stato della partita in corso (le partite si giocano una alla volta).
const MATCH = {
  /** Mana ancora disponibile nella fase principale in corso (per i rituali). */
  manaNow: 0,
  /** Mana rimasto per la seconda fase principale durante il proprio combattimento (-1 fuori). */
  combatMana: -1,
  /** Mana pagato per l'ultimo counter (0 = gratis). */
  counterPaid: 0,
  /** Mana speso per X (Wan Shi Tong, Guiding Hydra, Traumatic Critique). */
  xPay: 0,
  turn: 0,
  inEnd: false,
  pending: [] as Pending[],
  /** Bersaglio scelto per una rimozione in risposta (null = la migliore). */
  prefer: null as Creature | null,
  /** Giocatore di turno e giocatori della partita. */
  active: null as Player | null,
  players: [] as Player[],
  /** Si sta già rispondendo a un trigger di trasformazione (niente ricorsione). */
  flipResponse: false,
};

// Blood Moon in campo: le terre non base sono Montagne.
const moon = () =>
  MATCH.players.some((p) => p.statics.some((s) => s.bloodMoon));
const landColors = (l: Land): Color[] =>
  moon() && !l.basic ? ["R"] : l.colors;
const landTypes = (l: Land): string[] =>
  moon() && !l.basic ? ["mountain"] : (l.types ?? []);

// Può lanciare una magia adesso? "I tuoi avversari non possono lanciare
// magie durante il tuo turno" (Voice of Victory), Ranger-Captain sacrificato.
function canCastNow(p: Player, creatureSpell = false): boolean {
  if (!creatureSpell && p.noncreatureLock === MATCH.turn) return false;
  if (p.silencedTurn === MATCH.turn) return false;
  const a = MATCH.active;
  if (!a || a === p) return true;
  return !a.creatures.some((c) => c.p.silenceOpp || c.p.meta?.sorceryOpp);
}

// La terra entra tappata? (anche "unless you control a Mountain")
function willTap(me: Player, c: Profile): boolean {
  if (c.entersTapped) return true;
  const u = c.tappedUnless;
  if (!u) return false;
  if (u.maxOtherLands >= 0) return me.lands.length > u.maxOtherLands;
  return !me.lands.some((l) => landTypes(l).some((t) => u.types.includes(t)));
}

const isCat = (c: Creature) => !!c.p.subtypes?.includes("cat");
const isRed = (p: Profile) => !!p.colors?.includes("R");

// Crea pedine (anche tappate e attaccanti, es. mobilitare).
function makeTokens(
  owner: Player,
  foe: Player,
  t: TokenSpec,
  log: Log,
  src: string,
  n = t.n,
  attacking = false,
): Creature[] {
  if (n <= 0) return [];
  const tp = tokenProfile(t.name, t.power, t.toughness, t.flying, t.lifelink);
  tp.subtypes = t.subtypes;
  tp.colors = t.colors;
  const out: Creature[] = [];
  for (let k = 0; k < n; k++) {
    allyEnters(owner, foe, tp, log);
    const c = newCreature(tp, owner, true);
    if (attacking) {
      c.tapped = true;
      c.sacAtEnd = true;
    }
    owner.creatures.push(c);
    out.push(c);
  }
  say(
    log,
    `${src}: ${owner.name} crea ${n > 1 ? `${n} ` : ""}${t.name} ${t.power}/${t.toughness}${attacking ? " tappate e attaccanti" : ""}`,
    [src],
  );
  return out;
}

// Goblin Bombardment: sacrifica una creatura per N danni (a una creatura
// avversaria che conta e che muore, altrimenti all'avversario).
function bombard(owner: Player, foe: Player, c: Creature, log: Log): boolean {
  const src = owner.statics.find((s) => s.sacDamage);
  if (!src || !owner.creatures.includes(c)) return false;
  const dmg = src.sacDamage!;
  owner.creatures.splice(owner.creatures.indexOf(c), 1);
  const t = foe.creatures
    .filter(
      (x) =>
        tg(x) - x.damage <= dmg &&
        (pw(x) >= 2 || x.p.lifelink || !!x.p.onHit || etbValue(x.p) > 2),
    )
    .sort((a, b) => threatOf(b.p, foe) - threatOf(a.p, foe))[0];
  if (t && foe.life > dmg * 2) {
    foe.creatures.splice(foe.creatures.indexOf(t), 1);
    say(
      log,
      `${owner.name} sacrifica ${c.p.name} a ${src.name}: ${dmg} danno uccide ${t.p.name}`,
      [src.name, c.p.name, t.p.name],
    );
    creaturesLeave(foe, [t], log);
  } else {
    foe.life -= dmg;
    say(
      log,
      `${owner.name} sacrifica ${c.p.name} a ${src.name}: ${dmg} danno a ${foe.name} (vita ${foe.life})`,
      [src.name, c.p.name],
    );
  }
  creaturesLeave(owner, [c], log);
  return true;
}

// Bombardment letale: se le creature bastano a finire l'avversario.
function bombardLethal(me: Player, opp: Player, log: Log) {
  const src = me.statics.find((s) => s.sacDamage);
  if (!src || opp.life <= 0) return;
  if (me.creatures.length * src.sacDamage! < opp.life) return;
  while (opp.life > 0 && me.creatures.length > 0) {
    const c = [...me.creatures].sort((a, b) => pw(a) + tg(a) - (pw(b) + tg(b)))[0];
    me.creatures.splice(me.creatures.indexOf(c), 1);
    opp.life -= src.sacDamage!;
    say(
      log,
      `${me.name} sacrifica ${c.p.name} a ${src.name}: ${src.sacDamage} danno a ${opp.name} (vita ${opp.life})`,
      [src.name, c.p.name],
    );
    creaturesLeave(me, [c], log);
  }
}

// Una rimozione può colpire questa creatura? (Fatal Push: valore di mana,
// con rivolta se un tuo permanente ha lasciato il campo in questo turno)
function canRemove(spell: Profile, caster: Player, t: Creature): boolean {
  const left = tg(t) - t.damage;
  if (spell.scaledDamage && left > spell.scaledDamage * caster.creatures.length)
    return false;
  if (spell.energyDamage && left > caster.energy + spell.energy) return false;
  const dr = spell.meta?.dmgRemoval;
  if (dr && left > (gyTypes([caster]) >= 4 || caster.graveyard.filter((x) => x.isSpell).length >= 2 ? dr.delirium : dr.n)) return false;
  if (spell.meta?.monoOnly && (t.p.colors ?? []).length !== 1) return false;
  if (spell.meta?.nonOutlaw && (t.p.subtypes ?? []).some((x) => OUTLAWS.has(x))) return false;
  if (spell.meta?.nonLegendary && t.p.legendary) return false;
  if (spell.meta?.nonBlack && (t.p.colors ?? []).includes("B")) return false;
  if (spell.meta?.fight) {
    const f = spell.meta.fight === "self" ? spell.power : Math.max(0, ...caster.creatures.map((c) => pw(c)));
    if (left > f) return false;
  }
  const r = spell.removalMv;
  if (!r) return true;
  const max = caster.leftTurn === MATCH.turn ? r.revolt : r.mv;
  return t.p.cmc <= max;
}

// "Quando entra o attacca, scegli uno" (Captain Kirk).
function modalTrigger(
  src: Profile,
  me: Player,
  opp: Player,
  log: Log,
  attackers?: Creature[],
) {
  const m = src.modal!;
  const all = m.allIfEmpty && me.hand.length === 0;
  const lands = countLands(me.hand);
  const pick = {
    loot: all || (!attackers && m.loot && lands >= 2 && me.lands.length >= 4),
    pump: all || (!!attackers && m.teamPump > 0 && attackers.length >= 3),
    token: false,
  };
  pick.token = all || (!pick.loot && !pick.pump);
  if (pick.loot && m.loot && me.hand.length > 0) {
    let wi = 0;
    for (let i = 1; i < me.hand.length; i++)
      if (bottomScore(me.hand[i], lands) < bottomScore(me.hand[wi], lands)) wi = i;
    const gone = me.hand.splice(wi, 1);
    toGraveyard(me, gone, log);
    draw(me);
    say(log, `${src.name}: ${me.name} scarta ${gone[0].name} e pesca`, [src.name]);
  }
  if (pick.token && m.token) makeTokens(me, opp, m.token, log, src.name);
  if (pick.pump && m.teamPump > 0) {
    for (const c of me.creatures) c.pump += m.teamPump;
    say(log, `${src.name}: le creature di ${me.name} prendono +${m.teamPump}/+0`, [src.name]);
  }
}

// "Quando entra o attacca: macina N, poi riprendi una creatura" (Overlord).
function millReturn(src: Profile, me: Player, log: Log) {
  millCards(me, src, src.millReturn!, log);
  // Anche le bifronti creatura // terra (Witch Enchanter): nel cimitero sono
  // carte creatura, e ripresa in mano può servire come terra se ne mancano.
  const front = (c: Profile) => c.spellSide ?? c;
  const value = (c: Profile) => {
    const f = front(c);
    let v = etbValue(f) * 2 + f.power + f.cmc;
    if (c.spellSide && c.isLand) v += me.lands.length + countLands(me.hand) < 5 ? 8 : 2;
    // Attaccando: Flickerwisp ripreso ora si lancia dopo il combattimento e fa
    // rientrare stappato l'Overlord, che riprende un'altra carta (Solitude).
    if (
      MATCH.combatMana >= f.cmc &&
      MATCH.active === me &&
      f.tempExile?.creatures &&
      !f.attackTempExile &&
      !me.hand.some((x) => x.tempExile?.creatures && x.isCreature) &&
      me.creatures.some((x) => x.tapped && wispWorth(x))
    )
      v += 30;
    return v;
  };
  const best = me.graveyard
    .filter((c) => front(c).isCreature && !c.isToken && !front(c).subtypes?.includes("avatar"))
    .sort((a, b) => value(b) - value(a))[0];
  if (!best) return;
  me.graveyard.splice(me.graveyard.indexOf(best), 1);
  me.hand.push(best);
  say(log, `${src.name}: ${me.name} riprende ${best.name} dal cimitero in mano`, [
    src.name,
    best.name,
  ]);
}

// Distrugge un incantesimo (o artefatto) avversario: prima quelli che pesano.
function destroyEnchantment(p: Profile, me: Player, opp: Player, log: Log): boolean {
  const ok = (x: Profile) =>
    x.types.includes("enchantment") || (p.destroyEnch!.artifacts && x.types.includes("artifact"));
  const val = (x: Profile) =>
    (x.bloodMoon ? 20 : 0) + (x.sacDamage ? 15 : 0) + x.cmc;
  const st = opp.statics.filter(ok).sort((a, b) => val(b) - val(a))[0];
  const im = opp.impending.find((x) => ok(x.p));
  const cr = opp.creatures.filter((c) => ok(c.p)).sort((a, b) => pw(b) + tg(b) - (pw(a) + tg(a)))[0];
  if (st && (!im || val(st) >= 10)) {
    opp.statics.splice(opp.statics.indexOf(st), 1);
    toGraveyard(opp, [st], log);
    opp.leftTurn = MATCH.turn;
    say(log, `${me.name}: ${p.name} distrugge ${st.name}`, [p.name, st.name]);
    return true;
  }
  if (im) {
    opp.impending.splice(opp.impending.indexOf(im), 1);
    toGraveyard(opp, [im.p], log);
    opp.leftTurn = MATCH.turn;
    say(log, `${me.name}: ${p.name} distrugge ${im.p.name}`, [p.name, im.p.name]);
    return true;
  }
  if (cr) {
    opp.creatures.splice(opp.creatures.indexOf(cr), 1);
    say(log, `${me.name}: ${p.name} distrugge ${cr.p.name}`, [p.name, cr.p.name]);
    creaturesLeave(opp, [cr], log);
    return true;
  }
  return false;
}

// Evoca una creatura esiliando una carta del suo colore (Solitude): il "quando
// entra" si risolve, poi va sacrificata (salvo un blink in risposta).
function pitchEvoke(
  me: Player,
  opp: Player,
  card: Profile,
  log: Log,
  target: Creature | null,
  why?: string,
): boolean {
  if (!canCastNow(me, true)) return false;
  // Un blink che si può pagare non si esilia: serve a tenere la creatura.
  // Anche una bifronte con retro terra del colore giusto (Witch Enchanter)
  // si può esiliare: con abbastanza terre è la carta che vale meno.
  const pitchOk = (c: Profile) =>
    c.isLand ? !!c.spellSide?.colors?.includes(card.pitch!) : !!c.colors?.includes(card.pitch!);
  const landsInHand = me.hand.filter((c) => c.isLand && !c.spellSide).length;
  const fodderValue = (c: Profile) => {
    if (c.isLand) return me.lands.length + landsInHand >= 4 ? 0 : 6;
    return (
      threatOf(c, me) +
      (c.blink ? (c.isInstant ? 50 : 3) : 0) + // Ephemerate serve per la combo
      (c.tutor ? 6 : 0) + // Recruiter: va a prendere un pezzo dal mazzo
      (c.tempExile ? 10 : 0) + // Flickerwisp: una delle carte chiave del blink
      (c.attackTempExile ? 5 : 0)
    );
  };
  const fodder = me.hand
    .filter(
      (c) =>
        c !== card &&
        pitchOk(c) &&
        !(c.blink && c.isInstant && canAfford(c, me.manaLeft, me.srcLeft)),
    )
    .sort((a, b) => fodderValue(a) - fodderValue(b))[0];
  if (!fodder) return false;
  me.hand.splice(me.hand.indexOf(card), 1);
  me.hand.splice(me.hand.indexOf(fodder), 1);
  if (why) say(log, why);
  say(log, `${me.name} evoca ${card.name} esiliando ${fodder.name} dalla mano`, [
    card.name,
    fodder.name,
  ]);
  allyEnters(me, opp, card, log);
  const self = newCreature(card, me, true);
  me.creatures.push(self);
  MATCH.prefer = target;
  effects(card, me, opp, log, self);
  MATCH.prefer = null;
  // Evocata: si sacrifica, a meno di farla uscire e rientrare in risposta.
  const bi = me.hand.findIndex(
    (c) => c.blink && c.isInstant && !c.isCreature && canAfford(c, me.manaLeft, me.srcLeft),
  );
  if (bi >= 0 && me.creatures.includes(self) && canCastNow(me)) {
    const b = me.hand.splice(bi, 1)[0];
    spendMana(me, b.cmc);
    say(log, `${me.name} risponde al sacrificio con ${b.name}: ${card.name} esce e rientra e resta in campo`, [
      b.name,
      card.name,
    ]);
    flicker(self, me, opp, log);
    if (b.rebound) me.rebound.push(b);
    else toGraveyard(me, [b], log);
    return true;
  }
  if (me.creatures.includes(self)) {
    me.creatures.splice(me.creatures.indexOf(self), 1);
    say(log, `${card.name} viene sacrificata (evocata)`, [card.name]);
    creaturesLeave(me, [self], log);
  }
  return true;
}

// Minaccia che vale una Solitude evocata (due carte per una).
const pitchWorthy = (t: Creature) =>
  pw(t) + tg(t) >= 5 ||
  flies(t) ||
  t.p.lifelink ||
  !!t.p.onHit ||
  !!t.p.catFlip ||
  !!t.p.silenceOpp ||
  !!t.p.attackEnergy ||
  t.plus >= 2;

// Ajani trasformato: +2 sui Gatti, oppure 0: pedina e danni.
function walkersStep(me: Player, opp: Player, log: Log) {
  for (const w of me.walkers) {
    const cats = me.creatures.filter(isCat);
    const red =
      me.creatures.some((c) => isRed(c.p)) || me.statics.some(isRed);
    const dmg = me.creatures.length + 1;
    const kill = opp.creatures
      .filter((c) => tg(c) - c.damage <= dmg)
      .sort((a, b) => threatOf(b.p, opp) - threatOf(a.p, opp))[0];
    const tok: TokenSpec = {
      n: 1,
      power: 2,
      toughness: 1,
      name: "Pedina Cat Warrior",
      subtypes: ["cat", "warrior"],
      flying: false,
      lifelink: false,
      colors: ["W"],
    };
    if (red && (opp.life <= dmg || kill || cats.length < 2)) {
      makeTokens(me, opp, tok, log, `${w.name} (0)`);
      if (red) {
        const n = me.creatures.length;
        if (kill && opp.life > n) {
          opp.creatures.splice(opp.creatures.indexOf(kill), 1);
          say(log, `${w.name}: ${n} danni uccidono ${kill.p.name}`, [w.name, kill.p.name]);
          creaturesLeave(opp, [kill], log);
        } else {
          opp.life -= n;
          say(log, `${w.name}: ${n} danni a ${opp.name} (vita ${opp.life})`, [w.name]);
        }
      }
    } else if (cats.length >= 2) {
      for (const c of cats) c.plus++;
      w.loyalty += 2;
      say(
        log,
        `${w.name} (+2): un segnalino +1/+1 su ${cats.length} Gatti (fedeltà ${w.loyalty})`,
        [w.name],
      );
    } else makeTokens(me, opp, tok, log, `${w.name} (0)`);
  }
}

// Nella propria fase principale: Solitude evocata su una minaccia che non si
// può togliere col mana (se non si può lanciarla per intero).
function pitchStep(me: Player, opp: Player, tm: TurnMana, log: Log) {
  for (const card of me.hand.filter((c) => c.pitch && c.removal)) {
    if (canAfford(card, tm.left, tm.src)) continue;
    me.manaLeft = tm.left;
    me.srcLeft = tm.src;
    const combo = comboReady(me, opp);
    if (combo === "wait") return;
    const t = opp.creatures
      .filter(combo === "go" ? comboTarget : pitchWorthy)
      .filter((x) => combo === "go" || (!pushCovers(me, opp, x) && !blockerCovers(me, x, tm)))
      .sort((a, b) => threatOf(b.p, opp) + pw(b) - (threatOf(a.p, opp) + pw(a)))[0];
    if (!t) return;
    if (!me.hand.includes(card)) continue;
    const before = me.manaLeft;
    pitchEvoke(me, opp, card, log, t);
    tm.left -= before - me.manaLeft;
  }
}

// Minaccia da togliere subito, senza aspettare il turno avversario: crescono,
// si trasformano o fanno valore appena attaccano (Ajani, Ragavan, Guide,
// Ocelot, Voice of Victory…).
function priorityThreat(t: Creature): number {
  let v = profileThreat(t.p);
  if (!t.p.flying && flies(t)) v += 3;
  v += pw(t) + t.plus;
  return v;
}

// La propria mano ha già una risposta a questa creatura? (Fatal Push per una
// creatura con valore di mana basso, Solitude evocabile, altre rimozioni)
// Quanto resta della minaccia se in mano abbiamo già una risposta: chi lascia
// valore entrando (Ajani con il suo Gatto) resta pericoloso anche se rimosso.
function answerFactor(me: Player, c: Profile): number {
  if (!canAnswer(me, c)) return 1;
  return c.makeToken ? 0.85 : 0.6;
}

function canAnswer(me: Player, c: Profile): boolean {
  if (!c.isCreature) return false;
  return me.hand.some(
    (x) =>
      (x.removal && !x.isCreature && (!x.removalMv || c.cmc <= x.removalMv.mv) &&
        (!x.scaledDamage || x.scaledDamage * me.creatures.length >= c.toughness) &&
        (!x.energyDamage || me.energy + x.energy >= c.toughness)) ||
      (x.pitch && x.removal),
  );
}

// Nella propria fase principale: le rimozioni istantanee si usano subito su
// una minaccia di valore (l'avversario è tappato o non potremo lanciarle nel
// suo turno per Voice of Victory), invece di tenerle per dopo.
function proactiveRemoval(me: Player, opp: Player, tm: TurnMana, log: Log) {
  const silenced = opp.creatures.some((c) => c.p.silenceOpp);
  while (true) {
    let best: { i: number; t: Creature; v: number } | null = null;
    for (let i = 0; i < me.hand.length; i++) {
      const c = me.hand[i];
      if (!instantRemoval(c) || !canAfford(c, tm.left, tm.src)) continue;
      for (const t of opp.creatures) {
        if (!canRemove(c, me, t)) continue;
        const v = priorityThreat(t);
        if ((silenced || v >= 6) && (!best || v > best.v)) best = { i, t, v };
      }
    }
    if (!best) return;
    const spell = me.hand.splice(best.i, 1)[0];
    tm.left -= spell.cmc;
    me.manaLeft = tm.left;
    say(
      log,
      opp.manaLeft <= 0
        ? `${me.name} approfitta di ${opp.name} senza mana per rispondere:`
        : `${me.name} toglie subito la minaccia, senza aspettare il turno di ${opp.name}:`,
    );
    MATCH.prefer = best.t;
    effects(spell, me, opp, log);
    MATCH.prefer = null;
    toGraveyard(me, [spell], log);
  }
}

// Prima del combattimento: Ajani, Dalkovan Encampment, Ranger-Captain.
// Ajani: si uccide un proprio Gatto (Goblin Bombardment, o una rimozione che
// non ha bersagli migliori) per farlo trasformare in planeswalker.
function selfFlip(me: Player, opp: Player, tm: TurnMana, log: Log) {
  const ajani = me.creatures.find((c) => c.p.catFlip);
  if (!ajani) return;
  const cats = me.creatures
    .filter((c) => isCat(c) && !c.p.catFlip)
    .sort((a, b) => Number(b.p.isToken) - Number(a.p.isToken) || pw(a) + tg(a) - (pw(b) + tg(b)));
  const cat = cats[0];
  if (!cat) return;
  if (me.statics.some((s) => s.sacDamage)) {
    say(log, `${me.name} sacrifica ${cat.p.name} per far trasformare ${ajani.p.name.split(" // ")[0]}:`);
    bombard(me, opp, cat, log);
    return;
  }
  const kills = (c: Profile) =>
    c.energyDamage
      ? me.energy + c.energy >= tg(cat)
      : c.scaledDamage
        ? c.scaledDamage * me.creatures.length >= tg(cat)
        : c.burn > 0
          ? c.burn >= tg(cat)
          : c.removal && !c.removalMv
            ? true
            : !!c.removalMv && cat.p.cmc <= c.removalMv.mv;
  const i = me.hand.findIndex(
    (c) =>
      c.isSpell &&
      (c.removal || c.burn > 0 || c.energyDamage) &&
      kills(c) &&
      canAfford(c, tm.left, tm.src) &&
      // meglio sulle creature avversarie o in faccia se è letale
      !opp.creatures.some((t) => canRemove(c, me, t) && (c.removal || tg(t) <= c.burn)) &&
      !(c.burn > 0 && opp.life <= c.burn),
  );
  if (i < 0) return;
  const sp = me.hand.splice(i, 1)[0];
  tm.left -= sp.cmc;
  me.manaLeft = tm.left;
  if (sp.energy > 0) me.energy += sp.energy;
  if (sp.energyDamage) me.energy -= tg(cat);
  me.creatures.splice(me.creatures.indexOf(cat), 1);
  say(
    log,
    `${me.name} lancia ${sp.name} sul proprio ${cat.p.name} per far trasformare ${ajani.p.name.split(" // ")[0]}${sp.energyDamage ? ` (energia ${me.energy})` : ""}`,
    [sp.name, cat.p.name],
  );
  creaturesLeave(me, [cat], log);
  toGraveyard(me, [sp], log);
}

function preCombat(me: Player, opp: Player, tm: TurnMana, log: Log) {
  metaPreCombat(me, opp, tm, log);
  selfFlip(me, opp, tm, log);
  walkersStep(me, opp, log);
  const ready = readyAttackers(me);
  // Dalkovan Encampment: {2}{W},{T}: guerrieri quando attacchi.
  const enc = me.lands.find(
    (l) =>
      l.card?.encamp &&
      !(l.frozenUntil !== undefined && l.frozenUntil >= MATCH.turn) &&
      !(l.enteredTapped && l.enteredThisTurn) &&
      !(moon() && !l.basic),
  );
  if (enc && ready.length > 0 && tm.left >= enc.card!.encamp!.cmc && tm.src.W >= 2) {
    tm.left -= enc.card!.encamp!.cmc;
    me.manaLeft = tm.left;
    me.attackTokens = { turn: MATCH.turn, n: enc.card!.encamp!.n };
    say(log, `${me.name} attiva ${enc.card!.name}: quando attacca crea ${enc.card!.encamp!.n} guerrieri`, [
      enc.card!.name,
    ]);
  }
  // Ranger-Captain: sacrificato per un attacco letale senza risposte.
  const rc = me.creatures.find((c) => c.p.sacSilence);
  if (rc && opp.hand.some((c) => c.isInstant && !c.isCreature)) {
    const power = ready.filter((c) => c !== rc).reduce((s, c) => s + hits(c), 0);
    if (power >= opp.life) {
      me.creatures.splice(me.creatures.indexOf(rc), 1);
      opp.noncreatureLock = MATCH.turn;
      say(log, `${me.name} sacrifica ${rc.p.name}: ${opp.name} non può lanciare magie non creatura in questo turno`, [
        rc.p.name,
      ]);
      creaturesLeave(me, [rc], log);
    }
  }
}

// Dopo la seconda fase principale: pedine dal cimitero (Seasoned Pyromancer).
function postMain(me: Player, opp: Player, tm: TurnMana, log: Log) {
  for (const c of [...me.graveyard]) {
    const g = c.gyTokens;
    if (!g || g.cmc > tm.left || !canAfford(g, tm.left, tm.src)) continue;
    tm.left -= g.cmc;
    me.manaLeft = tm.left;
    me.graveyard.splice(me.graveyard.indexOf(c), 1);
    say(log, `${me.name} esilia ${c.name} dal cimitero pagando ${g.cmc} mana`, [c.name]);
    makeTokens(me, opp, g.token, log, c.name);
  }
  bombardLethal(me, opp, log);
}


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
  const until = MATCH.inEnd ? "fino alla fine del prossimo turno" : "fino a fine turno";
  const back = MATCH.inEnd ? "alla fine del prossimo turno" : "a fine turno";
  type Opt = { v: number; run: () => void };
  const opts: Opt[] = [];
  if (te.creatures) {
    for (const c of me.creatures) {
      if (c === self || attacking?.has(c) || c.stolen) continue;
      // Flickerwisp fatto rientrare nella sottofase finale: il suo esilio
      // dura tutto il turno avversario (anche una terra).
      const lock = c.p.tempExile?.lands && !MATCH.inEnd ? 3 : 0;
      // Nella sottofase finale resta fuori per tutto il turno avversario.
      const away = MATCH.inEnd ? (pw(c) + tg(c)) / 2 : 0;
      // Rianimata da Emperor of Bones: tornando perde il segnalino finalità.
      const save = c.leavesAtEnd ? pw(c) + tg(c) + 2 : 0;
      // Ha attaccato nel nostro turno: rientra stappato e blocca di nuovo.
      const untap = c.tapped && !MATCH.inEnd && MATCH.active === me ? (pw(c) + tg(c)) / 2 : 0;
      const v = etbValue(c.p, opp) + lock - away + save + untap;
      if (v > 0)
        opts.push({
          v: v + 1,
          run: () => {
            me.creatures.splice(me.creatures.indexOf(c), 1);
            me.leftTurn = MATCH.turn;
            MATCH.pending.push({
              owner: me,
              creature: c.p,
              at,
              bonusTo: te.plusOnReturn ? self : undefined,
            });
            say(
              log,
              `${src.name} esilia ${c.p.name} di ${me.name}: rientrerà ${back}`,
              [src.name, c.p.name],
            );
          },
        });
    }
    // In attacco: toglie di mezzo il bloccante migliore per questo combattimento.
    // Fuori dall'attacco (Flickerwisp che entra) solo le pedine avversarie:
    // esiliate non tornano più, è una rimozione vera.
    for (const c of opp.creatures) {
        if (!attacking && !c.p.isToken) continue;
        if (attacking && c.tapped) continue;
        if (!attacking && c.sacAtEnd) continue; // mobilitare: se ne va comunque
        // Una pedina esiliata non torna più: rimozione vera.
        const v =
          (pw(c) + tg(c)) / 2 - etbValue(c.p) + (c.p.isToken ? pw(c) + tg(c) : 0);
        if (v > 0)
          opts.push({
            v,
            run: () => {
              opp.creatures.splice(opp.creatures.indexOf(c), 1);
              opp.leftTurn = MATCH.turn;
              if (c.p.isToken) {
                say(
                  log,
                  `${src.name} esilia ${c.p.name} di ${opp.name}: è una pedina, non torna più`,
                  [src.name],
                );
                return;
              }
              MATCH.pending.push({ owner: opp, creature: c.p, at });
              say(
                log,
                `${src.name} esilia ${c.p.name} di ${opp.name} ${until}`,
                [src.name, c.p.name],
              );
            },
          });
      }
  }
  if (te.others) {
    // Overlord imminente: torna a fine turno come creatura 5/5 (e macina).
    for (const im of me.impending)
      opts.push({
        v: 9 + etbValue(im.p, opp),
        run: () => {
          me.impending.splice(me.impending.indexOf(im), 1);
          me.leftTurn = MATCH.turn;
          MATCH.pending.push({
            owner: me,
            creature: im.p,
            at,
            bonusTo: te.plusOnReturn ? self : undefined,
          });
          say(
            log,
            `${src.name} esilia ${im.p.name} (imminente) di ${me.name}: rientrerà ${back} come creatura`,
            [src.name, im.p.name],
          );
        },
      });
    // Incantesimi avversari che pesano: Blood Moon, Goblin Bombardment.
    for (const st of opp.statics) {
      const v = st.bloodMoon ? 6 : st.sacDamage ? 3 : 0;
      if (v > 0)
        opts.push({
          v,
          run: () => {
            opp.statics.splice(opp.statics.indexOf(st), 1);
            MATCH.pending.push({ owner: opp, perm: st, at });
            say(log, `${src.name} esilia ${st.name} di ${opp.name} ${until}`, [
              src.name,
              st.name,
            ]);
          },
        });
    }
  }
  if (te.lands) {
    // Bifronte giocata come terra (Witch-Blessed Meadow, Boggart Bog): torna
    // con la faccia creatura e il suo "quando entra".
    for (const l of me.lands) {
      const sp = l.card?.spellSide;
      if (!sp || l.fetch) continue;
      const v =
        etbValue(sp, opp) +
        (sp.exileGy && opp.graveyard.some((c) => c.isCreature || c.gyBestow) ? 3 : 0) +
        (sp.power + sp.toughness) / 3 -
        (me.lands.length <= 4 ? 3 : 1);
      if (v > 0)
        opts.push({
          v,
          run: () => {
            me.lands.splice(me.lands.indexOf(l), 1);
            me.leftTurn = MATCH.turn;
            MATCH.pending.push({ owner: me, creature: sp, at });
            say(
              log,
              `${src.name} esilia ${l.card!.name}: rientrerà ${back} come ${sp.name} (creatura)`,
              [src.name, sp.name],
            );
          },
        });
    }
    // Nella propria fase principale: una terra avversaria fuori fino a fine
    // turno (niente mana per rispondere nel nostro turno, es. Galvanic Discharge).
    if (!MATCH.inEnd && MATCH.active === me && opp.manaLeft > 0 && opp.lands.some((l) => !l.fetch))
      opts.push({
        v: 0.5,
        run: () => {
          const i = opp.lands.findIndex((l) => !l.fetch && l.colors.length > 0);
          const land = opp.lands.splice(i >= 0 ? i : opp.lands.findIndex((l) => !l.fetch), 1)[0];
          MATCH.pending.push({ owner: opp, land, at });
          opp.manaLeft--;
          opp.srcLeft = { ...opp.srcLeft };
          for (const col of land.colors) if (opp.srcLeft[col] > 0) opp.srcLeft[col]--;
          say(log, `${src.name} esilia una terra di ${opp.name} fino a fine turno: un mana in meno per rispondere`, [src.name]);
        },
      });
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
    // Una propria terra già usata torna stappata a fine turno: un mana aperto
    // per il turno avversario (serve solo se c'è qualcosa di economico da
    // lanciare, es. Fatal Push o Ephemerate). Si sceglie una terra che dia il
    // colore di quella magia (per Fatal Push una che faccia {B}, non
    // Witch-Blessed Meadow che fa solo {W}).
    if (
      me.lands.length > 0 &&
      me.hand.some((c) => !c.isLand && c.cmc > 0 && c.cmc <= 2)
    )
      opts.push({
        v: 1,
        run: () => {
          const cheap = me.hand
            .filter((c) => !c.isLand && c.cmc > 0 && c.cmc <= 2)
            .sort((a, b) => Number(instantRemoval(b)) - Number(instantRemoval(a)));
          const need = COLORS.filter((col) => cheap.some((c) => (c.pips[col] ?? 0) > 0));
          const fits = (l: Land) => need.filter((col) => landColors(l).includes(col)).length;
          let li = me.lands.length - 1;
          while (li > 0 && me.lands[li].fetch) li--;
          for (let k = me.lands.length - 1; k >= 0; k--) {
            const l = me.lands[k];
            if (l.fetch) continue;
            if (fits(l) > fits(me.lands[li])) li = k;
          }
          const land = me.lands[li];
          me.lands.splice(li, 1);
          MATCH.pending.push({ owner: me, land, at });
          me.bonusMana++;
          say(
            log,
            `${src.name} fa uscire e rientrare (a fine turno) una terra di ${me.name}: tornerà stappata, un mana aperto per il turno di ${opp.name}`,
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
    if (x.perm) {
      x.owner.statics.push(x.perm);
      say(log, `${x.perm.name} torna in campo (${x.owner.name})`, [x.perm.name]);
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
    if (
      x.bonusTo &&
      x.bonusTo.owner === x.owner &&
      x.owner.creatures.includes(x.bonusTo)
    ) {
      x.bonusTo.plus++;
      say(log, `${x.bonusTo.p.name} prende un segnalino +1/+1 (${pw(x.bonusTo)}/${tg(x.bonusTo)})`, [
        x.bonusTo.p.name,
      ]);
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
  if (!canCastNow(owner)) return false;
  const i = owner.hand.findIndex(
    (c) =>
      c.blink &&
      c.isInstant &&
      !c.blinkOther &&
      canAfford(c, owner.manaLeft, owner.srcLeft),
  );
  if (i < 0) return false;
  const b = owner.hand.splice(i, 1)[0];
  spendMana(owner, b.cmc);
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
  !a.p.meta?.unblockable &&
  !a.p.meta?.artGrow &&
  (!flies(a) || flies(b) || b.p.reach) &&
  // Pedine Drone: possono bloccare solo creature con volare.
  (!b.p.meta?.blockFlyersOnly || flies(a));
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
  // Sacrificata a fine turno (rianimata da Emperor of Bones con rapidità): non
  // bloccherà mai, quindi attaccare non costa nulla (Solitude 3/2 legame vitale).
  if (a.leavesAtEnd) return true;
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

// Creatura con lampo lanciata dopo la dichiarazione degli attaccanti, per
// bloccare (Phelia blocca e uccide una pedina 1/1 invece di entrare a fine
// turno): solo se può uccidere un attaccante e sopravvivere, che i bloccanti
// già in campo non fermano, oppure se il danno in arrivo è letale.
function ambushBlock(
  def: Player,
  att: Player,
  attackers: Creature[],
  blockers: Creature[],
  log: Log,
): Creature[] {
  const out: Creature[] = [];
  if (!canCastNow(def)) return out;
  const wins = (b: Creature, a: Creature) => {
    if (!canBlock(b, a)) return false;
    const d = duel(a, b);
    return d.aDies && !d.bDies;
  };
  for (let guard = 0; guard < 3; guard++) {
    const have = [...blockers, ...out];
    const open = attackers.filter(
      (a) => att.creatures.includes(a) && !have.some((b) => wins(b, a)),
    );
    const incoming = attackers.reduce((s, a) => s + hits(a), 0);
    let pick = -1;
    for (let i = 0; i < def.hand.length; i++) {
      const c = def.hand[i];
      if (!c.flash || !c.isCreature || c.isPlaneswalker) continue;
      if (c.legendary && def.creatures.some((x) => x.p.name === c.name)) continue;
      if (c.meta?.xCounters) continue;
      const cost = effCost(c, def);
      if (!canAfford(cost, def.manaLeft, def.srcLeft)) continue;
      const fake = newCreature(c, def, false);
      const good = open.some((a) => wins(fake, a));
      const lethal = incoming - have.length >= def.life && attackers.some((a) => canBlock(fake, a));
      if (good || lethal) {
        pick = i;
        break;
      }
    }
    if (pick < 0) break;
    const spell = def.hand.splice(pick, 1)[0];
    spendMana(def, effCost(spell, def).cmc);
    say(
      log,
      `${att.name} dichiara l'attacco con ${attackers.filter((a) => att.creatures.includes(a)).map((a) => a.p.name).join(", ")}: ${def.name} lancia una creatura con lampo per bloccare`,
    );
    resolve(spell, def, att, [], log);
    def.manaLeft += def.bonusMana;
    def.bonusMana = 0;
    const nc = [...def.creatures].reverse().find((x) => x.p === spell);
    if (!nc) break; // rimossa in risposta
    out.push(nc);
  }
  return out;
}

// Creatura propria da far uscire e rientrare dopo aver attaccato: torna
// stappata a fine turno e rifà il suo "quando entra" (Overlord).
function wispWorth(c: Creature): boolean {
  return !c.p.isToken && !c.stolen && !c.leavesAtEnd && etbValue(c.p) > 0;
}

// Flickerwisp (esilio temporaneo di creature) lanciabile nella seconda fase
// principale: in mano, oppure nel cimitero se un attaccante lo riprende quando
// attacca (Overlord of the Balemurk). Solo nel proprio combattimento.
function wispBack(me: Player, going: Creature[]): Profile | undefined {
  if (MATCH.combatMana < 0 || MATCH.active !== me) return undefined;
  const ok = (c: Profile) =>
    c.isCreature && !!c.tempExile?.creatures && !c.attackTempExile && c.cmc <= MATCH.combatMana;
  const inHand = me.hand.find(ok);
  if (inHand) return inHand;
  if (!going.some((c) => c.p.millReturn)) return undefined;
  return me.graveyard.find(ok);
}

function combat(att: Player, def: Player, log: Log) {
  if (att.noAttackTurn === MATCH.turn) {
    say(log, `${att.name} non può attaccare in questo turno (Orim's Chant)`);
    return;
  }
  // Le creature senza forza (Wall of Omens) e con difensore non attaccano.
  const potential = att.creatures.filter(
    (c) => !c.sick && !c.tapped && pw(c) > 0 && !c.p.defender && (!c.p.isPlaneswalker || !!c.p.meta?.pwCreature),
  );
  if (potential.length === 0) {
    if (att.creatures.length > 0)
      detail(log, `${att.name} non ha creature pronte ad attaccare`);
    return;
  }
  // I planeswalker non bloccano (Kaito è una creatura solo nel suo turno).
  let blockers = def.creatures.filter((c) => !c.tapped && !c.p.isPlaneswalker);
  const teamPower = potential.reduce((s, c) => s + hits(c), 0);
  let attackers = potential.filter((a) =>
    shouldAttack(a, blockers, def, potential.length, teamPower),
  );
  // Contrattacco: chi attacca resta tappato nel turno avversario. Se senza
  // quei bloccanti il contrattacco sarebbe letale (o quasi), si tengono a casa
  // (prima le creature che fanno meno danni), a meno di vincere adesso.
  if (attackers.length > 0 && def.life > teamPower) {
    const safe = (home: Creature[]) => {
      const hitters = def.creatures
        .filter((c) => !c.p.isPlaneswalker && !c.p.defender)
        .map((c) => pw(c) + (c.p.mobilize ?? 0))
        .sort((x, y) => y - x);
      let dmg = hitters.reduce((s, x) => s + Math.max(0, x), 0);
      // Ogni bloccante rimasto ferma uno degli attaccanti più forti.
      // Chi se ne va a fine turno (segnalino finalità) non bloccherà.
      // Flickerwisp da lanciare dopo il combattimento (in mano, o ripreso dal
      // cimitero da Overlord che attacca): blocca lui e fa rientrare stappato
      // un attaccante con "quando entra" (Overlord), che blocca di nuovo.
      const going = att.creatures.filter((c) => !home.includes(c));
      const wb = wispBack(att, going);
      const extra = wb ? 1 + (going.some((c) => wispWorth(c)) ? 1 : 0) : 0;
      for (let i = 0; i < home.filter((h) => !h.p.isPlaneswalker && !h.leavesAtEnd).length + extra && i < hitters.length; i++)
        dmg -= Math.max(0, hitters[i]);
      return dmg + 2 < att.life;
    };
    const order = [...attackers].sort((x, y) => hits(x) - hits(y));
    let home = att.creatures.filter((c) => !attackers.includes(c) || c.p.vigilance);
    while (order.length && !safe(home)) {
      const keep = order.shift()!;
      if (keep.p.vigilance || keep.leavesAtEnd) continue;
      attackers = attackers.filter((x) => x !== keep);
      home = [...home, keep];
    }
    if (attackers.length === 0) {
      detail(log, `${att.name} non attacca: tiene i bloccanti per il contrattacco`);
      return;
    }
  }
  if (attackers.length === 0) {
    detail(
      log,
      `${att.name} non attacca: i bloccanti avversari sono troppo forti`,
    );
    return;
  }
  for (const a of attackers) if (!a.p.vigilance) a.tapped = true;
  // Trigger "quando attacca": mobilitare, Dalkovan, Captain Kirk, Overlord.
  for (const a of [...attackers]) {
    if (a.p.mobilize) {
      const tok: TokenSpec = {
        n: a.p.mobilize,
        power: 1,
        toughness: 1,
        name: "Pedina Warrior",
        subtypes: ["warrior"],
        flying: false,
        lifelink: false,
        colors: ["R"],
      };
      attackers.push(...makeTokens(att, def, tok, log, `${a.p.name} (mobilitare)`, tok.n, true));
    }
    if (a.p.modal) modalTrigger(a.p, att, def, log, attackers);
    if (a.p.millReturn) millReturn(a.p, att, log);
    if (a.p.meta) metaAttack(a, att, def, log, attackers);
  }
  if (att.attackTokens.turn === MATCH.turn && att.attackTokens.n > 0) {
    const tok: TokenSpec = {
      n: att.attackTokens.n,
      power: 1,
      toughness: 1,
      name: "Pedina Warrior",
      subtypes: ["warrior"],
      flying: false,
      lifelink: false,
      colors: ["R"],
    };
    attackers.push(...makeTokens(att, def, tok, log, "Dalkovan Encampment", tok.n, true));
    att.attackTokens.n = 0;
  }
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
  blockers.push(...emperorBlock(def, att, attackers, log));
  attackers = attackers.filter((a) => att.creatures.includes(a));
  if (attackers.length === 0) return;
  blockers = blockers.filter((b) => def.creatures.includes(b));
  blockers.push(...ambushBlock(def, att, attackers, blockers, log));
  attackers = attackers.filter((a) => att.creatures.includes(a));
  if (attackers.length === 0) return;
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

  // Trucco in difesa: Flickerwisp blocca la creatura più forte, poi Ephemerate
  // (blink istantaneo) lo fa uscire e rientrare: l'attaccante resta bloccato
  // ma non infligge danni, Flickerwisp sopravvive e il suo ingresso esilia un
  // altro attaccante (una pedina sparisce per sempre).
  const noDamage = new Set<Creature>();
  const declared = [...attackers];
  let trickLog = null as (() => void) | null;
  {
    const bi = canCastNow(def)
      ? def.hand.findIndex(
          (c) => c.blink && c.isInstant && !c.isCreature && canAfford(c, def.manaLeft, def.srcLeft),
        )
      : -1;
    const fw =
      bi >= 0
        ? def.creatures.find((c) => !c.tapped && !c.p.isPlaneswalker && c.p.tempExile?.creatures && def.creatures.includes(c))
        : undefined;
    if (fw && attackers.length >= 2) {
      const busy = new Set([...blockOf.values()].filter((b) => b !== fw));
      const blockedByOther = (a: Creature) => blockOf.has(a) && blockOf.get(a) !== fw;
      const target = attackers
        .filter((a) => !blockedByOther(a) && canBlock(fw, a))
        .sort((x, y) => hits(y) + (x.p.isToken ? 1 : 0) - (hits(x) + (y.p.isToken ? 1 : 0)))[0];
      const victim = target
        ? attackers
            .filter((a) => a !== target && !blockedByOther(a))
            .sort((x, y) => (y.p.isToken ? 100 : 0) + hits(y) - ((x.p.isToken ? 100 : 0) + hits(x)))[0]
        : undefined;
      if (target && victim && !busy.has(fw)) {
        for (const [a, b] of [...blockOf]) if (b === fw) blockOf.delete(a);
        const spell = def.hand.splice(bi, 1)[0];
        spendMana(def, spell.cmc);
        noDamage.add(target);
        def.creatures.splice(def.creatures.indexOf(fw), 1);
        const nfw = newCreature(fw.p, def, true);
        def.creatures.push(nfw);
        att.creatures.splice(att.creatures.indexOf(victim), 1);
        att.leftTurn = MATCH.turn;
        attackers = attackers.filter((a) => a !== victim);
        if (!victim.p.isToken) MATCH.pending.push({ owner: att, creature: victim.p, at: MATCH.turn });
        if (spell.rebound) def.rebound.push(spell);
        else toGraveyard(def, [spell], log);
        trickLog = () => {
          say(log, `${def.name} blocca ${target.p.name} con ${fw.p.name}, poi lancia ${spell.name} su ${fw.p.name}: esce e rientra, ${target.p.name} resta bloccato senza fare danni`, [
            fw.p.name,
            spell.name,
          ]);
          say(
            log,
            victim.p.isToken
              ? `${fw.p.name} rientra ed esilia ${victim.p.name}: è una pedina, non torna più`
              : `${fw.p.name} rientra ed esilia ${victim.p.name} fino a fine turno`,
            [fw.p.name],
          );
        };
        allyEnters(def, att, fw.p, log);
      }
    }
  }

  // risoluzione danni
  let faceDamage = 0;
  const dead: Creature[] = [];
  let attLink = 0;
  let defLink = 0;
  for (const a of attackers) {
    if (noDamage.has(a)) continue;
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
    (a) => !blockOf.has(a) && !noDamage.has(a) && a.p.onHit && pw(a) > 0,
  );
  gainLife(att, attLink);
  gainLife(def, defLink);
  att.creatures = att.creatures.filter((c) => !dead.includes(c));
  def.creatures = def.creatures.filter((c) => !dead.includes(c));
  if (log.on) {
    const names = declared.map((a) => `${a.p.name} ${pw(a)}/${tg(a)}`);
    say(
      log,
      `${att.name} attacca con ${names.join(", ")}`,
      declared.map((a) => a.p.name),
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
    trickLog?.();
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
  const conn = attackers.filter((a) => !blockOf.has(a) && pw(a) > 0 && !dead.includes(a)).length;
  if (conn > 0)
    for (const c of [...att.creatures, ...att.statics.map((x) => ({ p: x }))])
      if (c.p.meta?.teamHitDraw) {
        let k = 0;
        for (; k < conn && draw(att); k++);
        if (k) say(log, `${c.p.name}: ${att.name} pesca ${k === 1 ? "una carta" : `${k} carte`}`, [c.p.name]);
      }
  if (conn > 0 && def.monarch) {
    def.monarch = false;
    att.monarch = true;
    say(log, `${att.name} colpisce ${def.name} e diventa il monarca`);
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
  MATCH.players = [A, B];
  while (turn < cfg.maxTurns * 2) {
    turn++;
    MATCH.turn = turn;
    const me = activeIsA ? A : B;
    const opp = activeIsA ? B : A;
    MATCH.active = me;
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
    metaUpkeep(me, opp, log);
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
    me.manaLeft = tm.left;
    me.srcLeft = tm.src;
    pitchStep(me, opp, tm, log);
    proactiveRemoval(me, opp, tm, log);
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
    me.srcLeft = tm.src;
    preCombat(me, opp, tm, log);
    if ((end = over())) return end;
    enterPhase(log, "combat");
    emperorStep(me, opp, tm, log);
    MATCH.combatMana = tm.left;
    combat(me, opp, log);
    MATCH.combatMana = -1;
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
    // Solitude evocata prima che l'Overlord rientri (con Flickerwisp o già in
    // attesa): il suo "quando entra" la riprende dal cimitero.
    if (
      me.hand.some((c) => wispUntap(c, me) && canAfford(effCost(c, me), tm.left, tm.src)) ||
      MATCH.pending.some((x) => x.owner === me && x.creature?.millReturn && x.at <= MATCH.turn)
    )
      pitchStep(me, opp, tm, log);
    mainPhase(me, opp, myColors, log, tm, true);
    postMain(me, opp, tm, log);
    cycleStep(me, tm, log);
    checkAscend(me, log);
    if ((end = over())) return end;

    // Sottofase finale: trigger, lampo dell'avversario, poi finiscono i
    // bonus "fino a fine turno" e i danni sulle creature.
    enterPhase(log, "end");
    MATCH.inEnd = true;
    returnPending(A, B, log);
    phaseTriggers("end", me, opp, log);
    // Guerrieri di mobilitare: si sacrificano (prima a Goblin Bombardment).
    const mob = me.creatures.filter((x) => x.sacAtEnd);
    const sacked: Creature[] = [];
    for (const c of mob) {
      if (bombard(me, opp, c, log)) continue;
      me.creatures.splice(me.creatures.indexOf(c), 1);
      sacked.push(c);
    }
    if (sacked.length > 0) {
      say(log, `${me.name} sacrifica ${sacked.length} ${sacked.length === 1 ? "pedina" : "pedine"} di mobilitare`);
      creaturesLeave(me, sacked, log);
    }
    // Scatto: tornano in mano.
    for (const c of me.creatures.filter((x) => x.dashed)) {
      me.creatures.splice(me.creatures.indexOf(c), 1);
      me.hand.push(c.p);
      me.leftTurn = MATCH.turn;
      say(log, `${c.p.name} torna in mano (scatto)`, [c.p.name]);
    }
    // Imminente: tolto un segnalino tempo; all'ultimo diventa una creatura.
    const copies = me.impending.length;
    for (const [k, im] of [...me.impending].entries()) {
      im.n--;
      if (im.n > 0) {
        // Con due copie imminenti ciascuna perde il suo segnalino: si dice quale.
        const which = copies > 1 ? ` (${k + 1}ª copia)` : "";
        detail(log, `${im.p.name}${which} perde 1 segnalino tempo, ne restano ${im.n}`);
        continue;
      }
      me.impending.splice(me.impending.indexOf(im), 1);
      me.creatures.push(newCreature(im.p, me, false));
      say(log, `${im.p.name}: tolto l'ultimo segnalino tempo, ora è una creatura ${im.p.power}/${im.p.toughness}`, [
        im.p.name,
      ]);
    }
    bombardLethal(me, opp, log);
    // Le creature rianimate da Emperor of Bones se ne vanno (finalità: esilio).
    for (const c of [...me.creatures, ...opp.creatures].filter((x) => x.leavesAtEnd)) {
      const ow = me.creatures.includes(c) ? me : opp;
      // In risposta al sacrificio un blink istantaneo (Ephemerate) la fa
      // rientrare come nuovo oggetto: resta in campo (solo una carta propria,
      // quella avversaria tornerebbe al proprietario).
      const bi = c.stolen
        ? -1
        : ow.hand.findIndex(
            (x) => x.blink && x.isInstant && !x.isCreature && canAfford(x, ow.manaLeft, ow.srcLeft),
          );
      if (bi >= 0 && canCastNow(ow)) {
        const b = ow.hand.splice(bi, 1)[0];
        spendMana(ow, b.cmc);
        say(log, `${ow.name} risponde al sacrificio con ${b.name}: ${c.p.name} esce e rientra e resta in campo`, [
          b.name,
          c.p.name,
        ]);
        flicker(c, ow, ow === me ? opp : me, log);
        if (b.rebound) ow.rebound.push(b);
        else toGraveyard(ow, [b], log);
        continue;
      }
      ow.creatures.splice(ow.creatures.indexOf(c), 1);
      say(
        log,
        `${c.p.name} viene sacrificata ed esiliata (segnalino finalità)`,
        [c.p.name],
      );
    }
    if ((end = over())) return end;
    flashStep(opp, me, activeIsA ? colorsB : colorsA, log);
    emperorEndStep(opp, me, log);
    MATCH.inEnd = false;
    const all = [...me.creatures, ...opp.creatures];
    if (all.some((c) => c.pump > 0))
      detail(log, "Finiscono i bonus fino a fine turno");
    for (const c of all) {
      c.pump = 0;
      c.pumpP = 0;
      c.damage = 0;
    }
    metaEndTurn(me, log);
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
    if ((me.extraTurns ?? 0) > 0) {
      me.extraTurns!--;
      say(log, `${me.name} gioca un turno extra`);
    } else activeIsA = !activeIsA;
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

// ---------------------------------------------------------------------------
// Meccaniche dei mazzi meta (Modern): lette dal testo Oracle, quindi valgono
// per tutte le carte con lo stesso testo.
// ---------------------------------------------------------------------------
interface MetaAbilities {
  /** Danni a una creatura (Unholy Heat), con delirio di più. */
  dmgRemoval?: { n: number; delirium: number };
  /** "Ogni volta che lanci una magia non creatura, +X/+Y" diverso da +1/+1. */
  spellPump?: { p: number; t: number };
  /** Delirio: con 4+ tipi di carta nel proprio cimitero (Dragon's Rage Channeler). */
  delirium?: { p: number; t: number; flying: boolean };
  /** Ciclo a mana; `land` = tipo di terra cercata (swampcycling). */
  cycling?: { cmc: number; pips: Partial<Record<Color, number>>; land?: string };
  /** Senza costo di mana: non si lancia dalla mano (Living End). */
  noCast?: boolean;
  cascade?: boolean;
  livingEnd?: boolean;
  /** "Target player can't cast spells this turn" (Orim's Chant, Silence). */
  chant?: { kicker: boolean };
  /** Isochron Scepter: imprime un istantaneo da 2 o meno e lo copia. */
  imprint?: boolean;
  /** Rituale: mana aggiunto. */
  ritual?: number;
  /** Riduzioni di costo: magie rosse / istantanei e stregonerie / non creatura. */
  costLess?: { red: number; instSorc: number; noncreature: number };
  /** Affinità per artefatti / improvvisare. */
  affinity?: boolean;
  /** Simboli phyrexiani pagabili con 2 vita. */
  lifePips?: number;
  /** Raffica: alla seconda magia del turno crea una pedina. */
  flurry?: TokenSpec;
  /** "Ogni volta che lanci una magia artefatto, crea…" (Pinnacle Emissary). */
  onArtifactCast?: TokenSpec;
  /** Weapons Manufacturing: un artefatto non pedina entra → pedina Munizioni. */
  munitions?: boolean;
  /** Kappa Cannoneer: +1/+1 per ogni artefatto che entra. */
  artGrow?: boolean;
  unblockable?: boolean;
  /** Pedina Costrutto: forza/costituzione = artefatti controllati. */
  construct?: boolean;
  /** Urza's Saga. */
  saga?: boolean;
  /** Terre di Urza: mana extra con le altre due. */
  tron?: { add: number; needs: string[] };
  /** Expedition Map: costo di attivazione per cercare una terra. */
  landTutor?: number;
  /** "Quando lanci questa magia, esilia N permanenti (colorati)". */
  castExile?: { n: number; colored: boolean };
  /** Ugin: ogni magia incolore lanciata esilia un permanente colorato. */
  colorlessExile?: boolean;
  /** "Deals N damage to each creature". */
  dmgWipe?: number;
  /** Planeswalker: abilità + ogni turno, abilità − all'ingresso. */
  pwPlus?: { n: number; draw: number; gain: number };
  pwMinus?: { cost: number; bounce: boolean; draw: number; dmg: number };
  /** Opponents can cast spells only at sorcery speed (Teferi). */
  sorceryOpp?: boolean;
  /** Nexus of Becoming. */
  nexus?: boolean;
  /** Mette N terre dal grimorio in campo (U.S.S. Voyager). */
  rampLands?: number;
  /** Deep Space 9: mette in campo i permanenti tra le prime N carte. */
  topPermanents?: number;
  /** Artefatto da sacrificare per esiliare un cimitero (Tormod's Crypt). */
  gyHate?: boolean;
  /** Equipaggiamento. */
  equip?: { p: number; t: number; haste: boolean; cost: number };
  /** Tempesta: copie per ogni magia lanciata prima (Grapeshot). */
  storm?: boolean;
  /** Wish: gioca una carta da fuori partita (approssimato: Grapeshot). */
  wish?: boolean;
  /** Past in Flames: istantanei e stregonerie del cimitero con flashback. */
  pastInFlames?: boolean;
  /** Esilia le prime N e si possono giocare (approssimato: pesca N). */
  impulse?: number;
  /** Ral: lancio di istantanei/stregonerie → moneta, se vince si trasforma. */
  coinFlip?: boolean;
  /** Prismatic Ending e simili: esilia un permanente non terra di valore ≤ N. */
  exileMv?: number;
  /** Pedina che può bloccare solo creature con volare (Drone). */
  blockFlyersOnly?: boolean;
  // --- Pioneer ---
  /** Veicolo: equipaggio richiesto. */
  vehicle?: number;
  /** Greasefang: a inizio combattimento rimette in campo un Veicolo dal cimitero. */
  greasefang?: boolean;
  /** "Quando attacca, crea…" pedine attaccanti che restano (Parhelion II). */
  attackMake?: TokenSpec;
  /** Esika's Chariot: quando attacca copia una pedina. */
  attackCopyToken?: boolean;
  /** Raph & Mikey: quando attacca mette in campo la prima creatura del grimorio. */
  attackCheat?: boolean;
  /** Pedina che quando attacca crea un Tesoro (Goblin di Fable). */
  attackTreasure?: boolean;
  /** Ulamog: quando attacca l'avversario esilia le prime N carte. */
  attackMill?: number;
  /** Costa {1} in meno per ogni istantaneo/stregoneria nel cimitero. */
  gyDiscount?: boolean;
  /** Sunderflock: costa X in meno (valore di mana più alto tra i tuoi Elementali). */
  elementalDiscount?: boolean;
  /** Sunderflock: entrando fa tornare in mano tutte le creature non Elementali. */
  bounceNonElemental?: boolean;
  /** Forza/costituzione = terre controllate (Lumra). */
  landsPT?: boolean;
  /** Entrando rimette in campo tutte le terre dal cimitero (Lumra). */
  landsBack?: boolean;
  /** Entrando mette in campo una terra dalla mano (Arboreal Grazer, Spelunking). */
  landFromHand?: boolean;
  /** Le terre entrano stappate (Spelunking, Warp Speed). */
  untappedLands?: boolean;
  /** Terra che produce N mana (Lotus Field) e sacrifica due terre entrando. */
  landMana?: number;
  sacTwoLands?: boolean;
  /** Indomitable Creativity. */
  creativity?: boolean;
  /** Saga incantesimo (Fable): pedina al capitolo I, ruba carte al II, creatura al III. */
  enchSaga?: { back?: string; loot: number };
  /** Thor: ogni magia non creatura fa danni pari al suo valore di mana. */
  spellDamage?: boolean;
  /** Rimozione che fa tornare in mano invece di distruggere. */
  bounce?: boolean;
  /** Temporary Lockdown: esilia i permanenti non terra di valore ≤ N. */
  lockdown?: number;
  /** Bersaglio solo permanenti monocolore (Vanishing Verse). */
  monoOnly?: boolean;
  /** Sacrifici: costo aggiuntivo (Deadly Dispute, Shrapnel Blast). */
  sacCost?: "artifact" | "any";
  /** Entrando si può sacrificare per pescare e un Tesoro (Sackville). */
  sacOnEnter?: boolean;
  /** Pedine artefatto senza mana (Lander, Blood, Clue, Map, Food) create entrando. */
  trinket?: number;
  /** Morendo crea un Tesoro. */
  deathTreasure?: boolean;
  /** Danni quando si sacrifica: artefatto (Biotech), pedina (Sackville), qualsiasi (Mayhem Devil). */
  onSacArtifact?: number;
  onSacToken?: number;
  onSacAny?: number;
  /** Scartare a comando (Iron-Shield Elf, Fleeting Spirit). */
  discardOutlet?: boolean;
  /** Lively Dirge: cerca una carta nel cimitero e rianima creature (valore totale N). */
  dirge?: number;
  /** Atraxa: rivela 10, una carta per tipo. */
  atraxa?: boolean;
  /** Ogni volta che scarti: pesca/Tesoro/3 danni (Monument to Endurance). */
  monument?: boolean;
  /** Scarto facoltativo (imparare): solo una carta inutile. */
  optLoot?: boolean;
  /** Rianima una creatura di valore ≤ N dal proprio cimitero (Yathan Roadwatcher). */
  reanimMv?: number;
  // --- Standard ---
  /** Mana in più da pagare (modo "tiered" scelto, Fire Magic). */
  extraCost?: number;
  /** Convergenza (Together as One): pesca, danni e vita = colori. */
  converge?: boolean;
  /** Mantenimento: perdi 1 vita e crei un Indizio (Obsessive Pursuit). */
  upkeepClue?: boolean;
  /** Mantenimento: crea un Tesoro (Smaug). */
  upkeepTreasure?: boolean;
  /** Quando attacca: danni pari ai Tesori (Smaug). */
  attackTreasureDmg?: boolean;
  /** "Scegli uno —": si usa un solo modo. */
  chooseOne?: boolean;
  modeChosen?: boolean;
  /** Combatte una creatura (Wolverine, Meltstrider's Resolve). */
  fight?: "self" | "aura";
  /** Entra con X segnalini +1/+1 (Wan Shi Tong, Guiding Hydra). */
  xCounters?: boolean;
  xDrawHalf?: boolean;
  /** Un segnalino +1/+1 in più ogni volta (Michelangelo). */
  counterPlus?: boolean;
  /** Ouroboroid: a inizio combattimento X segnalini a ogni creatura. */
  ouro?: boolean;
  /** Un segnalino +1/+1 a ogni propria creatura (Practiced Offense). */
  teamCounters?: number;
  /** Planeswalker +1: crea una pedina. */
  pwToken?: TokenSpec;
  /** "Quando una tua creatura fa danno da combattimento a un giocatore, pesca". */
  teamHitDraw?: boolean;
  /** Distrugge solo creature non fuorilegge (Shoot the Sheriff). */
  nonOutlaw?: boolean;
  /** L'avversario esilia/sacrifica una creatura a sua scelta. */
  edict?: boolean;
  /** Crea N Mutageni (segnalino +1/+1 su una creatura). */
  mutagen?: number;
  /** The Ooze: {T} crea un Mutageno ogni turno. */
  oozeTap?: boolean;
  /** Danni pari a X a qualsiasi bersaglio. */
  xBurn?: boolean;
  /** Uldaros Theorix: rilancia gratis una magia dal cimitero. */
  uldaros?: boolean;
  /** Superior Spider-Man: entra come copia 4/4 di una creatura in un cimitero. */
  mindSwap?: boolean;
  /** Flashback (la carta): un istantaneo o stregoneria del cimitero si rilancia. */
  flashbackOne?: boolean;
  /** Planeswalker che nel proprio turno è una creatura (Kaito): può attaccare. */
  pwCreature?: boolean;
  /** L'avversario esilia anche il cimitero (Strategic Betrayal). */
  edictGy?: boolean;
  // --- Pauper ---
  /** Danni a ogni avversario quando lanci una magia (Guttersnipe, Kessig). */
  castDrain?: { n: number; instSorc: boolean };
  /** Fireblast: si può pagare sacrificando due Montagne. */
  fireblast?: boolean;
  /** -N/-N (o N danni) alle creature dell'avversario; oppFace: anche a lui. */
  oppMinus?: number;
  oppFace?: number;
  nonLegendary?: boolean;
  nonBlack?: boolean;
  /** Diventi il monarca (o prendi l'iniziativa, approssimata così). */
  monarch?: boolean;
  /** Delver of Secrets: si trasforma se in cima c'è un istantaneo/stregoneria. */
  delver?: { power: number; toughness: number };
  /** Balustrade Spy: macina finché non rivela una terra. */
  millUntilLand?: boolean;
  /** Lotleth Giant: 1 danno per creatura nel cimitero. */
  gyDamage?: boolean;
  /** Dread Return: rianima; flashback sacrificando tre creature. */
  reanimSpell?: boolean;
  fbSac3?: boolean;
  /** Seize the Storm: pedina N/N (N = istantanei e stregonerie nel cimitero). */
  seizeStorm?: boolean;
  /** Crea N Tesori (Big Score). */
  treasureN?: number;
  /** Metalcraft: danni diversi con 3+ artefatti (Galvanic Blast). */
  metalcraft?: number;
  /** Burning-Tree Emissary: mana quando entra. */
  etbMana?: number;
  /** Goblin Bushwhacker con kicker: +1/+0 e rapidità a tutti. */
  bushwhack?: boolean;
  /** Pedine Umano con rapidità (Rally at the Hornburg). */
  rallyHaste?: boolean;
  /** +1/+0 e rapidità se controlli un artefatto (Goblin Tomb Raider). */
  tombRaider?: boolean;
  /** Job select: pedina 1/1 equipaggiata. */
  jobSelect?: boolean;
  /** Ogni avversario scarta N carte. */
  oppDiscard?: number;
  /** Land Grant: gratis senza terre in mano, cerca una Foresta. */
  landGrant?: boolean;
  // --- Legacy / Vintage ---
  hogaak?: boolean;
  bowmasters?: boolean;
  depths?: boolean;
  stage?: boolean;
  cropRotation?: boolean;
  /** Chalice of the Void (X = 1): neutralizza le magie di valore 1. */
  chalice?: number;
  /** Le magie costano N in più (Sphere of Resistance). */
  taxAll?: number;
  trinisphere?: boolean;
  doomsday?: boolean;
  oracleWin?: boolean;
  showTell?: boolean;
  sneak?: boolean;
  omniscience?: boolean;
  annihilator?: number;
  castExtraTurn?: boolean;
  extraTurn?: boolean;
  delve?: boolean;
  domain?: boolean;
  /** Counter gratis esiliando una carta blu (Force of Will/Negation). */
  pitchCounter?: "always" | "notYourTurn";
  /** Cosa può neutralizzare. */
  counterKind?: "noncreature" | "creature" | "instSorc" | "instant" | "mv1";
  xTokens?: TokenSpec;
  oneRing?: boolean;
  crawler?: boolean;
  paradox?: boolean;
  tinker?: boolean;
  tutorAny?: boolean;
  breach?: boolean;
  brainFreeze?: boolean;
  oath?: boolean;
  orchard?: boolean;
  timeVault?: boolean;
  vaultKey?: boolean;
  bigCast?: boolean;
}

function addMetaAbilities(prof: Profile, card: CardInfo, text: string, all: string[]) {
  const allText = all.join("\n");
  const m: MetaAbilities = {};
  const isSpell = prof.isSpell;
  // Unholy Heat: "deals 2 damage to target creature or planeswalker".
  const dr = text.match(/deals (\d+) damage to target creature(?: or planeswalker)?(?:\.|$|\n)/m);
  if (dr && !prof.burn && !prof.scaledDamage) {
    const dl = allText.match(/delirium — [^.]*deals (\d+) damage instead/);
    m.dmgRemoval = { n: parseInt(dr[1], 10), delirium: dl ? parseInt(dl[1], 10) : parseInt(dr[1], 10) };
    prof.removal = true;
  }
  // Fatal Push: rivolta con il testo vero.
  const rv = allText.match(/mana value (\d+) or less instead if a permanent left the battlefield under your control this turn/);
  if (prof.removalMv && rv) prof.removalMv.revolt = parseInt(rv[1], 10);
  for (const l of all) {
    const sp = l.match(/^whenever you cast a noncreature spell, this(?: creature)? gets \+(\d+)\/\+(\d+) until end of turn/);
    if (sp && !(sp[1] === "1" && sp[2] === "1")) m.spellPump = { p: +sp[1], t: +sp[2] };
    const de = l.match(/^delirium — as long as there are four or more card types among cards in your graveyard, this(?: creature)? gets \+(\d+)\/\+(\d+)(?:,| and)? (?:has )?([a-z ,]*)/);
    if (de) m.delirium = { p: +de[1], t: +de[2], flying: /flying/.test(de[3]) };
    const cy = l.match(/^(?:(plains|island|swamp|mountain|forest))?cycling ((?:\{[^}]+\})+)/);
    if (cy) m.cycling = { ...pipsOf(cy[2]), land: cy[1] };
  }
  if (!card.isLand && !card.manaCost && !prof.isToken) m.noCast = true;
  if (all.some((l) => /^cascade\b/.test(l))) m.cascade = true;
  if (/each player exiles all creature cards from their graveyard, then sacrifices all creatures they control, then puts all cards they exiled this way onto the battlefield/.test(allText))
    m.livingEnd = true;
  if (isSpell && /(?:target player|your opponents) can't cast spells this turn/.test(text))
    m.chant = { kicker: /if this spell was kicked, creatures can't attack this turn/.test(allText) };
  if (/imprint — when this [a-z]+ enters, you may exile an instant card with mana value (\w+) or less from your hand/.test(allText) && /you may cast the copy without paying its mana cost/.test(allText))
    m.imprint = true;
  const rit = text.match(/^add ((?:\{[wubrgc]\})+)\.?$/m);
  if (isSpell && rit) m.ritual = rit[1].length / 3;
  if (isSpell && /^add two mana in any combination of colors/m.test(text)) m.ritual = 2;
  const cl = { red: 0, instSorc: 0, noncreature: 0 };
  if (/(?:^|\n)red spells you cast cost \{1\} less to cast/.test(allText)) cl.red = 1;
  if (/(?:^|\n)instant and sorcery spells you cast cost \{1\} less to cast/.test(allText)) cl.instSorc = 1;
  if (cl.red || cl.instSorc) m.costLess = cl;
  if (all.some((l) => /^(affinity for artifacts|improvise)\b/.test(l))) m.affinity = true;
  const lp = (card.manaCost.match(/\/P\}/gi) ?? []).length;
  if (lp) m.lifePips = lp;
  const fl = allText.match(/flurry — whenever you cast your second spell each turn, (create [^.]*)/);
  if (fl) {
    const t = parseToken(fl[1]);
    if (t) m.flurry = t;
  }
  const ac = allText.match(/whenever you cast an artifact spell, (create [^.]*)/);
  if (ac) {
    const t = parseToken(ac[1]);
    if (t) m.onArtifactCast = t;
  }
  if (/whenever a nontoken artifact you control enters, create a colorless artifact token named munitions/.test(allText)) m.munitions = true;
  if (/whenever this creature or another artifact you control enters, put a \+1\/\+1 counter on this creature\. it can't be blocked this turn/.test(allText)) m.artGrow = true;
  if (card.isLand && /\bsaga\b/.test(card.typeLine.toLowerCase()) && /create a 0\/0 colorless construct artifact creature token/.test(allText))
    m.saga = true;
  const tr = allText.match(/\{t\}: add \{c\}\. if you control an urza's ([a-z-]+) and an urza's ([a-z-]+), add ((?:\{c\})+) instead/);
  if (tr && card.isLand) m.tron = { add: tr[3].length / 3 - 1, needs: [tr[1], tr[2]] };
  const lt = allText.match(/\{(\d+)\}, \{t\}, sacrifice this artifact: search your library for a land card, reveal it, put it into your hand/);
  if (lt) m.landTutor = parseInt(lt[1], 10);
  const ce = allText.match(/when you cast this spell, exile (up to one |two )?target (permanent|permanents)( that's one or more colors)?/);
  if (ce) m.castExile = { n: ce[1] === "two " ? 2 : 1, colored: !!ce[3] };
  if (/whenever you cast a colorless spell, exile up to one target permanent that's one or more colors/.test(allText)) m.colorlessExile = true;
  const dw = allText.match(/deals (\d+) damage to each creature(?!\s*(?:you don't control|your opponents control))/);
  if (dw && !prof.isCreature) {
    m.dmgWipe = parseInt(dw[1], 10);
    prof.boardwipe = false;
  }
  if (prof.isPlaneswalker) {
    for (const l of all) {
      const p = l.match(/^\+(\d+): (.*)$/);
      if (p) {
        const g = p[2].match(/you gain (\d+) life/);
        const d = /draw a card/.test(p[2]);
        if ((g || d) && !m.pwPlus) m.pwPlus = { n: +p[1], draw: d ? 1 : 0, gain: g ? +g[1] : 0 };
      }
      const mi = l.match(/^[−-](\d+): (.*)$/);
      if (mi && +mi[1] < (card.loyalty ?? 0) && !m.pwMinus) {
        const t = mi[2];
        const bounce = /return up to one target [a-z, ]*creature[a-z, ]* to its owner's hand/.test(t);
        const draw = /draw a card|put (?:it|that card) into your hand|reveal a noncreature, nonland card from among them and put it into your hand/.test(t) ? 1 : 0;
        const dmg = parseInt(t.match(/deals (\d+) damage divided/)?.[1] ?? "0", 10);
        if (bounce || draw || dmg) m.pwMinus = { cost: +mi[1], bounce, draw, dmg };
      }
    }
    if (/each opponent can cast spells only any time they could cast a sorcery/.test(allText)) m.sorceryOpp = true;
  }
  if (/at the beginning of combat on your turn, draw a card\. then you may exile an artifact or creature card from your hand\. if you do, create a token that's a copy of the exiled card, except it's a 3\/3 golem/.test(allText))
    m.nexus = true;
  if (/reveal cards from the top of your library until you reveal two land cards\. put those land cards onto the battlefield tapped/.test(allText)) m.rampLands = 2;
  const tp = allText.match(/exile the top (\w+) cards of your library\. put all permanent cards exiled this way onto the battlefield/);
  if (tp) m.topPermanents = wordNum(tp[1]);
  if (/\{t\}, sacrifice this artifact: exile target player's graveyard/.test(allText)) m.gyHate = true;
  const eq = allText.match(/equipped creature gets \+(\d+)\/\+(\d+)(?: and has ([a-z, ]+))?/);
  const ec = allText.match(/(?:^|\n)equip (?:—)?\{(\d+)\}/) ?? allText.match(/(?:^|\n)equip ((?:\{[^}]+\})+)/);
  if (eq && /equipment/.test(card.typeLine.toLowerCase()))
    m.equip = { p: +eq[1], t: +eq[2], haste: /haste/.test(eq[3] ?? ""), cost: ec ? pipsOf(ec[1].startsWith("{") ? ec[1] : `{${ec[1]}}`).cmc : 2 };
  if (all.some((l) => /^storm\b/.test(l))) m.storm = true;
  if (isSpell && /^you may play a card you own from outside the game this turn/m.test(text)) m.wish = true;
  if (isSpell && /each instant and sorcery card in your graveyard gains flashback until end of turn/.test(text)) m.pastInFlames = true;
  const im = text.match(/exile the top (\w+) cards of your library\. until the end of your next turn, you may play those cards/);
  if (im) {
    m.impulse = wordNum(im[1]);
    prof.draw = Math.max(prof.draw, m.impulse);
  }
  if (isSpell && /look at the top three cards of your library\. put one of them into your hand[^.]*and exile one of them\. you may play the exiled card this turn/.test(text))
    prof.draw = Math.max(prof.draw, 2);
  if (/whenever you cast an instant or sorcery spell during your turn, flip a coin/.test(allText)) m.coinFlip = true;
  const pe = text.match(/exile target nonland permanent if its mana value is less than or equal to the number of colors of mana spent/);
  if (pe) {
    m.exileMv = 2;
    prof.removal = true;
    prof.exiles = true;
    prof.removalMv = { mv: 2, revolt: 2 };
  }
  if (/destroy each artifact, creature, and enchantment with mana value less than or equal to the amount of \{e\} paid/.test(text))
    prof.boardwipe = true;
  if (/(?:^|\n)this creature can't be blocked except by three or more creatures/.test(allText)) m.unblockable = true;
  addPioneerAbilities(prof, card, text, all, m);
  addStandardAbilities(prof, card, text, all, m);
  addPauperAbilities(prof, text, all, m);
  addLegacyAbilities(prof, card, text, all, m);
  if (Object.keys(m).length > 0) prof.meta = m;
}

// Artefatti controllati (affinità, Costrutti).
function artCount(p: Player): number {
  let n = p.treasures + p.baubles.length + (p.munitions ?? 0);
  for (const c of p.creatures) if (c.p.types.includes("artifact")) n++;
  for (const s of p.statics) if (s.types.includes("artifact")) n++;
  for (const mp of p.manaPerms) if (mp.art) n++;
  return n;
}

function metaP(c: Creature): number {
  let v = c.pumpP ?? 0;
  for (const g of c.gear ?? []) v += g.meta?.equip?.p ?? 0;
  const m = c.p.meta;
  if (!m) return v;
  if (m.construct) v += artCount(c.owner);
  if (m.landsPT) v += c.owner.lands.length;
  if (m.delirium && gyTypes([c.owner]) >= 4) v += m.delirium.p;
  if (m.tombRaider && artCount(c.owner) > 0) v += 1;
  return v;
}
function metaT(c: Creature): number {
  let v = 0;
  for (const g of c.gear ?? []) v += g.meta?.equip?.t ?? 0;
  const m = c.p.meta;
  if (!m) return v;
  if (m.construct) v += artCount(c.owner);
  if (m.landsPT) v += c.owner.lands.length;
  if (m.delirium && gyTypes([c.owner]) >= 4) v += m.delirium.t;
  return v;
}

// Costo effettivo: riduzioni (Ruby Medallion, Ral, affinità) e mana phyrexiano
// pagato con la vita.
function effCost(
  c: Profile,
  me: Player,
): { cmc: number; pips: Partial<Record<Color, number>>; life: number } {
  let cmc = c.cmc;
  let pips = c.pips;
  let life = 0;
  const colored = COLORS.reduce((a, k) => a + (c.pips[k] ?? 0), 0);
  let cut = 0;
  for (const s of [...me.statics, ...me.creatures.map((x) => x.p)]) {
    const cl = s.meta?.costLess;
    if (!cl) continue;
    if (cl.red && (c.colors ?? []).includes("R")) cut += cl.red;
    if (cl.instSorc && c.isSpell) cut += cl.instSorc;
  }
  if (c.meta?.affinity) cut += artCount(me);
  if (c.meta?.gyDiscount) cut += me.graveyard.filter((x) => x.isSpell).length;
  if (c.meta?.elementalDiscount)
    cut += Math.max(0, ...me.creatures.filter((x) => (x.p.subtypes ?? []).includes("elemental")).map((x) => x.p.cmc));
  cmc -= Math.min(Math.max(0, cmc - colored), cut);
  // X da pagare: Indomitable Creativity (X=1), Lively Dirge (tutti i modi).
  if (c.meta?.creativity) cmc += 1;
  if (c.meta?.dirge) cmc += 3;
  if (c.meta?.extraCost) cmc += c.meta.extraCost;
  // Sphere of Resistance / Trinisphere (di entrambi i giocatori).
  if (!c.isLand) {
    const st = [...me.statics, ...(me.foe?.statics ?? [])];
    for (const x of st) cmc += x.meta?.taxAll ?? 0;
    if (st.some((x) => x.meta?.trinisphere)) cmc = Math.max(3, cmc);
  }
  if (c.meta?.delve) cut += me.graveyard.length;
  if (c.meta?.domain) cut += new Set(me.lands.flatMap((l) => (l.types ?? []).filter((t) => BASIC_TYPES.has(t)))).size;
  if (c.meta?.chalice) cmc += 2 * c.meta.chalice;
  if (c.meta?.landGrant && !me.hand.some((x) => x.isLand)) {
    cmc = 0;
    pips = {};
  }
  if (c.meta?.fireblast && me.lands.filter((l) => (l.types ?? []).includes("mountain")).length >= 2 && MATCH.manaNow < cmc) {
    cmc = 0;
    pips = {};
  }
  const lp = c.meta?.lifePips ?? 0;
  if (lp > 0 && me.life > 8) {
    pips = {};
    cmc = Math.max(0, cmc - lp);
    life = 2 * lp;
  }
  if (!c.isLand && me.statics.some((x) => x.meta?.omniscience)) return { cmc: 0, pips: {}, life: 0 };
  return { cmc, pips, life };
}

function stormCount(me: Player): number {
  return me.spellsTurn === MATCH.turn ? (me.spellsN ?? 0) : 0;
}

// Un artefatto entra: Munizioni (Weapons Manufacturing), Kappa Cannoneer.
function artifactEnters(me: Player, art: Profile, log: Log) {
  if (!art.isToken)
    for (const s of me.statics)
      if (s.meta?.munitions) {
        me.munitions = (me.munitions ?? 0) + 1;
        detail(log, `${s.name}: ${me.name} crea una pedina Munizioni (artefatti ${artCount(me)})`);
      }
  for (const c of me.creatures)
    if (c.p.meta?.artGrow && c.p !== art) {
      c.plus++;
      detail(log, `${c.p.name}: segnalino +1/+1 (${pw(c)}/${tg(c)}), non può essere bloccata`);
    }
}

// Pedina artefatto creatura (Costrutto, Drone).
function artifactToken(me: Player, opp: Player, t: TokenSpec, log: Log, src: string, meta?: MetaAbilities) {
  const made = makeTokens(me, opp, t, log, src);
  for (const c of made) {
    c.p.types = ["artifact", "creature"];
    if (meta) c.p.meta = { ...(c.p.meta ?? {}), ...meta };
    artifactEnters(me, c.p, log);
  }
  return made;
}

// Esilia il miglior permanente avversario (colorato se richiesto).
function exileBestPermanent(opp: Player, colored: boolean, log: Log, src: string): boolean {
  const ok = (p: Profile) => !colored || (p.colors ?? []).length > 0;
  const t = opp.creatures
    .filter((c) => ok(c.p))
    .sort((a, b) => threatOf(b.p, opp) + pw(b) - (threatOf(a.p, opp) + pw(a)))[0];
  if (t) {
    opp.creatures.splice(opp.creatures.indexOf(t), 1);
    say(log, `${src}: esilia ${t.p.name} di ${opp.name}`, [src, t.p.name]);
    creaturesLeave(opp, [t], log, true);
    return true;
  }
  const st = opp.statics.filter(ok).sort((a, b) => b.cmc - a.cmc)[0];
  if (st) {
    opp.statics.splice(opp.statics.indexOf(st), 1);
    say(log, `${src}: esilia ${st.name} di ${opp.name}`, [src, st.name]);
    return true;
  }
  if (!colored && opp.lands.length > 0) {
    const l = opp.lands.pop()!;
    say(log, `${src}: esilia una terra di ${opp.name}${l.card ? ` (${l.card.name})` : ""}`, [src]);
    return true;
  }
  return false;
}

// Abilità che si attivano al lancio (prima di un eventuale counter).
function onCast(spell: Profile, me: Player, opp: Player, myColors: Color[], log: Log) {
  if (me.spellsTurn !== MATCH.turn) {
    me.spellsTurn = MATCH.turn;
    me.spellsN = 0;
  }
  me.spellsN = (me.spellsN ?? 0) + 1;
  if (!spell.isCreature)
    for (const c of me.creatures) {
      const sp = c.p.meta?.spellPump;
      if (!sp) continue;
      c.pumpP = (c.pumpP ?? 0) + sp.p - sp.t;
      c.pump += sp.t;
      detail(log, `${c.p.name}: +${sp.p}/+${sp.t} (magia non creatura)`);
    }
  if (me.spellsN === 2)
    for (const s of me.statics)
      if (s.meta?.flurry) makeTokens(me, opp, s.meta.flurry, log, s.name);
  if (spell.types.includes("artifact"))
    for (const c of me.creatures.slice())
      if (c.p.meta?.onArtifactCast)
        artifactToken(me, opp, c.p.meta.onArtifactCast, log, c.p.name, { blockFlyersOnly: true });
  const ce = spell.meta?.castExile;
  if (ce) for (let k = 0; k < ce.n; k++) exileBestPermanent(opp, ce.colored, log, spell.name);
  if ((spell.colors ?? []).length === 0 && !spell.isLand)
    for (const c of me.creatures)
      if (c.p.meta?.colorlessExile && c.p !== spell) exileBestPermanent(opp, true, log, c.p.name);
  if (spell.isSpell && MATCH.active === me)
    for (const c of me.creatures)
      if (c.p.meta?.coinFlip && me.rng() < 0.5) {
        me.life -= 1;
        detail(log, `${c.p.name}: moneta persa, 1 danno a ${me.name}`);
      }
  if (spell.meta?.storm && spell.burn > 0) {
    const copies = me.spellsN - 1;
    if (copies > 0) {
      opp.life -= copies * spell.burn;
      say(log, `${spell.name}: tempesta ${copies}, ${copies} copie fanno ${copies * spell.burn} danni (${opp.name} a ${opp.life})`, [spell.name]);
    }
  }
  if (spell.meta?.cascade) cascade(spell, me, opp, myColors, log);
  if (spell.meta?.sacCost) sacFodder(me, opp, spell.meta.sacCost, log, spell.name);
  spellDamage(spell, me, opp, log);
  pauperOnCast(spell, me, opp, log);
  lvOnCast(spell, me, log);
}

// Cascata: rivela finché trova una magia non terra di costo minore, la lancia gratis.
function cascade(spell: Profile, me: Player, opp: Player, myColors: Color[], log: Log) {
  const seen: Profile[] = [];
  for (let i = me.top; i < me.library.length; i++) {
    const c = me.library[i];
    if (c.isLand || c.cmc >= spell.cmc) {
      seen.push(c);
      continue;
    }
    me.library.splice(i, 1);
    // Le altre carte rivelate in fondo al grimorio.
    for (const x of seen) me.library.splice(me.library.indexOf(x), 1);
    me.library.push(...seen);
    say(log, `${spell.name}: cascata, ${me.name} rivela ${seen.length + 1} carte e lancia gratis ${c.name}`, [spell.name, c.name]);
    onCast(c, me, opp, myColors, log);
    resolve(c, me, opp, myColors, log);
    return;
  }
}

// Living End: ognuno esilia le creature dal cimitero, sacrifica quelle in campo,
// poi rimette in campo quelle esiliate.
function livingEnd(me: Player, opp: Player, spell: Profile, log: Log) {
  // In risposta l'avversario esilia il nostro cimitero (Tormod's Crypt, Nihil Spellbomb).
  const hate = opp.statics.find((s) => s.meta?.gyHate);
  if (hate && me.graveyard.some((c) => c.isCreature)) {
    opp.statics.splice(opp.statics.indexOf(hate), 1);
    toGraveyard(opp, [hate], log);
    say(log, `${opp.name} sacrifica ${hate.name} in risposta: esilia il cimitero di ${me.name} (${me.graveyard.length} carte)`, [hate.name]);
    me.graveyard = [];
  }
  const back = new Map<Player, Profile[]>();
  for (const p of [me, opp]) {
    const cs = p.graveyard.filter((c) => c.isCreature && !c.isPlaneswalker);
    back.set(p, cs);
    p.graveyard = p.graveyard.filter((c) => !cs.includes(c));
  }
  const died = me.creatures.length + opp.creatures.length;
  for (const p of [me, opp]) {
    const cs = p.creatures.filter((c) => !c.p.isPlaneswalker);
    p.creatures = p.creatures.filter((c) => c.p.isPlaneswalker);
    creaturesLeave(p, cs, log);
  }
  for (const p of [me, opp])
    for (const c of back.get(p)!) p.creatures.push(newCreature(c, p, true));
  toGraveyard(me, [spell], log);
  say(
    log,
    `${me.name} risolve ${spell.name}: ${died} creature sacrificate, tornano in campo ${back.get(me)!.length} creature di ${me.name} e ${back.get(opp)!.length} di ${opp.name}`,
    [spell.name, ...back.get(me)!.map((c) => c.name)],
  );
}

// Wish: approssimato come Grapeshot preso dalla sideboard.
function wishFor(me: Player, spell: Profile, log: Log) {
  const g: Profile = {
    ...tokenProfile("Grapeshot", 0, 0, false),
    isCreature: false,
    isToken: false,
    isSpell: true,
    cmc: 2,
    pips: { R: 1 },
    colors: ["R"],
    burn: 1,
    types: ["sorcery"],
    subtypes: [],
    meta: { storm: true },
  };
  me.hand.push(g);
  toGraveyard(me, [spell], log);
  say(log, `${me.name} lancia ${spell.name}: prende Grapeshot da fuori partita`, [spell.name]);
}

// Past in Flames: istantanei e stregonerie del cimitero si possono rilanciare.
function pastInFlames(me: Player, spell: Profile, log: Log) {
  const fb = me.graveyard.filter((c) => c.isSpell && c !== spell && !c.meta?.pastInFlames);
  if (fb.length === 0) return;
  me.graveyard = me.graveyard.filter((c) => !fb.includes(c));
  me.flashback = new Set(fb);
  me.hand.push(...fb);
  say(log, `${spell.name}: ${me.name} può rilanciare dal cimitero ${fb.map((c) => c.name).join(", ")}`, [spell.name]);
}

// Isochron Scepter: imprime un istantaneo da 2 o meno (meglio Orim's Chant).
function imprint(me: Player, spell: Profile, log: Log) {
  const ok = me.hand
    .filter((c) => c.isInstant && !c.isCreature && c.cmc <= 2 && !c.isLand)
    .sort((a, b) => Number(!!b.meta?.chant) - Number(!!a.meta?.chant) || Number(b.removal) - Number(a.removal))[0];
  if (!ok) return;
  me.hand.splice(me.hand.indexOf(ok), 1);
  me.imprinted = ok;
  say(log, `${spell.name}: ${me.name} imprime ${ok.name}`, [spell.name, ok.name]);
}

// Orim's Chant / Silence nel mantenimento avversario (o con Isochron Scepter).
function chantStep(caster: Player, active: Player, log: Log) {
  if (caster.silencedTurn === MATCH.turn) return;
  const spells = active.hand.some((c) => !c.isLand && c.cmc <= mana(active).total + 1);
  const attackers = active.creatures.some((c) => !c.p.isPlaneswalker && pw(c) > 0);
  if (!spells && !attackers) return;
  const sc = caster.statics.find((s) => s.meta?.imprint);
  if (sc && caster.imprinted?.meta?.chant && caster.manaLeft >= 2) {
    spendMana(caster, 2);
    applyChant(caster, active, caster.imprinted, caster.manaLeft >= 1 && !!caster.imprinted.meta.chant.kicker, log, sc.name);
    return;
  }
  const i = caster.hand.findIndex(
    (c) => c.meta?.chant && c.cmc <= caster.manaLeft && (spells || (c.meta.chant.kicker && caster.manaLeft >= c.cmc + 1)),
  );
  if (i < 0) return;
  // Si usa quando l'avversario ha qualcosa da lanciare o attaccanti pericolosi.
  const c = caster.hand.splice(i, 1)[0];
  spendMana(caster, c.cmc);
  const kick = !!c.meta!.chant!.kicker && caster.manaLeft >= 1 && active.creatures.some((x) => pw(x) > 0);
  if (kick) spendMana(caster, 1);
  applyChant(caster, active, c, kick, log);
  toGraveyard(caster, [c], log);
}
function applyChant(caster: Player, active: Player, c: Profile, kick: boolean, log: Log, via?: string) {
  active.silencedTurn = MATCH.turn;
  if (kick) active.noAttackTurn = MATCH.turn;
  say(
    log,
    `${caster.name} ${via ? `copia ${c.name} con ${via}` : `lancia ${c.name}`} nel mantenimento di ${active.name}: non può lanciare magie${kick ? " né attaccare" : ""} in questo turno`,
    via ? [via, c.name] : [c.name],
  );
}

// Ciclo con le terre (swampcycling) quando manca la terra da giocare, Expedition Map.
function landSearch(me: Player, log: Log): number {
  if (me.hand.some((c) => c.isLand) && !tronMissingInHand(me) && !depthsMissing(me)) return 0;
  const avail = mana(me);
  const map = me.statics.find((s) => s.meta?.landTutor);
  if (map && avail.total >= map.meta!.landTutor!) {
    const i = pickLand(me);
    if (i >= 0) {
      const l = me.library.splice(i, 1)[0];
      shuffleFrom(me);
      me.hand.push(l);
      me.statics.splice(me.statics.indexOf(map), 1);
      toGraveyard(me, [map], log);
      say(log, `${me.name} sacrifica ${map.name}: cerca ${l.name}`, [map.name, l.name]);
      return map.meta!.landTutor!;
    }
  }
  if (me.hand.some((c) => c.isLand)) return 0;
  const cy = me.hand.find((c) => c.meta?.cycling?.land && canAfford(c.meta.cycling, avail.total, avail.src));
  if (!cy) return 0;
  const t = cy.meta!.cycling!.land!;
  const i = me.library.findIndex((c, k) => k >= me.top && c.isLand && c.landTypes.includes(t));
  me.hand.splice(me.hand.indexOf(cy), 1);
  toGraveyard(me, [cy], log);
  if (i >= 0) {
    const l = me.library.splice(i, 1)[0];
    shuffleFrom(me);
    me.hand.push(l);
    say(log, `${me.name} cicla ${cy.name}: cerca ${l.name}`, [cy.name, l.name]);
  }
  return cy.meta!.cycling!.cmc;
}
// Le terre di Urza che mancano (né in campo né in mano).
function tronMissing(me: Player, withHand: boolean): string[] {
  const have = new Set<string>();
  for (const l of me.lands) for (const t of l.card?.subtypes ?? []) have.add(t);
  if (withHand) for (const c of me.hand) if (c.isLand) for (const t of c.subtypes ?? []) have.add(t);
  const deck = [...me.library.slice(me.top), ...me.hand, ...me.lands.map((l) => l.card!).filter(Boolean)];
  if (!deck.some((c) => c.meta?.tron)) return [];
  return ["mine", "power-plant", "tower"].filter((t) => !have.has(t));
}
function tronMissingInHand(me: Player): boolean {
  return tronMissing(me, true).length > 0;
}
// Dark Depths / Thespian's Stage: il pezzo che manca (né in campo né in mano).
function depthsMissing(me: Player): "depths" | "stage" | null {
  const has = (k: "depths" | "stage") => me.lands.some((l) => l.card?.meta?.[k]) || me.hand.some((c) => c.meta?.[k]);
  const lib = me.library.slice(me.top);
  if (!lib.some((c) => c.meta?.depths || c.meta?.stage) && !has("depths") && !has("stage")) return null;
  if (has("depths") && !has("stage") && lib.some((c) => c.meta?.stage)) return "stage";
  if (has("stage") && !has("depths") && lib.some((c) => c.meta?.depths)) return "depths";
  if (!has("depths") && !has("stage") && lib.some((c) => c.meta?.depths)) return "depths";
  return null;
}
function pickLand(me: Player): number {
  const dm = depthsMissing(me);
  if (dm) {
    const i = me.library.findIndex((c, k) => k >= me.top && !!c.meta?.[dm]);
    if (i >= 0) return i;
  }
  const miss = tronMissing(me, true);
  let first = -1;
  for (let i = me.top; i < me.library.length; i++) {
    const c = me.library[i];
    if (!c.isLand) continue;
    if (miss.some((t) => (c.subtypes ?? []).includes(t))) return i;
    if (first < 0) first = i;
  }
  return first;
}
// Mana extra delle terre di Urza con le altre due in campo.
function tronBonus(p: Player): number {
  if (moon()) return 0;
  const have = new Set<string>();
  for (const l of p.lands) for (const t of l.card?.subtypes ?? []) have.add(t);
  let n = 0;
  for (const l of p.lands) {
    const tr = l.card?.meta?.tron;
    if (!tr || (l.enteredTapped && l.enteredThisTurn)) continue;
    if (tr.needs.every((x) => have.has(x))) n += tr.add;
  }
  return n;
}

// Cicli a mana (Living End: si riempie il cimitero di creature).
function cycleStep(me: Player, tm: TurnMana, log: Log) {
  const lend = [...me.hand, ...me.library.slice(me.top)].some((c) => c.meta?.livingEnd);
  for (let i = me.hand.length - 1; i >= 0; i--) {
    const c = me.hand[i];
    const cy = c.meta?.cycling;
    if (!cy || cy.land) continue;
    const worth = lend ? c.isCreature : c.cmc > me.lands.length + 2;
    if (!worth || !canAfford(cy, tm.left, tm.src)) continue;
    tm.left -= cy.cmc;
    me.hand.splice(i, 1);
    const drew = draw(me) ? me.hand[me.hand.length - 1] : null;
    toGraveyard(me, [c], log);
    say(log, `${me.name} cicla ${c.name}${drew ? ` e pesca ${drew.name}` : ""}`, drew ? [c.name, drew.name] : [c.name]);
  }
  me.manaLeft = tm.left;
}

// Valore di una cascata (in Living End): creature nel nostro cimitero contro
// quelle in campo.
function cascadeValue(c: Profile, me: Player, opp: Player): number {
  const lib = me.library.slice(me.top);
  if (!lib.some((x) => x.meta?.livingEnd)) return 0;
  const gy = (p: Player) => p.graveyard.filter((x) => x.isCreature && !x.isPlaneswalker);
  const sum = (cs: Profile[]) => cs.reduce((s, x) => s + x.power + x.toughness, 0);
  const v =
    sum(gy(me)) - sum(gy(opp)) - me.creatures.reduce((s, x) => s + pw(x) + tg(x), 0) +
    opp.creatures.reduce((s, x) => s + pw(x) + tg(x), 0);
  void c;
  return gy(me).length >= 2 || v > 0 ? v : 0;
}

// Prima del combattimento: planeswalker (+), Nexus of Becoming, equipaggiamenti, Saga.
function metaPreCombat(me: Player, opp: Player, tm: TurnMana, log: Log) {
  pioneerPreCombat(me, opp, log);
  standardPreCombat(me, opp, tm, log);
  spyCombo(me, opp, log);
  lvPreCombat(me, opp, tm, log);
  for (const c of me.creatures) {
    const pp = c.p.meta?.pwPlus;
    if (!pp || c.born === MATCH.turn) continue;
    c.plus += pp.n;
    if (pp.gain) gainLife(me, pp.gain);
    for (let k = 0; k < pp.draw; k++) draw(me);
    say(log, `${c.p.name} +${pp.n}:${pp.gain ? ` ${me.name} guadagna ${pp.gain} vita` : ""}${pp.draw ? " e pesca una carta" : ""}`, [c.p.name]);
  }
  for (const s of me.statics.filter((x) => x.meta?.nexus)) {
    draw(me);
    const pick = me.hand
      .filter((c) => !c.isLand && (c.isCreature || c.types.includes("artifact")) && !c.isPlaneswalker)
      .sort((a, b) => b.cmc - a.cmc)[0];
    let made = "";
    if (pick && pick.cmc >= 3) {
      me.hand.splice(me.hand.indexOf(pick), 1);
      const tp: Profile = { ...pick, power: 3, toughness: 3, isCreature: true, isToken: true, types: [...new Set([...pick.types, "artifact", "creature"])] };
      allyEnters(me, opp, tp, log);
      me.creatures.push(newCreature(tp, me, true));
      made = `, esilia ${pick.name} e crea una sua copia 3/3`;
    }
    say(log, `${s.name}: ${me.name} pesca una carta${made}`, pick && made ? [s.name, pick.name] : [s.name]);
  }
  for (const s of me.statics) {
    const eq = s.meta?.equip;
    if (!eq || me.creatures.some((c) => c.gear?.includes(s))) continue;
    if (tm.left < eq.cost) continue;
    const t = me.creatures
      .filter((c) => !c.p.isPlaneswalker && !c.p.defender)
      .sort((a, b) => Number(!a.sick) - Number(!b.sick) || pw(a) - pw(b))
      .pop();
    if (!t || (t.sick && !eq.haste)) continue;
    tm.left -= eq.cost;
    me.manaLeft = tm.left;
    t.gear = [...(t.gear ?? []), s];
    if (eq.haste) t.sick = false;
    say(log, `${me.name} equipaggia ${s.name} a ${t.p.name} (${pw(t)}/${tg(t)})`, [s.name, t.p.name]);
  }
}

// Mantenimento: Saga di Urza, Deep Space 9, Orim's Chant dell'avversario.
function metaUpkeep(me: Player, opp: Player, log: Log) {
  chantStep(opp, me, log);
  sagaStep(me, opp, log);
  for (const l of me.lands.slice()) {
    if (!l.card?.meta?.saga) continue;
    me.sagas ??= new Map();
    const ch = (me.sagas.get(l) ?? 1) + 1;
    me.sagas.set(l, ch);
    const tok: TokenSpec = { n: 1, power: 0, toughness: 0, name: "Pedina Construct", subtypes: ["construct"], flying: false, lifelink: false, colors: [] };
    artifactToken(me, opp, tok, log, l.card.name, { construct: true });
    if (ch >= 3) {
      const i = me.library.findIndex((c, k) => k >= me.top && c.types.includes("artifact") && !c.isLand && c.cmc <= 1);
      if (i >= 0) {
        const a = me.library.splice(i, 1)[0];
        shuffleFrom(me);
        say(log, `${l.card.name} capitolo III: cerca ${a.name} e lo mette in campo`, [l.card.name, a.name]);
        resolve(a, me, opp, [], log);
      }
      me.lands.splice(me.lands.indexOf(l), 1);
      me.sagas.delete(l);
      toGraveyard(me, [l.card], log);
      say(log, `${me.name} sacrifica ${l.card.name} (ultimo capitolo)`, [l.card.name]);
    }
  }
  for (const s of me.statics) if (s.meta?.topPermanents) topPermanents(me, opp, s, log);
  standardUpkeep(me, log);
  pauperUpkeep(me, log);
  lvUpkeep(me, opp, log);
}

function topPermanents(me: Player, opp: Player, src: Profile, log: Log) {
  const n = src.meta!.topPermanents!;
  const got: string[] = [];
  for (let k = 0; k < n && me.top < me.library.length; k++) {
    const c = me.library[me.top++];
    if (c.isLand) {
      me.lands.push({ colors: c.producedMana, enteredTapped: false, enteredThisTurn: true, basic: c.basic, types: c.landTypes, card: c });
      got.push(c.name);
    } else if (c.types.some((t) => PERMANENT_TYPES.has(t))) {
      resolve(c, me, opp, [], log);
      got.push(c.name);
    }
  }
  say(log, `${src.name}: ${me.name} esilia le prime ${n} carte e mette in campo ${got.length ? got.join(", ") : "nessun permanente"}`, [src.name, ...got]);
}

// Effetti "quando entra" delle meccaniche meta (planeswalker −, danni a tutte
// le creature, terre dal grimorio).
function metaEffects(p: Profile, me: Player, opp: Player, log: Log, self?: Creature) {
  const m = p.meta;
  if (!m) return;
  pioneerEffects(p, me, opp, log, self);
  standardEffects(p, me, opp, log, self);
  pauperEffects(p, me, opp, log, self);
  lvEffects(p, me, opp, log, self);
  if (m.dmgWipe) {
    for (const pl of [me, opp]) {
      const dead = pl.creatures.filter((c) => !c.p.isPlaneswalker && tg(c) - c.damage <= m.dmgWipe!);
      if (!dead.length) continue;
      pl.creatures = pl.creatures.filter((c) => !dead.includes(c));
      say(log, `${p.name}: ${m.dmgWipe} danni a ogni creatura, muoiono ${dead.map((c) => c.p.name).join(", ")}`, [p.name]);
      creaturesLeave(pl, dead, log);
    }
    const st = opp.statics.sort((a, b) => b.cmc - a.cmc)[0];
    if (st && /destroy target noncreature permanent/.test("")) void st;
  }
  if (m.rampLands) {
    let k = 0;
    for (let i = me.top; i < me.library.length && k < m.rampLands; i++) {
      const c = me.library[i];
      if (!c.isLand) continue;
      me.library.splice(i--, 1);
      me.lands.push({ colors: c.producedMana, enteredTapped: true, enteredThisTurn: true, basic: c.basic, types: c.landTypes, card: c });
      k++;
    }
    if (k) say(log, `${p.name}: ${me.name} mette in campo ${k} terre dal grimorio`, [p.name]);
  }
  if (m.topPermanents && !self) topPermanents(me, opp, p, log);
  if (self && m.pwMinus) {
    const pm = m.pwMinus;
    const parts: string[] = [];
    if (pm.bounce) {
      const t = opp.creatures.filter((c) => !c.p.isPlaneswalker).sort((a, b) => threatOf(b.p, opp) + pw(b) - (threatOf(a.p, opp) + pw(a)))[0];
      if (t) {
        opp.creatures.splice(opp.creatures.indexOf(t), 1);
        if (!t.p.isToken) opp.hand.push(t.p);
        parts.push(`fa tornare in mano ${t.p.name}`);
      }
    }
    if (pm.dmg) {
      const t = opp.creatures.find((c) => tg(c) - c.damage <= pm.dmg);
      if (t) {
        opp.creatures.splice(opp.creatures.indexOf(t), 1);
        creaturesLeave(opp, [t], log);
        parts.push(`${pm.dmg} danni uccidono ${t.p.name}`);
      } else {
        opp.life -= pm.dmg;
        parts.push(`${pm.dmg} danni a ${opp.name}`);
      }
    }
    for (let k = 0; k < pm.draw; k++) draw(me);
    if (pm.draw) parts.push("pesca una carta");
    if (parts.length) {
      self.counters += pm.cost;
      say(log, `${p.name} −${pm.cost}: ${parts.join(", ")}`, [p.name]);
    }
  }
}

// Fine turno: le carte con flashback di Past in Flames non lanciate tornano
// nel cimitero.
function metaEndTurn(me: Player, log: Log) {
  pioneerEndTurn(me, log);
  if (me.monarch && draw(me)) say(log, `${me.name} è il monarca: pesca una carta`);
  if (!me.flashback?.size) return;
  const back = me.hand.filter((c) => me.flashback!.has(c));
  me.hand = me.hand.filter((c) => !me.flashback!.has(c));
  me.graveyard.push(...back);
  me.flashback = undefined;
  if (back.length) detail(log, `${back.length} carte con flashback restano nel cimitero`);
}

// Punteggio delle magie con meccaniche meta (undefined = valutazione normale).
function metaScore(c: Profile, me: Player, opp: Player): number | undefined {
  const m = c.meta;
  if (!m) return undefined;
  const ps = pioneerScore(c, me, opp);
  if (ps !== undefined) return ps;
  const ss = standardScore(c, me, opp);
  if (ss !== undefined) return ss;
  const pp = pauperScore(c, me, opp);
  if (pp !== undefined) return pp;
  const lv = lvScore(c, me, opp);
  if (lv !== undefined) return lv;
  const storm = stormDeck(me);
  if (storm && (m.ritual || m.impulse || (c.isSpell && c.draw > 0 && !m.storm)))
    return me.goOff === MATCH.turn ? (m.ritual ? 52 : 48) : 0;
  if (m.ritual) {
    // Rituale: solo se dopo si può lanciare qualcos'altro.
    const after = MATCH.manaNow - effCost(c, me).cmc + m.ritual;
    const enables = me.hand.some(
      (x) => x !== c && !x.isLand && !x.meta?.ritual && effCost(x, me).cmc > MATCH.manaNow && effCost(x, me).cmc <= after,
    );
    if (c.draw > 0 && m.ritual >= effCost(c, me).cmc) return 48;
    return enables ? 52 : 0;
  }
  if (m.wish) return me.goOff === MATCH.turn ? 2 : 0;
  if (m.storm) return c.burn * (stormCount(me) + 1) >= opp.life ? 1000 : me.goOff === MATCH.turn ? 1 : 0;
  if (m.pastInFlames) return me.graveyard.filter((x) => x.isSpell).length >= 3 ? 50 : 0;
  if (m.costLess && !c.isCreature) return me.hand.filter((x) => !x.isLand && x !== c).length >= 2 ? 58 : 25;
  if (m.imprint) return me.hand.some((x) => x.isInstant && !x.isCreature && x.cmc <= 2) ? 55 : 0;
  if (m.landTutor) return tronMissing(me, true).length > 0 ? 55 : 20;
  if (m.flurry || m.munitions) return 45;
  if (m.gyHate && !c.isCreature) return 8;
  if (m.equip && !c.isCreature) return me.creatures.length > 0 ? 30 : 15;
  if (m.dmgWipe) {
    const k = (p: Player) => p.creatures.filter((x) => !x.p.isPlaneswalker && tg(x) - x.damage <= m.dmgWipe!).length;
    return 30 + (k(opp) - k(me)) * 15;
  }
  if (m.rampLands || m.topPermanents || m.nexus) return 70;
  if (m.cascade) {
    const v = cascadeValue(c, me, opp);
    if (v > 0) return 80 + v;
    // Con Living End nel grimorio la cascata si tiene per quando il cimitero è pieno.
    if (me.library.slice(me.top).some((x) => x.meta?.livingEnd))
      return MATCH.turn >= 16 && v >= 0 && c.isCreature ? undefined : 0;
    return c.isCreature ? undefined : 0;
  }
  return undefined;
}

// Mazzo tempesta: ha un finale con tempesta (Grapeshot) o Wish.
function stormDeck(me: Player): boolean {
  return [...me.hand, ...me.library.slice(me.top), ...me.graveyard].some((c) => c.meta?.storm || c.meta?.wish);
}

// Tempesta: si parte solo se la catena di magie in mano basta per uccidere
// (rituali per primi, poi le magie più economiche, poi Wish → Grapeshot).
function stormPlan(me: Player, opp: Player, avail: number, log: Log) {
  if (!stormDeck(me) || me.goOff === MATCH.turn) return;
  let m = avail;
  let storm = stormCount(me);
  const hand = me.hand.filter((c) => !c.isLand && !c.meta?.storm && !c.meta?.wish && !c.isCreature && !c.meta?.costLess);
  hand.sort((a, b) => (b.meta?.ritual ?? 0) - effCost(b, me).cmc - ((a.meta?.ritual ?? 0) - effCost(a, me).cmc));
  let pif = false;
  for (const c of hand) {
    const k = effCost(c, me).cmc;
    if (k > m) continue;
    if (c.meta?.pastInFlames) {
      pif = true;
      continue;
    }
    m += (c.meta?.ritual ?? 0) - k;
    storm++;
    // Le carte pescate o esiliate (Wrenn's Resolve) allungano la catena.
    if (c.draw > 0) {
      storm += c.draw * 0.6;
      m += c.draw * 0.3;
    }
  }
  if (pif && m >= 4) {
    storm += 1 + me.graveyard.filter((c) => c.isSpell).length + Math.floor(storm / 2);
    m -= 4;
  }
  const grape = me.hand.find((c) => c.meta?.storm);
  const wish = me.hand.find((c) => c.meta?.wish);
  let dmg = 0;
  if (grape && m >= effCost(grape, me).cmc) dmg = storm + 1;
  else if (wish && m >= effCost(wish, me).cmc + 1) dmg = storm + 2;
  if (dmg >= opp.life || (dmg >= opp.life * 0.6 && MATCH.turn >= 16)) {
    me.goOff = MATCH.turn;
    say(log, `${me.name} parte con la tempesta: ${Math.floor(dmg)} danni previsti`);
  }
}

function addPioneerAbilities(prof: Profile, card: CardInfo, text: string, all: string[], m: MetaAbilities) {
  const allText = all.join("\n");
  // "Add one mana" solo nel promemoria di un Tesoro: non è una fonte di mana.
  if (prof.manaAbility?.kind === "permanent" && !card.isLand) {
    const bare = (card.oracleText || "").toLowerCase().replace(/\([^)]*\)/g, "");
    if (!/\{t\}[^:\n]*: add/.test(bare)) prof.manaAbility = undefined;
  }
  const tl = card.typeLine.toLowerCase();
  const crew = allText.match(/(?:^|\n)crew (\d+)/);
  if (crew && /vehicle/.test(tl)) {
    m.vehicle = parseInt(crew[1], 10);
    prof.isCreature = false;
  }
  if (/at the beginning of combat on your turn, return target vehicle card from your graveyard to the battlefield/.test(allText)) m.greasefang = true;
  for (const l of all) {
    const a = l.match(/^whenever this(?: [a-z]+)? attacks?, (.*)$/);
    if (!a) continue;
    const t = parseToken(a[1]);
    if (t && /attacking/.test(a[1])) m.attackMake = { ...t, attacking: true };
    if (/create a token that's a copy of target token you control/.test(a[1])) m.attackCopyToken = true;
    if (/reveal cards from the top of your library until you reveal a creature card\. put that card onto the battlefield tapped and attacking/.test(a[1])) m.attackCheat = true;
    const mi = a[1].match(/defending player exiles the top (\w+) cards of their library/);
    if (mi) m.attackMill = wordNum(mi[1]);
  }
  if (/this spell costs \{1\} less to cast for each instant and sorcery card in your graveyard|this spell costs \{x\} less to cast, where x is the number of cards in your graveyard that are instant cards, sorcery cards/.test(allText))
    m.gyDiscount = true;
  if (/this spell costs \{x\} less to cast, where x is the greatest mana value among elementals you control/.test(allText)) m.elementalDiscount = true;
  if (/when this creature enters, if you cast it, return all non-elemental creatures to their owners' hands/.test(allText)) m.bounceNonElemental = true;
  // Effetti scambiati per rimozioni (tappare, neutralizzare, rimbalzare le proprie).
  if (/tap up to (?:two|one|that many) target creatures/.test(text) && !/destroy|exile|damage/.test(text)) prof.removal = false;
  if (/^counter target creature or enchantment spell/m.test(allText) && prof.removal) {
    prof.removal = false;
    prof.counter = true;
  }
  if (/power and toughness are each equal to the number of lands you control/.test(allText)) m.landsPT = true;
  if (/then return all land cards from your graveyard to the battlefield tapped/.test(allText) && /^when [a-z ]*enters/m.test(allText)) m.landsBack = true;
  if (/you may put a land card from your hand onto the battlefield/.test(text)) m.landFromHand = true;
  if (/(?:^|\n)lands you control enter untapped/.test(allText)) m.untappedLands = true;
  if (/if you put a cave onto the battlefield this way, you gain (\d+) life/.test(text)) prof.lifegain = 0;
  if (card.isLand) {
    const lm = allText.match(/\{t\}: add three mana of any one color/);
    if (lm) m.landMana = 3;
    if (/when this land enters, sacrifice two (?:untapped )?lands/.test(allText)) m.sacTwoLands = true;
  }
  if (/destroy x target artifacts and\/or creatures\. for each permanent destroyed this way, its controller reveals cards from the top of their library until an artifact or creature card is revealed/.test(text)) {
    m.creativity = true;
    prof.removal = false;
  }
  if (/\bsaga\b/.test(tl) && !card.isLand) {
    const ch1 = allText.match(/(?:^|\n)i — (create [^.]*)/);
    if (ch1) prof.makeToken = parseToken(ch1[1]);
    if (prof.makeToken && /whenever this token attacks, create a treasure token/.test(allText)) m.attackTreasure = true;
    const loot = allText.match(/(?:^|\n)ii — you may discard up to (\w+) cards/);
    m.enchSaga = { back: card.name.split(" // ")[1], loot: loot ? wordNum(loot[1]) : 0 };
  }
  if (/whenever you cast a noncreature spell, this deals damage equal to that spell's mana value to any target/.test(allText)) m.spellDamage = true;
  if (/return target (?:spell or )?(?:nonland )?(?:spell or )?(?:permanent|creature)[a-z ]* to its owner's hand/.test(text) && !/you own|you control/.test(text.match(/return target[^.]*/)?.[0] ?? "")) {
    m.bounce = true;
    prof.removal = true;
  }
  const lk = allText.match(/exile each nonland permanent with mana value (\d+) or less until this enchantment leaves the battlefield/);
  if (lk) m.lockdown = parseInt(lk[1], 10);
  if (/exile target monocolored permanent/.test(text)) {
    m.monoOnly = true;
    prof.removal = true;
    prof.exiles = true;
  }
  if (/as an additional cost to cast this spell, sacrifice an artifact or creature/.test(allText)) m.sacCost = "any";
  else if (/as an additional cost to cast this spell, sacrifice an artifact/.test(allText)) m.sacCost = "artifact";
  if (/when [a-z' -]+ enters?, you may sacrifice another creature or artifact\. if you do, draw a card and create a treasure token/.test(allText)) m.sacOnEnter = true;
  if (/deadly|draw two cards and create a treasure token/.test(text) && m.sacCost) prof.draw = 2;
  const trk = text.match(/create an? (lander|blood|clue|map|food) token/) ?? (/investigate/.test(text) ? ["", "clue"] : null);
  if (trk) m.trinket = (m.trinket ?? 0) + 1;
  if (/its controller creates two map tokens/.test(text)) void 0;
  if (/when this creature dies, [^\n]*create a treasure token/.test(allText)) m.deathTreasure = true;
  const sa = allText.match(/whenever you sacrifice an artifact, this creature deals (\d+) damage to target opponent/);
  if (sa) m.onSacArtifact = parseInt(sa[1], 10);
  const st = allText.match(/whenever you sacrifice a token, target opponent loses (\d+) life/);
  if (st) m.onSacToken = parseInt(st[1], 10);
  const sx = allText.match(/whenever a player sacrifices a permanent, this creature deals (\d+) damage to any target/);
  if (sx) m.onSacAny = parseInt(sx[1], 10);
  if (/(?:^|\n)discard a card: (?:this creature|exile this creature|tap this creature)/.test(allText)) m.discardOutlet = true;
  const dg = allText.match(/return up to two creature cards with total mana value (\d+) or less from your graveyard to the battlefield/);
  if (dg && /search your library for a card, put it into your graveyard/.test(allText)) m.dirge = parseInt(dg[1], 10);
  if (/reveal the top ten cards of your library\. for each card type, you may put a card of that type from among the revealed cards into your hand/.test(text)) {
    m.atraxa = true;
    prof.draw = 4;
  }
  if (/whenever you discard a card, choose one that hasn't been chosen this turn/.test(allText)) m.monument = true;
  // Imparare: si scarta una carta per pescarne una (nessuna Lezione fuori partita).
  if (/(?:^|, |\. )learn\b/m.test(text) && !prof.rummage) {
    prof.rummage = 1;
    prof.draw = Math.max(prof.draw, 1);
    m.optLoot = true;
  }
  const rn = text.match(/return target creature card with mana value (\d+) or less from your graveyard to the battlefield/);
  if (rn && !prof.emptiness) {
    m.reanimMv = parseInt(rn[1], 10);
    prof.removal = false;
  }
  // Avventure (Hearth Elemental // Stoke Genius): conta la creatura.
  if (card.layout === "adventure" && prof.isCreature) {
    prof.isSpell = false;
    prof.draw = 0;
    prof.isInstant = false;
  }
  // Iroh's Demonstration: modale, non è uno spazzavia.
  if (/^• [^\n]*deals (\d+) damage to each creature your opponents control/m.test(allText)) prof.boardwipe = false;
  const fv = text.match(/deals damage to target creature or planeswalker equal to the number of cards in your hand/);
  if (fv) m.dmgRemoval = { n: 3, delirium: 3 };
  const ct = text.match(/deals damage equal to (\d+) plus the number of lesson cards in your graveyard to target creature/);
  if (ct) m.dmgRemoval = { n: parseInt(ct[1], 10) + 1, delirium: parseInt(ct[1], 10) + 1 };
  const sm = allText.match(/spell mastery — [^.]*deals (\d+) damage instead/);
  if (sm && m.dmgRemoval) m.dmgRemoval.delirium = parseInt(sm[1], 10);
  if (/^consult|look at the top x cards of your library, where x is the number of lands you control\. put one of those cards into your hand/.test(text)) prof.draw = Math.max(prof.draw, 1);
  if (/look at the top two cards of your library\. put one of them into your hand/.test(text)) prof.draw = Math.max(prof.draw, 1);
  if (/look at the top three cards of your library\. put one of those cards into your hand/.test(text)) prof.draw = Math.max(prof.draw, 1);
  // The Wandering Emperor −2: esilia una creatura tappata e guadagni 2 vita.
  if (prof.isPlaneswalker && /^[−-]2: exile target tapped creature\. you gain 2 life/m.test(allText)) {
    m.pwMinus = { cost: 2, bounce: false, draw: 0, dmg: 0 };
    prof.removal = true;
    prof.exiles = true;
    prof.lifegain = 2;
  }
  // Teferi, Hero of Dominaria −3: mette un permanente nel grimorio.
  if (prof.isPlaneswalker && /^[−-]3: put target nonland permanent into its owner's library/m.test(allText) && !m.pwMinus)
    m.pwMinus = { cost: 3, bounce: true, draw: 0, dmg: 0 };
}

// ---------------------------------------------------------------------------
// Meccaniche dei mazzi meta (Pioneer).
// ---------------------------------------------------------------------------
// Lotus Field: entrando sacrifica due terre stappate (le meno utili).
function sacTwoLands(me: Player, land: Profile, log: Log) {
  const others = me.lands.filter((l) => l.card !== land).sort((a, b) => Number(!!b.basic) - Number(!!a.basic));
  const gone = others.slice(0, 2);
  me.lands = me.lands.filter((l) => !gone.includes(l));
  toGraveyard(me, gone.map((l) => l.card!).filter(Boolean), log);
  if (gone.length) say(log, `${land.name}: ${me.name} sacrifica ${gone.map((l) => l.card?.name ?? "una terra").join(", ")}`, [land.name]);
}

// Carburante per i sacrifici: pedine artefatto, Tesori, pedine creatura,
// creature che lasciano valore morendo.
function hasFodder(me: Player, kind: "artifact" | "any"): boolean {
  if ((me.trinkets ?? 0) > 0 || me.treasures > 0 || (me.munitions ?? 0) > 0) return true;
  if (me.creatures.some((c) => c.p.types.includes("artifact"))) return true;
  if (kind === "artifact") return me.statics.some((s) => s.types.includes("artifact") && !s.meta?.vehicle);
  return me.creatures.some((c) => c.p.isToken || c.p.meta?.deathTreasure || pw(c) <= 1);
}
function sacFodder(me: Player, opp: Player, kind: "artifact" | "any", log: Log, src: string): boolean {
  let what = "";
  let art = true;
  let tok = true;
  if ((me.trinkets ?? 0) > 0) {
    me.trinkets!--;
    what = "una pedina artefatto";
  } else if ((me.munitions ?? 0) > 0) {
    me.munitions!--;
    what = "una pedina Munizioni";
  } else if (kind === "any" && me.creatures.some((c) => c.p.isToken || c.p.meta?.deathTreasure)) {
    const c = me.creatures.filter((x) => x.p.isToken || x.p.meta?.deathTreasure).sort((a, b) => pw(a) - pw(b))[0];
    me.creatures.splice(me.creatures.indexOf(c), 1);
    what = c.p.name;
    art = c.p.types.includes("artifact");
    tok = c.p.isToken;
    creaturesLeave(me, [c], log);
  } else if (me.treasures > 0) {
    me.treasures--;
    what = "un Tesoro";
  } else {
    const c = me.creatures.find((x) => x.p.types.includes("artifact")) ?? (kind === "any" ? me.creatures.slice().sort((a, b) => pw(a) - pw(b))[0] : undefined);
    if (c) {
      me.creatures.splice(me.creatures.indexOf(c), 1);
      what = c.p.name;
      art = c.p.types.includes("artifact");
      tok = c.p.isToken;
      creaturesLeave(me, [c], log);
    } else {
      const st = me.statics.find((x) => x.types.includes("artifact") && !x.meta?.vehicle);
      if (!st) return false;
      me.statics.splice(me.statics.indexOf(st), 1);
      toGraveyard(me, [st], log);
      what = st.name;
      tok = false;
    }
  }
  me.leftTurn = MATCH.turn;
  say(log, `${me.name} sacrifica ${what} (${src})`, [src]);
  onSacrifice(me, opp, art, tok, log);
  return true;
}
// Trigger dei sacrifici: Biotech Specialist, Sackville, Mayhem Devil.
function onSacrifice(me: Player, opp: Player, artifact: boolean, token: boolean, log: Log) {
  let dmg = 0;
  const srcs: string[] = [];
  for (const c of me.creatures) {
    const m = c.p.meta;
    if (!m) continue;
    if (artifact && m.onSacArtifact) {
      dmg += m.onSacArtifact;
      srcs.push(c.p.name);
    }
    if (token && m.onSacToken) {
      dmg += m.onSacToken;
      srcs.push(c.p.name);
    }
  }
  for (const p of [me, opp])
    for (const c of p.creatures)
      if (c.p.meta?.onSacAny) {
        const foe = p === me ? opp : me;
        foe.life -= c.p.meta.onSacAny;
        detail(log, `${c.p.name}: ${c.p.meta.onSacAny} danno a ${foe.name} (vita ${foe.life})`);
      }
  if (dmg > 0) {
    opp.life -= dmg;
    say(log, `${[...new Set(srcs)].join(", ")}: ${opp.name} perde ${dmg} vita (sacrificio, vita ${opp.life})`, srcs);
  }
}
// Creature che muoiono: Tesoro (Greedy Freebooter, Shambling Ghast).
function metaDies(owner: Player, cs: Creature[], log: Log) {
  for (const c of cs)
    if (c.p.meta?.deathTreasure) {
      owner.treasures++;
      detail(log, `${c.p.name} muore: ${owner.name} crea un Tesoro`);
    }
}

// Scarta una carta (Iron-Shield Elf, Fleeting Spirit…): Monument to Endurance.
function discardCard(me: Player, opp: Player, c: Profile, log: Log, why: string) {
  me.hand.splice(me.hand.indexOf(c), 1);
  toGraveyard(me, [c], log);
  say(log, `${me.name} scarta ${c.name} (${why})`, [c.name]);
  if (me.discardTurn !== MATCH.turn) {
    me.discardTurn = MATCH.turn;
    me.discardN = 0;
  }
  for (const s of me.statics.filter((x) => x.meta?.monument)) {
    const k = me.discardN ?? 0;
    me.discardN = k + 1;
    if (k === 0) {
      opp.life -= 3;
      say(log, `${s.name}: ${opp.name} perde 3 vita (vita ${opp.life})`, [s.name]);
    } else if (k === 1) {
      draw(me);
      say(log, `${s.name}: ${me.name} pesca una carta`, [s.name]);
    } else if (k === 2) {
      me.treasures++;
      say(log, `${s.name}: ${me.name} crea un Tesoro`, [s.name]);
    }
  }
}

// Mazzo Greasefang: ha Greasefang e Veicoli costosi.
function reanimatorDeck(me: Player): boolean {
  return [...me.hand, ...me.library.slice(me.top), ...me.creatures.map((c) => c.p), ...me.graveyard].some((c) => c.meta?.greasefang);
}

// Prima del combattimento (Pioneer): scarti per il Veicolo, Greasefang,
// equipaggio, saghe.
function pioneerPreCombat(me: Player, opp: Player, log: Log) {
  // Veicolo costoso in mano → nel cimitero con uno scarto a comando.
  if (reanimatorDeck(me) && me.creatures.some((c) => c.p.meta?.discardOutlet)) {
    const v = me.hand.find((c) => c.meta?.vehicle && c.cmc > me.lands.length + 1);
    if (v && !me.graveyard.some((c) => c.meta?.vehicle && c.cmc >= 6)) {
      const out = me.creatures.find((c) => c.p.meta?.discardOutlet)!;
      discardCard(me, opp, v, log, out.p.name);
    }
  }
  // Greasefang: un Veicolo dal cimitero, con rapidità, torna in mano a fine turno.
  if (me.creatures.some((c) => c.p.meta?.greasefang)) {
    const g = me.creatures.find((c) => c.p.meta?.greasefang)!;
    const v = me.graveyard.filter((c) => c.meta?.vehicle).sort((a, b) => b.power + b.toughness - (a.power + a.toughness))[0];
    if (v) {
      me.graveyard.splice(me.graveyard.indexOf(v), 1);
      me.statics.push(v);
      (me.vehHaste ??= new Set()).add(v);
      (me.vehReturn ??= new Set()).add(v);
      (me.vehBorn ??= new Map()).set(v, MATCH.turn);
      say(log, `${g.p.name}: ${me.name} rimette in campo ${v.name} dal cimitero (rapidità, torna in mano a fine turno)`, [g.p.name, v.name]);
    }
  }
  crewStep(me, opp, log);
}

// Equipaggio: i Veicoli diventano creature se le creature tappate valgono meno.
function crewStep(me: Player, opp: Player, log: Log) {
  const vs = me.statics.filter((s) => s.meta?.vehicle).sort((a, b) => b.power - a.power);
  for (const v of vs) {
    const born = me.vehBorn?.get(v);
    if (born === MATCH.turn && !me.vehHaste?.has(v)) continue;
    const crew = v.meta!.vehicle!;
    const pool = me.creatures
      .filter((c) => !c.tapped && !c.vehicleOf && !c.p.isPlaneswalker && pw(c) > 0)
      .sort((a, b) => Number(!a.sick) - Number(!b.sick) || pw(a) - pw(b));
    const used: Creature[] = [];
    let sum = 0;
    for (const c of pool) {
      if (sum >= crew) break;
      used.push(c);
      sum += pw(c);
    }
    if (sum < crew) continue;
    const lost = used.filter((c) => !c.sick).reduce((s, c) => s + pw(c), 0);
    const gain = v.power + (v.meta?.attackMake ? v.meta.attackMake.n * v.meta.attackMake.power : 0) + (v.meta?.attackCopyToken ? 2 : 0);
    if (gain <= lost) continue;
    for (const c of used) c.tapped = true;
    me.statics.splice(me.statics.indexOf(v), 1);
    const cp: Profile = { ...v, isCreature: true, types: [...new Set([...v.types, "creature"])] };
    const c = newCreature(cp, me, false);
    c.vehicleOf = v;
    me.creatures.push(c);
    say(log, `${me.name} equipaggia ${v.name} con ${used.map((x) => x.p.name).join(", ")} (${pw(c)}/${tg(c)})`, [v.name]);
  }
  void opp;
}

// Trigger "quando attacca" (Pioneer): Parhelion II, Esika's Chariot,
// Raph & Mikey, pedina Goblin di Fable, Ulamog.
function metaAttack(a: Creature, att: Player, def: Player, log: Log, attackers: Creature[]) {
  const m = a.p.meta!;
  if (m.attackMake) {
    const made = makeTokens(att, def, m.attackMake, log, a.p.name, m.attackMake.n, true);
    for (const t of made) t.sacAtEnd = false;
    attackers.push(...made);
  }
  if (m.attackCopyToken) {
    const t = att.creatures.filter((c) => c.p.isToken).sort((x, y) => pw(y) - pw(x))[0];
    if (t) {
      allyEnters(att, def, t.p, log);
      att.creatures.push(newCreature(t.p, att, true));
      say(log, `${a.p.name}: ${att.name} copia ${t.p.name}`, [a.p.name]);
    }
  }
  if (m.attackCheat) {
    for (let i = att.top; i < att.library.length; i++) {
      const c = att.library[i];
      if (!c.isCreature || c.isPlaneswalker) continue;
      att.library.splice(i, 1);
      allyEnters(att, def, c, log);
      const nc = newCreature(c, att, false);
      nc.tapped = true;
      att.creatures.push(nc);
      attackers.push(nc);
      say(log, `${a.p.name}: ${att.name} mette in campo ${c.name} tappata e attaccante`, [a.p.name, c.name]);
      break;
    }
  }
  if (m.attackTreasure) {
    att.treasures++;
    detail(log, `${a.p.name}: ${att.name} crea un Tesoro`);
  }
  if (m.annihilator) annihilate(def, m.annihilator, log, a.p.name);
  if (m.attackTreasureDmg && att.treasures > 0) {
    const n = att.treasures;
    const ti = bestBurnTarget(def, n);
    if (def.life > n && ti >= 0) {
      const dead = def.creatures.splice(ti, 1)[0];
      creaturesLeave(def, [dead], log);
      say(log, `${a.p.name}: ${n} danni uccidono ${dead.p.name}`, [a.p.name, dead.p.name]);
    } else {
      def.life -= n;
      say(log, `${a.p.name}: ${n} danni a ${def.name} (vita ${def.life})`, [a.p.name]);
    }
  }
  if (m.attackMill) {
    const n = Math.min(m.attackMill, def.library.length - def.top);
    def.top += n;
    say(log, `${a.p.name}: ${def.name} esilia le prime ${n} carte del grimorio`, [a.p.name]);
  }
}

// Effetti "quando entra" (Pioneer).
function pioneerEffects(p: Profile, me: Player, opp: Player, log: Log, self?: Creature) {
  const m = p.meta!;
  if (m.trinket) me.trinkets = (me.trinkets ?? 0) + m.trinket;
  if (m.attackTreasure)
    for (const c of me.creatures)
      if (c.p.isToken && c.born === MATCH.turn && !c.p.meta) c.p.meta = { attackTreasure: true };
  if (m.landFromHand) {
    const l = me.hand.find((c) => c.isLand && !c.fetch);
    if (l) {
      me.hand.splice(me.hand.indexOf(l), 1);
      const untap = me.statics.some((s) => s.meta?.untappedLands) || !!m.untappedLands;
      me.lands.push({ colors: l.producedMana, enteredTapped: !untap, enteredThisTurn: true, basic: l.basic, types: l.landTypes, card: l });
      say(log, `${p.name}: ${me.name} mette in campo ${l.name}${untap ? "" : " tappata"}`, [p.name, l.name]);
    }
  }
  if (m.landsBack) {
    const ls = me.graveyard.filter((c) => c.isLand);
    if (ls.length) {
      me.graveyard = me.graveyard.filter((c) => !c.isLand);
      for (const l of ls) me.lands.push({ colors: l.producedMana, enteredTapped: true, enteredThisTurn: true, basic: l.basic, types: l.landTypes, card: l });
      say(log, `${p.name}: ${me.name} rimette in campo ${ls.length} terre dal cimitero`, [p.name]);
    }
  }
  if (m.bounceNonElemental && self) {
    const out: string[] = [];
    for (const pl of [me, opp]) {
      const go = pl.creatures.filter((c) => !(c.p.subtypes ?? []).includes("elemental") && !c.p.isPlaneswalker);
      pl.creatures = pl.creatures.filter((c) => !go.includes(c));
      for (const c of go) if (!c.p.isToken) pl.hand.push(c.vehicleOf ?? c.p);
      out.push(...go.map((c) => c.p.name));
    }
    if (out.length) say(log, `${p.name}: tornano in mano tutte le creature non Elementali (${out.join(", ")})`, [p.name]);
  }
  if (m.lockdown) {
    const out: string[] = [];
    for (const pl of [me, opp]) {
      const go = pl.creatures.filter((c) => c.p.cmc <= m.lockdown! && !c.p.isPlaneswalker);
      pl.creatures = pl.creatures.filter((c) => !go.includes(c));
      const st = pl.statics.filter((x) => x !== p && x.cmc <= m.lockdown!);
      pl.statics = pl.statics.filter((x) => !st.includes(x));
      out.push(...go.map((c) => c.p.name), ...st.map((x) => x.name));
      if (go.length) creaturesLeave(pl, go, log, true);
    }
    if (out.length) say(log, `${p.name}: esilia ${out.join(", ")}`, [p.name]);
  }
  if (m.sacOnEnter && self && hasFodder(me, "any") && ((me.trinkets ?? 0) > 0 || me.treasures > 0 || me.creatures.some((c) => c !== self && (c.p.isToken || c.p.meta?.deathTreasure)))) {
    if (sacFodder(me, opp, "any", log, p.name)) {
      draw(me);
      me.treasures++;
      say(log, `${p.name}: ${me.name} pesca una carta e crea un Tesoro`, [p.name]);
    }
  }
  if (m.reanimMv && self) {
    const c = me.graveyard
      .filter((x) => x.isCreature && !x.isPlaneswalker && x.cmc <= m.reanimMv! && x !== p)
      .sort((a, b) => Number(!!b.meta?.greasefang) - Number(!!a.meta?.greasefang) || b.power + b.toughness - (a.power + a.toughness))[0];
    if (c) {
      me.graveyard.splice(me.graveyard.indexOf(c), 1);
      allyEnters(me, opp, c, log);
      me.creatures.push(newCreature(c, me, true));
      say(log, `${p.name}: rianima ${c.name} dal cimitero`, [p.name, c.name]);
    }
  }
  if (m.creativity) creativity(p, me, opp, log);
  if (m.dirge) dirge(p, me, opp, log);
  if (m.enchSaga && !self) (me.enchSagas ??= new Map()).set(p, 1);
  if (m.vehicle && !self) (me.vehBorn ??= new Map()).set(p, MATCH.turn);
}

// Indomitable Creativity con X = 1: distrugge una propria pedina e mette in
// campo la prima creatura o artefatto del grimorio.
function creativity(p: Profile, me: Player, opp: Player, log: Log) {
  const tok = me.creatures.filter((c) => c.p.isToken).sort((a, b) => pw(a) - pw(b))[0];
  let what = "";
  if (tok) {
    me.creatures.splice(me.creatures.indexOf(tok), 1);
    what = tok.p.name;
  } else if (me.treasures > 0) {
    me.treasures--;
    what = "un Tesoro";
  } else if ((me.trinkets ?? 0) > 0) {
    me.trinkets!--;
    what = "una pedina artefatto";
  } else return;
  for (let i = me.top; i < me.library.length; i++) {
    const c = me.library[i];
    if (c.isLand || !(c.isCreature || c.types.includes("artifact"))) continue;
    me.library.splice(i, 1);
    shuffleFrom(me);
    say(log, `${p.name}: distrugge ${what} e mette in campo ${c.name} dal grimorio`, [p.name, c.name]);
    resolve(c, me, opp, [], log);
    return;
  }
}

// Lively Dirge: un Veicolo/creatura nel cimitero, poi rianima fino a due
// creature di valore totale ≤ N.
function dirge(p: Profile, me: Player, opp: Player, log: Log) {
  const pick = me.library
    .slice(me.top)
    .filter((c) => c.meta?.vehicle || c.isCreature)
    .sort((a, b) => Number(!!b.meta?.vehicle) - Number(!!a.meta?.vehicle) || b.power - a.power)[0];
  if (pick && !me.graveyard.some((c) => c.meta?.vehicle)) {
    me.library.splice(me.library.indexOf(pick), 1);
    shuffleFrom(me);
    me.graveyard.push(pick);
    say(log, `${p.name}: ${me.name} mette ${pick.name} nel cimitero`, [p.name, pick.name]);
  }
  let left = m4(p);
  const back: Profile[] = [];
  const gy = me.graveyard.filter((c) => c.isCreature && !c.isPlaneswalker && !c.meta?.vehicle).sort((a, b) => Number(!!b.meta?.greasefang) - Number(!!a.meta?.greasefang) || b.cmc - a.cmc);
  for (const c of gy) {
    if (back.length >= 2 || c.cmc > left) continue;
    back.push(c);
    left -= c.cmc;
  }
  for (const c of back) {
    me.graveyard.splice(me.graveyard.indexOf(c), 1);
    allyEnters(me, opp, c, log);
    me.creatures.push(newCreature(c, me, true));
  }
  if (back.length) say(log, `${p.name}: rianima ${back.map((c) => c.name).join(", ")}`, [p.name, ...back.map((c) => c.name)]);
}
const m4 = (p: Profile) => p.meta?.dirge ?? 4;

// Saghe incantesimo (Fable of the Mirror-Breaker): capitolo II scarta e pesca,
// capitolo III diventa una creatura.
function sagaStep(me: Player, opp: Player, log: Log) {
  if (!me.enchSagas) return;
  for (const [s, ch0] of [...me.enchSagas]) {
    const ch = ch0 + 1;
    me.enchSagas.set(s, ch);
    if (ch === 2 && s.meta?.enchSaga?.loot) {
      let n = 0;
      for (let k = 0; k < s.meta.enchSaga.loot && me.hand.length > 0; k++) {
        const lands = countLands(me.hand);
        const worst = [...me.hand].sort((a, b) => bottomScore(a, lands) - bottomScore(b, lands))[0];
        if (bottomScore(worst, lands) > 40) break;
        me.hand.splice(me.hand.indexOf(worst), 1);
        toGraveyard(me, [worst], log);
        n++;
      }
      for (let k = 0; k < n; k++) draw(me);
      if (n) say(log, `${s.name} capitolo II: ${me.name} scarta e pesca ${n} carte`, [s.name]);
    }
    if (ch >= 3) {
      me.enchSagas.delete(s);
      me.statics.splice(me.statics.indexOf(s), 1);
      const back = s.meta?.enchSaga?.back ?? s.name;
      const cp: Profile = { ...tokenProfile(back, 2, 2, false), isToken: false, types: ["enchantment", "creature"], name: back };
      me.creatures.push(newCreature(cp, me, true));
      say(log, `${s.name} capitolo III: si trasforma in ${back} (2/2)`, [s.name]);
    }
  }
  void opp;
}

// Fine turno (Pioneer): i Veicoli tornano tra i permanenti o in mano (Greasefang).
function pioneerEndTurn(me: Player, log: Log) {
  for (const c of me.creatures.filter((x) => x.vehicleOf)) {
    me.creatures.splice(me.creatures.indexOf(c), 1);
    me.statics.push(c.vehicleOf!);
  }
  if (me.vehReturn?.size) {
    for (const v of me.vehReturn) {
      const i = me.statics.indexOf(v);
      if (i < 0) continue;
      me.statics.splice(i, 1);
      me.hand.push(v);
      say(log, `${v.name} torna in mano (Greasefang)`, [v.name]);
    }
    me.vehReturn.clear();
    me.vehHaste?.clear();
  }
}

// Thor: ogni magia non creatura fa danni pari al suo valore di mana.
function spellDamage(spell: Profile, me: Player, opp: Player, log: Log) {
  if (spell.isCreature || spell.cmc <= 0) return;
  for (const c of me.creatures) {
    if (!c.p.meta?.spellDamage) continue;
    const ti = bestBurnTarget(opp, spell.cmc);
    if (ti >= 0 && opp.life > spell.cmc) {
      const dead = opp.creatures.splice(ti, 1)[0];
      creaturesLeave(opp, [dead], log);
      say(log, `${c.p.name}: ${spell.cmc} danni uccidono ${dead.p.name}`, [c.p.name, dead.p.name]);
    } else {
      opp.life -= spell.cmc;
      say(log, `${c.p.name}: ${spell.cmc} danni a ${opp.name} (vita ${opp.life})`, [c.p.name]);
    }
  }
}

function pioneerScore(c: Profile, me: Player, opp: Player): number | undefined {
  const m = c.meta!;
  if (m.creativity) {
    const fodder = me.creatures.some((x) => x.p.isToken) || me.treasures > 0 || (me.trinkets ?? 0) > 0;
    const hit = me.library.slice(me.top).some((x) => !x.isLand && (x.isCreature || x.types.includes("artifact")) && x.cmc >= 5);
    return fodder && hit ? 90 : 0;
  }
  if (m.dirge) return me.graveyard.some((x) => x.isCreature && !x.isPlaneswalker && x.cmc <= 4) || reanimatorDeck(me) ? 75 : 0;
  if (m.lockdown) {
    const k = (p: Player) => p.creatures.filter((x) => x.p.cmc <= m.lockdown! && !x.p.isPlaneswalker).length + p.statics.filter((x) => x.cmc <= m.lockdown!).length;
    return k(opp) >= 2 && k(opp) > k(me) ? 70 + 10 * (k(opp) - k(me)) : 0;
  }
  if (m.sacCost) return m.sacCost === "artifact" && c.burn > 0 ? (opp.life <= c.burn ? 1000 : 25 + c.burn) : 40;
  if (m.vehicle && !c.isCreature) return 40 + c.power;
  if (m.enchSaga) return 55;
  if (m.untappedLands) return 45;
  return undefined;
}

// ---------------------------------------------------------------------------
// Meccaniche dei mazzi meta (Standard).
// ---------------------------------------------------------------------------
const OUTLAWS = new Set(["assassin", "mercenary", "pirate", "rogue", "warlock"]);

function addStandardAbilities(prof: Profile, card: CardInfo, text: string, all: string[], m: MetaAbilities) {
  const allText = all.join("\n");
  // Tiered (Fire Magic): si sceglie il modo di mezzo (2 danni, {2} in più).
  if (/^tiered/m.test(allText)) {
    const tiers = [...allText.matchAll(/^• \w+ — \{(\d+)\} — [^\n]*deals (\d+) damage to each creature/gm)];
    const mid = tiers[Math.min(1, tiers.length - 1)];
    if (mid) {
      m.dmgWipe = parseInt(mid[2], 10);
      m.extraCost = parseInt(mid[1], 10) || undefined;
    }
  }
  if (/^converge — target player draws x cards, this deals x damage to any target, and you gain x life/m.test(allText)) {
    m.converge = true;
    prof.draw = 3;
  }
  const lk = text.match(/look at the top (\w+) cards of your library\. put (\w+) of them into your hand/);
  if (lk) prof.draw = Math.max(prof.draw, wordNum(lk[2]));
  const tpd = text.match(/target player draws (\w+) cards/);
  if (tpd && !m.converge) prof.draw = Math.max(prof.draw, wordNum(tpd[1]));
  if (/when this enchantment enters and at the beginning of your upkeep, you lose 1 life and create a clue token/.test(allText)) m.upkeepClue = true;
  if (/(?:^|\n)at the beginning of your upkeep, create a treasure token/.test(allText)) m.upkeepTreasure = true;
  if (/whenever [a-z ]+ attacks, (?:he|she|it|this creature) deals damage equal to the number of treasures you control to any target/.test(allText)) m.attackTreasureDmg = true;
  // "Scegli uno —": un solo modo (rimozione se c'è un bersaglio, poi danni, pesca, vita).
  if (/(?:^|\n)choose one(?: —|\.[^\n]*)\n•/.test(allText) && prof.isSpell) m.chooseOne = true;
  if (/when [a-z ]+ enters, (?:he|she|it|this creature) fights up to one other target creature/.test(allText)) {
    m.fight = "self";
    prof.removal = true;
  }
  if (/enchanted creature fights up to one target creature an opponent controls/.test(allText)) {
    m.fight = "aura";
    prof.removal = true;
  }
  const mv = text.match(/(?:destroy|exile) target (?:nonland permanent|creature)(?: an opponent controls)? with mana value (\d+) or less/);
  if (mv && !prof.removalMv) {
    prof.removalMv = { mv: parseInt(mv[1], 10), revolt: parseInt(mv[1], 10) };
    prof.removal = true;
    if (/additional cost was paid, you gain/.test(text)) prof.lifegain = 0;
  }
  if (/when this enters, put x \+1\/\+1 counters on|this creature enters with x \+1\/\+1 counters on it/.test(allText)) {
    m.xCounters = true;
    if (/then draw half x cards/.test(allText)) m.xDrawHalf = true;
  }
  if (/search your library for up to two artifact, creature, and\/or enchantment cards with mana value 1 or less/.test(allText)) prof.draw = Math.max(prof.draw, 2);
  if (/if one or more \+1\/\+1 counters would be put on a creature you control, that many plus one/.test(allText)) {
    m.counterPlus = true;
    prof.removal = false;
  }
  if (/when [a-z ]+ enters, create a mutagen token/.test(allText)) m.mutagen = 1;
  if (/\{t\}: exile target card from a graveyard\. create a mutagen token/.test(allText)) m.oozeTap = true;
  if (/at the beginning of combat on your turn, put x \+1\/\+1 counters on each creature you control, where x is this creature's power/.test(allText)) m.ouro = true;
  if (/^put a \+1\/\+1 counter on each creature target player controls/m.test(text)) {
    m.teamCounters = 1;
    prof.removal = false;
  }
  if (/deals x damage to any target/.test(text) && prof.isSpell) {
    m.xBurn = true;
    prof.burn = 0;
    if (/draw two cards, then discard a card/.test(text)) {
      prof.draw = 2;
      prof.rummage = 1;
    }
  }
  const up = text.match(/deals (\d+) damage to up to one target creature(?: or planeswalker)?/);
  if (up && !m.dmgRemoval) {
    m.dmgRemoval = { n: parseInt(up[1], 10), delirium: parseInt(up[1], 10) };
    prof.removal = true;
  }
  const mm = text.match(/target creature gets -(\d+)\/-(\d+) until end of turn/);
  if (mm && prof.isSpell && !m.dmgRemoval) {
    m.dmgRemoval = { n: parseInt(mm[2], 10), delirium: parseInt(mm[2], 10) };
    prof.removal = true;
  }
  // Dono a un avversario: la pedina è sua, non nostra.
  if (/^gift an? /m.test(allText)) prof.makeToken = undefined;
  if (/^counter target creature spell/m.test(allText) && prof.removal) {
    prof.removal = false;
    prof.counter = true;
  }
  if (prof.isPlaneswalker && /during your turn, as long as [a-z ,']+ has one or more loyalty counters on (?:him|her|it), (?:he's|she's|it's) a \d+\/\d+/.test(allText)) m.pwCreature = true;
  if (prof.isPlaneswalker) {
    const pt = allText.match(/(?:^|\n)\+1: (create [^.]*)/);
    const t = pt ? parseToken(pt[1]) : undefined;
    if (t) m.pwToken = t;
  }
  if (/whenever a creature you control deals combat damage to a player, draw a card/.test(allText)) m.teamHitDraw = true;
  if (/destroy target non-outlaw creature/.test(text)) {
    m.nonOutlaw = true;
    prof.removal = true;
  }
  if (/target opponent exiles a creature they control and their graveyard/.test(text)) {
    m.edict = true;
    m.edictGy = true;
    prof.removal = false;
  }
  // Empower Jace N (pedina Jace con −3: pesca): circa una carta ogni 3 fedeltà.
  const ej = text.match(/empower jace (\d+)/);
  if (ej) prof.draw = Math.max(prof.draw, Math.floor(parseInt(ej[1], 10) / 3));
  if (/whenever this creature deals combat damage to a player, choose one —[^]*create a treasure token/.test(allText) && !prof.onHit)
    prof.onHit = { treasure: 1, draw: 0, exileCast: false };
  // Creatura "preparata" con il retro istantaneo (Emeritus of Ideation //
  // Ancestral Recall): conta la creatura e la pescata del retro.
  if ((card.layout === "prepare" || /enters prepared/.test(allText)) && prof.power > 0) {
    prof.isCreature = true;
    prof.isSpell = false;
    prof.isInstant = false;
    prof.draw = 3;
  }
  if (/^target instant or sorcery card in your graveyard gains flashback until end of turn/m.test(text)) m.flashbackOne = true;
  if (prof.isPlaneswalker && !m.pwPlus && /(?:^|\n)\+1: surveil 1\. if you put a noncreature, nonland card into your graveyard this way, put that card into your hand/.test(allText))
    m.pwPlus = { n: 1, draw: 1, gain: 0 };
  if (/you may have [a-z ]+ enter as a copy of any creature card in a graveyard, except (?:his|her|its) name is [^.]* and (?:he's|she's|it's) a 4\/4/.test(allText)) m.mindSwap = true;
  if (/if you cast (?:him|her|it), exile up to one target nonland card of each card type from your graveyard\. copy those cards/.test(allText)) {
    m.uldaros = true;
    prof.exiles = false;
  }
}

// Michelangelo: un segnalino +1/+1 in più.
const plusBonus = (me: Player) => (me.creatures.some((c) => c.p.meta?.counterPlus) ? 1 : 0);

function addCounters(me: Player, c: Creature, n: number) {
  if (n > 0) c.plus += n + plusBonus(me);
}

// "Scegli uno": tiene solo il modo migliore in questo momento.
function pickMode(p: Profile, me: Player, opp: Player): Profile {
  const base: Profile = { ...p, meta: { ...p.meta, modeChosen: true } };
  if (p.removal && opp.creatures.some((t) => canRemove(p, me, t)))
    return { ...base, burn: 0, draw: 0, lifegain: 0, rummage: 0 };
  const off = { ...base, removal: false, removalMv: undefined };
  if (p.burn > 0) return { ...off, draw: 0, lifegain: 0 };
  if (p.draw > 0 && !(p.lifegain > 0 && me.life < 8)) return { ...off, burn: 0, lifegain: 0 };
  return { ...off, burn: 0, draw: 0 };
}

function standardEffects(p: Profile, me: Player, opp: Player, log: Log, self?: Creature) {
  const m = p.meta!;
  if (m.converge) {
    const cols = new Set<Color>();
    for (const l of me.lands) for (const x of l.colors) cols.add(x);
    const x = Math.min(5, cols.size + (me.treasures > 0 ? 1 : 0), p.cmc);
    let k = 0;
    for (; k < x && draw(me); k++);
    gainLife(me, x);
    const ti = bestBurnTarget(opp, x);
    let hit = `${x} danni a ${opp.name}`;
    if (opp.life > x && ti >= 0) {
      const dead = opp.creatures.splice(ti, 1)[0];
      creaturesLeave(opp, [dead], log);
      hit = `${x} danni uccidono ${dead.p.name}`;
    } else opp.life -= x;
    say(log, `${p.name} (convergenza ${x}): ${me.name} pesca ${k} carte, ${hit}, guadagna ${x} vita`, [p.name]);
  }
  if (m.upkeepClue && !self) {
    me.life -= 1;
    me.trinkets = (me.trinkets ?? 0) + 1;
    detail(log, `${p.name}: ${me.name} perde 1 vita e crea un Indizio`);
  }
  if (m.xCounters && self) {
    const x = MATCH.xPay;
    addCounters(me, self, x);
    let k = 0;
    if (m.xDrawHalf) for (; k < Math.floor(x / 2) && draw(me); k++);
    say(log, `${p.name} entra con ${x} segnalini +1/+1${k ? ` e ${me.name} pesca ${k} carte` : ""}`, [p.name]);
  }
  if (m.xBurn && MATCH.xPay > 0) {
    const x = MATCH.xPay;
    const ti = bestBurnTarget(opp, x);
    if (opp.life > x && ti >= 0) {
      const dead = opp.creatures.splice(ti, 1)[0];
      creaturesLeave(opp, [dead], log);
      say(log, `${p.name}: ${x} danni uccidono ${dead.p.name}`, [p.name, dead.p.name]);
    } else {
      opp.life -= x;
      say(log, `${p.name}: ${x} danni a ${opp.name} (vita ${opp.life})`, [p.name]);
    }
  }
  if (m.teamCounters) {
    const team = me.creatures.filter((c) => !c.p.isPlaneswalker);
    for (const c of team) addCounters(me, c, m.teamCounters);
    if (team.length) say(log, `${p.name}: un segnalino +1/+1 su ${team.length} creature di ${me.name}`, [p.name]);
  }
  if (m.mutagen && self) {
    const t = me.creatures.filter((c) => !c.p.isPlaneswalker).sort((a, b) => pw(b) - pw(a))[0];
    if (t) {
      addCounters(me, t, m.mutagen);
      detail(log, `${p.name}: Mutageno, segnalini +1/+1 su ${t.p.name}`);
    }
  }
  if (m.edict && opp.creatures.length > 0) {
    const t = [...opp.creatures].sort((a, b) => pw(a) + tg(a) - (pw(b) + tg(b)))[0];
    opp.creatures.splice(opp.creatures.indexOf(t), 1);
    creaturesLeave(opp, [t], log, !!m.edictGy);
    if (m.edictGy) {
      const g = opp.graveyard.length;
      opp.graveyard = [];
      say(log, `${p.name}: ${opp.name} esilia ${t.p.name} e il cimitero (${g} carte)`, [p.name, t.p.name]);
    } else say(log, `${p.name}: ${opp.name} sacrifica ${t.p.name}`, [p.name, t.p.name]);
  }
  if (m.flashbackOne && (!self || p.isCreature)) {
    const c = flashbackPick(p, me, opp, 99);
    if (c) {
      me.graveyard.splice(me.graveyard.indexOf(c), 1);
      (me.flashback ??= new Set()).add(c);
      me.hand.push(c);
      say(log, `${p.name}: ${me.name} può rilanciare ${c.name} dal cimitero`, [p.name, c.name]);
    }
  }
  if (m.mindSwap && self) {
    const gy = [...me.graveyard, ...opp.graveyard].filter((c) => c.isCreature && !c.isPlaneswalker && !c.meta?.mindSwap);
    const best = gy.sort((a, b) => threatOf(b, opp) + b.power + b.toughness - (threatOf(a, opp) + a.power + a.toughness))[0];
    if (best && threatOf(best, opp) + best.power + best.toughness > 8) {
      for (const pl of [me, opp]) {
        const i = pl.graveyard.indexOf(best);
        if (i >= 0) pl.graveyard.splice(i, 1);
      }
      const cp: Profile = { ...best, name: p.name, power: 4, toughness: 4, legendary: true, isToken: false };
      self.p = cp;
      say(log, `${p.name} entra come copia di ${best.name} (4/4)`, [p.name, best.name]);
      if (best.meta && !best.meta.mindSwap) metaEffects(cp, me, opp, log, self);
    }
  }
  if (m.uldaros && self) {
    const spells = me.graveyard.filter((c) => c.isSpell && !c.isCreature && !c.isLand && c.cmc <= 6);
    const pick = spells
      .map((c) => ({ c, s: spellScore(c, me, opp) }))
      .sort((a, b) => b.s - a.s)[0];
    if (pick && pick.s > 10) {
      say(log, `${p.name}: ${me.name} copia ${pick.c.name} dal cimitero e la lancia gratis`, [p.name, pick.c.name]);
      me.graveyard.splice(me.graveyard.indexOf(pick.c), 1);
      effects(pick.c, me, opp, log);
    }
  }
}

function flashbackPick(p: Profile, me: Player, opp: Player, mana: number): Profile | undefined {
  return me.graveyard
    .filter((c) => c.isSpell && !c.isCreature && c !== p && !c.meta?.flashbackOne && c.cmc <= mana)
    .map((c) => ({ c, s: spellScore(c, me, opp) }))
    .filter((x) => x.s > 10)
    .sort((a, b) => b.s - a.s)[0]?.c;
}

function standardUpkeep(me: Player, log: Log) {
  for (const s of [...me.statics, ...me.creatures.map((c) => c.p)]) {
    const m = s.meta;
    if (!m) continue;
    if (m.upkeepClue) {
      me.life -= 1;
      me.trinkets = (me.trinkets ?? 0) + 1;
      detail(log, `${s.name}: ${me.name} perde 1 vita e crea un Indizio`);
    }
    if (m.upkeepTreasure) {
      me.treasures++;
      detail(log, `${s.name}: ${me.name} crea un Tesoro`);
    }
  }
}

function standardPreCombat(me: Player, opp: Player, tm: TurnMana, log: Log) {
  // Planeswalker +1 che crea una pedina (Ral).
  for (const c of me.creatures) {
    const t = c.p.meta?.pwToken;
    if (!t || c.born === MATCH.turn) continue;
    c.plus += 1;
    makeTokens(me, opp, t, log, `${c.p.name} +1`);
  }
  // The Ooze: un Mutageno al turno (serve {1} per usarlo).
  for (const s of me.statics) {
    if (!s.meta?.oozeTap || tm.left < 1) continue;
    const t = me.creatures.filter((c) => !c.p.isPlaneswalker).sort((a, b) => pw(b) - pw(a))[0];
    if (!t) continue;
    tm.left -= 1;
    me.manaLeft = tm.left;
    addCounters(me, t, 1);
    detail(log, `${s.name}: Mutageno, segnalini +1/+1 su ${t.p.name}`);
  }
  // Ouroboroid: X segnalini a ogni propria creatura (X = sua forza).
  for (const o of me.creatures.filter((c) => c.p.meta?.ouro)) {
    const x = pw(o);
    const team = me.creatures.filter((c) => !c.p.isPlaneswalker);
    for (const c of team) addCounters(me, c, x);
    say(log, `${o.p.name}: ${x} segnalini +1/+1 su ogni creatura di ${me.name}`, [o.p.name]);
  }
}

function standardScore(c: Profile, me: Player, opp: Player): number | undefined {
  const m = c.meta!;
  if (m.chooseOne && !m.modeChosen) return spellScore(pickMode(c, me, opp), me, opp);
  if (m.xCounters) {
    const x = MATCH.manaNow - effCost(c, me).cmc;
    if (x < 2) return 0;
    return 40 + c.power + c.toughness + 2 * x + (m.xDrawHalf ? 4 * Math.floor(x / 2) : 0) + (c.flash ? 6 : 0);
  }
  if (m.xBurn) {
    const x = MATCH.manaNow - effCost(c, me).cmc;
    if (x >= opp.life) return 1000;
    if (x >= 2 && bestBurnTarget(opp, x) >= 0) return 50 + x;
    return x >= 1 ? 18 + x : 0;
  }
  if (m.converge) return 60;
  if (m.flashbackOne) {
    const fb = flashbackPick(c, me, opp, MATCH.manaNow - effCost(c, me).cmc);
    return fb ? Math.max(0, spellScore(fb, me, opp) - 5) : 0;
  }
  if (m.edict) return opp.creatures.length > 0 ? 60 + biggest(opp) : 0;
  if (m.teamCounters && !c.isCreature) {
    const n = me.creatures.filter((x) => !x.p.isPlaneswalker).length;
    return n >= 2 ? 30 + 8 * n : 0;
  }
  if (m.upkeepClue) return 45;
  if (m.oozeTap) return me.creatures.length > 0 ? 40 : 20;
  return undefined;
}

// ---------------------------------------------------------------------------
// Meccaniche dei mazzi meta (Pauper).
// ---------------------------------------------------------------------------
function addPauperAbilities(prof: Profile, text: string, all: string[], m: MetaAbilities) {
  const allText = all.join("\n");
  const cd = allText.match(/(?:^|\n)whenever you cast an? (instant or sorcery|noncreature) spell, this creature deals (\d+) damage to each opponent/);
  if (cd) m.castDrain = { n: parseInt(cd[2], 10), instSorc: cd[1] === "instant or sorcery" };
  if (/you may sacrifice two mountains rather than pay this spell's mana cost/.test(allText)) m.fireblast = true;
  const am = text.match(/^creatures target player controls get -(\d+)\/-(\d+) until end of turn/m);
  if (am) {
    m.oppMinus = parseInt(am[2], 10);
    prof.removal = false;
  }
  const ef = text.match(/deals (\d+) damage to each opponent and each creature and planeswalker they control/);
  if (ef) {
    m.oppMinus = parseInt(ef[1], 10);
    m.oppFace = parseInt(ef[1], 10);
    prof.boardwipe = false;
    prof.burn = 0;
  }
  if (/look at the top three cards of your library\. you may reveal an instant or sorcery card from among them and put it into your hand/.test(allText))
    prof.draw = Math.max(prof.draw, 1);
  if (/destroy target nonlegendary creature/.test(text)) {
    m.nonLegendary = true;
    prof.removal = true;
  }
  if (/destroy target nonblack creature/.test(text)) {
    m.nonBlack = true;
    prof.removal = true;
  }
  if (/^counter target instant spell/m.test(text)) prof.counter = true;
  if (/each opponent sacrifices a creature/.test(text) && !m.edict) {
    m.edict = true;
    prof.removal = false;
  }
  if (/whenever this creature deals combat damage to a player, (?:you may )?draw a card/.test(allText) && !prof.onHit)
    prof.onHit = { treasure: 0, draw: 1, exileCast: false };
  if (/when this creature enters, you (?:become the monarch|take the initiative)/.test(allText)) m.monarch = true;
  if (/the owner of target nonland permanent puts it into their library/.test(text)) {
    prof.removal = true;
    prof.exiles = true;
  }
  // Tappare o rimozioni di artefatti/incantesimi: non uccidono creature.
  if (/^tap target creature\. it doesn't untap/m.test(text)) prof.removal = false;
  if (/exile target artifact or enchantment an opponent controls/.test(allText) && !/creature/.test(allText.match(/exile target [^.]*/)?.[0] ?? "")) prof.removal = false;
  if (/you may tap or untap target creature/.test(allText)) prof.removal = false;
  if (/^target creature gains deathtouch and lifelink until end of turn/m.test(text)) prof.removal = false;
  if (/at the beginning of your upkeep, look at the top card of your library\. you may reveal that card\. if an instant or sorcery card is revealed this way, transform/.test(allText))
    m.delver = { power: 3, toughness: 2 };
  if (/target player reveals cards from the top of their library until they reveal a land card, then puts those cards into their graveyard/.test(allText)) m.millUntilLand = true;
  if (/deals 1 damage to target opponent for each creature card in your graveyard/.test(allText)) m.gyDamage = true;
  if (/^return target creature card from your graveyard to the battlefield/m.test(text) && prof.isSpell) {
    m.reanimSpell = true;
    prof.removal = false;
    if (/flashback—sacrifice three creatures/.test(allText)) m.fbSac3 = true;
  }
  if (/create a red elemental creature token with trample and "this token's power and toughness are each equal to the number of instant and sorcery cards in your graveyard/.test(allText))
    m.seizeStorm = true;
  const tr = text.match(/create (two|three) treasure tokens/);
  if (tr) m.treasureN = wordNum(tr[1]);
  if (/^as an additional cost to cast this spell, discard a card/m.test(allText) && prof.draw >= 2 && !prof.rummage) prof.rummage = 1;
  if (/as an additional cost to cast this spell, sacrifice an artifact or creature[^]*draw two cards/.test(allText)) prof.draw = 2;
  if (/if you have no land cards in hand, you may reveal your hand rather than pay this spell's mana cost/.test(allText) && /search your library for a forest card/.test(text))
    m.landGrant = true;
  if (/this permanent enters with x \+1\/\+1 counters on it/.test(allText)) m.xCounters = true;
  const im = text.match(/exile the top (\w+) cards of your library\. you may play those cards this turn/);
  if (im) {
    m.impulse = wordNum(im[1]);
    prof.draw = Math.max(prof.draw, m.impulse);
    prof.makeToken = undefined;
  }
  if (/when this artifact enters or leaves the battlefield, exile the top card of your library\. until end of turn, you may play that card/.test(allText))
    prof.draw = Math.max(prof.draw, 1);
  const mc = allText.match(/metalcraft — [^\n]*deals (\d+) damage instead if you control three or more artifacts/);
  if (mc) m.metalcraft = parseInt(mc[1], 10);
  const em = allText.match(/when this creature enters, add ((?:\{[wubrgc]\})+)\./);
  if (em) m.etbMana = em[1].length / 3;
  if (/when this creature enters, if it was kicked, creatures you control get \+1\/\+0 and gain haste/.test(allText)) m.bushwhack = true;
  if (/humans you control gain haste until end of turn/.test(text)) m.rallyHaste = true;
  if (/as long as you control an artifact, this creature gets \+1\/\+0 and has haste/.test(allText)) m.tombRaider = true;
  if (/^job select/m.test(allText)) m.jobSelect = true;
  const od = allText.match(/when this creature enters, each opponent discards (a|two) cards?/);
  if (od) {
    m.oppDiscard = od[1] === "a" ? 1 : 2;
    prof.draw = 0;
  }
  if (/(?:^|\n)\{1\}, sacrifice an artifact or creature: this enchantment deals 1 damage to any target/.test(allText)) prof.sacDamage = 1;
  // Thornscape Familiar, Goblin Anarchomancer: le magie rosse costano {1} in meno.
  if (/(?:^|\n)(?:red spells and white spells you cast|each spell you cast that's red or green) costs? \{1\} less to cast/.test(allText))
    m.costLess = { red: 1, instSorc: 0, noncreature: 0 };
}

function pauperOnCast(spell: Profile, me: Player, opp: Player, log: Log) {
  for (const c of me.creatures) {
    const cd = c.p.meta?.castDrain;
    if (!cd || spell.isCreature || (cd.instSorc && !spell.isSpell)) continue;
    opp.life -= cd.n;
    detail(log, `${c.p.name}: ${cd.n} danni a ${opp.name} (vita ${opp.life})`);
  }
  if (spell.meta?.fireblast && effCost(spell, me).cmc === 0 && spell.cmc > 0) {
    const ms = me.lands.filter((l) => (l.types ?? []).includes("mountain")).slice(0, 2);
    me.lands = me.lands.filter((l) => !ms.includes(l));
    toGraveyard(me, ms.map((l) => l.card!).filter(Boolean), log);
    say(log, `${me.name} sacrifica due Montagne per ${spell.name}`, [spell.name]);
  }
}

function pauperEffects(p: Profile, me: Player, opp: Player, log: Log, self?: Creature) {
  const m = p.meta!;
  if (m.oppMinus) {
    const dead = opp.creatures.filter((c) => !c.p.isPlaneswalker && tg(c) - c.damage <= m.oppMinus!);
    if (dead.length) {
      opp.creatures = opp.creatures.filter((c) => !dead.includes(c));
      creaturesLeave(opp, dead, log);
    }
    if (m.oppFace) opp.life -= m.oppFace;
    say(log, `${p.name}: muoiono ${dead.length ? dead.map((c) => c.p.name).join(", ") : "nessuna creatura"}${m.oppFace ? `, ${m.oppFace} danni a ${opp.name}` : ""}`, [p.name]);
  }
  if (m.monarch && self && !me.monarch) {
    me.monarch = true;
    opp.monarch = false;
    say(log, `${me.name} diventa il monarca (${p.name})`, [p.name]);
  }
  if (m.millUntilLand && self) {
    let n = 0;
    while (me.top < me.library.length) {
      const c = me.library[me.top++];
      me.graveyard.push(c);
      n++;
      if (c.isLand) break;
    }
    say(log, `${p.name}: ${me.name} macina ${n} carte fino a una terra`, [p.name]);
    spyCombo(me, opp, log);
  }
  if (m.gyDamage && self) {
    const n = me.graveyard.filter((c) => c.isCreature).length;
    opp.life -= n;
    say(log, `${p.name}: ${n} danni a ${opp.name} (vita ${opp.life})`, [p.name]);
  }
  if (m.reanimSpell && !self) reanimateBest(me, opp, log, p.name);
  if (m.seizeStorm) {
    const n = me.graveyard.filter((c) => c.isSpell && !c.isCreature).length + 1;
    const t: TokenSpec = { n: 1, power: n, toughness: n, name: "Pedina Elemental", subtypes: ["elemental"], flying: false, lifelink: false, colors: ["R"] };
    makeTokens(me, opp, t, log, p.name);
  }
  if (m.landGrant) {
    const i = me.library.findIndex((c, k) => k >= me.top && c.isLand && (c.landTypes ?? []).includes("forest"));
    if (i >= 0) {
      const l = me.library.splice(i, 1)[0];
      shuffleFrom(me);
      me.hand.push(l);
      say(log, `${p.name}: ${me.name} cerca ${l.name}`, [p.name, l.name]);
    }
  }
  if (m.treasureN) {
    me.treasures += m.treasureN;
    detail(log, `${p.name}: ${me.name} crea ${m.treasureN} Tesori`);
  }
  if (m.etbMana && self && MATCH.active === me) me.bonusMana += m.etbMana;
  if (m.bushwhack && self && MATCH.active === me && MATCH.manaNow >= 2 && me.creatures.length >= 2) {
    me.bonusMana -= 1;
    for (const c of me.creatures) {
      c.sick = false;
      c.pumpP = (c.pumpP ?? 0) + 1;
    }
    say(log, `${p.name} con kicker: le creature di ${me.name} hanno +1/+0 e rapidità`, [p.name]);
  }
  if (m.rallyHaste) for (const c of me.creatures) if ((c.p.subtypes ?? []).includes("human")) c.sick = false;
  if (m.tombRaider && self && artCount(me) > 0) self.sick = false;
  if (m.jobSelect && !self) {
    const t: TokenSpec = { n: 1, power: 1, toughness: 1, name: "Pedina Hero", subtypes: ["hero"], flying: false, lifelink: false, colors: [] };
    const [h] = makeTokens(me, opp, t, log, p.name);
    if (h) h.gear = [p];
  }
  if (m.oppDiscard && self) {
    let k = 0;
    for (; k < m.oppDiscard && opp.hand.length > 0; k++) {
      const lands = countLands(opp.hand);
      const w = [...opp.hand].sort((a, b) => bottomScore(a, lands) - bottomScore(b, lands))[0];
      opp.hand.splice(opp.hand.indexOf(w), 1);
      toGraveyard(opp, [w], log);
    }
    if (k) say(log, `${p.name}: ${opp.name} scarta ${k === 1 ? "una carta" : `${k} carte`}`, [p.name]);
    else if (draw(me)) say(log, `${p.name}: ${opp.name} non ha carte, ${me.name} pesca`, [p.name]);
  }
}

// Rianima la creatura migliore dal proprio cimitero (prima Lotleth Giant).
function reanimateBest(me: Player, opp: Player, log: Log, src: string) {
  const c = me.graveyard
    .filter((x) => x.isCreature && !x.isPlaneswalker)
    .sort((a, b) => Number(!!b.meta?.gyDamage) - Number(!!a.meta?.gyDamage) || b.power + b.toughness - (a.power + a.toughness))[0];
  if (!c) return;
  me.graveyard.splice(me.graveyard.indexOf(c), 1);
  say(log, `${src}: ${me.name} rianima ${c.name}`, [src, c.name]);
  resolve(c, me, opp, [], log);
}

// Balustrade Spy: con Dread Return nel cimitero e tre creature da sacrificare
// si rianima Lotleth Giant (1 danno per creatura nel cimitero).
function spyCombo(me: Player, opp: Player, log: Log) {
  const dr = me.graveyard.find((c) => c.meta?.fbSac3);
  if (!dr || !me.graveyard.some((c) => c.meta?.gyDamage)) return;
  const fodder = me.creatures.filter((c) => !c.p.isPlaneswalker).sort((a, b) => pw(a) + tg(a) - (pw(b) + tg(b)));
  if (fodder.length < 3) return;
  const n = me.graveyard.filter((c) => c.isCreature).length + 3;
  if (n < opp.life && me.library.length - me.top > 5) return;
  const sac = fodder.slice(0, 3);
  me.creatures = me.creatures.filter((c) => !sac.includes(c));
  creaturesLeave(me, sac, log);
  me.graveyard.splice(me.graveyard.indexOf(dr), 1);
  say(log, `${me.name} sacrifica ${sac.map((c) => c.p.name).join(", ")} e lancia ${dr.name} con flashback`, [dr.name]);
  reanimateBest(me, opp, log, dr.name);
}

function pauperUpkeep(me: Player, log: Log) {
  for (const c of me.creatures) {
    const d = c.p.meta?.delver;
    if (!d) continue;
    const top = me.library[me.top];
    if (!top || !top.isSpell || top.isCreature) continue;
    const back = c.p.backName ?? c.p.name;
    c.p = { ...c.p, name: back, power: d.power, toughness: d.toughness, meta: { ...c.p.meta, delver: undefined } };
    say(log, `${me.name} rivela ${top.name}: si trasforma in ${back} (${d.power}/${d.toughness})`, [back, top.name]);
  }
}

function pauperScore(c: Profile, me: Player, opp: Player): number | undefined {
  const m = c.meta!;
  if (m.landGrant) return me.hand.some((x) => x.isLand) ? 0 : 90;
  if (m.fireblast) return opp.life <= c.burn ? 1000 : me.lands.length >= 6 ? 20 + c.burn : 0;
  if (m.oppMinus) {
    const k = opp.creatures.filter((x) => !x.p.isPlaneswalker && tg(x) - x.damage <= m.oppMinus!).length;
    return k >= 2 ? 50 + 15 * k : k === 1 && m.oppFace ? 30 : 0;
  }
  if (m.edict && !m.edictGy) return opp.creatures.length > 0 ? 55 + (opp.creatures.length === 1 ? biggest(opp) : 0) : 0;
  if (m.reanimSpell) return me.graveyard.some((x) => x.isCreature && x.cmc >= 5) ? 75 : 0;
  if (m.seizeStorm) {
    const n = me.graveyard.filter((x) => x.isSpell && !x.isCreature).length + 1;
    return n >= 4 ? 40 + 4 * n : 0;
  }
  if (m.millUntilLand) return me.graveyard.some((x) => x.meta?.fbSac3) || me.hand.some((x) => x.meta?.fbSac3) || me.creatures.length >= 3 ? 80 : 20;
  if (m.bushwhack) return me.creatures.length >= 2 && MATCH.manaNow >= 2 ? 60 + 10 * me.creatures.length : 25;
  if (m.jobSelect) return 45;
  return undefined;
}

// ---------------------------------------------------------------------------
// Meccaniche dei mazzi meta (Legacy e Vintage).
// ---------------------------------------------------------------------------
const BASIC_TYPES = new Set(["plains", "island", "swamp", "mountain", "forest"]);

function addLegacyAbilities(prof: Profile, card: CardInfo, text: string, all: string[], m: MetaAbilities) {
  const allText = all.join("\n");
  if (/you can't spend mana to cast this spell/.test(allText) && /convoke, delve/.test(allText)) m.hogaak = true;
  if (/when this creature enters and whenever an opponent draws a card except the first one they draw in each of their draw steps, this creature deals 1 damage to any target\. then amass orcs 1/.test(allText))
    m.bowmasters = true;
  if (card.isLand && /no ice counters on it, sacrifice it\. if you do, create marit lage/.test(allText)) m.depths = true;
  if (card.isLand && /this land becomes a copy of target land, except it has this ability/.test(allText)) m.stage = true;
  if (/as an additional cost to cast this spell, sacrifice a land\.[^]*search your library for a land card, put that card onto the battlefield/.test(allText)) m.cropRotation = true;
  if (/whenever a player casts a spell with mana value equal to the number of charge counters on this artifact, counter that spell/.test(allText)) m.chalice = 1;
  if (/(?:^|\n)spells cost \{1\} more to cast/.test(allText)) m.taxAll = 1;
  if (/each spell that would cost less than three mana to cast costs three mana to cast/.test(allText)) m.trinisphere = true;
  if (/search your library and graveyard for five cards and exile the rest/.test(allText)) m.doomsday = true;
  if (/if x is greater than or equal to the number of cards in your library, you win the game/.test(allText)) {
    m.oracleWin = true;
    m.noCast = true; // si tiene per Doomsday
  }
  if (/each player may put an artifact, creature, enchantment, or land card from their hand onto the battlefield/.test(allText)) m.showTell = true;
  if (/(?:^|\n)\{r\}: you may put a creature card from your hand onto the battlefield\. that creature gains haste\. sacrifice the creature at the beginning of the next end step/.test(allText)) m.sneak = true;
  if (/you may cast spells from your hand without paying their mana costs/.test(allText)) m.omniscience = true;
  const an = allText.match(/annihilator (\d+)/);
  if (an) m.annihilator = parseInt(an[1], 10);
  if (/when you cast this spell, take an extra turn after this one/.test(allText)) m.castExtraTurn = true;
  if (/^take an extra turn after this one/m.test(text) && prof.isSpell) m.extraTurn = true;
  if (/(?:^|\n|, )delve\b/.test(allText)) m.delve = true;
  if (/^domain — this spell costs \{1\} less to cast for each basic land type/m.test(allText)) m.domain = true;
  if (/you may pay 1 life and exile a blue card from your hand rather than pay this spell's mana cost/.test(allText)) m.pitchCounter = "always";
  if (/if it's not your turn, you may exile a blue card from your hand rather than pay this spell's mana cost/.test(allText)) m.pitchCounter = "notYourTurn";
  if (/^counter target noncreature spell/m.test(text)) m.counterKind = "noncreature";
  else if (/^counter target creature spell/m.test(text)) m.counterKind = "creature";
  else if (/^counter target instant or sorcery spell/m.test(text)) m.counterKind = "instSorc";
  else if (/^counter target instant spell/m.test(text)) m.counterKind = "instant";
  else if (/^counter target spell with mana value 1/m.test(text)) m.counterKind = "mv1";
  const xt = text.match(/^create x (\d+)\/(\d+) ([a-z ]+?) creature tokens?( with [a-z, ]+)?/m);
  if (xt) {
    const kw = xt[4] ?? "";
    m.xTokens = { n: 0, power: +xt[1], toughness: +xt[2], name: "Pedina " + xt[3].split(" ").slice(-1)[0].replace(/^./, (c) => c.toUpperCase()), subtypes: [xt[3].split(" ").slice(-1)[0]], flying: /flying/.test(kw), lifelink: /lifelink/.test(kw), colors: [] };
    m.xBurn = undefined;
  }
  if (/\{t\}: put a burden counter on [a-z ]+, then draw a card for each burden counter/.test(allText)) {
    m.oneRing = true;
    prof.phaseTrig = [];
  }
  if (/at the beginning of your upkeep, each player draws a card\.\nwhenever an opponent draws a card, that player loses 1 life/.test(allText)) m.crawler = true;
  if (/return any number of target nonland, nontoken permanents you control to their owners' hands\. draw a card for each card returned/.test(text)) m.paradox = true;
  if (/search your library for an artifact card, put that card onto the battlefield/.test(text) && m.sacCost === "artifact") m.tinker = true;
  if (/^search your library for a card, (?:put that card into your hand|then shuffle and put that card on top)/m.test(text)) m.tutorAny = true;
  if (/each nonland card in your graveyard has escape/.test(allText)) m.breach = true;
  if (/^target player mills three cards/m.test(text) && m.storm) {
    m.brainFreeze = true;
    m.storm = undefined;
  }
  if (/at the beginning of each player's upkeep, that player chooses target player who controls more creatures than they do and is their opponent\. the first player may reveal cards from the top of their library until they reveal a creature card/.test(allText))
    m.oath = true;
  if (card.isLand && /\{t\}: add one mana of any color\. target opponent creates a 1\/1 colorless spirit creature token/.test(allText)) m.orchard = true;
  if (/if you would begin your turn while this artifact is tapped, you may skip that turn instead/.test(allText)) m.timeVault = true;
  if (/(?:^|\n)\{1\}, \{t\}: untap another target artifact/.test(allText)) m.vaultKey = true;
  // Carte che pescano/cercano (approssimate come pescate).
  if (/search your library for an equipment card, reveal it, put it into your hand/.test(allText)) prof.draw = Math.max(prof.draw, 1);
  if (/look at the top four cards of your library\. you may reveal a noncreature, nonland card from among them and put it into your hand/.test(allText)) prof.draw = Math.max(prof.draw, 1);
  if (/reveal the top four cards of your library\. you may put a permanent card from among them into your hand/.test(text)) prof.draw = Math.max(prof.draw, 1);
  if (/search your library for up to four cards with different names[^]*the rest into your hand/.test(text)) prof.draw = Math.max(prof.draw, 2);
  if (/^search your library for a blue instant card, reveal that card, put it into your hand/m.test(text)) prof.draw = Math.max(prof.draw, 1);
  if (/whenever this creature deals combat damage to a player or planeswalker, draw a card/.test(allText) && !prof.onHit)
    prof.onHit = { treasure: 0, draw: 1, exileCast: false };
  if (/when this enchantment enters and whenever you cast a spell with mana value 5 or greater, draw a card/.test(allText)) prof.draw = Math.max(prof.draw, 1);
  // Skyclave Apparition / Cloak and Dagger: esiliano una creatura.
  const sk = allText.match(/when this creature enters, exile up to one target nonland, nontoken permanent you don't control with mana value (\d+) or less/);
  if (sk) {
    prof.removal = true;
    prof.removalMv = { mv: +sk[1], revolt: +sk[1] };
  }
  if (/you may exile a nonland card from their hand or the chosen creature until/.test(allText)) prof.removal = true;
  if (/target opponent reveals their hand\. you choose a nonland card from it and exile that card/.test(allText)) prof.handAttack = true;
  if (m.doomsday || m.showTell || m.oath || m.breach || m.tinker || m.paradox || m.extraTurn || m.omniscience || m.sneak) m.bigCast = true;
}

// Chalice of the Void in campo (di chiunque) sul valore di mana della magia.
function chaliced(c: Profile, me: Player): boolean {
  if (c.isLand) return false;
  return [...me.statics, ...(me.foe?.statics ?? [])].some((s) => s.meta?.chalice !== undefined && s.meta.chalice === c.cmc);
}

function winNow(me: Player, opp: Player, log: Log, why: string, cards: string[]) {
  opp.life = Math.min(opp.life, 0);
  say(log, `${why}: ${me.name} vince la partita`, cards);
}

function lvOnCast(spell: Profile, me: Player, log: Log) {
  const m = spell.meta;
  if (m?.castExtraTurn) {
    me.extraTurns = (me.extraTurns ?? 0) + 1;
    say(log, `${spell.name}: ${me.name} farà un turno extra`, [spell.name]);
  }
  if (m?.delve) {
    // Scavare: si esiliano le carte del cimitero usate per pagare.
    const generic = spell.cmc - COLORS.reduce((a, k) => a + (spell.pips[k] ?? 0), 0);
    const n = Math.min(generic, me.graveyard.length);
    if (n > 0) {
      me.graveyard.splice(0, n);
      detail(log, `${spell.name}: ${me.name} esilia ${n} carte dal cimitero (scavare)`);
    }
  }
  if (spell.cmc >= 5)
    for (const s of me.statics)
      if (s.meta && /beanstalk/i.test(s.name) && draw(me)) detail(log, `${s.name}: ${me.name} pesca una carta`);
}

function bestPermanentInHand(me: Player): Profile | undefined {
  return me.hand
    .filter((c) => !c.isLand && (c.isCreature || c.types.some((t) => t === "artifact" || t === "enchantment")))
    .sort((a, b) => b.cmc + (b.isCreature ? b.power : 0) - (a.cmc + (a.isCreature ? a.power : 0)))[0];
}

function annihilate(def: Player, n: number, log: Log, src: string) {
  const gone: string[] = [];
  for (let k = 0; k < n; k++) {
    const tok = def.creatures.filter((c) => c.p.isToken).sort((a, b) => pw(a) - pw(b))[0];
    if (tok) {
      def.creatures.splice(def.creatures.indexOf(tok), 1);
      gone.push(tok.p.name);
      continue;
    }
    if (def.lands.length > 0) {
      const l = def.lands.pop()!;
      gone.push(l.card?.name ?? "terra");
      if (l.card) def.graveyard.push(l.card);
      continue;
    }
    const c = [...def.creatures].sort((a, b) => pw(a) + tg(a) - (pw(b) + tg(b)))[0];
    if (c) {
      def.creatures.splice(def.creatures.indexOf(c), 1);
      creaturesLeave(def, [c], log);
      gone.push(c.p.name);
      continue;
    }
    const st = def.statics.pop();
    if (!st) break;
    gone.push(st.name);
  }
  if (gone.length) say(log, `${src} (annientatore ${n}): ${def.name} sacrifica ${gone.join(", ")}`, [src]);
}

function lvEffects(p: Profile, me: Player, opp: Player, log: Log, self?: Creature) {
  const m = p.meta!;
  if (m.bowmasters && self) {
    const t = opp.creatures.filter((c) => tg(c) - c.damage <= 1).sort((a, b) => threatOf(b.p, opp) - threatOf(a.p, opp))[0];
    if (t) {
      opp.creatures.splice(opp.creatures.indexOf(t), 1);
      creaturesLeave(opp, [t], log);
      say(log, `${p.name}: 1 danno uccide ${t.p.name}`, [p.name, t.p.name]);
    } else {
      opp.life -= 1;
      detail(log, `${p.name}: 1 danno a ${opp.name}`);
    }
    const army = me.creatures.find((c) => c.p.name === "Pedina Orc Army");
    if (army) army.plus++;
    else makeTokens(me, opp, { n: 1, power: 1, toughness: 1, name: "Pedina Orc Army", subtypes: ["orc", "army"], flying: false, lifelink: false, colors: ["B"] }, log, p.name);
  }
  if (m.cropRotation) {
    const want = me.lands.some((l) => l.card?.meta?.depths) ? "stage" : me.lands.some((l) => l.card?.meta?.stage) ? "depths" : null;
    const i = me.library.findIndex((c, k) => k >= me.top && c.isLand && (want ? !!c.meta?.[want] : true));
    if (i >= 0) {
      const l = me.library.splice(i, 1)[0];
      shuffleFrom(me);
      const sac = me.lands.filter((x) => !x.card?.meta?.depths && !x.card?.meta?.stage).sort((a, b) => Number(!!b.basic) - Number(!!a.basic))[0];
      if (sac) me.lands.splice(me.lands.indexOf(sac), 1);
      me.lands.push({ colors: l.producedMana, enteredTapped: false, enteredThisTurn: true, basic: l.basic, types: l.landTypes, card: l });
      say(log, `${p.name}: ${me.name} sacrifica una terra e mette in campo ${l.name}`, [p.name, l.name]);
    }
  }
  if (m.doomsday) {
    const lose = Math.ceil(me.life / 2);
    me.life -= lose;
    const oracle = [...me.library.slice(me.top), ...me.hand, ...me.graveyard].some((c) => c.meta?.oracleWin);
    if (oracle && MATCH.manaNow - effCost(p, me).cmc >= 2 && MATCH.active === me)
      return winNow(me, opp, log, `${p.name} (perde ${lose} vita), poi Thassa's Oracle con il grimorio vuoto`, [p.name]);
    if (oracle) {
      me.doomTurn = MATCH.turn;
      say(log, `${p.name}: ${me.name} perde ${lose} vita e prepara la pila per Thassa's Oracle`, [p.name]);
    }
  }
  if (m.showTell) {
    for (const [pl, other] of [[me, opp], [opp, me]] as const) {
      const c = bestPermanentInHand(pl);
      if (!c || (pl === opp && c.cmc < 3)) continue;
      pl.hand.splice(pl.hand.indexOf(c), 1);
      say(log, `${p.name}: ${pl.name} mette in campo ${c.name}`, [p.name, c.name]);
      resolve(c, pl, other, [], log);
    }
  }
  if (m.xTokens && MATCH.xPay > 0) makeTokens(me, opp, m.xTokens, log, p.name, MATCH.xPay);
  if (m.xTokens) for (const c of me.creatures) if (c.born === MATCH.turn && c.p.isToken) c.sick = false;
  if (m.extraTurn) {
    me.extraTurns = (me.extraTurns ?? 0) + 1;
    say(log, `${p.name}: ${me.name} farà un turno extra`, [p.name]);
  }
  if (m.paradox) {
    const n = Math.min(4, me.manaPerms.filter((x) => x.art).length);
    let k = 0;
    for (; k < n && draw(me); k++);
    if (k) say(log, `${p.name}: ${me.name} riprende i suoi artefatti mana e pesca ${k} carte`, [p.name]);
  }
  if (m.tinker) {
    const a = me.library
      .slice(me.top)
      .filter((c) => c.types.includes("artifact") && !c.isLand)
      .sort((x, y) => y.cmc - x.cmc)[0];
    if (a) {
      me.library.splice(me.library.indexOf(a), 1);
      shuffleFrom(me);
      say(log, `${p.name}: ${me.name} mette in campo ${a.name} dal grimorio`, [p.name, a.name]);
      resolve(a, me, opp, [], log);
    }
  }
  if (m.tutorAny) {
    const lib = me.library.slice(me.top);
    const c =
      lib.find((x) => x.meta?.bigCast && !me.hand.includes(x)) ??
      lib.filter((x) => !x.isLand).sort((a, b) => b.cmc - a.cmc)[0];
    if (c) {
      me.library.splice(me.library.indexOf(c), 1);
      shuffleFrom(me);
      me.hand.push(c);
      say(log, `${p.name}: ${me.name} cerca ${c.name}`, [p.name, c.name]);
    }
  }
  if (m.breach) {
    const bf = [...me.hand, ...me.graveyard].some((c) => c.meta?.brainFreeze);
    if (bf && me.graveyard.length >= 6 && MATCH.manaNow - effCost(p, me).cmc >= 2)
      return winNow(me, opp, log, `${p.name} + Brain Freeze dal cimitero: ${opp.name} macina tutto il grimorio`, [p.name]);
  }
}

function lvPreCombat(me: Player, opp: Player, tm: TurnMana, log: Log) {
  // Hogaak: convocare (creature) e scavare (cimitero), senza mana.
  const hog = me.hand.find((c) => c.meta?.hogaak) ?? me.graveyard.find((c) => c.meta?.hogaak);
  if (hog && !me.creatures.some((c) => c.p.name === hog.name)) {
    const crs = me.creatures.filter((c) => !c.tapped && !c.p.isPlaneswalker);
    const gy = me.graveyard.filter((c) => c !== hog);
    if (crs.length >= 1 && crs.length + gy.length >= 7) {
      const useGy = Math.min(gy.length, 6);
      const tapN = 7 - useGy;
      for (const c of crs.sort((a, b) => pw(a) - pw(b)).slice(0, tapN)) c.tapped = true;
      const ex = new Set(gy.slice(0, useGy));
      me.graveyard = me.graveyard.filter((c) => !ex.has(c));
      const from = me.hand.includes(hog) ? me.hand : me.graveyard;
      from.splice(from.indexOf(hog), 1);
      say(log, `${me.name} lancia ${hog.name} tappando ${tapN} creature ed esiliando ${useGy} carte dal cimitero`, [hog.name]);
      resolve(hog, me, opp, [], log);
    }
  }
  // Dark Depths + Thespian's Stage: Marit Lage 20/20.
  const dd = me.lands.find((l) => l.card?.meta?.depths);
  const ts = me.lands.find((l) => l.card?.meta?.stage);
  if (dd && ts && tm.left >= 2) {
    tm.left -= 2;
    me.manaLeft = tm.left;
    me.lands = me.lands.filter((l) => l !== dd && l !== ts);
    const t = makeTokens(me, opp, { n: 1, power: 20, toughness: 20, name: "Marit Lage", subtypes: ["avatar"], flying: true, lifelink: false, colors: ["B"] }, log, `${ts.card!.name} copia ${dd.card!.name}`);
    for (const c of t) c.sick = true;
  }
  // Sneak Attack: {R} per una creatura grossa dalla mano, con rapidità.
  if (me.statics.some((s) => s.meta?.sneak) && tm.left >= 1) {
    const c = me.hand.filter((x) => x.isCreature && !x.isPlaneswalker && x.cmc >= 5).sort((a, b) => b.power - a.power)[0];
    if (c) {
      tm.left -= 1;
      me.manaLeft = tm.left;
      me.hand.splice(me.hand.indexOf(c), 1);
      say(log, `Sneak Attack: ${me.name} mette in campo ${c.name} con rapidità (sacrificata a fine turno)`, [c.name]);
      resolve(c, me, opp, [], log);
      const nc = me.creatures.find((x) => x.p === c);
      if (nc) {
        nc.sick = false;
        nc.sacAtEnd = true;
      }
    }
  }
  // Time Vault + Manifold Key: turni infiniti.
  const tv = me.statics.find((s) => s.meta?.timeVault);
  if (tv && me.statics.some((s) => s.meta?.vaultKey) && tm.left >= 1) return winNow(me, opp, log, `${tv.name} + Manifold Key: turni infiniti`, [tv.name]);
  // Forbidden Orchard: dà una pedina all'avversario per attivare Oath of Druids.
  if (me.statics.some((s) => s.meta?.oath) && me.lands.some((l) => l.card?.meta?.orchard) && opp.creatures.length === 0)
    makeTokens(opp, me, { n: 1, power: 1, toughness: 1, name: "Pedina Spirit", subtypes: ["spirit"], flying: false, lifelink: false, colors: [] }, log, "Forbidden Orchard");
  // The One Ring: fardello e pescate.
  for (const s of me.statics) {
    if (!s.meta?.oneRing) continue;
    me.burden = (me.burden ?? 0) + 1;
    let k = 0;
    for (; k < me.burden && draw(me); k++);
    say(log, `${s.name}: fardello ${me.burden}, ${me.name} pesca ${k} carte`, [s.name]);
  }
}

function lvUpkeep(me: Player, opp: Player, log: Log) {
  if (me.doomTurn !== undefined && me.doomTurn < MATCH.turn) {
    me.doomTurn = undefined;
    return winNow(me, opp, log, "Doomsday: Thassa's Oracle con il grimorio di 5 carte", ["Doomsday"]);
  }
  if (me.burden && me.statics.some((s) => s.meta?.oneRing)) {
    me.life -= me.burden;
    detail(log, `The One Ring: ${me.name} perde ${me.burden} vita`);
  }
  for (const s of me.statics.concat(me.creatures.map((c) => c.p))) {
    if (!s.meta?.crawler) continue;
    draw(me);
    if (draw(opp)) opp.life -= 1;
    detail(log, `${s.name}: entrambi pescano, ${opp.name} perde 1 vita`);
  }
  // Oath of Druids (di chiunque): chi ha meno creature rivela fino a una creatura.
  const nCr = (p: Player) => p.creatures.filter((c) => !c.p.isPlaneswalker).length;
  if ([...me.statics, ...opp.statics].some((s) => s.meta?.oath) && nCr(me) < nCr(opp)) {
    let milled = 0;
    while (me.top < me.library.length) {
      const c = me.library[me.top++];
      if (c.isCreature && !c.isPlaneswalker) {
        say(log, `Oath of Druids: ${me.name} rivela ${milled} carte e mette in campo ${c.name}`, [c.name]);
        resolve(c, me, opp, [], log);
        break;
      }
      me.graveyard.push(c);
      milled++;
    }
  }
}

function lvScore(c: Profile, me: Player, opp: Player): number | undefined {
  const m = c.meta!;
  const after = MATCH.manaNow - effCost(c, me).cmc;
  if (m.doomsday) {
    const oracle = [...me.library.slice(me.top), ...me.hand].some((x) => x.meta?.oracleWin);
    return oracle && me.life >= 6 ? (after >= 2 ? 200 : 90) : 0;
  }
  if (m.showTell) {
    const b = bestPermanentInHand(me);
    return b && b.cmc >= 6 ? 150 : 0;
  }
  if (m.sneak || m.omniscience) return me.hand.some((x) => x.isCreature && x.cmc >= 6) ? 120 : 40;
  if (m.oath) return me.statics.some((s) => s.meta?.oath) ? 0 : me.creatures.length <= opp.creatures.length ? 110 : 30;
  if (m.breach) {
    const bf = [...me.hand, ...me.graveyard].some((x) => x.meta?.brainFreeze);
    return bf && me.graveyard.length >= 6 && after >= 2 ? 300 : 0;
  }
  if (m.brainFreeze) return 0;
  if (m.extraTurn) return 70;
  if (m.tinker) return hasFodder(me, "artifact") ? 85 : 0;
  if (m.tutorAny) return 50;
  if (m.paradox) return me.manaPerms.filter((x) => x.art).length >= 3 ? 60 : 0;
  if (m.cropRotation) {
    const one = me.lands.some((l) => l.card?.meta?.depths) !== me.lands.some((l) => l.card?.meta?.stage);
    return one ? 100 : 0;
  }
  if (m.xTokens) return after >= 2 ? 40 + 10 * after : 0;
  if (m.chalice) return opp.hand.filter((x) => x.cmc === 1).length + 1 > me.hand.filter((x) => x.cmc === 1).length ? 60 : 10;
  if (m.taxAll || m.trinisphere) return 55;
  if (m.oneRing) return 80;
  if (m.timeVault || m.vaultKey) return 50;
  return undefined;
}

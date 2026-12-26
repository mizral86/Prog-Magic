// Aggiorna public/meta.json, i "mazzi del meta" mostrati nell'app.
//
// Gira ogni giorno nella GitHub Action .github/workflows/deploy.yml, ma si può
// lanciare anche a mano:
//
//   node scripts/update-meta.mjs <cartella MTGODecklistCache> <cartella MTGOFormatData>
//
// Fonti (entrambe pubbliche su GitHub, aggiornate ogni giorno):
// - MTGODecklistCache (github.com/Jiliac/MTGODecklistCache): tutte le liste
//   dei tornei MTGO (Challenge, League 5-0, qualificazioni) e di molti tornei
//   cartacei pubblicati su melee.gg.
// - MTGOFormatData (github.com/Badaro/MTGOFormatData): le regole per
//   riconoscere l'archetipo di ogni lista (es. "Dimir Midrange"), le stesse
//   usate dai siti di metagame. Qui sotto c'è una copia in JavaScript del
//   riconoscitore originale (MTGOArchetypeParser, in C#).
//
// Per ogni formato conta gli archetipi delle liste degli ultimi N giorni,
// calcola la quota di metagame e sceglie come lista d'esempio il miglior
// piazzamento più recente. Commander viene da EDHREC (comandanti più usati del
// mese); se EDHREC non risponde resta l'elenco precedente.
//
// Le liste che contengono carte bandite OGGI nel formato (elenco preso da
// Scryfall) vengono scartate: dopo un ban la finestra di 30 giorni contiene
// ancora tante liste giocate prima, e senza questo filtro il mazzo bandito
// resterebbe in cima per settimane (es. Broodscale in Modern, ban del
// 30/11/2026). L'elenco dei ban viene salvato in meta.json, così se Scryfall
// non risponde si usa quello dell'ultima volta.
//
// Se una fonte manca o i dati sono troppo pochi, il formato tiene i dati di
// prima: il file non viene mai svuotato.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const [decksRoot, formatsRoot] = process.argv.slice(2);
if (!decksRoot || !formatsRoot) {
  console.error("Uso: node scripts/update-meta.mjs <MTGODecklistCache> <MTGOFormatData>");
  process.exit(1);
}

const OUT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../public/meta.json");
// Statistiche complete di ogni formato (pagina archetipo, scontri, radar):
// un file per formato, scaricato dall'app solo quando serve.
const DETAILS_DIR = path.resolve(path.dirname(OUT), "meta");
const DETAILS_TOP = 20; // archetipi con pagina dettagliata
// Finestra per vittorie e scontri: si parte da 30 giorni e si allarga solo se
// le partite sono poche (Standard, Modern e Pioneer hanno pochi tornei con
// tutti i turni), finché quasi tutte le coppie degli 8 mazzi più giocati hanno
// abbastanza partite. Il massimo deve stare nei mesi scaricati da deploy.yml.
const MU_WINDOWS = [30, 45, 60, 75, 90];
const MU_TOP = 8;
const MU_MIN_GAMES = 10;
const MU_COVERAGE = 0.85;
const TOP = 8; // archetipi mostrati per formato
const MIN_DECKS = 30; // sotto questa soglia il formato non viene toccato

/** Nome del giocatore da mostrare: senza il codice "#abc123" degli account Melee. */
function showName(p) {
  return String(p ?? "").replace(/#[A-Za-z0-9]{3,12}$/, "");
}

/** Formato dell'app → cartella in MTGOFormatData, giorni considerati. */
const FORMATS = {
  standard: { dir: "Standard", label: "Standard", days: 14 },
  pioneer: { dir: "Pioneer", label: "Pioneer", days: 30 },
  modern: { dir: "Modern", label: "Modern", days: 30 },
  pauper: { dir: "Pauper", label: "Pauper", days: 30 },
  legacy: { dir: "Legacy", label: "Legacy", days: 30 },
  vintage: { dir: "Vintage", label: "Vintage", days: 30 },
};

const MESI = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];
const MESI_LUNGHI = [
  "gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno",
  "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre",
];

const stripBom = (t) => (t.charCodeAt(0) === 0xfeff ? t.slice(1) : t);
const readJson = (p) => JSON.parse(stripBom(fs.readFileSync(p, "utf8")));

/** Le regole sono scritte a mano: tollero virgole finali e commenti come il parser originale. */
function readLoose(p) {
  const text = stripBom(fs.readFileSync(p, "utf8"));
  try {
    return JSON.parse(text);
  } catch {
    const fixed = text.replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[}\]])/g, "$1");
    try {
      return JSON.parse(fixed);
    } catch {
      console.warn(`File di regole non leggibile, lo salto: ${p}`);
      return {};
    }
  }
}

// --- Riconoscimento archetipi (porting di MTGOArchetypeParser) --------------

const COLOR_NAMES = {
  W: "Mono White", U: "Mono Blue", B: "Mono Black", R: "Mono Red", G: "Mono Green",
  WU: "Azorius", WB: "Orzhov", WR: "Boros", WG: "Selesnya", UB: "Dimir",
  UR: "Izzet", UG: "Simic", BR: "Rakdos", BG: "Golgari", RG: "Gruul",
  WUB: "Esper", WUR: "Jeskai", WUG: "Bant", WBR: "Mardu", WBG: "Abzan",
  WRG: "Naya", UBR: "Grixis", UBG: "Sultai", URG: "Temur", BRG: "Jund",
  WUBR: "WUBR", WUBG: "WUBG", WURG: "WURG", WBRG: "WBRG", UBRG: "UBRG",
  WUBRG: "5 Color",
};

function loadFormat(dir) {
  const base = path.join(formatsRoot, "Formats");
  const lands = new Map();
  const nonLands = new Map();
  for (const file of [path.join(base, "card_colors.json"), path.join(base, dir, "color_overrides.json")]) {
    if (!fs.existsSync(file)) continue;
    const j = readLoose(file);
    for (const c of j.Lands ?? []) lands.set(c.Name, c.Color);
    for (const c of j.NonLands ?? []) nonLands.set(c.Name, c.Color);
  }
  const specific = [];
  const generic = [];
  const archDir = path.join(base, dir, "Archetypes");
  for (const f of fs.readdirSync(archDir).filter((f) => f.endsWith(".json")).sort()) {
    const a = readLoose(path.join(archDir, f));
    if (a.Conditions?.length) specific.push(a);
  }
  const fbDir = path.join(base, dir, "Fallbacks");
  if (fs.existsSync(fbDir)) {
    for (const f of fs.readdirSync(fbDir).filter((f) => f.endsWith(".json")).sort()) {
      const a = readLoose(path.join(fbDir, f));
      if (a.CommonCards?.length) generic.push(a);
    }
  }
  return { lands, nonLands, specific, generic, extra: EXTRA_ARCHETYPES[dir] ?? [] };
}

function deckColor(main, side, fmt) {
  const inLands = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  const inSpells = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  for (const c of [...main, ...side]) {
    for (const col of fmt.lands.get(c.CardName) ?? "") if (col in inLands) inLands[col] += c.Count;
    for (const col of fmt.nonLands.get(c.CardName) ?? "") if (col in inSpells) inSpells[col] += c.Count;
  }
  const out = "WUBRG".split("").filter((k) => inLands[k] > 0 && inSpells[k] > 0).join("");
  return out || "C";
}

function test(main, side, arch) {
  const has = (list, name) => list.some((c) => c.CardName === name);
  const count = (list, names) => list.filter((c) => names.includes(c.CardName)).length;
  for (const cond of arch.Conditions ?? []) {
    const cards = cond.Cards;
    if (!cards?.length) continue;
    const first = cards[0];
    switch (cond.Type) {
      case "InMainboard": if (!has(main, first)) return false; break;
      case "InSideboard": if (!has(side, first)) return false; break;
      case "InMainOrSideboard": if (!has(main, first) && !has(side, first)) return false; break;
      case "OneOrMoreInMainboard": if (count(main, cards) < 1) return false; break;
      case "OneOrMoreInSideboard": if (count(side, cards) < 1) return false; break;
      case "OneOrMoreInMainOrSideboard": if (count(main, cards) + count(side, cards) < 1) return false; break;
      case "TwoOrMoreInMainboard": if (count(main, cards) < 2) return false; break;
      case "TwoOrMoreInSideboard": if (count(side, cards) < 2) return false; break;
      case "TwoOrMoreInMainOrSideboard": if (count(main, cards) + count(side, cards) < 2) return false; break;
      case "DoesNotContain": if (has(main, first) || has(side, first)) return false; break;
      case "DoesNotContainMainboard": if (has(main, first)) return false; break;
      case "DoesNotContainSideboard": if (has(side, first)) return false; break;
      default: return false; // regola sconosciuta: meglio non indovinare
    }
  }
  return true;
}

function archName(arch, color) {
  let name = arch.Name.replace("Generic", "");
  if (arch.IncludeColorInName) name = (COLOR_NAMES[color] ?? "") + name;
  // "MonoRedProwess" → "Mono Red Prowess" (come l'originale)
  name = name
    .replace(/(?<=[A-Z])(?=[A-Z][a-z])|(?<=[^A-Z])(?=[A-Z])|(?<=[A-Za-z])(?=[^A-Za-z])/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return name;
}

/**
 * Mazzi molto giocati che le regole di MTGOFormatData non conoscono ancora:
 * senza queste righe sparirebbero dal meta e dagli scontri. Valgono solo per le
 * liste che le regole non riconoscono, quindi se le aggiungono vincono le loro.
 */
const EXTRA_ARCHETYPES = {
  Standard: [{ name: "Azorius Momo", cards: ["Momo, Friendly Flier", "Daydream", "Quantum Riddler"] }],
  Pioneer: [{ name: "Izzet Mission", cards: ["Anthropological Mission", "Boomerang Basics", "Vivi Ornitier"] }],
};

/** Nome dell'archetipo, o null se non riconosciuto o ambiguo. */
function detect(main, side, fmt) {
  return detectByRules(main, side, fmt) ?? detectExtra(main, fmt);
}

function detectExtra(main, fmt) {
  const names = new Set(main.map((c) => c.CardName));
  return fmt.extra.find((a) => a.cards.every((c) => names.has(c)))?.name ?? null;
}

function detectByRules(main, side, fmt) {
  const color = deckColor(main, side, fmt);
  const matches = [];
  for (const arch of fmt.specific) {
    if (!test(main, side, arch)) continue;
    const variant = (arch.Variants ?? []).find((v) => test(main, side, v));
    const complexity = arch.Conditions.length + (variant ? variant.Conditions.length : 0);
    matches.push({ name: archName(variant ?? arch, color), complexity });
  }
  if (matches.length > 0) {
    // Più regole valide: vince la più semplice (ConflictSolvingMode.PreferSimpler).
    matches.sort((a, b) => a.complexity - b.complexity);
    return matches[0].name;
  }
  // Nessuna regola specifica: archetipo "generico" con più carte in comune.
  let best = null;
  let bestWeight = 0;
  for (const g of fmt.generic) {
    let w = 0;
    for (const c of [...main, ...side]) if (g.CommonCards.includes(c.CardName)) w += c.Count;
    if (w > bestWeight || (w === bestWeight && w > 0 && g.CommonCards.length < best.CommonCards.length)) {
      best = g;
      bestWeight = w;
    }
  }
  if (best && bestWeight / (main.length + side.length) > 0.1) return archName(best, color);
  return null;
}

// --- Lettura dei tornei -------------------------------------------------------

function* walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.name.endsWith(".json")) yield p;
  }
}

function loadTournaments(since) {
  const out = [];
  for (const file of walk(path.join(decksRoot, "Tournaments"))) {
    // Il percorso contiene la data: .../AAAA/MM/GG/nome.json
    const m = file.match(/(\d{4})[\\/](\d{2})[\\/](\d{2})[\\/][^\\/]+$/);
    if (!m) continue;
    const date = `${m[1]}-${m[2]}-${m[3]}`;
    if (date < since) continue;
    let t;
    try {
      t = readJson(file);
    } catch {
      continue;
    }
    if (!Array.isArray(t.Decks) || t.Decks.length === 0) continue;
    const site = file.includes("mtgo.com") ? "mtgo" : "paper";
    out.push({
      date,
      site,
      info: t.Tournament ?? {},
      decks: t.Decks,
      standings: t.Standings ?? [],
      // Turni con gli scontri (chi ha battuto chi): completi nei tornei
      // melee.gg, solo la top 8 nei Challenge MTGO.
      rounds: Array.isArray(t.Rounds) ? t.Rounds : [],
    });
  }
  return out;
}

function formatOf(t) {
  const f = String(t.info.Formats ?? "").toLowerCase();
  if (f) return f;
  // Alcuni file non hanno il formato: lo prendo dal nome del torneo.
  const n = String(t.info.Name ?? "").toLowerCase();
  return Object.keys(FORMATS).find((k) => n.startsWith(k)) ?? "";
}

/** "1st Place" → 1, "5-0" → 0 (League: lista vincente ma senza posizione). */
function placeOf(result) {
  const m = String(result ?? "").match(/^(\d+)(st|nd|rd|th)/i);
  return m ? Number(m[1]) : null;
}

function itDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MESI[m - 1]} ${y}`;
}

function resultLabel(deck, t) {
  const place = placeOf(deck.Result);
  const st = t.standings.find((s) => s.Player === deck.Player);
  const record = st && st.Wins != null ? ` (${st.Wins}-${st.Losses}${st.Draws ? "-" + st.Draws : ""})` : "";
  if (place != null) return `${place}°${record}`;
  return String(deck.Result ?? "").trim();
}

function deckText(deck) {
  const line = (c) => `${c.Count} ${c.CardName}`;
  const main = (deck.Mainboard ?? []).map(line);
  const side = (deck.Sideboard ?? []).map(line);
  return side.length ? [...main, "Sideboard", ...side].join("\n") : main.join("\n");
}

/** Punteggio per scegliere la lista d'esempio: piazzamento migliore, poi più recente. */
function deckScore(e) {
  const place = placeOf(e.deck.Result);
  const isLeague = /^5-0$/.test(String(e.deck.Result ?? "").trim());
  // 1° = 100, 8° = 93, 5-0 in League = 90, altro = 50; MTGO un filo davanti.
  const base = place != null ? Math.max(60, 101 - place) : isLeague ? 90 : 50;
  return base + (e.t.site === "mtgo" ? 0.5 : 0);
}

// --- Carte bandite (Scryfall) ---------------------------------------------------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Nomi delle carte bandite nel formato secondo Scryfall, o null se non risponde. */
async function fetchBanned(key) {
  const names = [];
  let url = `https://api.scryfall.com/cards/search?q=${encodeURIComponent(`banned:${key}`)}&unique=cards&order=name`;
  try {
    while (url) {
      const res = await fetch(url, {
        headers: { "User-Agent": "menga-magic-meta-updater/1.0", Accept: "application/json" },
      });
      // 404 = nessuna carta bandita nel formato.
      if (res.status === 404) return [];
      if (!res.ok) throw new Error(`Scryfall ${res.status}`);
      const j = await res.json();
      for (const c of j.data ?? []) if (typeof c.name === "string") names.push(c.name);
      url = j.has_more ? j.next_page : null;
      await sleep(120); // Scryfall chiede massimo ~10 richieste al secondo
    }
    return names.sort();
  } catch (err) {
    console.warn(`${key}: elenco ban non scaricato (${err.message}).`);
    return null;
  }
}

/**
 * Carte uscite da Standard con una rotazione, tra quelle delle liste lette: la
 * finestra degli scontri è lunga e dopo la rotazione conterrebbe ancora mazzi
 * non più giocabili. Le carte non ancora uscite (giocate in anteprima su MTGO)
 * non contano. Se Scryfall non risponde non scarta niente.
 */
async function fetchRotated(tournaments, todayIso) {
  const names = new Set();
  for (const t of tournaments) {
    if (formatOf(t) !== "standard") continue;
    for (const d of t.decks) {
      for (const c of [...(d.Mainboard ?? []), ...(d.Sideboard ?? [])]) names.add(c.CardName);
    }
  }
  const ask = [...names];
  const out = [];
  try {
    for (let i = 0; i < ask.length; i += 75) {
      const group = ask.slice(i, i + 75).map((n) => ({ name: n.split(" // ")[0] }));
      const res = await fetch("https://api.scryfall.com/cards/collection", {
        method: "POST",
        headers: {
          "User-Agent": "menga-magic-meta-updater/1.0",
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ identifiers: group }),
      });
      if (!res.ok) throw new Error(`Scryfall ${res.status}`);
      for (const c of (await res.json()).data ?? []) {
        if (c.legalities?.standard === "not_legal" && c.released_at <= todayIso) out.push(c.name);
      }
      await sleep(120);
    }
    return out.sort();
  } catch (err) {
    console.warn(`standard: rotazione non controllata (${err.message}).`);
    return [];
  }
}

/** Insieme dei nomi da cercare nelle liste: nome intero e, per le carte doppie, ogni faccia. */
function bannedSet(names) {
  const set = new Set();
  for (const n of names ?? []) {
    set.add(n);
    if (n.includes(" // ")) for (const part of n.split(" // ")) set.add(part);
  }
  return set;
}

const pct = (x) => (x * 100).toFixed(1).replace(".", ",") + "%";

function buildFormat(key, tournaments, today, banned) {
  const cfg = FORMATS[key];
  const since = new Date(today.getTime() - cfg.days * 86400000).toISOString().slice(0, 10);
  const fmt = loadFormat(cfg.dir);
  const byArch = new Map();
  let total = 0;
  let illegal = 0;
  for (const t of tournaments) {
    if (t.date < since || formatOf(t) !== key) continue;
    for (const deck of t.decks) {
      const main = deck.Mainboard ?? [];
      const side = deck.Sideboard ?? [];
      if (main.length === 0) continue;
      // Lista con carte bandite oggi (giocata prima del ban): non conta più.
      if (banned.size && [...main, ...side].some((c) => banned.has(c.CardName))) {
        illegal++;
        continue;
      }
      total++;
      const name = detect(main, side, fmt);
      if (!name) continue;
      if (!byArch.has(name)) byArch.set(name, []);
      byArch.get(name).push({ deck, t });
    }
  }
  if (illegal) console.log(`${key}: scartate ${illegal} liste con carte ora bandite o ruotate.`);
  if (total < MIN_DECKS) return null;

  const archetypes = [...byArch.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, TOP)
    .map(([name, list]) => {
      // Lista d'esempio: tra le liste degli ultimi 7 giorni dell'archetipo
      // (o tutte, se non ce ne sono) quella col piazzamento migliore.
      const recentLimit = new Date(today.getTime() - 7 * 86400000).toISOString().slice(0, 10);
      const recent = list.filter((e) => e.t.date >= recentLimit);
      const pool = recent.length ? recent : list;
      const best = [...pool].sort(
        (a, b) => deckScore(b) - deckScore(a) || b.t.date.localeCompare(a.t.date),
      )[0];
      return {
        name,
        share: pct(list.length / total),
        source: `${showName(best.deck.Player)}, ${best.t.info.Name ?? "torneo"}, ${itDate(best.t.date)}, ${resultLabel(best.deck, best.t)}`,
        deck: deckText(best.deck),
      };
    });

  return {
    source: `MTGO e tornei cartacei (melee.gg), ultimi ${cfg.days} giorni · ${total} liste`,
    archetypes,
  };
}

// --- Statistiche per la pagina archetipo -------------------------------------
//
// Per ogni formato: quota (e andamento ultimi 7 giorni contro i 7 prima),
// vittorie e scontri tra archetipi (dai turni dei tornei, specchi esclusi),
// quanto si gioca ogni carta (in main e side, con copie medie) e le liste
// recenti con il piazzamento migliore.

const round = (x, d = 3) => Math.round(x * 10 ** d) / 10 ** d;

/** "2-1-0" → [2, 1]; null se non leggibile. */
function gameScore(result) {
  const m = String(result ?? "").match(/^(\d+)-(\d+)/);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

const BASICS = new Set(["Plains", "Island", "Swamp", "Mountain", "Forest", "Wastes"]);

function cardStats(list, board, min, max, fmt) {
  const n = list.length;
  const m = new Map();
  for (const { deck } of list) {
    const seen = new Map();
    for (const c of deck[board] ?? []) seen.set(c.CardName, (seen.get(c.CardName) ?? 0) + (c.Count ?? 0));
    for (const [name, q] of seen) {
      const v = m.get(name) ?? [0, 0];
      v[0]++;
      v[1] += q;
      m.set(name, v);
    }
  }
  return [...m.entries()]
    .map(([name, [k, q]]) => {
      const c = { n: name, p: round(k / n), a: round(q / k, 1) };
      // Terra (dalle regole dei colori di MTGOFormatData): non è una "carta chiave".
      if (fmt.lands.has(name) || BASICS.has(name) || name.startsWith("Snow-Covered ")) c.l = 1;
      return c;
    })
    .filter((c) => c.p >= min)
    .sort((a, b) => b.p - a.p || b.a - a.a || a.n.localeCompare(b.n))
    .slice(0, max);
}

/** La finestra più corta con abbastanza partite tra gli archetipi più giocati. */
function matchWindow(played, topNames, minDays, iso) {
  const windows = MU_WINDOWS.filter((d) => d >= minDays);
  const names = new Set(topNames);
  const pairs = (names.size * (names.size - 1)) / 2;
  for (const days of windows) {
    const from = iso(days);
    const count = new Map();
    for (const m of played) {
      if (m.t.date < from || !names.has(m.a) || !names.has(m.b)) continue;
      const k = [m.a, m.b].sort().join("|");
      count.set(k, (count.get(k) ?? 0) + 1);
    }
    const enough = [...count.values()].filter((n) => n >= MU_MIN_GAMES).length;
    if (enough >= pairs * MU_COVERAGE) return days;
  }
  return windows.at(-1) ?? minDays;
}

function buildDetails(key, tournaments, today, banned) {
  const cfg = FORMATS[key];
  const fmt = loadFormat(cfg.dir);
  const iso = (days) => new Date(today.getTime() - days * 86400000).toISOString().slice(0, 10);
  const since = iso(cfg.days);
  const maxSince = iso(Math.max(cfg.days, ...MU_WINDOWS));
  const week = iso(7);
  const twoWeeks = iso(14);

  const byArch = new Map(); // liste nella finestra del formato
  let total = 0;
  let lastWeek = 0;
  let prevWeek = 0;
  const lastBy = new Map();
  const prevBy = new Map();
  const played = []; // partite tra archetipi diversi: { t, a, b, aWon }

  for (const t of tournaments) {
    if (formatOf(t) !== key || t.date < maxSince) continue;
    const players = new Map();
    for (const deck of t.decks) {
      const main = deck.Mainboard ?? [];
      const side = deck.Sideboard ?? [];
      if (main.length === 0) continue;
      if (banned.size && [...main, ...side].some((c) => banned.has(c.CardName))) continue;
      const name = detect(main, side, fmt);
      if (name) players.set(deck.Player, name);
      if (t.date < since) continue;
      total++;
      if (t.date >= week) lastWeek++;
      else if (t.date >= twoWeeks) prevWeek++;
      if (!name) continue;
      if (t.date >= week) lastBy.set(name, (lastBy.get(name) ?? 0) + 1);
      else if (t.date >= twoWeeks) prevBy.set(name, (prevBy.get(name) ?? 0) + 1);
      if (!byArch.has(name)) byArch.set(name, []);
      byArch.get(name).push({ deck, t });
    }
    for (const r of t.rounds) {
      for (const m of r.Matches ?? []) {
        const a = players.get(m.Player1);
        const b = players.get(m.Player2);
        const g = gameScore(m.Result);
        if (!a || !b || a === b || !g || g[0] === g[1]) continue;
        played.push({ t, a, b, aWon: g[0] > g[1] });
      }
    }
  }
  if (total < MIN_DECKS) return null;

  const top = [...byArch.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, DETAILS_TOP);
  const topNames = new Set(top.map(([n]) => n));

  const muDays = matchWindow(played, [...topNames].slice(0, MU_TOP), cfg.days, iso);
  const counted = played.filter((m) => m.t.date >= iso(muDays));
  const mu = new Map(); // archetipo → avversario → [vinte, giocate]
  for (const { a, b, aWon } of counted) {
    for (const [x, y, w] of [[a, b, aWon], [b, a, !aWon]]) {
      if (!mu.has(x)) mu.set(x, new Map());
      const v = mu.get(x).get(y) ?? [0, 0];
      v[0] += w ? 1 : 0;
      v[1]++;
      mu.get(x).set(y, v);
    }
  }

  const archetypes = top.map(([name, list]) => {
    const vs = mu.get(name) ?? new Map();
    let wins = 0;
    let games = 0;
    for (const [w, n] of vs.values()) {
      wins += w;
      games += n;
    }
    // Scontri solo contro gli archetipi con pagina (gli altri sono pochi e sparsi).
    const matchups = Object.fromEntries(
      [...vs.entries()].filter(([opp]) => topNames.has(opp)).sort((a, b) => b[1][1] - a[1][1]),
    );
    const seen = new Set();
    const recent = [...list]
      .sort((a, b) => deckScore(b) - deckScore(a) || b.t.date.localeCompare(a.t.date))
      .filter((e) => {
        const k = `${e.deck.Player}|${e.t.info.Name}|${e.t.date}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .slice(0, 5)
      .map((e) => ({
        player: showName(e.deck.Player),
        event: e.t.info.Name ?? "Torneo",
        date: e.t.date,
        result: resultLabel(e.deck, e.t),
        players: e.t.decks.length,
        online: e.t.site === "mtgo",
        deck: deckText(e.deck),
      }));
    return {
      name,
      colors: deckColor(list[0].deck.Mainboard ?? [], list[0].deck.Sideboard ?? [], fmt),
      lists: list.length,
      share: round(list.length / total, 4),
      shareLast: lastWeek ? round((lastBy.get(name) ?? 0) / lastWeek, 4) : null,
      sharePrev: prevWeek ? round((prevBy.get(name) ?? 0) / prevWeek, 4) : null,
      wins,
      games,
      matchups,
      main: cardStats(list, "Mainboard", 0.03, 60, fmt),
      side: cardStats(list, "Sideboard", 0.03, 30, fmt),
      recent,
    };
  });

  return {
    days: cfg.days,
    muDays,
    lists: total,
    matches: counted.length,
    events: new Set(counted.map((m) => m.t)).size,
    archetypes,
  };
}


// Terre senza colore (es. fetchland come Arid Mesa) non sono nelle regole dei
// colori: per non mostrarle come "carte chiave" chiedo il tipo a Scryfall
// (una richiesta ogni 75 carte, con una cache tra i formati). Se Scryfall
// non risponde resta il riconoscimento di prima.
const landCache = new Map();

async function markLands(det) {
  const cards = det.archetypes.flatMap((a) => [...a.main, ...a.side]);
  const ask = [...new Set(cards.filter((c) => !c.l && !landCache.has(c.n)).map((c) => c.n))];
  try {
    for (let i = 0; i < ask.length; i += 75) {
      const group = ask.slice(i, i + 75);
      const res = await fetch("https://api.scryfall.com/cards/collection", {
        method: "POST",
        headers: {
          "User-Agent": "menga-magic-meta-updater/1.0",
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ identifiers: group.map((n) => ({ name: n.split(" // ")[0] })) }),
      });
      if (!res.ok) throw new Error(`Scryfall ${res.status}`);
      const j = await res.json();
      const isLand = new Map();
      for (const c of j.data ?? []) {
        const front = String(c.type_line ?? c.card_faces?.[0]?.type_line ?? "").split(" // ")[0];
        const land = /\bLand\b/.test(front);
        isLand.set(c.name, land);
        isLand.set(String(c.name).split(" // ")[0], land);
      }
      for (const n of group) landCache.set(n, isLand.get(n) ?? isLand.get(n.split(" // ")[0]) ?? false);
      await sleep(120);
    }
  } catch (err) {
    console.warn(`Tipi delle carte non scaricati (${err.message}): terre riconosciute solo dai colori.`);
  }
  for (const c of cards) if (!c.l && landCache.get(c.n)) c.l = 1;
}

// --- Commander da EDHREC --------------------------------------------------------

async function buildCommander() {
  try {
    const res = await fetch("https://json.edhrec.com/pages/commanders/month.json", {
      headers: { "User-Agent": "menga-magic-meta-updater", Accept: "application/json" },
    });
    if (!res.ok) throw new Error(`EDHREC ${res.status}`);
    const j = await res.json();
    const lists = j?.container?.json_dict?.cardlists ?? [];
    const views = lists.flatMap((l) => l.cardviews ?? []);
    const top = views
      .filter((v) => v && typeof v.name === "string")
      .slice(0, TOP)
      .map((v) => {
        const n = Number(v.num_decks ?? v.inclusion ?? 0);
        return {
          name: v.name,
          note: n > 0 ? `comandante · ${n.toLocaleString("it-IT")} mazzi su EDHREC` : "comandante",
          deck: `Commander\n1 ${v.name}`,
        };
      });
    if (top.length < 3) throw new Error("EDHREC: elenco vuoto");
    return { source: "EDHREC, comandanti più usati nell'ultimo mese", archetypes: top };
  } catch (err) {
    console.warn(`Commander non aggiornato: ${err.message}`);
    return null;
  }
}

// --- Main -----------------------------------------------------------------------

const today = new Date();
const todayIso = today.toISOString().slice(0, 10);
const old = fs.existsSync(OUT) ? readJson(OUT) : { formats: {} };
const maxDays = Math.max(...MU_WINDOWS, ...Object.values(FORMATS).map((f) => f.days));
const since = new Date(today.getTime() - maxDays * 86400000).toISOString().slice(0, 10);
const tournaments = loadTournaments(since);
console.log(`Tornei letti dal ${since}: ${tournaments.length}`);

const banned = { ...(old.banned ?? {}) };
for (const key of Object.keys(FORMATS)) {
  const list = await fetchBanned(key);
  if (list) banned[key] = list;
  else if (banned[key]) console.warn(`${key}: uso l'elenco ban precedente (${banned[key].length} carte).`);
}

// Carte che rendono una lista non più giocabile oggi: bandite o ruotate.
const illegal = Object.fromEntries(Object.keys(FORMATS).map((k) => [k, bannedSet(banned[k])]));
const rotated = await fetchRotated(tournaments, todayIso);
if (rotated.length) console.log(`standard: ${rotated.length} carte non più legali: ${rotated.join(", ")}`);
for (const n of bannedSet(rotated)) illegal.standard.add(n);

const formats = { ...old.formats };
const changed = [];
for (const key of Object.keys(FORMATS)) {
  let f = null;
  try {
    f = buildFormat(key, tournaments, today, illegal[key]);
  } catch (err) {
    console.warn(`${key}: errore (${err.message}), tengo i dati precedenti.`);
    continue;
  }
  if (!f) {
    console.warn(`${key}: troppo poche liste, tengo i dati precedenti.`);
    continue;
  }
  // Statistiche dettagliate: file a parte; nel meta.json resta solo
  // un'impronta, così l'app sa quando riscaricarlo.
  try {
    const det = buildDetails(key, tournaments, today, illegal[key]);
    if (det) {
      await markLands(det);
      const text = JSON.stringify(det) + "\n";
      fs.mkdirSync(DETAILS_DIR, { recursive: true });
      fs.writeFileSync(path.join(DETAILS_DIR, `${key}.json`), text);
      f.details = crypto.createHash("sha1").update(text).digest("hex").slice(0, 10);
      console.log(`   dettagli: ${det.archetypes.length} archetipi, ${det.matches} scontri in ${det.events} tornei (${det.muDays} giorni)`);
    } else if (old.formats[key]?.details) {
      f.details = old.formats[key].details;
    }
  } catch (err) {
    console.warn(`${key}: statistiche non calcolate (${err.message}).`);
    if (old.formats[key]?.details) f.details = old.formats[key].details;
  }
  formats[key] = f;
  changed.push(key);
  console.log(`${key}: ${f.source}`);
  for (const a of f.archetypes) console.log(`   ${a.share.padStart(6)}  ${a.name}`);
}
const commander = await buildCommander();
if (commander) {
  formats.commander = commander;
  changed.push("commander");
}

if (changed.length === 0) {
  console.error("Nessun formato aggiornato: meta.json resta com'è.");
  process.exit(0);
}

// La data cambia solo se cambiano i mazzi, così l'app non scarica di nuovo
// un file identico.
const sameData = JSON.stringify(old.formats) === JSON.stringify(formats);
const sameBanned = JSON.stringify(old.banned ?? {}) === JSON.stringify(banned);
const [y, m, d] = todayIso.split("-").map(Number);
const out = {
  // Data e ora (AAAA-MM-GGTHH:MM): se il file cambia due volte nello stesso
  // giorno l'app riconosce comunque la versione più nuova.
  updated: sameData ? old.updated : today.toISOString().slice(0, 16),
  updatedLabel: sameData ? old.updatedLabel : `${d} ${MESI_LUNGHI[m - 1]} ${y}`,
  formats,
  banned,
};
if (sameData && sameBanned) {
  console.log("Nessuna novità nei mazzi.");
  process.exit(0);
}
fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + "\n");
console.log(sameData ? "Nessuna novità nei mazzi." : `Scritto ${OUT} (${out.updatedLabel}).`);

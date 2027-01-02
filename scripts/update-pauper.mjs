// Aggiorna public/pauper.json: il potenziale in Pauper di ogni carta
// (Cerca > Pauper e scheda carta).
//
//   node scripts/update-pauper.mjs <cartella MTGODecklistCache>
//   node scripts/update-pauper.mjs <cartella> --storia   (rifà tutta la storia: servono tutti gli anni)
//   node scripts/update-pauper.mjs <cartella> --prova    (misura quanto ci azzecca la stima, non scrive)
//
// Gira ogni giorno nella Action .github/workflows/deploy.yml, dopo update-meta.mjs.
//
// Il voto viene dalle liste dei tornei (MTGODecklistCache): % di mazzi Pauper
// che usano la carta, main o side, negli ultimi 365 giorni. Per le carte uscite
// da meno si contano solo le liste giocate dopo l'uscita.
// Per le carte appena uscite e non ancora giocate ci sono due riserve:
// - "tw": carta con lo stesso costo, tipo e testo di una già giocata;
// - "e": stima dal testo, imparata da quali carte del passato sono state
//   giocate. È debole (vedi --prova), quindi l'app la mostra come "da provare".
//
// scripts/data/pauper-history.json tiene la storia per semestre: la Action
// scarica solo gli ultimi 13 mesi e ricalcola i semestri che ci stanno per intero.

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const OUT = path.join(ROOT, "public/pauper.json");
const HIST = path.join(ROOT, "scripts/data/pauper-history.json");
const META = path.join(ROOT, "public/meta.json");
const META_PAUPER = path.join(ROOT, "public/meta/pauper.json");

const DAYS = 365;
/** Sotto questo numero di liste un semestre non dice niente. */
const MIN_HALF = 500;
/** Carta "nuova": uscita da meno di tanti giorni. */
const NEW_DAYS = 75;
/** Una carta conta come giocata da questa quota di mazzi in su. */
const PLAYED = 0.005;
const SET_TYPES = new Set(["core", "expansion", "masters", "draft_innovation", "commander", "starter"]);
const MIN_SET_CARDS = 10;

const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shift = (iso, days) => new Date(Date.parse(iso) + days * 86400000).toISOString().slice(0, 10);
const round = (v, d = 1) => Number(v.toFixed(d));
export const halfOf = (iso) => `${iso.slice(0, 4)}${iso.slice(5, 7) < "07" ? "a" : "b"}`;
/** Nome usato come chiave: solo il fronte ("Fuoco // Ghiaccio", "Fire/Ice" → "Fire"). */
export const front = (n) => String(n).split("/")[0].trim();

// --- Liste dei tornei ---------------------------------------------------------

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (/pauper/i.test(e.name) && e.name.endsWith(".json")) yield p;
  }
}

/** Una lista: data, copie nel main, nomi nel side. */
export function readDecks(json, aliases = {}) {
  const day = String(json?.Tournament?.Date ?? "").slice(0, 10);
  if (!/^\d{4}-\d\d-\d\d$/.test(day)) return [];
  const real = (n) => front(aliases[front(n)] ?? n);
  const out = [];
  for (const d of json.Decks ?? []) {
    const main = new Map();
    let n = 0;
    for (const c of d.Mainboard ?? []) {
      main.set(real(c.CardName), (main.get(real(c.CardName)) ?? 0) + c.Count);
      n += c.Count;
    }
    // Fuori da 60-80 carte sono liste incomplete o di altri formati (Commander Pauper).
    if (n < 60 || n > 80) continue;
    out.push({ day, main, side: new Set((d.Sideboard ?? []).map((c) => real(c.CardName))) });
  }
  return out;
}

function loadDecks(root, aliases) {
  const decks = [];
  for (const f of walk(path.join(root, "Tournaments"))) {
    try {
      decks.push(...readDecks(readJson(f), aliases));
    } catch {
      /* file rovinato: si salta */
    }
  }
  return decks;
}

/** Uso di ogni carta nell'ultimo anno (o dall'uscita, se più recente). */
export function usage(decks, firstRelease, last) {
  const from = shift(last, -DAYS);
  const perDay = new Map();
  const cards = new Map();
  for (const d of decks) {
    if (d.day <= from || d.day > last) continue;
    perDay.set(d.day, (perDay.get(d.day) ?? 0) + 1);
    for (const n of new Set([...d.main.keys(), ...d.side])) {
      const first = firstRelease.get(n);
      if (!first || d.day < first) continue;
      const c = cards.get(n) ?? { lists: 0, main: 0, copies: 0 };
      c.lists++;
      if (d.main.has(n)) {
        c.main++;
        c.copies += d.main.get(n);
      }
      cards.set(n, c);
    }
  }
  const total = [...perDay.values()].reduce((a, b) => a + b, 0);
  const since = (iso) => {
    if (iso <= from) return total;
    let s = 0;
    for (const [day, n] of perDay) if (day >= iso) s += n;
    return s;
  };
  const den = new Map();
  for (const [n, c] of cards) {
    const f = firstRelease.get(n);
    if (!den.has(f)) den.set(f, since(f));
    c.share = c.lists / Math.max(1, den.get(f));
  }
  return { total, cards };
}

/** Aggiorna la storia con i semestri coperti per intero (e quello in corso). */
export function updateHistory(hist, decks, all) {
  const halves = {};
  for (const d of decks) {
    const h = (halves[halfOf(d.day)] ??= { lists: 0, days: [d.day, d.day], cards: {} });
    h.lists++;
    if (d.day < h.days[0]) h.days[0] = d.day;
    for (const n of new Set([...d.main.keys(), ...d.side])) h.cards[n] = (h.cards[n] ?? 0) + 1;
  }
  const first = Object.keys(halves).sort()[0];
  const out = { ...hist };
  for (const [k, h] of Object.entries(halves)) {
    // Il primo semestre scaricato può essere a metà: si tiene quello già salvato.
    if (!all && k === first) continue;
    // Sotto 2 liste su 1000 non serve a niente: il file resta piccolo.
    const keep = Object.entries(h.cards)
      .filter(([, n]) => n / h.lists >= 0.002)
      .sort(([a], [b]) => (a < b ? -1 : 1));
    out[k] = { lists: h.lists, cards: Object.fromEntries(keep) };
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)));
}

// --- Carte (Scryfall) -----------------------------------------------------------

const HEADERS = { "User-Agent": "menga-magic-meta-updater/1.0", Accept: "application/json" };

async function getJson(url) {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(url, { headers: HEADERS });
      if (res.ok) return await res.json();
      if (i >= 4) throw new Error(`Scryfall ${res.status}`);
    } catch (err) {
      if (i >= 4) throw err;
    }
    await sleep(2000 * (i + 1));
  }
}

/** Tutte le stampe delle carte legali in Pauper, raggruppate per nome. */
async function loadCards() {
  const cards = new Map();
  const sets = new Map();
  let url = `https://api.scryfall.com/cards/search?q=${encodeURIComponent("f:pauper -t:basic")}&unique=prints&order=name`;
  while (url) {
    const page = await getJson(url);
    for (const c of page.data) {
      const n = front(c.name);
      const f = c.card_faces?.[0] ?? {};
      const old = cards.get(n);
      if (!old) {
        cards.set(n, {
          name: n,
          first: c.released_at,
          text: c.oracle_text ?? f.oracle_text ?? "",
          type: c.type_line ?? f.type_line ?? "",
          cost: c.mana_cost ?? f.mana_cost ?? "",
          cmc: c.cmc ?? 0,
          power: c.power ?? f.power,
          toughness: c.toughness ?? f.toughness,
          colors: c.colors ?? f.colors ?? [],
        });
      } else if (c.released_at < old.first) old.first = c.released_at;
      if (!SET_TYPES.has(c.set_type)) continue;
      const s = sets.get(c.set) ?? { code: c.set, name: c.set_name, released: c.released_at, type: c.set_type, names: new Set() };
      if (c.released_at < s.released) s.released = c.released_at;
      s.names.add(n);
      sets.set(c.set, s);
    }
    url = page.has_more ? page.next_page : null;
    await sleep(120);
  }
  return { cards, sets: [...sets.values()].filter((s) => s.names.size >= MIN_SET_CARDS) };
}

// --- Carte uguali -----------------------------------------------------------------

/** Impronta di una carta: stesso costo, tipo, corpo e testo = stessa carta con un altro nome. */
export function signature(c) {
  const text = c.text
    .replaceAll(c.name, "~")
    .replace(/\([^)]*\)/g, "")
    .replace(/\bthis (land|creature|artifact|enchantment|aura|equipment|vehicle)\b/gi, "~")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  if (!text) return null;
  return [text, c.cost, c.type.split(" — ")[0], c.power ?? "", c.toughness ?? ""].join("|");
}

// --- Stima dal testo ----------------------------------------------------------------

function tokens(c) {
  const t = c.text
    .toLowerCase()
    .replaceAll(c.name.toLowerCase(), "~")
    .replace(/\([^)]*\)/g, " ")
    .replace(/\{([^}]*)\}/g, (_, s) => ` m${s.replace("/", "")} `)
    .replaceAll("+", "plus")
    .replaceAll("-", "minus");
  const words = [...(t.match(/[\w~]+/g) ?? []), ...(c.type.toLowerCase().match(/\w+/g) ?? []).map((w) => `tt${w}`)];
  const out = new Map();
  for (let n = 1; n <= 3; n++)
    for (let i = 0; i + n <= words.length; i++) {
      const g = words.slice(i, i + n).join(" ");
      out.set(g, (out.get(g) ?? 0) + 1);
    }
  return out;
}

function numbers(c) {
  const t = c.text.toLowerCase();
  const cre = c.type.includes("Creature");
  const p = Number(c.power) || 0;
  const q = Number(c.toughness) || 0;
  const alt = /without paying|rather than pay|costs? .{0,12}less|affinity|delve|cycling|madness|flashback|convoke|evoke|escape|plot|warp|unearth/.test(t);
  const does = ["draw", "damage", "create", "destroy"].filter((w) => t.includes(w)).length;
  return [
    c.cmc, Math.min(c.cmc, 3), +(c.cmc <= 1), +(c.cmc === 2), +(c.cmc >= 5), +cre, +c.type.includes("Land"),
    +c.type.includes("Instant"), +c.type.includes("Sorcery"), p, q, cre ? p - c.cmc : 0, cre ? q - c.cmc : 0,
    +t.includes("draw"), +t.includes("sacrifice"), +t.includes("target creature"), +t.includes("damage"),
    +alt, +(alt && c.cmc >= 4), c.colors.length, t.length / 100, does / (c.cmc + 1),
  ];
}

/**
 * Regressione logistica sul testo: impara da `train` (giocata sì/no) e dà a
 * ogni carta di `cards` la sua posizione 0-1 tra quelle già uscite.
 */
export function estimate(cards, train, played) {
  const tok = cards.map(tokens);
  const df = new Map();
  cards.forEach((c, i) => train(c) && tok[i].forEach((_, g) => df.set(g, (df.get(g) ?? 0) + 1)));
  const ids = new Map();
  for (const [g, n] of df) if (n >= 4) ids.set(g, ids.size);
  const idx = cards.map((_, i) => i).filter((i) => train(cards[i]));
  const nums = cards.map(numbers);
  const k = nums[0].length;
  const mean = Array(k).fill(0);
  const sd = Array(k).fill(0);
  for (const i of idx) nums[i].forEach((v, j) => (mean[j] += v / idx.length));
  for (const i of idx) nums[i].forEach((v, j) => (sd[j] += (v - mean[j]) ** 2 / idx.length));
  const rows = cards.map((_, i) => {
    const r = [];
    let norm = 0;
    for (const [g, n] of tok[i]) {
      const id = ids.get(g);
      if (id == null) continue;
      const v = (1 + Math.log(n)) * (1 + Math.log((1 + idx.length) / (1 + df.get(g))));
      norm += v * v;
      r.push([id, v]);
    }
    const s = 3 / (Math.sqrt(norm) || 1);
    for (const x of r) x[1] *= s;
    nums[i].forEach((v, j) => r.push([ids.size + j, (v - mean[j]) / (Math.sqrt(sd[j]) || 1)]));
    return r;
  });
  const y = cards.map((c) => (played(c) ? 1 : 0));
  const pos = idx.reduce((s, i) => s + y[i], 0);
  const weight = [idx.length / (2 * (idx.length - pos)), idx.length / (2 * pos)];
  const w = new Float64Array(ids.size + k);
  let b = 0;
  const score = (r) => r.reduce((s, [j, v]) => s + w[j] * v, b);
  // Discesa a gradiente con passo calante; l'ordine è fisso, quindi il risultato non cambia da un giorno all'altro.
  const order = [...idx].sort((a, z) => ((a * 7919) % 10007) - ((z * 7919) % 10007));
  const L2 = 20 / idx.length;
  for (let ep = 0; ep < 25; ep++) {
    const lr = 0.02 / (1 + ep / 4);
    for (const i of order) {
      const g = (1 / (1 + Math.exp(-score(rows[i]))) - y[i]) * weight[y[i]];
      for (const [j, v] of rows[i]) w[j] -= lr * (g * v + L2 * w[j]);
      b -= lr * g;
    }
  }
  const all = idx.map((i) => score(rows[i])).sort((a, z) => a - z);
  const rank = (s) => {
    let lo = 0;
    let hi = all.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (all[m] < s) lo = m + 1;
      else hi = m;
    }
    return lo / all.length;
  };
  return rows.map((r) => rank(score(r)));
}

// --- Main -------------------------------------------------------------------------------

async function main() {
  const [decksRoot, flag] = process.argv.slice(2);
  if (!decksRoot) {
    console.error("Uso: node scripts/update-pauper.mjs <MTGODecklistCache> [--storia|--prova]");
    process.exit(1);
  }
  const aliases = fs.existsSync(META) ? (readJson(META).aliases ?? {}) : {};
  const decks = loadDecks(decksRoot, aliases);
  const today = new Date().toISOString().slice(0, 10);
  const last = decks.reduce((m, d) => (d.day > m && d.day <= today ? d.day : m), "");
  const recent = decks.filter((d) => d.day > shift(last || today, -DAYS)).length;
  console.log(`Liste Pauper: ${decks.length}, nell'ultimo anno ${recent}, ultima ${last}`);
  if (recent < 5000) throw new Error("Troppo poche liste: tengo i voti di prima.");

  const { cards, sets } = await loadCards();
  console.log(`Carte legali: ${cards.size}, edizioni: ${sets.length}`);
  if (cards.size < 8000) throw new Error("Elenco delle carte incompleto: tengo i voti di prima.");

  const hist = updateHistory(fs.existsSync(HIST) ? readJson(HIST) : {}, decks, flag === "--storia");
  const halves = Object.entries(hist).filter(([, h]) => h.lists >= MIN_HALF);
  const peakOf = (n) => Math.max(0, ...halves.map(([, h]) => (h.cards[n] ?? 0) / h.lists));
  const list = [...cards.values()];

  if (flag === "--prova") return backtest(list, peakOf);

  const firstRelease = new Map(list.map((c) => [c.name, c.first]));
  const { total, cards: use } = usage(decks, firstRelease, last);
  const share = (n) => use.get(n)?.share ?? 0;
  const isNew = (c) => c.first > shift(last, -NEW_DAYS);

  const same = new Map();
  for (const c of list) {
    const s = signature(c);
    if (s) same.set(s, [...(same.get(s) ?? []), c]);
  }
  const est = estimate(list, (c) => !isNew(c), (c) => peakOf(c.name) >= PLAYED);

  const where = new Map();
  for (const a of fs.existsSync(META_PAUPER) ? readJson(META_PAUPER).archetypes : [])
    for (const zone of ["main", "side"])
      for (const e of a[zone] ?? []) {
        if (e.p < 0.15) continue;
        const l = where.get(e.n) ?? [];
        // Main e side dello stesso mazzo: resta quello dove c'è più spesso.
        const dup = l.find((x) => x.a === a.name);
        if (dup) {
          if (e.p > dup.p) Object.assign(dup, { p: e.p, q: e.a, side: zone === "side" });
        } else l.push({ a: a.name, p: e.p, q: e.a, side: zone === "side", w: a.share });
        where.set(e.n, l);
      }

  const lastHalves = halves.slice(-6);
  const ranked = [...use].sort((a, b) => b[1].share - a[1].share).map(([n]) => n);
  const rank = new Map(ranked.map((n, i) => [n, i + 1]));
  const out = {};
  list.forEach((c, i) => {
    const u = use.get(c.name);
    const s = share(c.name);
    const peak = peakOf(c.name);
    const fresh = isNew(c);
    const e = { s: round(100 * s, 2) };
    if (fresh) {
      e.nw = 1;
      const twin = (same.get(signature(c)) ?? [])
        .filter((t) => !isNew(t) && share(t.name) >= PLAYED)
        .sort((a, b) => share(b.name) - share(a.name))[0];
      if (twin) e.tw = [twin.name, round(100 * share(twin.name), 2)];
      if (s < PLAYED) e.e = round(est[i], 2);
    } else if (s < 0.0005 && peak < PLAYED) return;
    if (u?.main) e.q = round(u.copies / u.main);
    if (u) e.r = rank.get(c.name);
    if (peak >= PLAYED) {
      e.pk = round(100 * peak);
      // Il semestre d'uscita conta solo se la carta c'era quasi dall'inizio:
      // altrimenti la % sembrerebbe bassa per colpa delle liste di prima.
      e.h = lastHalves.map(([k, h], j) =>
        j < lastHalves.length - 1 && c.first > `${k.slice(0, 4)}-${k[4] === "a" ? "01" : "07"}-31`
          ? null
          : round((100 * (h.cards[c.name] ?? 0)) / h.lists),
      );
    }
    const w = (where.get(c.name) ?? []).sort((a, b) => b.p * b.w - a.p * a.w).slice(0, 5);
    if (w.length) e.d = w.map((x) => [x.a, Math.round(100 * x.p), round(x.q), x.side ? 1 : 0]);
    out[c.name] = e;
  });

  const setRows = sets
    .filter((s) => s.released <= today)
    .map((s) => {
      const played = [...s.names].filter((n) => share(n) >= PLAYED).sort((a, b) => share(b) - share(a));
      const row = { c: s.code, n: s.name, r: s.released, k: s.names.size, p: played.length, t: played.slice(0, 3) };
      // Mazzi già pronti: l'app li tiene fuori dall'elenco delle espansioni.
      return s.type === "commander" || s.type === "starter" ? { ...row, x: 1 } : row;
    })
    .sort((a, b) => b.r.localeCompare(a.r) || (a.x ?? 0) - (b.x ?? 0) || a.c.localeCompare(b.c));

  const data = { updated: last, lists: total, halves: lastHalves.map(([k]) => k), sets: setRows, cards: out };
  fs.mkdirSync(path.dirname(HIST), { recursive: true });
  fs.writeFileSync(HIST, `${JSON.stringify(hist)}\n`);
  fs.writeFileSync(OUT, `${JSON.stringify(data)}\n`);
  console.log(`Scritte ${Object.keys(out).length} carte, ${setRows.length} edizioni, ${Math.round(fs.statSync(OUT).size / 1024)} KB`);
}

/** Impara dalle carte fino al 2023 e controlla su quelle uscite dopo (senza terre). */
function backtest(list, peakOf) {
  const cut = "2024-01-01";
  const est = estimate(list, (c) => c.first < cut, (c) => peakOf(c.name) >= PLAYED);
  const test = list.map((c, i) => ({ c, e: est[i], y: peakOf(c.name) >= PLAYED }))
    .filter(({ c }) => c.first >= cut && c.first < shift(new Date().toISOString().slice(0, 10), -120) && !c.type.includes("Land"));
  for (const [lo, hi] of [[0.95, 1.01], [0.85, 0.95], [0.6, 0.85], [0, 0.6], [0, 1.01]]) {
    const g = test.filter((x) => x.e >= lo && x.e < hi);
    console.log(`stima ${lo}-${Math.min(1, hi)}: ${g.length} carte, giocate ${g.filter((x) => x.y).length}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((err) => {
    console.error(`Voti Pauper non aggiornati: ${err.message}`);
    process.exit(1);
  });
}

// Aggiorna i voti delle carte per Gioca > Limited (public/limited-ratings/).
//
// Gira ogni giorno nella GitHub Action .github/workflows/deploy.yml insieme ai
// mazzi del meta, ma si può lanciare anche a mano:
//
//   node scripts/update-limited-ratings.mjs            (tutte le edizioni recenti)
//   node scripts/update-limited-ratings.mjs fdn eoe    (solo queste)
//
// Fonte: 17lands (www.17lands.com/card_ratings/data), i dati pubblici delle
// partite su MTG Arena raccolti dal loro tracker. Per ogni carta prendiamo:
// - GIH WR (ever_drawn_win_rate): % di vittorie nelle partite in cui la carta
//   era in mano (iniziale o pescata). È il numero più usato per i voti.
// - ATA (avg_pick): in che scelta viene presa in media (1 = prima).
// - IWD (drawn_improvement_win_rate): quanti punti % in più si vince quando
//   la carta viene pescata rispetto a quando non c'è.
// - le partite giocate (per scartare le carte con troppi pochi dati).
// Per le edizioni uscite da poco anche la % di vittorie per coppia di colori.
//
// Il voto 0-5 è relativo all'edizione: (GIH WR - media) / deviazione standard,
// spostato attorno a 2,5. Le lettere A+…F le calcola l'app (src/limitedRatings.ts).
//
// Se 17lands non risponde restano i file di prima: niente viene mai svuotato.
// Le edizioni vecchie (uscite da più di 6 mesi) si riscaricano solo una volta
// al mese, perché ormai i numeri non cambiano.

import fs from "node:fs";
import path from "node:path";

const DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../public/limited-ratings");
const UA = "Mozilla/5.0 (compatible; MengaDeck-limited/1.0; +https://mengadeck.mengaapp.eu)";
const API = "https://www.17lands.com/card_ratings/data";
const FORMATS = { draft: "PremierDraft", sealed: "Sealed" };
const PAIRS = ["WU", "WB", "WR", "WG", "UB", "UR", "UG", "BR", "BG", "RG"];
const DAY = 86400000;
/** Partite minime con la carta in mano perché il voto valga. */
const MIN_GAMES = 200;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today = new Date().toISOString().slice(0, 10);

async function getJson(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
      if (res.status === 429) {
        await sleep(15000 * (i + 1));
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      if (i === tries - 1) throw e;
      await sleep(3000 * (i + 1));
    }
  }
  throw new Error("troppe richieste");
}

/** Edizioni da draftare uscite negli ultimi 3 anni (da Scryfall). */
async function recentSets() {
  const j = await getJson("https://api.scryfall.com/sets");
  const from = new Date(Date.now() - 3 * 365 * DAY).toISOString().slice(0, 10);
  return j.data
    .filter((s) => ["expansion", "core", "draft_innovation", "masters"].includes(s.set_type))
    .filter((s) => s.released_at && s.released_at >= from && s.released_at <= today && !s.digital)
    .map((s) => ({ code: s.code, name: s.name, released: s.released_at }));
}

const r1 = (v) => (v == null ? null : Math.round(v * 1000) / 10); // 0.5812 -> 58.1
const r2 = (v) => Math.round(v * 100) / 100;

/** Una chiamata a 17lands → { nome: riga }. Null se l'edizione non ha dati. */
async function ratings(code, format, start, colors) {
  const q = new URLSearchParams({ expansion: code.toUpperCase(), format, start_date: start, end_date: today });
  if (colors) q.set("colors", colors);
  const rows = await getJson(`${API}?${q}`);
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const used = rows.filter((r) => (r.ever_drawn_game_count ?? 0) > 0);
  if (used.length === 0) return null;
  return rows;
}

/** Righe di 17lands → carte compatte con voto 0-5 relativo all'edizione. */
function compact(rows) {
  const ok = rows.filter((r) => (r.ever_drawn_game_count ?? 0) >= MIN_GAMES && r.ever_drawn_win_rate != null);
  const wr = ok.map((r) => r.ever_drawn_win_rate);
  const mean = wr.reduce((s, v) => s + v, 0) / (wr.length || 1);
  const sd = Math.sqrt(wr.reduce((s, v) => s + (v - mean) ** 2, 0) / (wr.length || 1)) || 0.01;
  const cards = {};
  let games = 0;
  for (const r of rows) {
    games = Math.max(games, r.game_count ?? 0);
    const n = r.ever_drawn_game_count ?? 0;
    const good = n >= MIN_GAMES && r.ever_drawn_win_rate != null;
    const z = good ? (r.ever_drawn_win_rate - mean) / sd : null;
    cards[r.name] = {
      // s = voto 0-5; null se troppe poche partite (l'app usa la sua stima).
      s: z == null ? null : r2(Math.max(0, Math.min(5, 2.5 + z))),
      w: r1(r.ever_drawn_win_rate),
      a: r.avg_pick == null ? null : r2(r.avg_pick),
      i: r.drawn_improvement_win_rate == null ? null : r1(r.drawn_improvement_win_rate),
      n,
    };
  }
  return { mean: r1(mean), games, cards };
}

async function updateSet(set, force) {
  const file = path.join(DIR, `${set.code}.json`);
  const old = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
  const age = (Date.now() - new Date(set.released).getTime()) / DAY;
  if (!force && old && age > 180 && Date.now() - new Date(old.updated).getTime() < 30 * DAY) {
    return { code: set.code, skipped: true };
  }
  const out = { set: set.code, name: set.name, updated: today, source: "17lands", formats: {} };
  for (const [key, fmt] of Object.entries(FORMATS)) {
    let rows;
    try {
      rows = await ratings(set.code, fmt, set.released);
    } catch (e) {
      console.warn(`  ${set.code} ${fmt}: ${e.message}`);
      if (old?.formats?.[key]) out.formats[key] = old.formats[key];
      continue;
    }
    await sleep(1500);
    if (!rows) continue;
    const f = compact(rows);
    // Coppie di colori solo per le edizioni dei primi 4 mesi (le più giocate).
    if (age <= 120) {
      for (const p of PAIRS) {
        try {
          const pr = await ratings(set.code, fmt, set.released, p);
          await sleep(1500);
          for (const r of pr ?? []) {
            const c = f.cards[r.name];
            if (!c || (r.ever_drawn_game_count ?? 0) < MIN_GAMES / 2 || r.ever_drawn_win_rate == null) continue;
            (c.p ??= {})[p] = r1(r.ever_drawn_win_rate);
          }
        } catch (e) {
          console.warn(`  ${set.code} ${fmt} ${p}: ${e.message}`);
        }
      }
    }
    out.formats[key] = f;
  }
  if (Object.keys(out.formats).length === 0) return { code: set.code, empty: true };
  fs.writeFileSync(file, JSON.stringify(out));
  const d = out.formats.draft;
  return { code: set.code, draft: d ? `${Object.keys(d.cards).length} carte, ${d.games} partite` : "-", sealed: !!out.formats.sealed };
}

async function main() {
  fs.mkdirSync(DIR, { recursive: true });
  const only = process.argv.slice(2).map((s) => s.toLowerCase());
  let sets = await recentSets();
  if (only.length) sets = sets.filter((s) => only.includes(s.code));
  const results = [];
  for (const s of sets) {
    try {
      const r = await updateSet(s, only.length > 0);
      console.log(s.code, JSON.stringify(r));
      results.push(r);
    } catch (e) {
      console.warn(s.code, "errore:", e.message);
    }
  }
  // Indice: quali edizioni hanno voti e di quando sono.
  const index = {};
  for (const f of fs.readdirSync(DIR)) {
    if (!f.endsWith(".json") || f === "index.json") continue;
    const j = JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8"));
    index[j.set] = { updated: j.updated, formats: Object.keys(j.formats) };
  }
  fs.writeFileSync(path.join(DIR, "index.json"), JSON.stringify(index, null, 1));
  console.log(`Edizioni con voti: ${Object.keys(index).length}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

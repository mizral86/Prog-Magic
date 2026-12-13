// Aggiorna i voti delle carte per Gioca > Limited (public/limited-ratings/).
//
// Gira ogni giorno nella GitHub Action .github/workflows/deploy.yml insieme ai
// mazzi del meta, ma si può lanciare anche a mano:
//
//   node scripts/update-limited-ratings.mjs            (tutte le edizioni dal 2019)
//   node scripts/update-limited-ratings.mjs fdn eoe    (solo queste, anche se già fatte)
//
// Fonte: i dataset pubblici di 17lands (CC BY 4.0, elenco su
// www.17lands.com/api/public_datasets): una riga per ogni partita giocata su
// MTG Arena dagli utenti del loro tracker, con le carte nel mazzo, nella mano
// iniziale e pescate. Da qui calcoliamo per ogni carta:
// - GIH WR: % di vittorie nelle partite in cui la carta era in mano (iniziale
//   o pescata). È il numero più usato per i voti nel Limited.
// - IWD: GIH WR meno la % di vittorie quando era nel mazzo ma non è stata vista.
// - le partite con la carta in mano (per scartare le carte con pochi dati);
// - la GIH WR per colori principali del mazzo (WU, WB, …, e i trii WUG, …).
// (Le API "card_ratings" di 17lands ormai danno solo pochi giorni di dati,
// per questo usiamo i dataset completi.)
//
// Il voto 0-5 è relativo all'edizione: (GIH WR - media) / deviazione standard,
// spostato attorno a 2,5. Le lettere A+…F le calcola l'app (src/limitedRatings.ts).
//
// Un'edizione si ricalcola solo se 17lands ha pubblicato un file più nuovo
// (data last_updated). Se qualcosa non va restano i file di prima.

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import readline from "node:readline";
import { Readable } from "node:stream";

const DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../public/limited-ratings");
const UA = "Mozilla/5.0 (compatible; MengaDeck-limited/1.0; +https://mengadeck.mengaapp.eu)";
const LIST = "https://www.17lands.com/api/public_datasets";
/** Tipi di evento da usare, in ordine di preferenza. */
const EVENTS = {
  draft: ["PremierDraft", "PremierDraftCombined", "TradDraft"],
  sealed: ["Sealed", "SealedCombined", "TradSealed"],
};
/** Partite minime con la carta in mano perché il voto valga. */
const MIN_GAMES = 200;
const today = new Date().toISOString().slice(0, 10);

async function getJson(url) {
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

/** Edizioni da draftare uscite dal 2019 (da Scryfall): 17lands parte da lì. */
async function recentSets() {
  const j = await getJson("https://api.scryfall.com/sets");
  const from = "2019-01-01";
  return j.data
    .filter((s) => ["expansion", "core", "draft_innovation", "masters"].includes(s.set_type))
    .filter((s) => s.released_at && s.released_at >= from && s.released_at <= today && !s.digital)
    .map((s) => ({ code: s.code, name: s.name, released: s.released_at }));
}

/** Divide una riga CSV rispettando le virgolette (serve per l'intestazione). */
function splitCsv(line) {
  const out = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

const r1 = (v) => Math.round(v * 1000) / 10; // 0.5812 -> 58.1
const r2 = (v) => Math.round(v * 100) / 100;

/** Legge un file game_data di 17lands e conta vittorie per carta. */
async function crunch(url) {
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const rl = readline.createInterface({ input: Readable.fromWeb(res.body).pipe(zlib.createGunzip()), crlfDelay: Infinity });
  let head = null;
  let iWon = -1;
  let iCols = -1;
  const cards = [];
  let games = 0;
  for await (const line of rl) {
    if (!head) {
      head = splitCsv(line);
      iWon = head.indexOf("won");
      iCols = head.indexOf("main_colors");
      const idx = new Map(head.map((h, i) => [h, i]));
      for (const h of head) {
        if (!h.startsWith("deck_")) continue;
        const name = h.slice(5);
        cards.push({
          name,
          deck: idx.get(h),
          oh: idx.get(`opening_hand_${name}`) ?? -1,
          dr: idx.get(`drawn_${name}`) ?? -1,
          tu: idx.get(`tutored_${name}`) ?? -1,
          gih: 0,
          gihW: 0,
          gns: 0,
          gnsW: 0,
          pairs: {},
        });
      }
      if (iWon < 0 || !cards.length) throw new Error("intestazione inattesa");
      continue;
    }
    let f = line.split(",");
    if (f.length !== head.length) f = splitCsv(line);
    if (f.length !== head.length) continue;
    const won = f[iWon] === "True" || f[iWon] === "true" || f[iWon] === "1";
    // Colori principali del mazzo (2 o 3, senza lo splash), in ordine WUBRG.
    const pair = iCols >= 0 && (f[iCols].length === 2 || f[iCols].length === 3) ? f[iCols] : null;
    games++;
    for (const c of cards) {
      if (f[c.deck] === "0" || f[c.deck] === "") continue;
      const seen = (c.oh >= 0 && f[c.oh] !== "0") || (c.dr >= 0 && f[c.dr] !== "0");
      if (seen) {
        c.gih++;
        if (won) c.gihW++;
        if (pair) {
          const p = (c.pairs[pair] ??= [0, 0]);
          p[0]++;
          if (won) p[1]++;
        }
      } else if (c.tu < 0 || f[c.tu] === "0") {
        c.gns++;
        if (won) c.gnsW++;
      }
    }
  }
  return { games, cards };
}

/** Conteggi → carte compatte con voto 0-5 relativo all'edizione. */
function compact({ games, cards }, colorsOf) {
  const ok = cards.filter((c) => c.gih >= MIN_GAMES);
  const vals = ok.map((c) => c.gihW / c.gih);
  const mean = vals.reduce((s, v) => s + v, 0) / (vals.length || 1);
  const sd = Math.sqrt(vals.reduce((s, v) => s + (v - mean) ** 2, 0) / (vals.length || 1)) || 0.01;
  const out = {};
  for (const c of cards) {
    if (c.gih === 0 && c.gns === 0) continue;
    const gih = c.gih ? c.gihW / c.gih : null;
    const gns = c.gns ? c.gnsW / c.gns : null;
    const good = c.gih >= MIN_GAMES;
    const e = {
      s: good ? r2(Math.max(0, Math.min(5, 2.5 + (gih - mean) / sd))) : null,
      w: gih == null ? null : r1(gih),
      a: null,
      i: good && gns != null && c.gns >= 50 ? r1(gih - gns) : null,
      n: c.gih,
      c: colorsOf(c.name),
    };
    const pairs = Object.entries(c.pairs).filter(([, [n]]) => n >= MIN_GAMES / 2);
    if (pairs.length) e.p = Object.fromEntries(pairs.map(([p, [n, w]]) => [p, r1(w / n)]));
    out[c.name] = e;
  }
  return { mean: r1(mean), games, cards: out };
}

/** Colori delle carte di un'edizione (da Scryfall), per "1ª tra le rosse". */
async function setColors(code) {
  const map = new Map();
  let url = `https://api.scryfall.com/cards/search?q=${encodeURIComponent(`e:${code}`)}&unique=cards`;
  while (url) {
    const j = await getJson(url);
    for (const c of j.data) {
      const cols = (c.colors ?? c.card_faces?.[0]?.colors ?? []).join("");
      map.set(c.name, cols);
      map.set(c.name.split(" // ")[0], cols);
    }
    url = j.has_more ? j.next_page : null;
    await new Promise((r) => setTimeout(r, 120));
  }
  const order = "WUBRG";
  return (name) => {
    const c = map.get(name) ?? map.get(name.split(" // ")[0]) ?? "";
    return [...c].sort((a, b) => order.indexOf(a) - order.indexOf(b)).join("");
  };
}

async function main() {
  fs.mkdirSync(DIR, { recursive: true });
  const only = process.argv.slice(2).map((s) => s.toLowerCase());
  const datasets = await getJson(LIST);
  let sets = await recentSets();
  if (only.length) sets = sets.filter((s) => only.includes(s.code));
  for (const set of sets) {
    const file = path.join(DIR, `${set.code}.json`);
    const old = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
    const out = old ? { ...old, formats: { ...old.formats } } : { set: set.code, name: set.name, formats: {} };
    out.sources ??= {};
    let changed = false;
    let colorsOf = null;
    for (const [key, events] of Object.entries(EVENTS)) {
      const ds = events
        .map((ev) => datasets.find((d) => d.expansion === set.code.toUpperCase() && d.event_type === ev && d.urls?.game))
        .find(Boolean);
      if (!ds) continue;
      // "v2": anche i mazzi a 3 colori (cambiando versione si ricalcola tutto).
      const stamp = `v2:${ds.event_type}@${ds.last_updated}`;
      if (!only.length && out.sources[key] === stamp) continue;
      try {
        const t0 = Date.now();
        colorsOf ??= await setColors(set.code);
        const counts = await crunch(ds.urls.game);
        if (counts.games < 500) {
          console.log(`  ${set.code} ${ds.event_type}: solo ${counts.games} partite, salto`);
          continue;
        }
        out.formats[key] = { ...compact(counts, colorsOf), event: ds.event_type };
        out.sources[key] = stamp;
        changed = true;
        console.log(
          `  ${set.code} ${ds.event_type}: ${counts.games} partite, ${Object.keys(out.formats[key].cards).length} carte (${Math.round((Date.now() - t0) / 1000)} s)`,
        );
      } catch (e) {
        console.warn(`  ${set.code} ${ds.event_type}: ${e.message}`);
      }
    }
    if (changed) {
      out.updated = today;
      out.source = "17lands";
      fs.writeFileSync(file, JSON.stringify(out));
    }
    console.log(set.code, changed ? "aggiornata" : "invariata");
  }
  // Indice: quali edizioni hanno voti e di quando sono.
  const index = {};
  for (const f of fs.readdirSync(DIR).sort()) {
    if (!f.endsWith(".json") || f === "index.json") continue;
    const j = JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8"));
    index[j.set] = { updated: j.updated, formats: Object.keys(j.formats) };
  }
  fs.writeFileSync(path.join(DIR, "index.json"), JSON.stringify(index, null, 1) + "\n");
  console.log(`Edizioni con voti: ${Object.keys(index).length}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

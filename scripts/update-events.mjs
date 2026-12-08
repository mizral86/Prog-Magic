// Aggiorna public/events.json, gli eventi mostrati in Gioca > Eventi.
//
// Gira ogni giorno nella GitHub Action .github/workflows/deploy.yml insieme ai
// mazzi del meta, ma si può lanciare anche a mano:
//
//   node scripts/update-events.mjs
//
// Fonti (pagine pubbliche, robots.txt non le esclude):
// - Fanfinity (fanfinity.gg/events/): Regional Championship europei,
//   Magic Spotlight, CommandFest. Dalla pagina elenco si prendono i link agli
//   eventi Magic, poi da ogni pagina evento le date ("08/01/27 - 10/01/27"),
//   il titolo e la città.
// - Paupergeddon (paupergeddon.com): titolo e date dell'edizione annunciata.
//
// Le città diventano coordinate con la tabella CITTA qui sotto (niente servizi
// di geocodifica): un evento in una città che manca resta senza distanza.
//
// Se una fonte non risponde o non si legge, restano gli eventi di prima: il
// file non viene mai svuotato. Gli eventi finiti da più di 2 giorni escono.
//
// Gli RCQ non sono qui: Wizards non ha un elenco pubblico da cui leggerli, e
// l'app apre il locator ufficiale già sulla posizione dell'utente.

import fs from "node:fs";
import path from "node:path";

const OUT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../public/events.json");
const UA = "Mozilla/5.0 (compatible; MengaDeck-events/1.0; +https://mengadeck.mengaapp.eu)";

/** Città → [lat, lng, paese]. Nomi in minuscolo come compaiono negli URL/titoli. */
export const CITTA = {
  lille: [50.6292, 3.0573, "FR"],
  lyon: [45.764, 4.8357, "FR"],
  paris: [48.8566, 2.3522, "FR"],
  bilbao: [43.263, -2.935, "ES"],
  valencia: [39.4699, -0.3763, "ES"],
  barcelona: [41.3874, 2.1686, "ES"],
  madrid: [40.4168, -3.7038, "ES"],
  zagreb: [45.815, 15.9819, "HR"],
  prague: [50.0755, 14.4378, "CZ"],
  utrecht: [52.0907, 5.1214, "NL"],
  amsterdam: [52.3676, 4.9041, "NL"],
  antwerp: [51.2194, 4.4025, "BE"],
  brussels: [50.8503, 4.3517, "BE"],
  turin: [45.0703, 7.6869, "IT"],
  torino: [45.0703, 7.6869, "IT"],
  bologna: [44.4949, 11.3426, "IT"],
  milan: [45.4642, 9.19, "IT"],
  milano: [45.4642, 9.19, "IT"],
  rome: [41.9028, 12.4964, "IT"],
  roma: [41.9028, 12.4964, "IT"],
  lucca: [43.8429, 10.5027, "IT"],
  pisa: [43.7228, 10.4017, "IT"],
  lecco: [45.8566, 9.3977, "IT"],
  birmingham: [52.4862, -1.8904, "GB"],
  london: [51.5072, -0.1276, "GB"],
  dortmund: [51.5136, 7.4653, "DE"],
  dusseldorf: [51.2277, 6.7735, "DE"],
  "düsseldorf": [51.2277, 6.7735, "DE"],
  cologne: [50.9375, 6.9603, "DE"],
  berlin: [52.52, 13.405, "DE"],
  frankfurt: [50.1109, 8.6821, "DE"],
  hamburg: [53.5511, 9.9937, "DE"],
  munich: [48.1351, 11.582, "DE"],
  vienna: [48.2082, 16.3738, "AT"],
  warsaw: [52.2297, 21.0122, "PL"],
  wroclaw: [51.1079, 17.0385, "PL"],
  krakow: [50.0647, 19.945, "PL"],
  lisbon: [38.7223, -9.1393, "PT"],
  stockholm: [59.3293, 18.0686, "SE"],
  copenhagen: [55.6761, 12.5683, "DK"],
  budapest: [47.4979, 19.0402, "HU"],
  athens: [37.9838, 23.7275, "GR"],
  dublin: [53.3498, -6.2603, "IE"],
  geneva: [46.2044, 6.1432, "CH"],
  zurich: [47.3769, 8.5417, "CH"],
};

const CITY_LABEL = {
  turin: "Torino", torino: "Torino", milan: "Milano", rome: "Roma", prague: "Praga",
  lille: "Lille", lyon: "Lione", paris: "Parigi", bilbao: "Bilbao", valencia: "Valencia",
  barcelona: "Barcellona", zagreb: "Zagabria", utrecht: "Utrecht", antwerp: "Anversa",
  brussels: "Bruxelles", london: "Londra", cologne: "Colonia", munich: "Monaco di Baviera",
  vienna: "Vienna", warsaw: "Varsavia", wroclaw: "Breslavia", krakow: "Cracovia",
  lisbon: "Lisbona", copenhagen: "Copenaghen", athens: "Atene", geneva: "Ginevra",
  zurich: "Zurigo", dusseldorf: "Düsseldorf", "düsseldorf": "Düsseldorf",
};

/** Trova la prima città conosciuta in un testo (slug o titolo). */
export function findCity(...texts) {
  for (const text of texts) {
    const words = String(text ?? "")
      .toLowerCase()
      .normalize("NFC")
      .split(/[^a-zà-ÿ]+/)
      .filter(Boolean);
    for (const w of words) {
      if (CITTA[w]) {
        const [lat, lng, country] = CITTA[w];
        const name = CITY_LABEL[w] ?? w.charAt(0).toUpperCase() + w.slice(1);
        return { city: name, country, lat, lng };
      }
    }
  }
  return null;
}

/** Tipo di evento dal titolo. */
export function kindOf(title) {
  const t = title.toLowerCase();
  if (t.includes("paupergeddon")) return "pauper";
  if (t.includes("regional championship")) return "rc";
  if (t.includes("spotlight")) return "spotlight";
  if (t.includes("commandfest")) return "commandfest";
  if (t.includes("qualifier")) return "qualifier";
  return "other";
}

function decode(s) {
  return s
    .replace(/<[^>]+>/g, "")
    .replace(/&#8211;|&ndash;/g, "–")
    .replace(/&#8217;|&rsquo;/g, "’")
    .replace(/&#8482;|&trade;/g, "™")
    .replace(/&amp;/g, "&")
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** "08/01/27 - 10/01/27" → { start: "2027-01-08", end: "2027-01-10" }. */
export function parseDateRange(html) {
  const m = html.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})\s*[-–]\s*(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (m) {
    const iso = (d, mo, y) => {
      const yy = y.length === 2 ? `20${y}` : y;
      return `${yy}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
    };
    return { start: iso(m[1], m[2], m[3]), end: iso(m[4], m[5], m[6]) };
  }
  return null;
}

const MONTHS_EN = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

/** "4th-5th December" + anno → date ISO. */
export function parseEnglishRange(text, year) {
  const re = new RegExp(
    `(\\d{1,2})(?:st|nd|rd|th)?\\s*[-–]\\s*(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTHS_EN.join("|")})`,
    "i",
  );
  const m = text.match(re);
  if (!m) return null;
  const mo = String(MONTHS_EN.indexOf(m[3].toLowerCase()) + 1).padStart(2, "0");
  return {
    start: `${year}-${mo}-${m[1].padStart(2, "0")}`,
    end: `${year}-${mo}-${m[2].padStart(2, "0")}`,
  };
}

const FORMATS = ["Team Limited", "Standard", "Pioneer", "Modern", "Legacy", "Vintage", "Pauper", "Commander", "Limited"];

/** Formato del Main Event: il primo nome di formato dopo "Main Event". */
export function parseFormat(text) {
  const at = text.search(/main event/i);
  if (at < 0) return undefined;
  const near = text.slice(at, at + 600);
  let best;
  for (const f of FORMATS) {
    const i = near.search(new RegExp(`\\b${f}\\b`, "i"));
    if (i >= 0 && (best === undefined || i < best.i)) best = { f, i };
  }
  return best?.f;
}

async function get(url) {
  const res = await fetch(url, { headers: { "user-agent": UA, accept: "text/html" } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
}

const MAGIC_SLUG = /magic|commandfest|spotlight|mtg|paupergeddon/;

async function fromFanfinity() {
  const list = await get("https://www.fanfinity.gg/events/");
  const links = [
    ...new Set(
      [...list.matchAll(/https:\/\/(?:www\.)?fanfinity\.gg\/event\/([a-z0-9-]+)\/?/g)]
        .filter((m) => MAGIC_SLUG.test(m[1]))
        .map((m) => `https://www.fanfinity.gg/event/${m[1]}/`),
    ),
  ];
  const out = [];
  for (const url of links) {
    try {
      const html = await get(url);
      const og = html.match(/<meta property="og:title" content="([^"]+)"/);
      const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
      let title = decode(og?.[1] ?? h1?.[1] ?? "");
      title = title.replace(/\s*[-–|]\s*Fanfinity.*$/i, "").trim();
      const dates = parseDateRange(html);
      if (!title || !dates) {
        console.warn(`Fanfinity: non leggo titolo/date di ${url}`);
        continue;
      }
      const slug = url.split("/event/")[1].replace(/\/$/, "");
      const desc = html.match(/<meta (?:name|property)="(?:og:)?description" content="([^"]+)"/)?.[1] ?? "";
      const place = findCity(slug, title, decode(desc));
      const format = parseFormat(decode(html));
      out.push({
        id: `ff-${slug}`,
        source: "fanfinity",
        kind: kindOf(title),
        title,
        start: dates.start,
        end: dates.end,
        ...(place ?? {}),
        ...(format ? { format } : {}),
        url,
      });
    } catch (e) {
      console.warn(`Fanfinity: ${e.message}`);
    }
  }
  return out;
}

async function fromPaupergeddon() {
  const html = await get("https://paupergeddon.com/");
  const title = decode(html.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? "");
  const year = title.match(/20\d\d/)?.[0];
  if (!/paupergeddon/i.test(title) || !year) return [];
  const text = decode(html);
  // Il Main Event è la prima data "4th-5th December" dopo la parola "Main Event".
  const at = text.search(/main event/i);
  const dates = parseEnglishRange(at >= 0 ? text.slice(at) : text, year) ?? parseEnglishRange(text, year);
  if (!dates) return [];
  const place = findCity(text.match(/\b(Lucca|Pisa|Lecco|Bologna|Milano|Roma|Torino)\b/)?.[0]) ?? findCity("lucca");
  return [
    {
      id: `pg-${dates.start}`,
      source: "paupergeddon",
      kind: "pauper",
      title: title.replace(/\s*-\s*/, " – "),
      start: dates.start,
      end: dates.end,
      ...place,
      format: "Pauper",
      url: "https://paupergeddon.com/",
    },
  ];
}

function readOld() {
  try {
    return JSON.parse(fs.readFileSync(OUT, "utf8"));
  } catch {
    return { events: [] };
  }
}

async function main() {
  const old = readOld();
  const today = new Date().toISOString().slice(0, 10);
  const cutoff = new Date(Date.now() - 2 * 86400_000).toISOString().slice(0, 10);

  const bySource = {};
  for (const [name, fn] of [
    ["fanfinity", fromFanfinity],
    ["paupergeddon", fromPaupergeddon],
  ]) {
    try {
      const evs = await fn();
      console.log(`${name}: ${evs.length} eventi`);
      if (evs.length) bySource[name] = evs;
    } catch (e) {
      console.warn(`${name}: ${e.message} (restano gli eventi di prima)`);
    }
  }

  // Per ogni fonte letta si usano i nuovi eventi; per le altre, quelli di prima.
  // Gli eventi di prima di una fonte letta restano se la nuova lettura non li
  // ha (es. una pagina evento che oggi non risponde), finché non sono passati.
  const merged = new Map();
  for (const e of old.events ?? []) merged.set(e.id, e);
  for (const evs of Object.values(bySource)) for (const e of evs) merged.set(e.id, e);
  const events = [...merged.values()]
    .filter((e) => e.end >= cutoff)
    .sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));

  const next = { updated: old.updated, events };
  if (JSON.stringify(next.events) === JSON.stringify(old.events ?? [])) {
    console.log("Nessuna novità negli eventi.");
    return;
  }
  next.updated = today;
  fs.writeFileSync(OUT, JSON.stringify(next, null, 1) + "\n");
  console.log(`Salvati ${events.length} eventi in ${OUT}`);
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

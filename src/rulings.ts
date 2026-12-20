// Regole e casistiche ufficiali di una carta ("rulings"), in italiano.
//
// Scryfall pubblica le rulings (Wizards of the Coast e Scryfall) solo in
// inglese: /cards/{id}/rulings. La traduzione la fa la funzione Supabase
// "translate-rulings" (supabase/functions/translate-rulings) con l'API ufficiale
// di Google Cloud: ogni carta si traduce una volta sola per tutti e resta salvata
// sul server; qui la teniamo anche nel telefono. Se la funzione non risponde
// (offline, quota del mese finita, chiave mancante) si mostrano le regole in inglese.
import { supabase } from "./cloud";

const API = "https://api.scryfall.com";

/** Cache locale (riscaricabile: vedi storageGuard). Non è pm.* → non si sincronizza. */
export const RULINGS_CACHE_KEY = "mm.rulings.v1";
const CACHE_MAX = 300;
const CACHE_DAYS = 30;

export interface Ruling {
  /** Data di pubblicazione, "AAAA-MM-GG". */
  date: string;
  /** "wotc" (Wizards of the Coast) o "scryfall". */
  source: string;
  en: string;
  /** Traduzione italiana; assente se la traduzione non è riuscita. */
  it?: string;
}

interface CacheEntry {
  at: number;
  rulings: Ruling[];
}

type Cache = Record<string, CacheEntry>;

function readCache(): Cache {
  try {
    return (JSON.parse(localStorage.getItem(RULINGS_CACHE_KEY) ?? "{}") as Cache) ?? {};
  } catch {
    return {};
  }
}

function writeCache(key: string, rulings: Ruling[]) {
  try {
    const cache = readCache();
    cache[key] = { at: Date.now(), rulings };
    const keys = Object.keys(cache);
    if (keys.length > CACHE_MAX) {
      keys
        .sort((a, b) => cache[a].at - cache[b].at)
        .slice(0, keys.length - CACHE_MAX)
        .forEach((k) => delete cache[k]);
    }
    localStorage.setItem(RULINGS_CACHE_KEY, JSON.stringify(cache));
  } catch {
    /* memoria piena o privata: pazienza, si riscarica la prossima volta */
  }
}

interface ScryRuling {
  source?: string;
  published_at?: string;
  comment?: string;
}

export async function fetchRulingsEn(card: { name: string; scryfallId?: string }): Promise<Ruling[]> {
  const path = card.scryfallId
    ? `/cards/${encodeURIComponent(card.scryfallId)}/rulings`
    : `/cards/named?exact=${encodeURIComponent(card.name)}`;
  let res = await fetch(API + path, { headers: { Accept: "application/json" } });
  if (!card.scryfallId && res.ok) {
    const c = (await res.json()) as { id?: string };
    if (!c.id) return [];
    res = await fetch(`${API}/cards/${c.id}/rulings`, { headers: { Accept: "application/json" } });
  }
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`Scryfall ha risposto ${res.status}. Riprova tra poco.`);
  const json = (await res.json()) as { data?: ScryRuling[] };
  return (json.data ?? [])
    .filter((r) => r.comment)
    .map((r) => ({
      date: r.published_at ?? "",
      source: r.source ?? "",
      en: r.comment!.trim(),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Nomi da non tradurre (es. "Solitude" diventerebbe "Solitudine"). */
export function protectedNames(name: string, printedName?: string): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  const add = (from: string, to: string) => {
    from = from.trim();
    if (from.length >= 3 && !out.some((o) => o.from === from)) out.push({ from, to: to.trim() });
  };
  // Il nome intero diventa quello italiano, se lo conosciamo.
  add(name, printedName && !printedName.includes("//") ? printedName : name);
  // Carte a due facce/divise: ogni faccia.
  const faces = name.split("//");
  const itFaces = printedName?.split("//");
  if (faces.length > 1) {
    faces.forEach((f, i) => add(f, itFaces?.length === faces.length ? itFaces[i] : f));
  }
  // Leggendari: le rulings usano spesso solo il nome corto ("Ragavan").
  for (const f of faces) {
    const short = f.split(",")[0];
    if (short !== f) add(short, short);
  }
  // Prima i più lunghi, così "Ragavan, Nimble Pilferer" non si spezza.
  return out.sort((a, b) => b.from.length - a.from.length);
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Sostituisce i nomi con segnaposto che il traduttore lascia intatti. */
export function maskNames(text: string, names: { from: string }[]): string {
  let t = text;
  names.forEach((n, i) => {
    t = t.replace(new RegExp(`(?<![A-Za-z])${escapeRe(n.from)}(?![A-Za-z])`, "g"), `ZQX${i}`);
  });
  return t;
}

export function unmaskNames(text: string, names: { to: string }[]): string {
  return text.replace(/ZQX(\d+)/g, (m, i) => names[Number(i)]?.to ?? m);
}

/** Correzioni di termini che il traduttore automatico sbaglia. */
const FIXES: [RegExp, string][] = [
  [/\bProfetizione\b/g, "Profetizza"],
  [/\bprofetizione\b/g, "profetizza"],
];

export function fixTerms(text: string): string {
  return FIXES.reduce((t, [re, rep]) => t.replace(re, rep), text);
}

/** Traduzioni dal server (con i nomi come segnaposto); null se non disponibili. */
async function serverRulings(scryfallId: string): Promise<Ruling[] | null> {
  const sb = supabase();
  if (!sb) return null;
  try {
    const { data, error } = await sb.functions.invoke("translate-rulings", { body: { id: scryfallId } });
    if (error || !data || !Array.isArray(data.rulings)) return null;
    return data.rulings as Ruling[];
  } catch {
    return null;
  }
}

async function scryfallId(card: { name: string; scryfallId?: string }): Promise<string | null> {
  if (card.scryfallId) return card.scryfallId;
  const res = await fetch(`${API}/cards/named?exact=${encodeURIComponent(card.name)}`, { headers: { Accept: "application/json" } });
  if (!res.ok) return null;
  return ((await res.json()) as { id?: string }).id ?? null;
}

/**
 * Regole e casistiche della carta in italiano (con l'originale inglese).
 * Usa la cache locale se c'è ed è completa.
 */
export async function getRulingsIt(card: {
  name: string;
  printedName?: string;
  scryfallId?: string;
}): Promise<Ruling[]> {
  const key = card.name.toLowerCase();
  const cached = readCache()[key];
  if (
    cached &&
    Date.now() - cached.at < CACHE_DAYS * 86400000 &&
    cached.rulings.every((r) => r.it)
  ) {
    return cached.rulings;
  }
  const id = await scryfallId(card).catch(() => null);
  const fromServer = id ? await serverRulings(id) : null;
  if (!fromServer) return fetchRulingsEn(card);
  if (fromServer.length === 0) {
    writeCache(key, []);
    return [];
  }
  // Il server protegge gli stessi nomi inglesi, nello stesso ordine: qui diventano quelli italiani.
  const names = protectedNames(card.name, card.printedName);
  const result = fromServer.map((r) => (r.it ? { ...r, it: fixTerms(unmaskNames(r.it, names)) } : r));
  writeCache(key, result);
  return result;
}

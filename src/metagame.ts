// Dati "meta" per la sezione Top mazzi e per il simulatore.
//
// I mazzi stanno in public/meta.json, che una GitHub Action ricalcola ogni
// giorno (scripts/update-meta.mjs) dalle liste dei tornei MTGO e cartacei e
// da EDHREC per Commander. L'app parte con la copia inclusa nella build e,
// una volta al giorno, controlla se sul sito ce n'è una più nuova: se sì la
// scarica e la usa subito, senza aspettare un aggiornamento dell'app.

import { useSyncExternalStore } from "react";
import type { Format } from "./decks";
import bundled from "../public/meta.json";

export interface MetaArchetype {
  name: string;
  note?: string;
  /** Quota di metagame, es. "12,5%". */
  share?: string;
  /** Da dove viene la lista: giocatore, torneo, data, piazzamento. */
  source?: string;
  /** Decklist completa (main + "Sideboard"), formato Arena/MTGO. */
  deck?: string;
}

export interface MetaData {
  /** Data dei mazzi, AAAA-MM-GG o AAAA-MM-GGTHH:MM (si confronta come testo). */
  updated: string;
  /** Data leggibile, es. "18 novembre 2026". */
  updatedLabel: string;
  formats: Partial<
    Record<Format, { source: string; archetypes: MetaArchetype[]; details?: string }>
  >;
}

// Chiavi "mm.*": restano sul dispositivo, non vanno sincronizzate col profilo.
const CACHE_KEY = "mm.meta.v1";
const CHECK_KEY = "mm.meta.check";

function isMetaData(x: unknown): x is MetaData {
  const m = x as MetaData;
  return !!m && typeof m.updated === "string" && !!m.formats && typeof m.formats === "object";
}

function loadInitial(): MetaData {
  const base = bundled as MetaData;
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "null");
    if (isMetaData(cached) && cached.updated > base.updated) return cached;
  } catch {
    /* ignora */
  }
  return base;
}

let current: MetaData = loadInitial();
const listeners = new Set<() => void>();

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Mazzi del meta attuali; il componente si aggiorna quando arrivano quelli nuovi. */
export function useMeta(): MetaData {
  return useSyncExternalStore(subscribe, () => current);
}

/** Archetipi di un formato (lista vuota se mancano). */
export function metaList(meta: MetaData, format: Format): MetaArchetype[] {
  return meta.formats[format]?.archetypes ?? [];
}

const dayKey = () => new Date().toISOString().slice(0, 10);

export type MetaCheck = "updated" | "same" | "error";

/**
 * Controlla se sul sito ci sono mazzi del meta più nuovi di quelli in uso.
 * Senza `force` lo fa al massimo una volta al giorno.
 */
export async function checkMetaUpdate(force = false): Promise<MetaCheck | "skipped"> {
  try {
    if (!force && localStorage.getItem(CHECK_KEY) === dayKey()) return "skipped";
  } catch {
    /* ignora */
  }
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}meta.json?d=${dayKey()}`, {
      cache: "no-store",
    });
    if (!res.ok) return "error";
    const data: unknown = await res.json();
    try {
      localStorage.setItem(CHECK_KEY, dayKey());
    } catch {
      /* ignora */
    }
    if (!isMetaData(data) || data.updated <= current.updated) return "same";
    current = data;
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(data));
    } catch {
      /* ignora */
    }
    listeners.forEach((fn) => fn());
    return "updated";
  } catch {
    return "error";
  }
}

// MTGGoldfish usa direttamente il nome formato.
export function goldfishUrl(format: Format): string {
  return `https://www.mtggoldfish.com/metagame/${format}#paper`;
}

// MTGTop8 usa codici formato.
const TOP8_CODE: Record<Format, string> = {
  standard: "ST",
  pioneer: "PI",
  modern: "MO",
  pauper: "PAU",
  legacy: "LE",
  vintage: "VI",
  commander: "EDH",
  limited: "LI",
};
export function mtgtop8Url(format: Format): string {
  return `https://www.mtgtop8.com/format?f=${TOP8_CODE[format]}`;
}

export const EDHREC_URL = "https://edhrec.com/";

// --- Statistiche complete (pagina archetipo, scontri, radar) -------------------
//
// Stanno in public/meta/<formato>.json, ricalcolate ogni giorno con meta.json
// (scripts/update-meta.mjs). Si scaricano solo quando servono; l'impronta
// `details` di meta.json cambia quando cambiano, così la copia in cache del
// telefono non resta vecchia.

/** Una carta della lista: nome, quota di liste che la giocano (0-1), copie medie. */
export interface MetaCardStat {
  n: string;
  p: number;
  a: number;
  /** 1 = terra. */
  l?: 1;
}

export interface MetaRecentList {
  player: string;
  event: string;
  /** AAAA-MM-GG */
  date: string;
  /** Piazzamento, es. "1° (8-1)" o "5-0". */
  result: string;
  players: number;
  online: boolean;
  deck: string;
}

export interface MetaArchetypeStats {
  name: string;
  /** Colori, es. "WUB" ("C" = incolore). */
  colors: string;
  lists: number;
  share: number;
  /** Quota negli ultimi 7 giorni e nei 7 prima (null = nessuna lista nel periodo). */
  shareLast: number | null;
  sharePrev: number | null;
  wins: number;
  games: number;
  /** Avversario → [vinte, giocate]. */
  matchups: Record<string, [number, number]>;
  /** Carta nel main → [vinte, giocate] dalle liste che la hanno (solo se ci sono abbastanza partite con e senza). */
  cw?: Record<string, [number, number]>;
  main: MetaCardStat[];
  side: MetaCardStat[];
  recent: MetaRecentList[];
}

export interface MetaDetails {
  days: number;
  muDays: number;
  lists: number;
  matches: number;
  events: number;
  archetypes: MetaArchetypeStats[];
}

type DetailsState = { status: "loading" | "error" | "none" } | { status: "ok"; data: MetaDetails };

const detailsCache = new Map<string, MetaDetails>();
const detailsListeners = new Set<() => void>();

async function loadDetails(format: Format, version: string): Promise<void> {
  const key = `${format}:${version}`;
  if (detailsCache.has(key) || loading.has(key)) return;
  loading.add(key);
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}meta/${format}.json?v=${version}`);
    if (!res.ok) throw new Error(String(res.status));
    const data = (await res.json()) as MetaDetails;
    if (!Array.isArray(data?.archetypes)) throw new Error("dati non validi");
    detailsCache.set(key, data);
  } catch {
    failed.add(key);
  } finally {
    loading.delete(key);
    detailsListeners.forEach((fn) => fn());
  }
}
const loading = new Set<string>();
const failed = new Set<string>();

/** Statistiche complete di un formato; le scarica la prima volta. */
export function useMetaDetails(format: Format): DetailsState & { retry: () => void } {
  const meta = useMeta();
  const version = meta.formats[format]?.details;
  const key = `${format}:${version}`;
  const snap = useSyncExternalStore(
    (fn) => {
      detailsListeners.add(fn);
      return () => detailsListeners.delete(fn);
    },
    () =>
      !version
        ? "none"
        : detailsCache.has(key)
          ? "ok"
          : failed.has(key)
            ? "error"
            : "loading",
  );
  if (version && snap === "loading") void loadDetails(format, version);
  const retry = () => {
    failed.delete(key);
    if (version) void loadDetails(format, version);
  };
  if (snap === "ok") return { status: "ok", data: detailsCache.get(key)!, retry };
  return { status: snap, retry };
}

/** Statistiche di un formato, scaricate se servono (null se mancano). */
export async function getMetaDetails(format: Format): Promise<MetaDetails | null> {
  const version = current.formats[format]?.details;
  if (!version) return null;
  const k = `${format}:${version}`;
  if (!detailsCache.has(k)) {
    failed.delete(k);
    await loadDetails(format, version);
    while (loading.has(k)) await new Promise((r) => setTimeout(r, 100));
  }
  return detailsCache.get(k) ?? null;
}

/** Indirizzo della pagina di un archetipo. */
export function archetypePath(format: Format, name: string): string {
  return `/mazzi/meta/${format}/${encodeURIComponent(name)}`;
}

/** Percentuale di vittorie e intervallo di confidenza al 95% (Wilson). */
export function winInterval(wins: number, games: number): { rate: number; low: number; high: number } {
  if (!games) return { rate: 0.5, low: 0, high: 1 };
  const z = 1.96;
  const p = wins / games;
  const d = 1 + (z * z) / games;
  const c = (p + (z * z) / (2 * games)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / games + (z * z) / (4 * games * games))) / d;
  return { rate: p, low: Math.max(0, c - h), high: Math.min(1, c + h) };
}

/** Sotto questo numero di partite le vittorie sono solo indicative. */
export const FEW_GAMES = 30;

/** Variazione della quota (ultima settimana meno la precedente), o null. */
export function shareDelta(a: MetaArchetypeStats): number | null {
  if (a.shareLast == null || a.sharePrev == null) return null;
  return a.shareLast - a.sharePrev;
}

export type Tier = "S" | "A" | "B" | "C";

/**
 * Tier: quanto è giocato e quanto vince. Le vittorie sono "tirate" verso il
 * 50% quando le partite sono poche (10 vittorie + 10 sconfitte immaginarie),
 * così 3 su 3 non fa un mazzo da tier S.
 */
export function tierOf(a: MetaArchetypeStats): Tier {
  const wr = (a.wins + 10) / (a.games + 20);
  const score = a.share * 100 + (wr - 0.5) * 50;
  return score >= 8 ? "S" : score >= 5 ? "A" : score >= 2.5 ? "B" : "C";
}

/**
 * Lista "media" dell'archetipo: le carte in ordine di quante liste le
 * giocano, ognuna con le sue copie medie, fino a 60 in main e 15 in side.
 */
export function consensusList(a: MetaArchetypeStats): { main: [string, number][]; side: [string, number][] } {
  // Copie medie arrotondate: tra main e side mai più di 4 (terre base escluse).
  const used = new Map<string, number>();
  const pick = (cards: MetaCardStat[], size: number) => {
    const out: [string, number][] = [];
    let total = 0;
    const sorted = [...cards].sort((x, y) => y.p - x.p || y.a - x.a);
    for (const c of sorted) {
      if (total >= size) break;
      const max = c.a > 4 ? Infinity : 4 - (used.get(c.n) ?? 0);
      const q = Math.min(Math.max(1, Math.round(c.a)), size - total, max);
      if (q <= 0) continue;
      used.set(c.n, (used.get(c.n) ?? 0) + q);
      out.push([c.n, q]);
      total += q;
    }
    return out;
  };
  return { main: pick(a.main, 60), side: pick(a.side, 15) };
}

/** Lista in formato testo (Arena/MTGO). */
export function listText(list: { main: [string, number][]; side: [string, number][] }): string {
  const main = list.main.map(([n, q]) => `${q} ${n}`);
  const side = list.side.map(([n, q]) => `${q} ${n}`);
  return side.length ? [...main, "", "Sideboard", ...side].join("\n") : main.join("\n");
}

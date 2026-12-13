// Voti delle carte nel Limited (Draft e Sealed).
//
// I numeri arrivano dai dataset pubblici di 17lands (CC BY 4.0, partite vere su MTG Arena) tramite
// public/limited-ratings/<set>.json, che una GitHub Action aggiorna ogni giorno
// (scripts/update-limited-ratings.mjs). Il voto 0-5 è relativo all'edizione:
// 2,5 = carta nella media del set. Per le carte o le edizioni senza dati si usa
// la stima dell'app (LCard.score, da rateCard in limited.ts).

import { useEffect, useState } from "react";
import type { Color } from "./types";
import type { LCard } from "./limited";

export type RatingFormat = "draft" | "sealed";

/** Dati 17lands di una carta. */
export interface CardStats {
  /** Voto 0-5 (null = troppe poche partite). */
  s: number | null;
  /** % di vittorie quando è in mano (GIH WR). */
  w: number | null;
  /** Scelta media (1 = prima). */
  a: number | null;
  /** Punti % in più quando viene pescata (IWD). */
  i: number | null;
  /** Partite con la carta in mano. */
  n: number;
  /** Colori della carta ("WB", "" = incolore). */
  c?: string;
  /** % di vittorie per coppia di colori (solo edizioni recenti). */
  p?: Partial<Record<string, number>>;
}

export interface FormatRatings {
  /** Tipo di evento di 17lands (PremierDraft, Sealed, …). */
  event?: string;
  mean: number | null;
  games: number;
  cards: Record<string, CardStats>;
}

export interface SetRatings {
  set: string;
  name: string;
  updated: string;
  source: string;
  formats: Partial<Record<RatingFormat, FormatRatings>>;
}

const cache = new Map<string, Promise<SetRatings | null>>();

/** Voti di un'edizione (null se 17lands non ha dati). Una volta per sessione. */
export function loadRatings(code: string): Promise<SetRatings | null> {
  const key = code.toLowerCase();
  const hit = cache.get(key);
  if (hit) return hit;
  const p = fetch(`${import.meta.env.BASE_URL}limited-ratings/${key}.json`, { cache: "no-cache" })
    .then((r) => (r.ok ? (r.json() as Promise<SetRatings>) : null))
    .then((j) => (j && j.formats ? j : null))
    .catch(() => null);
  cache.set(key, p);
  return p;
}

export function useRatings(code: string | undefined): SetRatings | null {
  const [r, setR] = useState<SetRatings | null>(null);
  useEffect(() => {
    if (!code) return;
    let alive = true;
    loadRatings(code).then((x) => alive && setR(x));
    return () => {
      alive = false;
    };
  }, [code]);
  return r && code && r.set === code.toLowerCase() ? r : null;
}

/** Il formato richiesto, oppure l'altro se manca. */
export function formatOf(r: SetRatings | null, fmt: RatingFormat): { fmt: RatingFormat; data: FormatRatings } | null {
  if (!r) return null;
  const d = r.formats[fmt];
  if (d) return { fmt, data: d };
  const other: RatingFormat = fmt === "draft" ? "sealed" : "draft";
  const o = r.formats[other];
  return o ? { fmt: other, data: o } : null;
}

/** Dati di una carta (anche per le bifronti: "Fronte // Retro" o solo il fronte). */
export function statsOf(f: FormatRatings | null | undefined, name: string): CardStats | null {
  if (!f) return null;
  const c = f.cards[name] ?? f.cards[name.split(" // ")[0]];
  if (c) return c;
  // 17lands a volte scrive solo il fronte e Scryfall tutto il nome (o il contrario).
  const front = name.split(" // ")[0];
  for (const k in f.cards) if (k.split(" // ")[0] === front) return f.cards[k];
  return null;
}

/** Voto 0-5 di una carta: 17lands se c'è, altrimenti la stima dell'app. */
export function scoreOf(f: FormatRatings | null | undefined, c: Pick<LCard, "name" | "score">): { s: number; est: boolean } {
  const st = statsOf(f, c.name);
  if (st?.s != null) return { s: st.s, est: false };
  return { s: c.score, est: true };
}

const GRADES: [number, string][] = [
  [4.5, "A+"],
  [4.2, "A"],
  [3.9, "A-"],
  [3.6, "B+"],
  [3.3, "B"],
  [3.0, "B-"],
  [2.7, "C+"],
  [2.4, "C"],
  [2.1, "C-"],
  [1.2, "D"],
  [-Infinity, "F"],
];

export function grade(s: number): string {
  return GRADES.find(([t]) => s >= t)![1];
}

/** Classe CSS del colore del voto (lim-g-A … lim-g-F). */
export function gradeClass(g: string): string {
  return `lim-g-${g[0]}`;
}

/** Ordine dei voti per raggruppare la classifica. */
export const GRADE_ORDER = GRADES.map(([, g]) => g);

// --- Mostra / nascondi i voti ---------------------------------------------------

const SHOW_KEY = "mm.limited.grades";

export function useShowGrades(): [boolean, (v: boolean) => void] {
  const [on, setOn] = useState(() => localStorage.getItem(SHOW_KEY) !== "0");
  return [
    on,
    (v: boolean) => {
      setOn(v);
      localStorage.setItem(SHOW_KEY, v ? "1" : "0");
      window.dispatchEvent(new Event("mm-grades"));
    },
  ];
}

/** Segue l'interruttore anche quando lo cambia un altro componente. */
export function useGradesOn(): boolean {
  const [on, setOn] = useState(() => localStorage.getItem(SHOW_KEY) !== "0");
  useEffect(() => {
    const f = () => setOn(localStorage.getItem(SHOW_KEY) !== "0");
    window.addEventListener("mm-grades", f);
    return () => window.removeEventListener("mm-grades", f);
  }, []);
  return on;
}

// --- Revisione delle scelte del draft ----------------------------------------------

/** Una tua scelta nel draft, con il consiglio di quel momento. */
export interface PickNote {
  /** Busta (0-2) e scelta (0-…). */
  r: number;
  p: number;
  /** Carta scelta e carta consigliata (nomi). */
  name: string;
  best: string;
  /** Voti 0-5 al momento della scelta. */
  s: number;
  bs: number;
}

const LOG_KEY = "mm.limited.picklog.v1";

function readLogs(): Record<string, PickNote[]> {
  try {
    return JSON.parse(localStorage.getItem(LOG_KEY) ?? "{}") as Record<string, PickNote[]>;
  } catch {
    return {};
  }
}

export function notePick(draftId: string, note: PickNote) {
  const all = readLogs();
  const list = (all[draftId] ?? []).filter((n) => !(n.r === note.r && n.p === note.p));
  list.push(note);
  all[draftId] = list;
  // Tiene solo gli ultimi draft.
  const keys = Object.keys(all);
  for (const k of keys.slice(0, Math.max(0, keys.length - 6))) delete all[k];
  try {
    localStorage.setItem(LOG_KEY, JSON.stringify(all));
  } catch {
    /* memoria piena: niente revisione */
  }
}

/** Le note di un draft (in ordine) e le toglie dalla memoria temporanea. */
export function takePickLog(draftId: string): PickNote[] | undefined {
  const all = readLogs();
  const list = all[draftId];
  if (!list) return undefined;
  delete all[draftId];
  try {
    localStorage.setItem(LOG_KEY, JSON.stringify(all));
  } catch {
    /* ignora */
  }
  return list.sort((a, b) => a.r - b.r || a.p - b.p);
}

export const PAIR_NAMES: Record<string, string> = {
  WU: "Azorius",
  WB: "Orzhov",
  WR: "Boros",
  WG: "Selesnya",
  UB: "Dimir",
  UR: "Izzet",
  UG: "Simic",
  BR: "Rakdos",
  BG: "Golgari",
  RG: "Gruul",
  WUG: "Bant",
  WUB: "Esper",
  UBR: "Grixis",
  BRG: "Jund",
  WRG: "Naya",
  WBG: "Abzan",
  WUR: "Jeskai",
  UBG: "Sultai",
  WBR: "Mardu",
  URG: "Temur",
};

export function pairColors(p: string): Color[] {
  return p.split("") as Color[];
}

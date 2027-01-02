// Potenziale delle carte in Pauper (Cerca > Pauper e scheda carta).
//
// Dati: public/pauper.json, ricalcolato ogni giorno da scripts/update-pauper.mjs
// dalle liste dei tornei. Il voto dipende da quanti mazzi usano la carta; per
// le carte appena uscite e non ancora giocate è una stima (bordo tratteggiato).

import { useEffect, useState } from "react";
import { tr } from "./i18n";
import type { CardInfo } from "./types";

export interface PauperCard {
  /** % di mazzi che la usano (main o side) nell'ultimo anno, o dall'uscita. */
  s: number;
  /** Copie in media nel main. */
  q?: number;
  /** Posizione tra tutte le carte giocate in Pauper. */
  r?: number;
  /** % nel semestre migliore. */
  pk?: number;
  /** % negli ultimi semestri (null = non era ancora uscita). */
  h?: (number | null)[];
  /** Mazzi che la usano: nome, % delle liste, copie, 1 = nel side. */
  d?: [string, number, number, 0 | 1][];
  /** Uscita da poco. */
  nw?: 1;
  /** Carta identica già giocata: nome e sua %. */
  tw?: [string, number];
  /** Stima dal testo: posizione 0-1 tra tutte le carte. */
  e?: number;
}

export interface PauperSet {
  /** Codice, nome, data di uscita. */
  c: string;
  n: string;
  r: string;
  /** Carte legali in Pauper, quante sono giocate, le prime tre. */
  k: number;
  p: number;
  t: string[];
  /** Prodotto con mazzi già pronti (Commander, Starter). */
  x?: 1;
}

export interface PauperData {
  updated: string;
  lists: number;
  /** Semestri di PauperCard.h ("2026a" = gennaio-giugno 2026). */
  halves: string[];
  sets: PauperSet[];
  cards: Record<string, PauperCard>;
}

/** Da questa % di mazzi in su una carta conta come giocata. */
export const PLAYED = 0.5;
/** Da questa % è una delle carte che reggono il formato. */
export const PILLAR = 5;

let load: Promise<PauperData> | null = null;
let ready: PauperData | null = null;

export function loadPauper(): Promise<PauperData> {
  load ??= fetch(`${import.meta.env.BASE_URL}pauper.json`, { cache: "no-cache" })
    .then((r) => (r.ok ? (r.json() as Promise<PauperData>) : Promise.reject(new Error(String(r.status)))))
    .then((d) => (ready = d))
    .catch((e) => {
      load = null;
      throw e;
    });
  return load;
}

/** Dati Pauper: undefined = in arrivo, null = non disponibili. */
export function usePauper(on = true): PauperData | null | undefined {
  const [d, setD] = useState<PauperData | null | undefined>(ready ?? undefined);
  useEffect(() => {
    if (!on || d) return;
    let alive = true;
    loadPauper().then(
      (x) => alive && setD(x),
      () => alive && setD(null),
    );
    return () => {
      alive = false;
    };
  }, [on, d]);
  return d;
}

export function pauperOf(data: PauperData, name: string): PauperCard | undefined {
  const k = name.split("/")[0].trim();
  return Object.prototype.hasOwnProperty.call(data.cards, k) ? data.cards[k] : undefined;
}

const GRADES: [number, string][] = [
  [15, "A+"],
  [10, "A"],
  [5, "A-"],
  [3, "B+"],
  [2, "B"],
  [1, "B-"],
  [PLAYED, "C+"],
  [0.2, "C"],
  [0.05, "D"],
  [-Infinity, "F"],
];
export const PAUPER_GRADES = GRADES.map(([, g]) => g);

export function pauperGrade(share: number): string {
  return GRADES.find(([t]) => share >= t)![1];
}

export type PauperKind =
  /** Voto vero, dai tornei. */
  | "real"
  /** Identica a una carta già giocata. */
  | "twin"
  /** Stima dal testo. */
  | "guess"
  /** Appena uscita, senza segnali. */
  | "wait";

export interface PauperVerdict {
  kind: PauperKind;
  /** null solo per "wait". */
  g: string | null;
}

/**
 * Voto di una carta. Le stime partono solo dal 15% più alto e non superano B-:
 * provate sulle carte uscite dopo il 2024, in quel gruppo se ne è giocata
 * davvero circa una su quattro. Le terre restano fuori: per il testo si
 * somigliano tutte e la stima sarebbe alta per ognuna.
 */
export function pauperVerdict(c: PauperCard | undefined, isLand: boolean): PauperVerdict {
  const s = c?.s ?? 0;
  if (!c?.nw || s >= PLAYED) return { kind: "real", g: pauperGrade(s) };
  if (c.tw) return { kind: "twin", g: pauperGrade(c.tw[1]) };
  if (!isLand && (c.e ?? 0) >= 0.85) return { kind: "guess", g: c.e! >= 0.95 ? "B-" : "C+" };
  return { kind: "wait", g: null };
}

/** Perché una carta nuova può funzionare: fino a due motivi letti dal testo. */
export function pauperReasons(c: Pick<CardInfo, "oracleText" | "frontText" | "cmc" | "categories" | "power">): string[] {
  const t = (c.frontText ?? c.oracleText).replace(/\([^)]*\)/g, " ").toLowerCase();
  const out: string[] = [];
  const add = (ok: boolean, it: string, en: string) => ok && out.push(tr(it, en));
  add(/\bdraws? (a|one|two|three|x) cards?|draw cards/.test(t), "fa pescare", "draws cards");
  add(/exile the top .* you may play/s.test(t), "dà carte in più da giocare", "gives extra cards to play");
  add(/put (a|one|two|up to).{0,60} into your hand/.test(t), "ti fa scegliere una carta", "lets you pick a card");
  add(/damage to (any target|target|each)|destroy target|exile target (creature|permanent)|gets -\d/.test(t), "toglie minacce", "removes threats");
  add(/counter target/.test(t), "neutralizza", "counters spells");
  add(/from your graveyard|flashback|unearth/.test(t), "si riusa dal cimitero", "works from the graveyard");
  add(/\bmill/.test(t), "riempie il cimitero", "fills the graveyard");
  add(/create/.test(t) && /token/.test(t), "crea pedine", "makes tokens");
  add(/search your library/.test(t), "cerca nel mazzo", "searches your deck");
  add(/costs? .{0,12}less|affinity|without paying|rather than pay/.test(t), "può costare meno", "can cost less");
  add(/lifelink|you gain/.test(t), "fa guadagnare vita", "gains life");
  add(/hexproof|indestructible|protection from/.test(t), "protegge", "protects");
  add(c.cmc <= 1, "costa pochissimo", "very cheap");
  add(/\bflying\b/.test(t) && c.categories.includes("creature"), "vola", "flies");
  return out.slice(0, 2);
}

/** "2026b" → "2° sem. 26". */
export function halfLabel(h: string): string {
  const y = h.slice(2, 4);
  return h[4] === "a" ? tr(`1° sem. ${y}`, `H1 ${y}`) : tr(`2° sem. ${y}`, `H2 ${y}`);
}

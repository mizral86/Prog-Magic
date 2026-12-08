// Eventi Magic dal vivo (Gioca > Eventi).
//
// L'elenco sta in public/events.json, che una GitHub Action aggiorna ogni
// giorno (scripts/update-events.mjs): Regional Championship, Magic Spotlight e
// CommandFest di Fanfinity, più il Paupergeddon. È incluso nella build, quindi
// funziona anche offline.
//
// La posizione dell'utente (GPS o città scelta) resta solo nel telefono, in
// localStorage "mm.events.pos" (non "pm.*": non va sul profilo).

import data from "../public/events.json";

export type EventKind = "rc" | "spotlight" | "commandfest" | "pauper" | "qualifier" | "other";

export interface MagicEvent {
  id: string;
  source: "fanfinity" | "paupergeddon" | string;
  kind: EventKind | string;
  title: string;
  /** AAAA-MM-GG */
  start: string;
  end: string;
  city?: string;
  country?: string;
  lat?: number;
  lng?: number;
  format?: string;
  url: string;
}

export interface EventsFile {
  updated?: string;
  events: MagicEvent[];
}

export const EVENTS: EventsFile = data as EventsFile;

export interface Place {
  name: string;
  lat: number;
  lng: number;
}

/** Città tra cui scegliere se non si vuole dare la posizione GPS. */
export const CITIES: Place[] = [
  { name: "Torino", lat: 45.0703, lng: 7.6869 },
  { name: "Milano", lat: 45.4642, lng: 9.19 },
  { name: "Genova", lat: 44.4056, lng: 8.9463 },
  { name: "Venezia", lat: 45.4408, lng: 12.3155 },
  { name: "Verona", lat: 45.4384, lng: 10.9916 },
  { name: "Trento", lat: 46.0748, lng: 11.1217 },
  { name: "Trieste", lat: 45.6495, lng: 13.7768 },
  { name: "Bologna", lat: 44.4949, lng: 11.3426 },
  { name: "Firenze", lat: 43.7696, lng: 11.2558 },
  { name: "Lucca", lat: 43.8429, lng: 10.5027 },
  { name: "Pisa", lat: 43.7228, lng: 10.4017 },
  { name: "Ancona", lat: 43.6158, lng: 13.5189 },
  { name: "Perugia", lat: 43.1107, lng: 12.3908 },
  { name: "Roma", lat: 41.9028, lng: 12.4964 },
  { name: "Pescara", lat: 42.4618, lng: 14.2161 },
  { name: "Napoli", lat: 40.8518, lng: 14.2681 },
  { name: "Bari", lat: 41.1171, lng: 16.8719 },
  { name: "Lecce", lat: 40.3515, lng: 18.175 },
  { name: "Cosenza", lat: 39.2983, lng: 16.2537 },
  { name: "Reggio Calabria", lat: 38.1113, lng: 15.6473 },
  { name: "Palermo", lat: 38.1157, lng: 13.3615 },
  { name: "Catania", lat: 37.5079, lng: 15.083 },
  { name: "Cagliari", lat: 39.2238, lng: 9.1217 },
  { name: "Sassari", lat: 40.7259, lng: 8.5557 },
];

const POS_KEY = "mm.events.pos";

export function loadPlace(): Place | null {
  try {
    const v = JSON.parse(localStorage.getItem(POS_KEY) ?? "null");
    if (v && typeof v.lat === "number" && typeof v.lng === "number") return v as Place;
  } catch {
    /* ignora */
  }
  return null;
}

export function savePlace(p: Place | null): void {
  try {
    if (p) localStorage.setItem(POS_KEY, JSON.stringify(p));
    else localStorage.removeItem(POS_KEY);
  } catch {
    /* ignora */
  }
}

/** Distanza in km tra due punti (formula dell'emisenoverso). */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Città più vicina della lista (per dare un nome alla posizione GPS). */
export function nearestCity(lat: number, lng: number): Place {
  let best = CITIES[0];
  let bestD = Infinity;
  for (const c of CITIES) {
    const d = distanceKm({ lat, lng }, c);
    if (d < bestD) {
      best = c;
      bestD = d;
    }
  }
  return best;
}

/** Eventi non ancora finiti (oggi compreso). */
export function upcoming(events: MagicEvent[], today = new Date()): MagicEvent[] {
  const iso = isoDay(today);
  return events.filter((e) => e.end >= iso);
}

export function isoDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * Link al locator ufficiale Wizards (negozi ed eventi, anche gli RCQ). Wizards
 * non ha un elenco pubblico da cui l'app possa leggere gli RCQ, quindi si apre
 * il loro sito.
 */
export const WIZARDS_LOCATOR = "https://locator.wizards.com/";
/** Unity League: molti RCQ e tornei di negozi in Italia, Svizzera, Germania. */
export const UNITY_LEAGUE = "https://unityleague.gg/events/";
export const PAUPERGEDDON = "https://paupergeddon.com/";
export const FANFINITY_EVENTS = "https://www.fanfinity.gg/events/";

// Artisti delle illustrazioni mostrate nell'app.
//
// Scryfall chiede che accanto a un'illustrazione ritagliata (art crop, o
// un'immagine della carta tagliata) ci siano il nome dell'artista e il ©.
// Molte immagini sono salvate solo come indirizzo (copertine dei mazzi,
// avatar, segnapunti): l'indirizzo contiene l'ID Scryfall della stampa, quindi
// l'artista si ricava da lì con una sola richiesta a /cards/collection per
// tutte le immagini che servono, e resta salvato sul telefono.

import { useEffect, useState } from "react";
import { resolveIdentifiers } from "./scryfall";

const KEY = "mm.artists.v1"; // non "pm.*": non va sul profilo
const ID_RE = /\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(?:jpg|png|webp)/i;

/** Fonte "per nome" (illustrazioni del Meta, chieste a Scryfall per nome carta). */
export const byName = (name: string) => `name:${name}`;
const nameKey = (name: string) => `n:${name.split(" // ")[0].trim().toLowerCase()}`;

/** Chiave in cache per una fonte: ID Scryfall, indirizzo d'immagine o byName(). */
function keyOf(src?: string | null): string | undefined {
  if (!src) return undefined;
  if (src.startsWith("name:")) return nameKey(src.slice(5));
  if (src.includes("/")) return artIdFromUrl(src);
  return /^[0-9a-f-]{36}$/i.test(src) ? src.toLowerCase() : undefined;
}

/** ID Scryfall dentro l'indirizzo di un'immagine di cards.scryfall.io. */
export function artIdFromUrl(url?: string | null): string | undefined {
  if (!url || !url.includes("scryfall")) return undefined;
  return ID_RE.exec(url)?.[1]?.toLowerCase();
}

let cache: Record<string, string> | null = null;
function load(): Record<string, string> {
  if (cache) return cache;
  try {
    cache = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, string>;
  } catch {
    cache = {};
  }
  return cache;
}
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(cache ?? {}));
  } catch {
    /* memoria piena: resta in memoria */
  }
}

/** Artista già noto per un ID (o per un indirizzo d'immagine). */
export function knownArtist(idOrUrl?: string): string | undefined {
  if (!idOrUrl) return undefined;
  const k = keyOf(idOrUrl);
  return k ? load()[k] : undefined;
}

/** Ricorda gli artisti già arrivati con i dati delle carte (niente richiesta). */
export function rememberArtist(id: string | undefined, artist: string | undefined) {
  if (!id || !artist) return;
  const c = load();
  if (c[id.toLowerCase()] === artist) return;
  c[id.toLowerCase()] = artist;
  save();
}

// Richieste raggruppate: gli ID chiesti nello stesso momento partono insieme.
const asked = new Set<string>();
let queue: string[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function flush() {
  timer = null;
  const ids = queue;
  queue = [];
  if (!ids.length) return;
  resolveIdentifiers(ids.map((k) => (k.startsWith("n:") ? { name: k.slice(2) } : { id: k })))
    .then((cards) => {
      const c = load();
      const wanted = new Set(ids);
      for (const card of cards) {
        if (!card.artist) continue;
        if (card.scryfallId) c[card.scryfallId.toLowerCase()] = card.artist;
        const nk = nameKey(card.name);
        if (wanted.has(nk)) c[nk] = card.artist;
      }
      save();
      listeners.forEach((l) => l());
    })
    .catch(() => {
      // Senza rete si riprova alla prossima apertura.
      ids.forEach((id) => asked.delete(id));
    });
}

function request(ids: string[]) {
  const c = load();
  for (const id of ids) {
    if (c[id] || asked.has(id)) continue;
    asked.add(id);
    queue.push(id);
  }
  if (queue.length && !timer) timer = setTimeout(flush, 250);
}

/**
 * Artisti delle immagini indicate (indirizzi o ID Scryfall), nell'ordine dato,
 * senza ripetizioni. Si aggiorna quando arrivano.
 */
export function useArtists(sources: (string | undefined | null)[]): string[] {
  const ids = [...new Set(sources.map(keyOf).filter((x): x is string => !!x))];
  const sig = ids.join(",");
  const [, bump] = useState(0);
  useEffect(() => {
    const l = () => bump((n) => n + 1);
    listeners.add(l);
    request(ids);
    return () => {
      listeners.delete(l);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);
  const c = load();
  const out: string[] = [];
  for (const id of ids) {
    const a = c[id];
    if (a && !out.includes(a)) out.push(a);
  }
  return out;
}

/** "A, B e C" / "A, B, C e altri 4 artisti". */
export function artistList(names: string[], max = 3, en = false): string {
  const and = en ? " and " : " e ";
  if (names.length <= max) {
    return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")}${and}${names[names.length - 1]}`;
  }
  const rest = names.length - max;
  return `${names.slice(0, max).join(", ")}${and}${en ? `${rest} other artist${rest > 1 ? "s" : ""}` : rest > 1 ? `altri ${rest} artisti` : "un altro artista"}`;
}

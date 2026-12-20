// Link di condivisione di un mazzo: tutto il mazzo sta dentro il link
// (compresso, dopo il #), quindi non serve un server e il link non scade.
// Formato: <app>/mazzo#d=<base64url di deflate-raw(JSON)>.
// Ogni carta: [copie, sezione (0 main, 1 side, 2 maybe), set, numero, comandante]
// oppure, se manca la stampa, [copie, sezione, nome, "", comandante].

import { Board, Format, SavedDeck } from "./decks";

export interface LinkCard {
  qty: number;
  board: Board;
  set?: string;
  number?: string;
  name?: string;
  commander: boolean;
}

export interface LinkDeck {
  name: string;
  format: Format;
  cards: LinkCard[];
  /** Ultima modifica del mazzo (ms), se presente nel link. */
  updatedAt?: number;
}

const BOARDS: Board[] = ["main", "side", "maybe"];

type Row = [number, number, string, string, number];

export function deckToLinkData(deck: SavedDeck): LinkDeck {
  return {
    name: deck.name,
    format: deck.format,
    updatedAt: deck.updatedAt,
    cards: deck.cards.map((c) => ({
      qty: c.qty,
      board: c.board,
      set: c.setCode && c.collectorNumber ? c.setCode.toLowerCase() : undefined,
      number: c.setCode && c.collectorNumber ? c.collectorNumber : undefined,
      name: c.setCode && c.collectorNumber ? undefined : c.name,
      commander: !!c.commander,
    })),
  };
}

function toBase64Url(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const res = new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await res.arrayBuffer());
}

/** Codice del mazzo da mettere nel link (dopo "#d="). */
export async function encodeDeckLink(d: LinkDeck): Promise<string> {
  const rows: Row[] = d.cards.map((c) => [
    c.qty,
    BOARDS.indexOf(c.board),
    c.set ?? c.name ?? "",
    c.set ? c.number ?? "" : "",
    c.commander ? 1 : 0,
  ]);
  const json = JSON.stringify({ v: 1, n: d.name, f: d.format, t: d.updatedAt ? Math.round(d.updatedAt / 86400000) : undefined, c: rows });
  const packed = await pipe(new TextEncoder().encode(json), new CompressionStream("deflate-raw"));
  return toBase64Url(packed);
}

/** Legge il codice del link; null se non è valido. */
export async function decodeDeckLink(code: string): Promise<LinkDeck | null> {
  try {
    const raw = await pipe(fromBase64Url(code), new DecompressionStream("deflate-raw"));
    const o = JSON.parse(new TextDecoder().decode(raw)) as { v: number; n: string; f: Format; t?: number; c: Row[] };
    if (o.v !== 1 || !Array.isArray(o.c)) return null;
    return {
      name: String(o.n || "Mazzo"),
      format: o.f,
      updatedAt: typeof o.t === "number" ? o.t * 86400000 : undefined,
      cards: o.c
        .filter((r) => Array.isArray(r) && r[0] > 0)
        .map(([qty, b, a, num, cmd]) => ({
          qty: Math.min(250, Math.floor(qty)),
          board: BOARDS[b] ?? "main",
          set: num ? a : undefined,
          number: num || undefined,
          name: num ? undefined : a,
          commander: cmd === 1,
        })),
    };
  } catch {
    return null;
  }
}

/** Link completo all'app con il mazzo dentro. */
export function deckLinkUrl(code: string): string {
  const base = import.meta.env?.BASE_URL ?? "/";
  return `${location.origin}${base.replace(/\/?$/, "/")}mazzo#d=${code}`;
}

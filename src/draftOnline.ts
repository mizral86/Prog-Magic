// Draft con amici: fino a 8 giocatori in tempo reale, i posti vuoti ai bot.
//
// Come il Tavolo in due, niente tabelle nuove sul server: l'invito è un
// messaggio di chat "[[draft:ID]] testo" e il draft viaggia su un canale
// "broadcast" di Supabase Realtime (draft-<id>), con la presence per sapere
// chi è collegato.
//
// Chi organizza ("host") tiene lo stato vero del draft: apre le buste, fa
// scegliere i bot, raccoglie le scelte degli amici e, quando tutti hanno
// scelto, passa le buste e manda a tutti la nuova situazione. Chi non è
// collegato (o non sceglie entro il timer) lo sostituisce il bot per quella
// scelta. Lo stato dell'host resta nel suo telefono: se ricarica, riprende.

import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "./cloud";
import {
  botPick,
  DraftState,
  draftStep,
  LimitedSet,
  mainColors,
  newDraft,
  PackCard,
  SEATS,
  SetPool,
} from "./limited";
import { Color } from "./types";

/** Messaggio di chat che invita al draft: "[[draft:ID]] testo". */
export const DRAFT_INVITE_RE = /\[\[draft:([a-z0-9]{6,32})\]\]/;

export function draftInviteBody(id: string, setName: string): string {
  return `[[draft:${id}]] 🎁 Ti invito a un draft di «${setName.slice(0, 60)}»!`;
}

export function parseDraftInvite(body: string): { id: string; text: string } | null {
  const m = DRAFT_INVITE_RE.exec(body);
  if (!m) return null;
  return { id: m[1], text: body.replace(DRAFT_INVITE_RE, "").trim() };
}

export interface Seat {
  kind: "human" | "bot";
  /** Id account (solo persone). */
  uid?: string;
  name: string;
  avatar?: string | null;
}

/** Situazione del draft vista da tutti (mandata dall'host). */
export interface DraftView {
  id: string;
  host: string;
  set: LimitedSet;
  timer: number;
  seats: Seat[];
  started: boolean;
  /** Numero del passo (cresce a ogni giro di scelte): le scelte vecchie si scartano. */
  step: number;
  round: number;
  pick: number;
  packSize: number;
  /** Busta in mano a ogni posto di una persona. */
  hands: Record<number, PackCard[]>;
  /** Posti di persone che devono ancora scegliere. */
  waiting: number[];
  /** Fine del tempo per questa scelta (ms, orologio dell'host), se c'è il timer. */
  deadline: number | null;
  /** Colori principali di ogni posto. */
  colors: Color[][];
  /** Carta presa al passo precedente da ogni posto di una persona. */
  last: Record<number, PackCard>;
  done: boolean;
}

export type DraftMsg =
  /** Un amico entra (o rientra) e chiede la situazione. */
  | { t: "join"; name: string; avatar?: string | null }
  | { t: "view"; view: DraftView }
  | { t: "pick"; step: number; card: string }
  /** Le carte scelte da un posto (a chi rientra e alla fine). */
  | { t: "picks"; seat: number; cards: PackCard[] }
  | { t: "leave" }
  /** L'host annulla il draft. */
  | { t: "cancel" }
  | { t: "ping" };

export interface DraftHandlers {
  onMsg: (m: DraftMsg, from: string) => void;
  onPeers: (ids: Set<string>) => void;
  onStatus?: (ok: boolean) => void;
}

export interface DraftLink {
  send(m: DraftMsg): void;
  close(): void;
}

/** Collegamento vero, con Supabase Realtime. */
export function draftLink(id: string, uid: string, h: DraftHandlers): DraftLink | null {
  const sb = supabase();
  if (!sb) return null;
  const ch: RealtimeChannel = sb.channel(`draft-${id}`, {
    config: { broadcast: { self: false }, presence: { key: uid } },
  });
  let joined = false;
  const queue: DraftMsg[] = [];
  ch.on("broadcast", { event: "m" }, ({ payload }) => {
    const p = payload as { from: string; m: DraftMsg };
    if (p?.from && p.from !== uid && p.m) h.onMsg(p.m, p.from);
  });
  ch.on("presence", { event: "sync" }, () => h.onPeers(new Set(Object.keys(ch.presenceState()))));
  ch.subscribe((status) => {
    if (status === "SUBSCRIBED") {
      joined = true;
      h.onStatus?.(true);
      void ch.track({ at: new Date().toISOString() });
      while (queue.length) void ch.send({ type: "broadcast", event: "m", payload: { from: uid, m: queue.shift() } });
    } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
      h.onStatus?.(false);
    }
  });
  return {
    send(m) {
      if (!joined) {
        // Prima del collegamento tengo solo l'ultima situazione.
        if (m.t === "view") {
          const i = queue.findIndex((q) => q.t === "view");
          if (i >= 0) queue.splice(i, 1);
        }
        queue.push(m);
        return;
      }
      void ch.send({ type: "broadcast", event: "m", payload: { from: uid, m } });
    },
    close() {
      void sb.removeChannel(ch);
    },
  };
}

/**
 * Chiude un draft lasciato in sospeso senza riaprirlo: avvisa gli altri
 * (annullato dall'host, o uscita di un amico) e poi si scollega.
 */
export async function closeDraft(id: string, uid: string, m: DraftMsg, devMode: boolean) {
  const h: DraftHandlers = { onMsg: () => {}, onPeers: () => {} };
  const link =
    import.meta.env.DEV && devMode
      ? (await import("./dev/fakeGameLink")).fakeChannel<DraftMsg>(`draft.${id}`, uid, h)
      : draftLink(id, uid, h);
  if (!link) return;
  link.send(m);
  // Il messaggio parte appena il canale è collegato: gli lascio il tempo.
  window.setTimeout(() => link.close(), 5000);
}

// --- Stato dell'host ------------------------------------------------------------

export interface HostState {
  id: string;
  host: string;
  set: LimitedSet;
  timer: number;
  seats: Seat[];
  /** Amici invitati (id account). */
  invited: string[];
  st: DraftState | null;
  step: number;
  /** Carta scelta (uid della copia) da ogni posto in questo passo. */
  choices: (string | null)[];
  deadline: number | null;
  done: boolean;
  createdAt: number;
}

export function newHost(id: string, host: Seat & { uid: string }, set: LimitedSet, timer: number): HostState {
  return {
    id,
    host: host.uid,
    set,
    timer,
    seats: [host, ...Array.from({ length: SEATS - 1 }, (_, i) => bot(i + 1))],
    invited: [],
    st: null,
    step: 0,
    choices: Array(SEATS).fill(null),
    deadline: null,
    done: false,
    createdAt: Date.now(),
  };
}

function bot(n: number): Seat {
  return { kind: "bot", name: `Bot ${n}` };
}

/** Un amico entra nel draft: prende il primo posto dei bot (solo prima dell'inizio). */
export function seatJoin(h: HostState, uid: string, name: string, avatar?: string | null): HostState {
  const at = h.seats.findIndex((s) => s.uid === uid);
  if (at >= 0) {
    const seats = h.seats.slice();
    seats[at] = { ...seats[at], name, avatar };
    return { ...h, seats };
  }
  if (h.st) return h; // già iniziato: niente posti nuovi
  const free = h.seats.findIndex((s) => s.kind === "bot");
  if (free < 0) return h;
  const seats = h.seats.slice();
  seats[free] = { kind: "human", uid, name, avatar };
  return { ...h, seats };
}

/** Un amico esce prima dell'inizio: torna un bot. */
export function seatLeave(h: HostState, uid: string): HostState {
  if (h.st) return h;
  const at = h.seats.findIndex((s) => s.uid === uid);
  if (at <= 0) return h;
  const seats = h.seats.slice();
  seats[at] = bot(at);
  return { ...h, seats: renumberBots(seats) };
}

function renumberBots(seats: Seat[]): Seat[] {
  let n = 0;
  return seats.map((s) => (s.kind === "bot" ? { ...s, name: `Bot ${++n}` } : s));
}

export function startHost(h: HostState, pool: SetPool, now = Date.now()): HostState {
  const st = newDraft(pool);
  return {
    ...h,
    seats: renumberBots(h.seats),
    st,
    step: 1,
    choices: Array(SEATS).fill(null),
    deadline: h.timer ? now + h.timer * 1000 : null,
  };
}

export function humanSeats(h: HostState): number[] {
  return h.seats.map((s, i) => (s.kind === "human" ? i : -1)).filter((i) => i >= 0);
}

/** Registra la scelta di un posto (se la carta è ancora nella sua busta). */
export function choose(h: HostState, seat: number, card: string, step: number): HostState {
  if (!h.st || h.done || step !== h.step || h.choices[seat]) return h;
  if (!h.st.hands[seat]?.some((c) => c.uid === card)) return h;
  const choices = h.choices.slice();
  choices[seat] = card;
  return { ...h, choices };
}

/** Posti di persone che devono ancora scegliere (tra quelli collegati, se `online` è dato). */
export function waitingSeats(h: HostState, online?: Set<string>): number[] {
  return humanSeats(h).filter(
    (s) => !h.choices[s] && (!online || s === 0 || online.has(h.seats[s].uid ?? "")),
  );
}

/**
 * Se tutti hanno scelto (chi è scollegato o fuori tempo sceglie il bot),
 * passa le buste. Restituisce lo stato nuovo, o lo stesso se si aspetta.
 */
export function advance(h: HostState, online: Set<string>, now = Date.now(), force = false): HostState {
  if (!h.st || h.done) return h;
  const late = h.deadline != null && now >= h.deadline;
  if (!force && !late && waitingSeats(h, online).length > 0) return h;
  const idx = h.choices.map((c, s) => (c ? h.st!.hands[s].findIndex((x) => x.uid === c) : null));
  // Chi non ha scelto: il bot sceglie per lui, guardando le sue scelte.
  for (const s of humanSeats(h)) {
    if (idx[s] == null || idx[s]! < 0) idx[s] = botPick(h.st.hands[s], h.st.picks[s]);
  }
  const next = draftStep(h.st, idx);
  return {
    ...h,
    st: next,
    step: h.step + 1,
    choices: Array(SEATS).fill(null),
    deadline: !next.done && h.timer ? now + h.timer * 1000 : null,
    done: next.done,
  };
}

/** Situazione da mandare a tutti. */
export function viewOf(h: HostState, online?: Set<string>): DraftView {
  const st = h.st;
  const hands: Record<number, PackCard[]> = {};
  if (st && !h.done) for (const s of humanSeats(h)) hands[s] = st.hands[s];
  return {
    id: h.id,
    host: h.host,
    set: h.set,
    timer: h.timer,
    seats: h.seats,
    started: !!st,
    step: h.step,
    round: st?.round ?? 0,
    pick: st?.pick ?? 0,
    packSize: st?.packSize ?? 14,
    hands,
    waiting: st ? waitingSeats(h, online) : [],
    deadline: h.deadline,
    colors: h.seats.map((_, s) => (st ? mainColors(st.picks[s], s === 0 ? 1 : 1.5) : [])),
    last: st && h.step > 1 ? lastPicks(h) : {},
    done: h.done,
  };
}

function lastPicks(h: HostState): Record<number, PackCard> {
  const out: Record<number, PackCard> = {};
  for (const s of humanSeats(h)) {
    const p = h.st?.picks[s];
    const c = p?.[p.length - 1];
    if (c) out[s] = c;
  }
  return out;
}

// --- Salvataggi sul telefono ------------------------------------------------------

const HOST_KEY = "mm.limited.host.v1";
const GUEST_KEY = "mm.limited.guest.v1";
const TTL = 1000 * 60 * 60 * 12;

export function saveHost(h: HostState | null) {
  try {
    if (!h) localStorage.removeItem(HOST_KEY);
    else localStorage.setItem(HOST_KEY, JSON.stringify(h));
  } catch {
    /* memoria piena: il draft resta finché la pagina è aperta */
  }
}

export function loadHost(uid: string | null): HostState | null {
  if (!uid) return null;
  try {
    const raw = localStorage.getItem(HOST_KEY);
    const h = raw ? (JSON.parse(raw) as HostState) : null;
    if (!h || h.host !== uid || h.done || Date.now() - h.createdAt > TTL) return null;
    return h;
  } catch {
    return null;
  }
}

/** Draft di un amico a cui partecipo (per rientrare dopo un refresh). */
export interface GuestSave {
  id: string;
  host: string;
  hostName: string;
  uid: string;
  at: number;
}

export function saveGuest(g: GuestSave | null) {
  try {
    if (!g) localStorage.removeItem(GUEST_KEY);
    else localStorage.setItem(GUEST_KEY, JSON.stringify({ ...g, at: Date.now() }));
  } catch {
    /* niente */
  }
}

export function loadGuest(uid: string | null): GuestSave | null {
  if (!uid) return null;
  try {
    const raw = localStorage.getItem(GUEST_KEY);
    const g = raw ? (JSON.parse(raw) as GuestSave) : null;
    if (!g || g.uid !== uid || Date.now() - g.at > TTL) return null;
    return g;
  } catch {
    return null;
  }
}

export function newDraftId(): string {
  const a = new Uint8Array(9);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 16);
}

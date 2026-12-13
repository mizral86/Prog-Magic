// Gioca > Limited > Draft con amici: sala d'attesa (inviti), poi il draft in
// tempo reale. Vedi src/draftOnline.ts per come viaggiano i dati.

import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  advance,
  choose,
  DraftLink,
  draftInviteBody,
  draftLink,
  DraftMsg,
  DraftView,
  HostState,
  humanSeats,
  loadHost,
  newDraftId,
  newHost,
  saveGuest,
  saveHost,
  seatJoin,
  seatLeave,
  Seat,
  startHost,
  viewOf,
} from "../draftOnline";
import { shownName } from "../friends";
import { useFriends } from "../friendsContext";
import { tr } from "../i18n";
import {
  addSeen,
  BasicCounts,
  LimitedSet,
  loadSetPool,
  newId,
  openColor,
  PackCard,
  passLeft,
  savePool,
  SavedPool,
  SEATS,
} from "../limited";
import { Color } from "../types";
import { DraftBoard } from "./Limited";
import { takePickLog } from "../limitedRatings";
import UserAvatar from "./UserAvatar";

const EMPTY_LANDS: BasicCounts = { W: 0, U: 0, B: 0, R: 0, G: 0 };
const NO_SEEN: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };

interface LinkProps {
  id: string;
  uid: string;
  devMode: boolean;
  onMsg: (m: DraftMsg, from: string) => void;
  onPeers: (ids: Set<string>) => void;
}

/** Canale del draft (vero, o finto tra schede in sviluppo con ?finto=nome). */
function useDraftLink({ id, uid, devMode, onMsg, onPeers }: LinkProps) {
  const link = useRef<DraftLink | null>(null);
  const [linked, setLinked] = useState(true);
  const handlers = useRef({ onMsg, onPeers });
  handlers.current = { onMsg, onPeers };
  useEffect(() => {
    let closed = false;
    const h = {
      onMsg: (m: DraftMsg, from: string) => !closed && handlers.current.onMsg(m, from),
      onPeers: (ids: Set<string>) => !closed && handlers.current.onPeers(ids),
      onStatus: (ok: boolean) => !closed && setLinked(ok),
    };
    if (import.meta.env.DEV && devMode) {
      void import("../dev/fakeGameLink").then((mod) => {
        if (!closed) link.current = mod.fakeChannel<DraftMsg>(`draft.${id}`, uid, h);
      });
    } else {
      link.current = draftLink(id, uid, h);
      if (!link.current) setLinked(false);
    }
    return () => {
      closed = true;
      link.current?.close();
      link.current = null;
    };
  }, [id, uid, devMode]);
  const send = useCallback((m: DraftMsg) => link.current?.send(m), []);
  return { send, linked };
}

/** Secondi che mancano alla scadenza (aggiornati ogni secondo). */
function useCountdown(deadline: number | null): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!deadline) return;
    const t = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [deadline]);
  return deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) : 0;
}

// --- Organizzatore ----------------------------------------------------------------

export function HostDraft({
  set,
  resume,
  onExit,
  onDone,
}: {
  set: LimitedSet | null;
  resume: boolean;
  onExit: () => void;
  onDone: (p: SavedPool) => void;
}) {
  const fr = useFriends();
  const uid = fr.uid!;
  const myName = fr.me ? shownName(fr.me) : tr("Io", "Me");
  const [h, setH] = useState<HostState>(() => {
    const saved = resume ? loadHost(uid) : null;
    return saved ?? newHost(newDraftId(), { kind: "human", uid, name: myName, avatar: fr.me?.avatar }, set!, 0);
  });
  const hRef = useRef(h);
  const [online, setOnline] = useState<Set<string>>(new Set([uid]));
  const onlineRef = useRef(online);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seen, setSeen] = useState(NO_SEEN);
  const finished = useRef(false);

  const friendUids = useMemo(() => new Set(fr.friends.map((f) => f.id)), [fr.friends]);

  const { send, linked } = useDraftLink({
    id: h.id,
    uid,
    devMode: fr.devMode,
    onMsg(m, from) {
      const cur = hRef.current;
      if (m.t === "join") {
        if (!friendUids.has(from) && !cur.invited.includes(from)) return;
        const next = seatJoin(cur, from, m.name, m.avatar);
        update(next);
        const seat = next.seats.findIndex((s) => s.uid === from);
        if (next.st && seat >= 0) send({ t: "picks", seat, cards: next.st.picks[seat] });
      } else if (m.t === "pick") {
        const seat = cur.seats.findIndex((s) => s.uid === from);
        if (seat > 0) update(advance(choose(cur, seat, m.card, m.step), onlineRef.current));
      } else if (m.t === "leave") {
        update(seatLeave(cur, from));
      }
    },
    onPeers(ids) {
      ids.add(uid);
      onlineRef.current = ids;
      setOnline(ids);
      // Chi si scollega non blocca: per lui sceglie il bot.
      update(advance(hRef.current, ids));
    },
  });

  // Ogni cambiamento: salvo, mando a tutti la situazione.
  function update(next: HostState) {
    const prev = hRef.current;
    hRef.current = next;
    setH(next);
    if (next.st && next.step !== prev.step && !next.done) {
      if (next.st.pick >= 3) setSeen((s) => addSeen(s, next.st!.hands[0]));
    }
    if (next.done) {
      if (finished.current) return;
      finished.current = true;
      for (const s of humanSeats(next)) send({ t: "picks", seat: s, cards: next.st!.picks[s] });
      send({ t: "view", view: viewOf(next, onlineRef.current) });
      saveHost(null);
      const p: SavedPool = {
        id: newId(),
        kind: "draft",
        set: next.set,
        createdAt: Date.now(),
        cards: next.st!.picks[0],
        deck: [],
        lands: EMPTY_LANDS,
        review: takePickLog(h.id),
      };
      savePool(p);
      onDone(p);
      return;
    }
    saveHost(next);
    send({ t: "view", view: viewOf(next, onlineRef.current) });
  }

  // Al primo collegamento: la situazione a chi c'è già.
  useEffect(() => {
    if (linked) send({ t: "view", view: viewOf(hRef.current, onlineRef.current) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linked]);

  // Timer: allo scadere i bot scelgono per chi non l'ha fatto.
  const left = useCountdown(h.deadline);
  useEffect(() => {
    if (h.deadline && left <= 0) update(advance(hRef.current, onlineRef.current, Date.now()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, h.deadline]);

  async function invite(friendId: string) {
    if (!fr.backend) return;
    setError(null);
    try {
      await fr.backend.send(uid, friendId, draftInviteBody(h.id, h.set.name));
      update({ ...hRef.current, invited: [...new Set([...hRef.current.invited, friendId])] });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const pool = await loadSetPool(hRef.current.set);
      update(startHost(hRef.current, pool));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function cancel() {
    send({ t: "cancel" });
    saveHost(null);
    onExit();
  }

  if (!h.st) {
    const joined = h.seats.filter((s) => s.kind === "human").length;
    return (
      <Lobby
        title={tr("Draft con amici", "Draft with friends")}
        set={h.set}
        seats={h.seats}
        online={online}
        onExit={cancel}
        foot={
          <button type="button" className="primary" onClick={start} disabled={busy}>
            {busy
              ? tr("Preparo le buste…", "Preparing packs…")
              : joined > 1
                ? tr("Inizia il draft", "Start the draft")
                : tr("Inizia con i bot", "Start with bots")}
          </button>
        }
      >
        {!linked && <div className="status-line error">Collegamento non riuscito: controlla la rete e riprova.</div>}
        <div className="panel lim-settings">
          <div className="lim-set-row">
            <span>Timer per scelta</span>
            <span className="segmented">
              {[0, 45, 75].map((t) => (
                <button key={t} type="button" className={h.timer === t ? "on" : ""} onClick={() => update({ ...hRef.current, timer: t })}>
                  {t ? `${t} s` : tr("No", "Off")}
                </button>
              ))}
            </span>
          </div>
          <div className="lim-set-row">
            <span>Posti vuoti</span>
            <span className="muted">li prendono i bot</span>
          </div>
        </div>
        <div className="panel lim-invite">
          <div className="small">
            <strong>Invita amici</strong>{" "}
            <span className="muted">· {tr("ricevono l'invito in chat", "they get the invite in chat")}</span>
          </div>
          {fr.friends.length === 0 && <p className="muted small">Non hai ancora amici: aggiungili nella sezione Amici.</p>}
          {fr.friends.map((f) => {
            const seated = h.seats.some((s) => s.uid === f.id);
            const invited = h.invited.includes(f.id);
            const name = shownName(f.profile);
            return (
              <div key={f.id} className="lim-inv-row">
                <UserAvatar name={name} avatar={f.profile?.avatar} online={f.online} />
                <span className="lim-inv-name">
                  {name}{" "}
                  <span className="muted small">
                    {seated ? tr("al tavolo", "at the table") : f.online ? tr("online", "online") : ""}
                  </span>
                </span>
                {seated ? (
                  <span className="lim-inv-ok">✓</span>
                ) : (
                  <button type="button" className="ghost" onClick={() => invite(f.id)} disabled={joined >= SEATS}>
                    {invited ? tr("Di nuovo", "Again") : tr("Invita", "Invite")}
                  </button>
                )}
              </div>
            );
          })}
        </div>
        {error && <div className="status-line error">{error}</div>}
      </Lobby>
    );
  }

  // Draft in corso: io sono il posto 0.
  const st = h.st;
  const view = viewOf(h, online);
  const mine = st.picks[0];
  return (
    <>
      {!linked && <div className="status-line error">Collegamento non riuscito: gli amici non ricevono le buste.</div>}
      <DraftBoard
        round={st.round}
        pick={st.pick}
        packSize={st.packSize}
        setCode={h.set.code}
        logId={h.id}
        pack={st.hands[0] ?? []}
        mine={mine}
        seats={boardSeats(h.seats, view, 0, online)}
        leftDir={passLeft(st.round)}
        open={openColor({ seen })}
        timer={{ on: !!h.deadline, left }}
        locked={h.choices[0] ? waitingText(h.seats, view.waiting) : null}
        onChoose={(i) => {
          const card = st.hands[0][i];
          if (card) update(advance(choose(hRef.current, 0, card.uid, hRef.current.step), onlineRef.current));
        }}
        onExit={() => {
          if (confirm(tr("Uscire? Il draft resta in pausa finché non torni (lo riprendi da Limited).", "Leave? The draft is paused until you come back (resume it from Limited)."))) onExit();
        }}
      />
      {h.deadline == null && view.waiting.length > 0 && !!h.choices[0] && (
        <button type="button" className="ghost lim-force" onClick={() => update(advance(hRef.current, onlineRef.current, Date.now(), true))}>
          Fai scegliere ai bot per chi manca
        </button>
      )}
    </>
  );
}

function waitingText(seats: Seat[], waiting: number[]): string {
  const names = waiting.map((s) => seats[s]?.name).filter(Boolean);
  if (!names.length) return tr("Passo le buste…", "Passing the packs…");
  return `${tr("Aspettiamo", "Waiting for")} ${names.join(", ")}`;
}

function boardSeats(seats: Seat[], view: DraftView, me: number, online: Set<string> | null) {
  return seats.map((s, i) => ({
    label: s.kind === "bot" ? "🤖" : i === me ? tr("Tu", "You") : (s.name.trim()[0] ?? "?").toUpperCase(),
    name: s.name,
    me: i === me,
    bot: s.kind === "bot",
    cols: view.colors[i] ?? [],
    waiting: view.waiting.includes(i),
    away: s.kind === "human" && !!online && !online.has(s.uid ?? ""),
  }));
}

// --- Invitato -----------------------------------------------------------------------

export function GuestDraft({
  id,
  host,
  onExit,
  onDone,
}: {
  id: string;
  host: string;
  onExit: () => void;
  onDone: (p: SavedPool) => void;
}) {
  const fr = useFriends();
  const uid = fr.uid!;
  const myName = fr.me ? shownName(fr.me) : tr("Amico", "Friend");
  const hostName = shownName(fr.friends.find((f) => f.id === host)?.profile);
  const [view, setView] = useState<DraftView | null>(null);
  const [online, setOnline] = useState<Set<string>>(new Set());
  const [mine, setMine] = useState<PackCard[]>([]);
  const [picked, setPicked] = useState<number | null>(null); // passo in cui ho scelto
  const [seen, setSeen] = useState(NO_SEEN);
  const [ended, setEnded] = useState<string | null>(null);
  const viewRef = useRef<DraftView | null>(null);
  const mineRef = useRef<PackCard[]>([]);
  const finished = useRef(false);

  const seat = view ? view.seats.findIndex((s) => s.uid === uid) : -1;

  function finish(v: DraftView, cards: PackCard[]) {
    if (finished.current) return;
    finished.current = true;
    saveGuest(null);
    const p: SavedPool = {
      id: newId(),
      kind: "draft",
      set: v.set,
      createdAt: Date.now(),
      cards,
      deck: [],
      lands: EMPTY_LANDS,
      review: takePickLog(id),
    };
    savePool(p);
    onDone(p);
  }

  const { send, linked } = useDraftLink({
    id,
    uid,
    devMode: fr.devMode,
    onMsg(m, from) {
      if (from !== host) return;
      if (m.t === "view") {
        const prev = viewRef.current;
        const v = m.view;
        viewRef.current = v;
        setView(v);
        const me = v.seats.findIndex((s) => s.uid === uid);
        if (me < 0) return;
        if (v.started && prev && v.step === prev.step + 1 && v.last[me]) {
          // La carta che ho preso (anche se ha scelto il bot per me).
          if (!mineRef.current.some((c) => c.uid === v.last[me].uid)) {
            mineRef.current = [...mineRef.current, v.last[me]];
            setMine(mineRef.current);
          }
          if (v.pick >= 3 && v.hands[me]) setSeen((s) => addSeen(s, v.hands[me]));
        } else if (v.started && (!prev || v.step !== prev.step)) {
          // Ho perso dei passaggi: chiedo di nuovo le mie carte.
          send({ t: "join", name: myName, avatar: fr.me?.avatar });
        }
        if (v.done && mineRef.current.length >= v.packSize * 3) finish(v, mineRef.current);
      } else if (m.t === "picks") {
        const v = viewRef.current;
        if (!v || v.seats[m.seat]?.uid !== uid) return;
        mineRef.current = m.cards;
        setMine(m.cards);
        if (v.done) finish(v, m.cards);
      } else if (m.t === "cancel") {
        saveGuest(null);
        setEnded(tr(`${hostName} ha annullato il draft.`, `${hostName} cancelled the draft.`));
      }
    },
    onPeers(ids) {
      setOnline((prev) => {
        // L'organizzatore è appena arrivato: mi presento.
        if (ids.has(host) && !prev.has(host)) send({ t: "join", name: myName, avatar: fr.me?.avatar });
        return ids;
      });
    },
  });

  useEffect(() => {
    saveGuest({ id, host, hostName, uid, at: Date.now() });
    send({ t: "join", name: myName, avatar: fr.me?.avatar });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Allo scadere del timer sceglie l'organizzatore (con il bot) per chi manca.
  const left = useCountdown(view?.deadline ?? null);

  function leave() {
    if (view?.started && !confirm(tr("Uscire dal draft? Finché non torni, per te sceglie un bot.", "Leave the draft? Until you come back, a bot picks for you."))) return;
    if (!view?.started) {
      send({ t: "leave" });
      saveGuest(null);
    }
    onExit();
  }

  const hostOn = online.has(host);

  if (ended) {
    return (
      <div className="lim-ended panel">
        <p>{ended}</p>
        <button type="button" className="primary" onClick={onExit}>
          Torna a Limited
        </button>
      </div>
    );
  }

  if (!view || !view.started) {
    return (
      <Lobby
        title={tr("Draft con amici", "Draft with friends")}
        set={view?.set ?? null}
        seats={view?.seats ?? []}
        online={online}
        onExit={leave}
        foot={
          <div className="lim-wait-foot muted small">
            {!linked
              ? "Collegamento non riuscito: controlla la rete e riprova."
              : !view
                ? hostOn
                  ? tr("Entro nel draft…", "Joining the draft…")
                  : tr(`Aspetto che ${hostName} apra il draft…`, `Waiting for ${hostName} to open the draft…`)
                : seat < 0
                  ? tr("Il tavolo è pieno.", "The table is full.")
                  : tr(`Sei al tavolo. Aspettiamo che ${hostName} inizi il draft.`, `You're at the table. Waiting for ${hostName} to start the draft.`)}
          </div>
        }
      />
    );
  }

  if (seat < 0) {
    return (
      <div className="lim-ended panel">
        <p>Il draft è già iniziato senza di te.</p>
        <button type="button" className="primary" onClick={onExit}>
          Torna a Limited
        </button>
      </div>
    );
  }

  const pack = view.done ? [] : view.hands[seat] ?? [];
  const iPicked = picked === view.step || !view.waiting.includes(seat);
  return (
    <>
      {!hostOn && <div className="lim-wait">⏸ {tr(`${hostName} non è collegato: il draft è in pausa.`, `${hostName} is offline: the draft is paused.`)}</div>}
      <DraftBoard
        round={view.round}
        pick={view.pick}
        packSize={view.packSize}
        setCode={view.set.code}
        logId={id}
        pack={pack}
        mine={mine}
        seats={boardSeats(view.seats, view, seat, online)}
        leftDir={passLeft(view.round)}
        open={openColor({ seen })}
        timer={{ on: !!view.deadline, left }}
        locked={view.done ? tr("Draft finito, ricevo le carte…", "Draft over, receiving cards…") : iPicked ? waitingText(view.seats, view.waiting.filter((s) => s !== seat)) : null}
        onChoose={(i) => {
          const card = pack[i];
          if (!card) return;
          setPicked(view.step);
          send({ t: "pick", step: view.step, card: card.uid });
        }}
        onExit={leave}
      />
    </>
  );
}

// --- Sala d'attesa ----------------------------------------------------------------------

function Lobby({
  title,
  set,
  seats,
  online,
  onExit,
  foot,
  children,
}: {
  title: string;
  set: LimitedSet | null;
  seats: Seat[];
  online: Set<string>;
  onExit: () => void;
  foot: ReactNode;
  children?: ReactNode;
}) {
  const humans = seats.filter((s) => s.kind === "human");
  const ready = humans.filter((s) => online.has(s.uid ?? "")).length;
  return (
    <>
      <div className="lim-top">
        <button type="button" className="lim-back" onClick={onExit} aria-label="Indietro">
          ←
        </button>
        <span className="lim-top-title">
          <strong>{title}</strong>
          {set ? ` · ${set.name}` : ""}
        </span>
      </div>
      <p className="muted small" style={{ margin: "0 0 4px" }}>
        {tr("3 buste · tavolo da 8 · i posti vuoti li prendono i bot", "3 packs · table of 8 · bots take the empty seats")}
      </p>
      <div className="lim-table">
        <div className="lim-table-felt">
          <span aria-hidden="true">📦</span>
          <small>
            {ready} {tr("collegati", "online")} · {humans.length} {tr("al tavolo", "at the table")}
          </small>
        </div>
        {(seats.length ? seats : Array.from({ length: SEATS }, () => null)).map((s, i) => {
          const ang = (i / SEATS) * Math.PI * 2 - Math.PI / 2;
          return (
            <div
              key={i}
              className={`lim-tseat${!s || s.kind === "bot" ? " bot" : ""}`}
              style={{ left: `calc(50% + ${Math.cos(ang) * 41}%)`, top: `calc(50% + ${Math.sin(ang) * 38}%)` }}
            >
              {s && s.kind === "human" ? (
                <UserAvatar name={s.name} avatar={s.avatar} online={online.has(s.uid ?? "")} className="friend-avatar lim-tseat-av" />
              ) : (
                <span className="lim-tseat-av lim-tseat-bot">🤖</span>
              )}
              <span className="lim-tseat-name">{s?.name ?? "…"}</span>
            </div>
          );
        })}
      </div>
      {children}
      <div className="lim-actionbar">{foot}</div>
    </>
  );
}

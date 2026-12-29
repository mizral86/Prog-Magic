// Gioca > Limited: Sealed (6 buste) e Draft contro 7 bot, poi costruzione
// del mazzo da 40 e salvataggio in Mazzi (formato "Limited").

import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { makeDeckCard, useDecks, DeckCard } from "../decks";
import { resolveIdentifiers, CardIdentifier } from "../scryfall";
import { locale, tr } from "../i18n";
import { Color, COLORS, CardInfo } from "../types";
import { ManaSymbol } from "./ManaSymbol";
import { GuestDraft, HostDraft } from "./LimitedOnline";
import { useFriends } from "../friendsContext";
import { closeDraft, loadGuest, loadHost, saveGuest, saveHost } from "../draftOnline";
import {
  BASIC_NAME,
  BasicCounts,
  deletePool,
  draftPick,
  DraftState,
  getLimitedSets,
  isPlayBoosterEra,
  largeImg,
  LimitedSet,
  loadDraft,
  loadPools,
  loadSetPool,
  mainColors,
  makePack,
  newDraft,
  newId,
  openColor,
  PackCard,
  passLeft,
  pickValue,
  saveDraft,
  savePool,
  SavedPool,
  SEATS,
  LCard,
  SetPool,
  suggestDeck,
  suggestLands,
} from "../limited";
import { IconDraftBot, IconDraftFriends, IconSealed } from "./PlayModeIcons";
import { CardStatsPanel, DeckGrade, GradeBadge, gradeFor, GradesToggle, PickReview, TierList } from "./LimitedGrades";
import { formatOf, FormatRatings, notePick, RatingFormat, SetRatings, statsOf, takePickLog, useGradesOn, useRatings } from "../limitedRatings";

type View =
  | { k: "menu" }
  | { k: "host"; set: LimitedSet | null; resume: boolean }
  | { k: "guest"; id: string; host: string }
  | { k: "sealed"; pool: SetPool; packs: PackCard[][] }
  | { k: "draft"; st: DraftState }
  | { k: "build"; pool: SavedPool }
  | { k: "tier"; set: LimitedSet };

const SET_KEY = "mm.limited.set";
const TIMER_KEY = "mm.limited.timer";
const SEALED_PACKS = 6;

const EMPTY_LANDS: BasicCounts = { W: 0, U: 0, B: 0, R: 0, G: 0 };

export function Limited({ join }: { join?: { id: string; host: string } | null }) {
  const [view, setView] = useState<View>(() => (join ? { k: "guest", ...join } : { k: "menu" }));
  // Invito aperto dalla chat con la pagina già aperta.
  useEffect(() => {
    if (join) setView({ k: "guest", ...join });
  }, [join]);
  const top = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  // Cambiando schermata (menu, buste, draft, costruzione) si riparte dall'alto.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    top.current?.scrollIntoView({ block: "start" });
  }, [view.k]);

  return (
    <div ref={top} className="lim">
      {view.k === "menu" && <Menu go={setView} />}
      {view.k === "sealed" && (
        <Sealed
          pool={view.pool}
          packs={view.packs}
          onExit={() => setView({ k: "menu" })}
          onDone={(p) => setView({ k: "build", pool: p })}
        />
      )}
      {view.k === "draft" && (
        <Draft
          start={view.st}
          onExit={() => setView({ k: "menu" })}
          onDone={(p) => setView({ k: "build", pool: p })}
        />
      )}
      {view.k === "build" && <Build pool={view.pool} onExit={() => setView({ k: "menu" })} />}
      {view.k === "tier" && <TierView set={view.set} onExit={() => setView({ k: "menu" })} />}
      {view.k === "host" && (
        <HostDraft
          set={view.set}
          resume={view.resume}
          onExit={() => setView({ k: "menu" })}
          onDone={(p) => setView({ k: "build", pool: p })}
        />
      )}
      {view.k === "guest" && (
        <GuestDraft
          key={view.id}
          id={view.id}
          host={view.host}
          onExit={() => setView({ k: "menu" })}
          onDone={(p) => setView({ k: "build", pool: p })}
        />
      )}
    </div>
  );
}

// --- Carta --------------------------------------------------------------------

function CardImg({
  c,
  sel,
  dim,
  onClick,
  onZoom,
  reveal,
  badge,
  grade,
  best,
}: {
  c: PackCard;
  sel?: boolean;
  dim?: boolean;
  onClick?: () => void;
  onZoom?: () => void;
  /** Ritardo (ms) dell'animazione di apertura. */
  reveal?: number;
  badge?: string;
  /** Voto da mostrare nell'angolo (se i voti sono accesi). */
  grade?: { g: string; est: boolean };
  /** Carta consigliata. */
  best?: boolean;
}) {
  const press = useRef<number | null>(null);
  const long = useRef(false);
  const big = c.rarity === "rare" || c.rarity === "mythic";
  const start = () => {
    if (!onZoom) return;
    long.current = false;
    press.current = window.setTimeout(() => {
      long.current = true;
      onZoom();
    }, 450);
  };
  const stop = () => {
    if (press.current) window.clearTimeout(press.current);
    press.current = null;
  };
  return (
    <button
      type="button"
      className={`lim-card${sel ? " sel" : ""}${best ? " best" : ""}${dim ? " dim" : ""}${c.foil ? " foil" : ""}${
        big ? ` lim-${c.rarity}` : ""
      }${reveal != null ? " reveal" : ""}`}
      style={reveal != null ? { animationDelay: `${reveal}ms` } : undefined}
      onClick={() => {
        if (long.current) {
          long.current = false;
          return;
        }
        onClick?.();
      }}
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => {
        if (onZoom) e.preventDefault();
      }}
      title={c.name}
    >
      {c.img ? (
        <img src={c.img} alt={c.name} loading="lazy" draggable={false} />
      ) : (
        <span className="lim-card-text">
          <strong>{c.name}</strong>
          <small>{c.typeLine}</small>
        </span>
      )}
      {badge && <span className="lim-badge">{badge}</span>}
      {grade && (
        <span className="lim-card-g">
          <GradeBadge g={grade.g} est={grade.est} />
        </span>
      )}
      {best && <span className="lim-best-tag">★ {tr("consigliata", "suggested")}</span>}
    </button>
  );
}

function Zoom({
  c,
  onClose,
  action,
  info,
}: {
  c: PackCard;
  onClose: () => void;
  action?: { label: string; run: () => void };
  /** Voto e numeri della carta, sotto l'immagine. */
  info?: { ratings: SetRatings | null; fmt: RatingFormat };
}) {
  const on = useGradesOn();
  const withInfo = !!info && on && !c.isBasic;
  return (
    <div className="card-zoom" role="dialog" aria-label={c.name} onClick={onClose}>
      <div className={`card-zoom-box${withInfo ? " lim-zoom-info" : ""}`}>
        <img className="card-face-img" src={largeImg(c) ?? c.img} alt={c.name} draggable={false} />
        {withInfo && <CardStatsPanel c={c} ratings={info.ratings} fmt={info.fmt} />}
      </div>
      <button type="button" className="card-zoom-close" onClick={onClose} aria-label="Chiudi">
        ✕
      </button>
      {action && (
        <button
          type="button"
          className={`primary lim-zoom-action${withInfo ? " with-info" : ""}`}
          onClick={(e) => {
            e.stopPropagation();
            action.run();
          }}
        >
          {action.label}
        </button>
      )}
    </div>
  );
}

function badgeOf(c: PackCard): string | undefined {
  if (c.foil) return "FOIL";
  if (c.rarity === "mythic") return tr("MITICA", "MYTHIC");
  if (c.rarity === "rare") return tr("RARA", "RARE");
  if (c.wild) return tr("JOLLY", "WILD");
  return undefined;
}

function Pips({ cols, size = 16 }: { cols: Color[]; size?: number }) {
  return (
    <span className="lim-pips">
      {cols.map((c) => (
        <ManaSymbol key={c} sym={c} size={size} />
      ))}
    </span>
  );
}

// --- Menu ---------------------------------------------------------------------

function Menu({ go }: { go: (v: View) => void }) {
  const [sets, setSets] = useState<LimitedSet[] | null>(null);
  const [code, setCode] = useState(() => localStorage.getItem(SET_KEY) ?? "");
  const [busy, setBusy] = useState<"" | "sealed" | "draft">("");
  const [error, setError] = useState<string | null>(null);
  const [pools, setPools] = useState<SavedPool[]>(() => loadPools());
  const [saved, setSaved] = useState<DraftState | null>(() => loadDraft());
  const fr = useFriends();
  const canFriends = fr.status === "ready" && !!fr.uid;
  const [, setClosed] = useState(0); // rilegge i draft salvati dopo averne chiuso uno
  const hosted = canFriends ? loadHost(fr.uid) : null;
  const guest = canFriends ? loadGuest(fr.uid) : null;

  useEffect(() => {
    let alive = true;
    getLimitedSets()
      .then((s) => alive && setSets(s))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, []);

  const set = sets?.find((s) => s.code === code) ?? sets?.[0];

  async function start(kind: "sealed" | "draft") {
    if (!set) return;
    setBusy(kind);
    setError(null);
    try {
      const pool = await loadSetPool(set);
      if (kind === "sealed") {
        const packs = Array.from({ length: SEALED_PACKS }, () => makePack(pool));
        go({ k: "sealed", pool, packs });
      } else {
        const st = newDraft(pool);
        saveDraft(st);
        go({ k: "draft", st });
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  return (
    <>
      <p className="muted small lim-intro">
        Apri buste virtuali con le rarità come nelle buste vere, poi costruisci un mazzo da 40 carte.
      </p>

      {saved && (
        <div className="lim-resume">
          <div>
            <strong>Draft in corso</strong>
            <div className="muted small">
              {saved.set.name} · {tr("busta", "pack")} {saved.round + 1}, {tr("scelta", "pick")} {saved.pick + 1}
            </div>
          </div>
          <div className="lim-resume-btns">
            <button
              type="button"
              className="ghost"
              onClick={() => {
                saveDraft(null);
                setSaved(null);
              }}
            >
              Abbandona
            </button>
            <button type="button" className="primary" onClick={() => go({ k: "draft", st: saved })}>
              Riprendi
            </button>
          </div>
        </div>
      )}

      {hosted && (
        <div className="lim-resume">
          <div>
            <strong>Draft con amici in corso</strong>
            <div className="muted small">
              {hosted.set.name}
              {hosted.st ? ` · ${tr("busta", "pack")} ${hosted.st.round + 1}, ${tr("scelta", "pick")} ${hosted.st.pick + 1}` : ` · ${tr("sala d'attesa", "waiting room")}`}
            </div>
          </div>
          <div className="lim-resume-btns">
            <button
              type="button"
              className="ghost"
              onClick={() => {
                if (!confirm(tr("Chiudere il draft per tutti? Non si può riprendere.", "Close the draft for everyone? It can't be resumed."))) return;
                void closeDraft(hosted.id, fr.uid!, { t: "cancel" }, fr.devMode);
                saveHost(null);
                setClosed((n) => n + 1);
              }}
            >
              Chiudi
            </button>
            <button type="button" className="primary" onClick={() => go({ k: "host", set: null, resume: true })}>
              Riprendi
            </button>
          </div>
        </div>
      )}
      {guest && !hosted && (
        <div className="lim-resume">
          <div>
            <strong>{tr(`Draft di ${guest.hostName}`, `${guest.hostName}'s draft`)}</strong>
            <div className="muted small">Ci sei dentro: puoi rientrare.</div>
          </div>
          <div className="lim-resume-btns">
            <button
              type="button"
              className="ghost"
              onClick={() => {
                if (!confirm(tr("Abbandonare il draft? Per te sceglierà un bot.", "Abandon the draft? A bot will pick for you."))) return;
                void closeDraft(guest.id, fr.uid!, { t: "leave" }, fr.devMode);
                saveGuest(null);
                setClosed((n) => n + 1);
              }}
            >
              Abbandona
            </button>
            <button type="button" className="primary" onClick={() => go({ k: "guest", id: guest.id, host: guest.host })}>
              Rientra
            </button>
          </div>
        </div>
      )}

      <label className="lim-set panel">
        <span className="lim-set-ico">
          {set?.iconUrl ? <img src={set.iconUrl} alt="" /> : "✦"}
        </span>
        <span className="lim-set-main">
          <span className="muted small">Edizione</span>
          <select
            value={set?.code ?? ""}
            onChange={(e) => {
              setCode(e.target.value);
              localStorage.setItem(SET_KEY, e.target.value);
            }}
            disabled={!sets}
          >
            {!sets && <option>{error ? tr("Edizioni non disponibili", "Sets unavailable") : "Caricamento…"}</option>}
            {sets?.map((s) => (
              <option key={s.code} value={s.code}>
                {s.name} ({s.released?.slice(0, 4)})
              </option>
            ))}
          </select>
          {set && (
            <span className="badge lim-set-kind">
              {isPlayBoosterEra(set) ? "Play Booster · 14" : "Draft Booster · 14"}
            </span>
          )}
        </span>
      </label>
      <button type="button" className="lim-tier-btn" disabled={!set} onClick={() => set && go({ k: "tier", set })}>
        <span className="lim-g lim-g-A">A+</span>
        <span>
          <strong>{tr("Classifica carte", "Card rankings")}</strong>
          <span className="muted small">{tr("I voti di ogni carta dell'edizione per Draft e Sealed", "Grades for every card in the set, Draft and Sealed")}</span>
        </span>
        <span className="lim-chev">›</span>
      </button>

      <div className="lim-modes">
        <button type="button" className="lim-mode panel" disabled={!set || !!busy} onClick={() => start("sealed")}>
          <span className="lim-mode-ico lim-ico-sealed" aria-hidden="true">
            <IconSealed />
          </span>
          <span>
            <strong>Sealed</strong>
            <span className="muted small">
              {busy === "sealed" ? tr("Preparo le buste…", "Preparing packs…") : "Apri 6 buste e costruisci il mazzo con quello che trovi."}
            </span>
          </span>
        </button>
        <button type="button" className="lim-mode panel" disabled={!set || !!busy} onClick={() => start("draft")}>
          <span className="lim-mode-ico lim-ico-draft" aria-hidden="true">
            <IconDraftBot />
          </span>
          <span>
            <strong>Draft contro bot</strong>
            <span className="muted small">
              {busy === "draft"
                ? tr("Preparo le buste…", "Preparing packs…")
                : "8 giocatori, 3 buste. Scegli una carta e passa: i bot seguono i loro colori."}
            </span>
          </span>
        </button>
        <button
          type="button"
          className={`lim-mode panel${canFriends ? "" : " lim-soon"}`}
          disabled={!set || !!busy || !canFriends}
          onClick={() => go({ k: "host", set: set!, resume: false })}
        >
          <span className="lim-mode-ico lim-ico-friends" aria-hidden="true">
            <IconDraftFriends />
          </span>
          <span>
            <strong>Draft con amici</strong>
            <span className="muted small">
              {canFriends
                ? "Fino a 8 amici in tempo reale, i posti vuoti li prendono i bot."
                : "Accedi dal profilo (in alto a destra) per giocare con i tuoi amici."}
            </span>
          </span>
        </button>
      </div>

      {error && <div className="status-line error">{error}</div>}

      {pools.length > 0 && (
        <>
          <h3 className="lim-h3">I tuoi pool</h3>
          <div className="lim-pools">
            {pools.map((p) => {
              const deck = p.cards.filter((c) => p.deck.includes(c.uid));
              const cols = mainColors(deck.length ? deck : p.cards, 1);
              return (
                <div key={p.id} className="lim-pool">
                  <button type="button" className="lim-pool-open" onClick={() => go({ k: "build", pool: p })}>
                    <Pips cols={cols} />
                    <span className="lim-pool-main">
                      <strong>
                        {p.kind === "draft" ? "Draft" : "Sealed"} · {p.set.name}
                      </strong>
                      <span className="muted small">
                        {new Date(p.createdAt).toLocaleDateString(locale())} · {p.cards.length} {tr("carte", "cards")}
                        {p.deckId ? ` · ${tr("mazzo salvato", "deck saved")}` : ""}
                      </span>
                    </span>
                    <span className="lim-chev">›</span>
                  </button>
                  <button
                    type="button"
                    className="lim-pool-del"
                    aria-label="Elimina pool"
                    title="Elimina pool"
                    onClick={() => {
                      if (confirm(tr("Eliminare questo pool? Il mazzo salvato in Mazzi resta.", "Delete this pool? The deck saved in Decks stays."))) setPools(deletePool(p.id));
                    }}
                  >
                    ✕
                  </button>
                </div>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}

// --- Sealed -------------------------------------------------------------------

function Sealed({
  pool,
  packs,
  onExit,
  onDone,
}: {
  pool: SetPool;
  packs: PackCard[][];
  onExit: () => void;
  onDone: (p: SavedPool) => void;
}) {
  const [opened, setOpened] = useState(0); // buste aperte
  const [shaking, setShaking] = useState(false);
  const [zoom, setZoom] = useState<PackCard | null>(null);
  const [all, setAll] = useState(false);
  const ratings = useRatings(pool.set.code);
  const gradesOn = useGradesOn();
  const sf = formatOf(ratings, "sealed")?.data;
  const gOf = (c: PackCard) => (gradesOn ? gradeFor(sf, c) : undefined);
  const current = opened > 0 ? packs[opened - 1] : null;
  const total = packs.slice(0, opened).reduce((s, p) => s + p.length, 0);
  const best = current
    ? current.reduce((a, b) => (rank(b) > rank(a) ? b : a), current[0])
    : null;

  function open() {
    if (shaking || opened >= packs.length) return;
    setShaking(true);
    window.setTimeout(() => {
      setShaking(false);
      setOpened((n) => n + 1);
    }, 550);
  }

  function finish() {
    const cards = packs.flat();
    const p: SavedPool = {
      id: newId(),
      kind: "sealed",
      set: pool.set,
      createdAt: Date.now(),
      cards,
      deck: [],
      lands: EMPTY_LANDS,
    };
    savePool(p);
    onDone(p);
  }

  const done = opened >= packs.length;

  return (
    <>
      <div className="lim-top">
        <button type="button" className="lim-back" onClick={onExit} aria-label="Indietro">
          ←
        </button>
        <strong>Sealed · {pool.set.name}</strong>
      </div>
      <GradesToggle ratings={ratings} fmt="sealed" />
      <div className="lim-progress">
        <span>
          {tr("Busta", "Pack")} <strong>{Math.max(1, opened)}</strong> {tr("di", "of")} {packs.length}
        </span>
        <span className="lim-dots">
          {packs.map((_, i) => (
            <i key={i} className={i < opened - 1 ? "done" : i === opened - 1 ? "now" : ""} />
          ))}
        </span>
        <span className="muted small">
          {total} {tr("carte", "cards")}
        </span>
      </div>

      {!all && (
        <div className="lim-stage">
          {!done ? (
            <button
              type="button"
              className={`lim-pack${shaking ? " shake" : ""}${current ? " small" : ""}`}
              onClick={open}
              aria-label="Apri la busta"
            >
              <span className="lim-pack-top" />
              <span className="lim-pack-body">
                <span className="lim-pack-name">{pool.set.name}</span>
                <small>{isPlayBoosterEra(pool.set) ? "Play Booster" : "Draft Booster"}</small>
                <span className="lim-pack-n">
                  {Math.min(opened + 1, packs.length)}/{packs.length}
                </span>
              </span>
            </button>
          ) : null}
          {current && best && (
            <div key={opened} className="lim-toast">
              {best.rarity === "mythic" ? "✨ " + tr("Mitica!", "Mythic!") : best.rarity === "rare" ? "★ " + tr("Rara:", "Rare:") : ""}{" "}
              <strong>{best.name}</strong>
            </div>
          )}
          {!current && <p className="muted small lim-tap">Tocca la busta per aprirla</p>}
        </div>
      )}

      {current && !all && (
        <div className="lim-grid" key={opened}>
          {current
            .slice()
            .sort((a, b) => rank(b) - rank(a))
            .map((c, i) => (
              <CardImg
                key={c.uid}
                c={c}
                reveal={i * 70}
                badge={badgeOf(c)}
                grade={gOf(c)}
                onClick={() => setZoom(c)}
                onZoom={() => setZoom(c)}
              />
            ))}
        </div>
      )}

      {all && (
        <div className="lim-grid lim-grid4">
          {packs
            .flat()
            .sort((a, b) => rank(b) - rank(a) || a.cmc - b.cmc)
            .map((c) => (
              <CardImg key={c.uid} c={c} badge={badgeOf(c)} grade={gOf(c)} onClick={() => setZoom(c)} onZoom={() => setZoom(c)} />
            ))}
        </div>
      )}

      <div className="lim-actionbar">
        {!done ? (
          <>
            <button
              type="button"
              className="ghost"
              onClick={() => {
                setOpened(packs.length);
                setAll(true);
              }}
            >
              Apri tutte
            </button>
            <button type="button" className="primary" onClick={open} disabled={shaking}>
              {opened === 0 ? tr("Apri la busta", "Open the pack") : `${tr("Apri busta", "Open pack")} ${opened + 1} ›`}
            </button>
          </>
        ) : (
          <>
            {!all && (
              <button type="button" className="ghost" onClick={() => setAll(true)}>
                Vedi tutte
              </button>
            )}
            <button type="button" className="primary" onClick={finish}>
              {tr("Costruisci il mazzo", "Build the deck")} ({total}) ›
            </button>
          </>
        )}
      </div>

      {zoom && <Zoom c={zoom} onClose={() => setZoom(null)} info={{ ratings, fmt: "sealed" }} />}
    </>
  );
}

function rank(c: PackCard): number {
  const r = { mythic: 4, rare: 3, uncommon: 2, common: 1, special: 0 }[c.rarity];
  return r * 10 + (c.foil ? 1 : 0) + c.score / 10;
}

// --- Draft --------------------------------------------------------------------

function Draft({
  start,
  onExit,
  onDone,
}: {
  start: DraftState;
  onExit: () => void;
  onDone: (p: SavedPool) => void;
}) {
  const [st, setSt] = useState(start);
  const [timer, setTimer] = useState(() => Number(localStorage.getItem(TIMER_KEY) ?? 0));
  const [left, setLeft] = useState(timer);
  const pack = st.hands[0] ?? [];
  const mine = st.picks[0];

  function choose(i: number) {
    const next = draftPick(st, i);
    if (next.done) {
      saveDraft(null);
      const p: SavedPool = {
        id: next.id,
        kind: "draft",
        set: next.set,
        createdAt: Date.now(),
        cards: next.picks[0],
        deck: [],
        lands: EMPTY_LANDS,
        review: takePickLog(next.id),
      };
      savePool(p);
      onDone(p);
      return;
    }
    setSt(next);
    saveDraft(next);
  }

  // Timer: a zero sceglie da solo la carta migliore per i tuoi colori.
  useEffect(() => setLeft(timer), [st.round, st.pick, timer]);
  useEffect(() => {
    if (!timer) return;
    if (left <= 0) {
      choose(bestFor(pack, mine));
      return;
    }
    const t = window.setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, timer]);

  function cycleTimer() {
    const next = timer === 0 ? 45 : timer === 45 ? 75 : 0;
    setTimer(next);
    localStorage.setItem(TIMER_KEY, String(next));
  }

  return (
    <DraftBoard
      round={st.round}
      pick={st.pick}
      packSize={st.packSize}
      setCode={st.set.code}
      logId={st.id}
      pack={pack}
      mine={mine}
      seats={Array.from({ length: SEATS }, (_, s) => ({
        label: s === 0 ? tr("Tu", "You") : "🤖",
        me: s === 0,
        bot: s !== 0,
        cols: mainColors(st.picks[s], s === 0 ? 1 : 1.5),
      }))}
      leftDir={passLeft(st.round)}
      open={openColor(st)}
      timer={{ on: timer > 0, left, onCycle: cycleTimer }}
      onChoose={choose}
      onExit={onExit}
    />
  );
}

/** La carta migliore per chi ha già queste scelte (scelta automatica). */
export function bestFor(pack: PackCard[], mine: LCard[]): number {
  let best = 0;
  pack.forEach((c, i) => {
    if (pickValue(c, mine) > pickValue(pack[best], mine)) best = i;
  });
  return best;
}

export interface BoardSeat {
  label: string;
  me: boolean;
  bot: boolean;
  cols: Color[];
  /** Deve ancora scegliere (draft con amici). */
  waiting?: boolean;
  /** Non collegato (draft con amici). */
  away?: boolean;
  name?: string;
}

/** Schermata di scelta del draft (contro bot o con amici). */
export function DraftBoard({
  round,
  pick,
  packSize,
  setCode,
  logId,
  pack,
  mine,
  seats,
  leftDir,
  open,
  timer,
  locked,
  onChoose,
  onExit,
}: {
  round: number;
  pick: number;
  packSize: number;
  /** Edizione (per i voti) e id del draft (per la revisione delle scelte). */
  setCode: string;
  logId: string;
  pack: PackCard[];
  mine: PackCard[];
  seats: BoardSeat[];
  leftDir: boolean;
  open: Color | null;
  timer: { on: boolean; left: number; onCycle?: () => void };
  /** Scelta già fatta: si aspettano gli altri (testo da mostrare). */
  locked?: string | null;
  onChoose: (i: number) => void;
  onExit: () => void;
}) {
  const [sel, setSel] = useState<number | null>(null);
  const [zoom, setZoom] = useState<PackCard | null>(null);
  const [showPicks, setShowPicks] = useState(false);
  const head = useRef<HTMLDivElement>(null);
  // A ogni nuova busta: niente selezione e si torna su, per vedere subito le carte.
  useEffect(() => {
    setSel(null);
    setZoom(null);
    head.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [round, pick]);

  const ratings = useRatings(setCode);
  const gradesOn = useGradesOn();
  const df = formatOf(ratings, "draft")?.data;
  const gOf = (c: PackCard) => (gradesOn ? gradeFor(df, c) : undefined);
  const best = pack.length ? bestFor(pack, mine) : -1;
  const bestCard = best >= 0 ? pack[best] : null;

  function choose(i: number) {
    if (locked) return;
    const c = pack[i];
    if (c && bestCard)
      notePick(logId, { r: round, p: pick, name: c.name, best: bestCard.name, s: c.score, bs: bestCard.score });
    setSel(null);
    setZoom(null);
    onChoose(i);
  }

  const myCols = mainColors(mine, 1);
  const counts = COLORS.map((c) => ({ c, n: mine.filter((x) => x.colors.includes(c)).length })).filter(
    (x) => x.n > 0,
  );

  return (
    <>
      <div className="lim-top" ref={head}>
        <button type="button" className="lim-back" onClick={onExit} aria-label="Indietro">
          ←
        </button>
        <span className="lim-top-title">
          <strong>
            {tr("Busta", "Pack")} {round + 1}
          </strong>{" "}
          · {tr("scelta", "pick")} {pick + 1} {tr("di", "of")} {packSize}
        </span>
        <button
          type="button"
          className={`lim-timer${timer.on ? " on" : ""}${timer.on && timer.left <= 10 ? " low" : ""}`}
          onClick={timer.onCycle}
          disabled={!timer.onCycle}
          title="Timer per scelta"
        >
          ⏱ {timer.on ? `${Math.floor(Math.max(0, timer.left) / 60)}:${String(Math.max(0, timer.left) % 60).padStart(2, "0")}` : tr("no", "off")}
        </button>
      </div>

      <div className="lim-seats">
        {seats.map((s, i) => (
          <div
            key={i}
            className={`lim-seat${s.me ? " me" : ""}${s.waiting ? " waiting" : ""}${s.away ? " away" : ""}`}
            title={s.name}
          >
            <span className="lim-seat-av">{s.label}</span>
            <Pips cols={s.cols} size={13} />
          </div>
        ))}
        <span className="lim-pass">{leftDir ? tr("si passa a sinistra ←", "passing left ←") : tr("si passa a destra →", "passing right →")}</span>
      </div>

      <GradesToggle ratings={ratings} fmt="draft" />
      {gradesOn && bestCard && !locked && <BestHint c={bestCard} mine={mine} f={df} />}

      {open && (
        <div className="lim-hint">
          💡 {tr("Sembra libero il", "Looks open:")} <ManaSymbol sym={open} size={15} />{" "}
          {tr("ti stanno arrivando buone carte di questo colore.", "good cards of this colour keep coming to you.")}
        </div>
      )}

      {locked && <div className="lim-wait">⏳ {locked}</div>}

      <div className={`lim-grid${locked ? " lim-locked" : ""}`}>
        {pack.map((c, i) => (
          <CardImg
            key={c.uid}
            c={c}
            sel={sel === i}
            badge={c.foil ? "FOIL" : undefined}
            grade={gOf(c)}
            best={gradesOn && i === best && !locked}
            onClick={() => (locked || sel === i ? setZoom(c) : setSel(i))}
            onZoom={() => {
              if (!locked) setSel(i);
              setZoom(c);
            }}
          />
        ))}
      </div>
      {!locked && (
        <p className="muted small lim-tip">Tocca una carta per sceglierla, toccala di nuovo o tienila premuta per ingrandirla.</p>
      )}

      <div className="lim-picks">
        <button type="button" className="lim-picks-head" onClick={() => setShowPicks((v) => !v)}>
          <strong>
            {tr("Le tue scelte", "Your picks")} ({mine.length})
          </strong>
          <span className="lim-picks-cols">
            {counts.map(({ c, n }) => (
              <span key={c}>
                <ManaSymbol sym={c} size={14} /> {n}
              </span>
            ))}
            <span className="lim-chev">{showPicks ? "▴" : "▾"}</span>
          </span>
        </button>
        {mine.length > 0 && (
          <div className={showPicks ? "lim-grid lim-grid4" : "lim-picks-row"}>
            {(showPicks ? mine.slice().sort((a, b) => a.cmc - b.cmc) : mine.slice().reverse()).map((c) => (
              <CardImg key={c.uid} c={c} grade={showPicks ? gOf(c) : undefined} onClick={() => setZoom(c)} onZoom={() => setZoom(c)} />
            ))}
          </div>
        )}
        {myCols.length > 0 && !showPicks && (
          <div className="muted small" style={{ marginTop: 4 }}>
            {tr("I tuoi colori per ora:", "Your colours so far:")} <Pips cols={myCols} size={14} />
          </div>
        )}
      </div>

      <div className="lim-actionbar">
        <button type="button" className="ghost" disabled={sel == null} onClick={() => sel != null && setZoom(pack[sel])}>
          🔍
        </button>
        <button type="button" className="primary" disabled={sel == null || !!locked} onClick={() => sel != null && choose(sel)}>
          {locked
            ? `⏳ ${locked}`
            : sel == null
              ? tr("Scegli una carta", "Pick a card")
              : `${tr("Scegli", "Pick")} ${pack[sel]?.name ?? ""}`}
        </button>
      </div>

      {zoom && (
        <Zoom
          c={zoom}
          onClose={() => setZoom(null)}
          info={{ ratings, fmt: "draft" }}
          action={
            !locked && pack.some((c) => c.uid === zoom.uid)
              ? { label: tr("Scegli questa carta", "Pick this card"), run: () => choose(pack.findIndex((c) => c.uid === zoom.uid)) }
              : undefined
          }
        />
      )}
    </>
  );
}

// --- Costruzione -------------------------------------------------------------------

type Show = "deck" | "pool";

function Build({ pool, onExit }: { pool: SavedPool; onExit: () => void }) {
  const decks = useDecks();
  const navigate = useNavigate();
  const [deck, setDeck] = useState<Set<string>>(() => new Set(pool.deck));
  const [lands, setLands] = useState<BasicCounts>(() => ({ ...EMPTY_LANDS, ...pool.lands }));
  const [show, setShow] = useState<Show>(pool.deck.length ? "deck" : "pool");
  const [colorFilter, setColorFilter] = useState<Color | "C" | null>(null);
  const [zoom, setZoom] = useState<PackCard | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fmt: RatingFormat = pool.kind === "draft" ? "draft" : "sealed";
  const ratings = useRatings(pool.set.code);
  const gradesOn = useGradesOn();
  const bf = formatOf(ratings, fmt)?.data;

  // Salva le modifiche nel pool (si riprende dalla lista).
  useEffect(() => {
    savePool({ ...pool, deck: [...deck], lands });
  }, [deck, lands, pool]);

  const cards = pool.cards.filter((c) => !c.isBasic);
  const inDeck = cards.filter((c) => deck.has(c.uid));
  const landTotal = COLORS.reduce((s, c) => s + lands[c], 0);
  const total = inDeck.length + landTotal;
  const spells = inDeck.filter((c) => !c.isLand);

  const curve = useMemo(() => {
    const b = [0, 0, 0, 0, 0, 0];
    for (const c of spells) b[Math.min(5, Math.max(0, Math.round(c.cmc) - 1))]++;
    return b;
  }, [spells]);
  const maxCurve = Math.max(4, ...curve);

  const shown = cards
    .filter((c) => (show === "deck" ? deck.has(c.uid) : !deck.has(c.uid)))
    .filter((c) =>
      colorFilter == null ? true : colorFilter === "C" ? c.colors.length === 0 : c.colors.includes(colorFilter),
    )
    .sort((a, b) => (a.isLand ? 1 : 0) - (b.isLand ? 1 : 0) || a.cmc - b.cmc || a.name.localeCompare(b.name));

  function toggle(c: PackCard) {
    setDeck((prev) => {
      const n = new Set(prev);
      if (n.has(c.uid)) n.delete(c.uid);
      else n.add(c.uid);
      return n;
    });
  }

  function autoBuild() {
    const s = suggestDeck(pool.cards);
    setDeck(new Set(s.deck));
    setLands(s.lands);
    setShow("deck");
    setColorFilter(null);
  }

  async function saveToDecks() {
    setSaving(true);
    setError(null);
    try {
      const ids = [...new Set(cards.map((c) => c.id))];
      const basicsNeeded = COLORS.filter((c) => lands[c] > 0);
      const identifiers: CardIdentifier[] = [
        ...ids.map((id) => ({ id })),
        ...basicsNeeded.map((c) => ({ name: BASIC_NAME[c] })),
      ];
      const full = await resolveIdentifiers(identifiers);
      const byId = new Map<string, CardInfo>();
      const byName = new Map<string, CardInfo>();
      for (const f of full) {
        if (f.scryfallId) byId.set(f.scryfallId, f);
        byName.set(f.name, f);
      }
      const out: DeckCard[] = [];
      const add = (info: CardInfo | undefined, board: "main" | "side", qty: number) => {
        if (!info || qty <= 0) return;
        const dc = makeDeckCard(info, board, qty);
        const same = out.find((x) => x.id === dc.id && x.board === board);
        if (same) same.qty += qty;
        else out.push(dc);
      };
      for (const c of cards) add(byId.get(c.id), deck.has(c.uid) ? "main" : "side", 1);
      for (const col of basicsNeeded) add(byName.get(BASIC_NAME[col]), "main", lands[col]);

      const name = `${pool.kind === "draft" ? "Draft" : "Sealed"} ${pool.set.code.toUpperCase()} ${new Date(pool.createdAt).toLocaleDateString(locale(), { day: "numeric", month: "short" })}`;
      let id = pool.deckId && decks.get(pool.deckId) ? pool.deckId : "";
      if (!id) id = decks.create(name, "limited");
      decks.replaceCards(id, out);
      savePool({ ...pool, deck: [...deck], lands, deckId: id });
      window.scrollTo(0, 0);
      navigate(`/mazzi/${id}`);
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  return (
    <>
      <div className="lim-top">
        <button type="button" className="lim-back" onClick={onExit} aria-label="Indietro">
          ←
        </button>
        <span className="lim-top-title">
          <strong>{tr("Costruisci", "Build")}</strong> · {pool.kind === "draft" ? "Draft" : "Sealed"} {pool.set.name}
        </span>
      </div>

      <div className="lim-sum panel">
        <div className={`lim-big${total === 40 ? " ok" : total > 40 ? " over" : ""}`}>
          <strong>{total}</strong>
          <span>/40</span>
        </div>
        <div className="lim-sum-main">
          <div className="small">
            <strong>{spells.length}</strong> {tr("magie", "spells")} · <strong>{landTotal + inDeck.length - spells.length}</strong>{" "}
            {tr("terre", "lands")}
          </div>
          <div className="lim-curve">
            {curve.map((n, i) => (
              <div key={i}>
                <em>{n || ""}</em>
                <i style={{ height: `${(n / maxCurve) * 100}%` }} />
                <span>
                  {i + 1}
                  {i === 5 ? "+" : ""}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <GradesToggle ratings={ratings} fmt={fmt} />
      {gradesOn && <DeckGrade spells={spells} ratings={ratings} fmt={fmt} />}

      <div className="lim-lands panel">
        <div className="lim-lands-head small">
          <span>
            <strong>Terre base gratis</strong>{" "}
            <span className="muted">· {tr("di solito 17", "usually 17")}</span>
          </span>
          <button
            type="button"
            className="ghost lim-small-btn"
            disabled={!spells.length}
            onClick={() => setLands(suggestLands(inDeck, 17))}
          >
            Dividi da sole
          </button>
        </div>
        <div className="lim-land-row">
          {COLORS.map((c) => (
            <div key={c} className={`lim-land${lands[c] ? " on" : ""}`}>
              <ManaSymbol sym={c} size={22} />
              <span>{lands[c]}</span>
              <div className="lim-step">
                <button type="button" aria-label={`− ${BASIC_NAME[c]}`} onClick={() => setLands((l) => ({ ...l, [c]: Math.max(0, l[c] - 1) }))}>
                  −
                </button>
                <button type="button" aria-label={`+ ${BASIC_NAME[c]}`} onClick={() => setLands((l) => ({ ...l, [c]: l[c] + 1 }))}>
                  +
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="lim-filters">
        <div className="segmented">
          <button type="button" className={show === "deck" ? "on" : ""} onClick={() => setShow("deck")}>
            {tr("Mazzo", "Deck")} {inDeck.length}
          </button>
          <button type="button" className={show === "pool" ? "on" : ""} onClick={() => setShow("pool")}>
            {tr("Resto del pool", "Rest of pool")} {cards.length - inDeck.length}
          </button>
        </div>
        <button type="button" className="ghost lim-small-btn" onClick={autoBuild}>
          ✨ Costruisci per me
        </button>
      </div>
      <div className="lim-colors">
        {[...COLORS, "C" as const].map((c) => (
          <button
            key={c}
            type="button"
            className={`lim-color${colorFilter === c ? " on" : ""}`}
            onClick={() => setColorFilter((f) => (f === c ? null : c))}
            aria-label={c}
          >
            <ManaSymbol sym={c} size={20} />
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="muted small lim-empty">
          {show === "deck"
            ? "Il mazzo è vuoto: tocca le carte nel resto del pool per aggiungerle, oppure usa «Costruisci per me»."
            : "Nessuna carta qui."}
        </p>
      ) : (
        <div className="lim-grid lim-grid4">
          {shown.map((c) => (
            <CardImg key={c.uid} c={c} grade={gradesOn ? gradeFor(bf, c) : undefined} onClick={() => toggle(c)} onZoom={() => setZoom(c)} />
          ))}
        </div>
      )}
      <p className="muted small lim-tip">
        Tocca una carta per metterla nel mazzo o toglierla, tienila premuta per ingrandirla.
      </p>

      {gradesOn && pool.review && pool.review.length > 0 && <PickReview notes={pool.review} ratings={ratings} />}

      {error && <div className="status-line error">{error}</div>}

      <div className="lim-actionbar">
        <button type="button" className="primary" disabled={saving || total === 0} onClick={saveToDecks}>
          {saving
            ? tr("Salvo…", "Saving…")
            : pool.deckId && decks.get(pool.deckId)
              ? tr("Aggiorna il mazzo in Mazzi", "Update the deck in Decks")
              : tr("Salva in Mazzi", "Save to Decks")}
        </button>
      </div>

      {zoom && (
        <Zoom
          c={zoom}
          onClose={() => setZoom(null)}
          info={{ ratings, fmt }}
          action={{
            label: deck.has(zoom.uid) ? tr("Togli dal mazzo", "Remove from deck") : tr("Metti nel mazzo", "Add to deck"),
            run: () => {
              toggle(zoom);
              setZoom(null);
            },
          }}
        />
      )}
    </>
  );
}

// --- Voti ---------------------------------------------------------------------------

/** Riga "Consigliata" sopra la busta, con il perché. */
function BestHint({ c, mine, f }: { c: PackCard; mine: LCard[]; f: FormatRatings | undefined }) {
  const g = gradeFor(f, c);
  const st = statsOf(f, c.name);
  const cols = mine.length >= 3 ? mainColors(mine, 1) : [];
  const inCols = cols.length > 0 && c.colors.length > 0 && c.colors.every((x) => cols.includes(x));
  return (
    <div className="lim-hint lim-best-hint">
      💡 {tr("Consigliata", "Suggested")}: <strong>{c.name}</strong> {g && <GradeBadge g={g.g} est={g.est} />}
      {inCols && <> {tr("È nei tuoi colori.", "It's in your colours.")}</>}
      {st?.w != null && st.s != null && (
        <>
          {" "}
          {tr(
            `Vince il ${st.w.toLocaleString("it-IT", { maximumFractionDigits: 1 })}% delle partite in cui è in mano.`,
            `Wins ${st.w}% of games when in hand.`,
          )}
        </>
      )}
    </div>
  );
}

/** Classifica dell'edizione con la carta ingrandita. */
function TierView({ set, onExit }: { set: LimitedSet; onExit: () => void }) {
  const ratings = useRatings(set.code);
  const [zoom, setZoom] = useState<{ c: PackCard; fmt: RatingFormat } | null>(null);
  return (
    <>
      <TierList set={set} onExit={onExit} onZoom={(c, fmt) => setZoom({ c, fmt })} />
      {zoom && <Zoom c={zoom.c} onClose={() => setZoom(null)} info={{ ratings, fmt: zoom.fmt }} />}
    </>
  );
}

// Gioca > Impara > Storia: piani, planeswalker e saghe del Multiverso, con
// riassunti brevi (src/lore/data.ts), illustrazioni delle carte da Scryfall e
// collegamenti alle carte (e a quelle che hai in collezione).
//
// Capitoli letti in localStorage "pm.lore.v1" (vanno sul profilo); la
// schermata aperta resta per la sessione (mm.lore.view) così Indietro e il
// refresh la ritrovano.

import { Fragment, ReactNode, useEffect, useMemo, useState } from "react";
import { getLang } from "../i18n";
import {
  allArt,
  ArtRef,
  artKey,
  Plane,
  PLANES,
  planeById,
  Saga,
  SAGAS,
  sagaById,
  SETS,
  STORY_URL,
  T,
  Walker,
  WALKERS,
  walkerById,
} from "../lore/data";
import { resolveIdentifiers, searchCards } from "../scryfall";
import { useCollection } from "../collection";
import { useSessionState } from "../sessionState";
import { CardInfo } from "../types";
import { ManaSymbol } from "./ManaSymbol";
import { CardDetail } from "./CardDetail";

const EN = getLang() === "en";
const L = (t: T) => (EN ? t[1] : t[0]);
const ui = (it: string, en: string) => (EN ? en : it);

/** **grassetto** → <b>. */
function rich(s: string): ReactNode {
  return s.split("**").map((part, i) => (i % 2 ? <b key={i}>{part}</b> : <Fragment key={i}>{part}</Fragment>));
}

// --- Capitoli letti -----------------------------------------------------------

const READ_KEY = "pm.lore.v1";
interface ReadState {
  read: string[];
  last?: string; // ultima saga aperta
}
function loadRead(): ReadState {
  try {
    const v = JSON.parse(localStorage.getItem(READ_KEY) ?? "null");
    if (v && Array.isArray(v.read)) return { read: v.read.filter((x: unknown) => typeof x === "string"), last: v.last };
  } catch {
    /* niente */
  }
  return { read: [] };
}
function saveRead(s: ReadState) {
  try {
    localStorage.setItem(READ_KEY, JSON.stringify(s));
  } catch {
    /* ignora */
  }
}

// --- Illustrazioni -----------------------------------------------------------

interface ArtInfo {
  u: string;
  a?: string;
}
const ART_KEY = "mm.lore.art.v1";
let artCache: Record<string, ArtInfo> | null = null;
let artPromise: Promise<Record<string, ArtInfo>> | null = null;

function loadArtCache(): Record<string, ArtInfo> {
  if (artCache) return artCache;
  try {
    artCache = JSON.parse(localStorage.getItem(ART_KEY) ?? "{}") ?? {};
  } catch {
    artCache = {};
  }
  return artCache!;
}

function fetchArt(): Promise<Record<string, ArtInfo>> {
  const cache = loadArtCache();
  const missing = allArt().filter((a) => !cache[artKey(a)]);
  if (!missing.length) return Promise.resolve(cache);
  if (!artPromise) {
    artPromise = resolveIdentifiers(missing.map((a) => ({ set: a.set, collector_number: a.num })))
      .then((cards) => {
        for (const c of cards) {
          if (!c.setCode || !c.collectorNumber || !c.artCropUrl) continue;
          cache[`${c.setCode}/${c.collectorNumber}`] = { u: c.artCropUrl, a: c.artist };
        }
        try {
          localStorage.setItem(ART_KEY, JSON.stringify(cache));
        } catch {
          /* ignora */
        }
        return cache;
      })
      .catch(() => cache)
      .finally(() => {
        artPromise = null;
      });
  }
  return artPromise;
}

function useArt(): Record<string, ArtInfo> {
  const [art, setArt] = useState<Record<string, ArtInfo>>(loadArtCache);
  useEffect(() => {
    let alive = true;
    fetchArt().then((a) => alive && setArt({ ...a }));
    return () => {
      alive = false;
    };
  }, []);
  return art;
}

const TINT: Record<string, string> = {
  W: "#d9c98f",
  U: "#4a86c9",
  B: "#4a3a58",
  R: "#c2502a",
  G: "#3f8a55",
  "": "#8a8578",
};
/** Sfondo quando non c'è un colore (piani, saghe): toni del cielo arcano dell'app. */
const ARCANE = "linear-gradient(160deg, #2c3e6b, #5b3f7a 55%, #b0874a)";

function tint(colors?: string): string {
  if (colors === undefined) return ARCANE;
  const cs = (colors || "").split("");
  const a = TINT[cs[0] ?? ""] ?? TINT[""];
  const b = TINT[cs[1] ?? cs[0] ?? ""] ?? a;
  return `linear-gradient(160deg, ${a}, ${b})`;
}

function Art({
  art,
  refArt,
  h,
  colors,
  round,
  credit,
  children,
  className = "",
}: {
  art: Record<string, ArtInfo>;
  refArt: ArtRef;
  h: number;
  colors?: string;
  round?: boolean;
  credit?: boolean;
  children?: ReactNode;
  className?: string;
}) {
  const info = art[artKey(refArt)];
  // Se l'illustrazione non arriva (offline, rete lenta) resta lo sfondo colorato, senza icona rotta.
  const [broken, setBroken] = useState<string | null>(null);
  const showImg = info && broken !== info.u;
  return (
    <div
      className={`lore-art ${round ? "round" : ""} ${className}`}
      style={{ height: h, background: tint(colors) }}
    >
      {showImg && <img src={info.u} alt="" loading="lazy" draggable={false} onError={() => setBroken(info.u)} />}
      {children}
      {credit && showImg && info?.a && (
        <span className="lore-credit">
          {ui("illustrazione di", "art by")} {info.a} · Scryfall
        </span>
      )}
    </div>
  );
}

function Pips({ c, size = 16 }: { c: string; size?: number }) {
  if (!c) return <span className="muted small">{ui("incolore", "colorless")}</span>;
  return (
    <span className="lore-pips">
      {c.split("").map((x, i) => (
        <ManaSymbol key={i} sym={x} size={size} />
      ))}
    </span>
  );
}

// --- Navigazione -------------------------------------------------------------

type View =
  | { k: "home" }
  | { k: "plane"; id: string }
  | { k: "walker"; id: string }
  | { k: "time" }
  | { k: "saga"; id: string; ch?: number }
  | { k: "set"; code: string; back: View };

/** "plane:ravnica", "walker:chandra", "saga:scintilla:2", "time", "home". */
export function parseLoreStart(s: string | null | undefined): View | null {
  if (!s) return null;
  const [k, id, ch] = s.split("#")[0].split(":");
  if (k === "plane" && planeById(id)) return { k, id };
  if (k === "walker" && walkerById(id)) return { k, id };
  if (k === "saga" && sagaById(id)) return { k, id, ch: ch != null && ch !== "" ? Number(ch) : undefined };
  if (k === "time") return { k };
  if (k === "home") return { k };
  return null;
}

export function Lore({ start }: { start?: string | null }) {
  const [view, setViewRaw] = useSessionState<View>("mm.lore.view", parseLoreStart(start) ?? { k: "home" });
  const art = useArt();
  const [read, setRead] = useState<ReadState>(loadRead);
  const [opened, setOpened] = useState<CardInfo | null>(null);

  const setView = (v: View) => {
    setViewRaw(v);
    requestAnimationFrame(() => window.scrollTo({ top: 0 }));
  };

  useEffect(() => {
    const v = parseLoreStart(start);
    if (v) setView(v);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start]);

  function markRead(chId: string, sagaId: string) {
    setRead((r) => {
      const next = { read: r.read.includes(chId) ? r.read : [...r.read, chId], last: sagaId };
      saveRead(next);
      return next;
    });
  }

  const ctx: Ctx = { art, go: setView, read, markRead, openCard: setOpened };
  let body: ReactNode;
  switch (view.k) {
    case "plane": {
      const p = planeById(view.id);
      body = p ? <PlaneView p={p} ctx={ctx} /> : null;
      break;
    }
    case "walker": {
      const w = walkerById(view.id);
      body = w ? <WalkerView w={w} ctx={ctx} /> : null;
      break;
    }
    case "time":
      body = <TimelineView ctx={ctx} />;
      break;
    case "saga": {
      const s = sagaById(view.id);
      body = s ? (view.ch != null && s.chapters[view.ch] ? <ChapterView s={s} idx={view.ch} ctx={ctx} /> : <SagaView s={s} ctx={ctx} />) : null;
      break;
    }
    case "set":
      body = <SetView code={view.code} back={view.back} ctx={ctx} />;
      break;
  }
  return (
    <div className="lore">
      {body ?? <Home ctx={ctx} />}
      {opened && <CardDetail card={opened} onClose={() => setOpened(null)} />}
    </div>
  );
}

interface Ctx {
  art: Record<string, ArtInfo>;
  go: (v: View) => void;
  read: ReadState;
  markRead: (chId: string, sagaId: string) => void;
  openCard: (c: CardInfo) => void;
}

function Back({ label, onClick, overlay }: { label: string; onClick: () => void; overlay?: boolean }) {
  return (
    <button type="button" className={overlay ? "lore-back" : "linklike lore-backlink"} onClick={onClick}>
      ‹ {label}
    </button>
  );
}

function SecHead({ title, action }: { title: string; action?: { label: string; go: () => void } }) {
  return (
    <div className="lore-sec">
      <h3>{title}</h3>
      {action && (
        <button type="button" className="linklike" onClick={action.go}>
          {action.label} ›
        </button>
      )}
    </div>
  );
}

const sagaRead = (s: Saga, read: ReadState) => s.chapters.filter((c) => read.read.includes(c.id)).length;

// --- Home --------------------------------------------------------------------

function norm(s: string) {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function Home({ ctx }: { ctx: Ctx }) {
  const { art, go, read } = ctx;
  const [q, setQ] = useSessionState("mm.lore.q", "");
  const nq = norm(q.trim());
  const match = (...ts: string[]) => !nq || ts.some((t) => norm(t).includes(nq));
  const planes = PLANES.filter((p) => match(p.name[0], p.name[1], L(p.sub), ...(p.factions ?? []).map((f) => L(f.name))));
  const walkers = WALKERS.filter((w) => match(w.full, w.name, L(w.title)));
  const sagas = SAGAS.filter((s) => match(s.title[0], s.title[1], L(s.sub), ...s.chapters.map((c) => L(c.title))));
  const last = read.last ? sagaById(read.last) : undefined;
  const lastDone = last ? sagaRead(last, read) : 0;
  const nextCh = last ? last.chapters.findIndex((c) => !read.read.includes(c.id)) : -1;

  return (
    <>
      <Art art={art} refArt={PLANES[0].art} h={150} colors="UW" credit>
        <div className="lore-hero">
          <span className="lore-kicker">{ui("IL MULTIVERSO", "THE MULTIVERSE")}</span>
          <b>{ui("Mondi, viaggiatori e guerre dietro le tue carte", "The worlds, travelers and wars behind your cards")}</b>
          <span>{ui("Riassunti brevi, collegati alle carte che possiedi", "Short summaries, linked to the cards you own")}</span>
        </div>
      </Art>
      <input
        className="lore-search"
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={ui("🔍  Cerca un piano, un personaggio, una saga…", "🔍  Search a plane, a character, a saga…")}
      />

      {!nq && last && nextCh >= 0 && (
        <button type="button" className="panel lore-continue" onClick={() => go({ k: "saga", id: last.id, ch: nextCh })}>
          <Art art={art} refArt={last.art} h={56} className="lore-continue-art" />
          <span className="lore-continue-text">
            <span className="muted small">{ui("Continua a leggere", "Continue reading")}</span>
            <b>{L(last.title)}</b>
            <span className="lore-bar">
              <i style={{ width: `${(lastDone / last.chapters.length) * 100}%` }} />
            </span>
          </span>
          <span className="muted small">
            {lastDone}/{last.chapters.length}
          </span>
        </button>
      )}

      {planes.length > 0 && (
        <>
          <SecHead title={ui("Piani", "Planes")} />
          <div className="lore-hscroll">
            {planes.map((p) => (
              <button type="button" key={p.id} className="lore-plane" onClick={() => go({ k: "plane", id: p.id })}>
                <Art art={art} refArt={p.art} h={92} />
                <b>{L(p.name)}</b>
                <span className="muted small">{L(p.sub)}</span>
              </button>
            ))}
          </div>
        </>
      )}

      {walkers.length > 0 && (
        <>
          <SecHead title="Planeswalker" />
          <div className="lore-hscroll">
            {walkers.map((w) => (
              <WalkerChip key={w.id} w={w} ctx={ctx} />
            ))}
          </div>
        </>
      )}

      {sagas.length > 0 && (
        <>
          <SecHead title={ui("Le grandi saghe", "The great sagas")} action={{ label: ui("Cronologia", "Timeline"), go: () => go({ k: "time" }) }} />
          <div className="lore-sagas">
            {sagas.map((s) => (
              <SagaRow key={s.id} s={s} ctx={ctx} />
            ))}
          </div>
        </>
      )}

      {!planes.length && !walkers.length && !sagas.length && (
        <p className="muted" style={{ marginTop: 16 }}>
          {ui("Nessun risultato.", "No results.")}
        </p>
      )}

      <p className="muted small lore-foot">
        {ui(
          "Riassunti scritti per l'app. La storia completa, raccontata da Wizards of the Coast, è sul sito ufficiale: ",
          "Summaries written for the app. The full story, told by Wizards of the Coast, is on the official site: ",
        )}
        <a href={STORY_URL} target="_blank" rel="noreferrer">
          {ui("storia ufficiale", "official story")} ↗
        </a>
      </p>
    </>
  );
}

function WalkerChip({ w, ctx, size = 64 }: { w: Walker; ctx: Ctx; size?: number }) {
  return (
    <button type="button" className="lore-pw" onClick={() => ctx.go({ k: "walker", id: w.id })}>
      <span className="lore-ring" style={{ width: size }}>
        <Art art={ctx.art} refArt={w.art} h={size - 4} colors={w.colors} round />
      </span>
      <b>{w.name}</b>
      <Pips c={w.colors} size={14} />
    </button>
  );
}

function SagaRow({ s, ctx }: { s: Saga; ctx: Ctx }) {
  const done = sagaRead(s, ctx.read);
  return (
    <button type="button" className="panel lore-saga" onClick={() => ctx.go({ k: "saga", id: s.id })}>
      <Art art={ctx.art} refArt={s.art} h={60} className="lore-saga-art" />
      <span className="lore-saga-text">
        <b>{L(s.title)}</b>
        <span className="muted small">{L(s.sub)}</span>
        <span className="small lore-gold">
          📖 {s.chapters.length} {ui("capitoli", "chapters")}
          {done > 0 && ` · ${ui("letti", "read")} ${done}`}
        </span>
      </span>
    </button>
  );
}

// --- Piano -------------------------------------------------------------------

function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <div className="lore-facts">
      {items.map(([k, v]) => (
        <span key={k}>
          <i>{k}</i>
          {v}
        </span>
      ))}
    </div>
  );
}

function Paragraphs({ text }: { text: T[] }) {
  return (
    <div className="panel lore-text">
      {text.map((t, i) => (
        <p key={i}>{rich(L(t))}</p>
      ))}
    </div>
  );
}

function PlaneView({ p, ctx }: { p: Plane; ctx: Ctx }) {
  const { art, go } = ctx;
  const { entries } = useCollection();
  const mine = useMemo(() => {
    const sets = new Set(p.sets);
    return entries.reduce((n, e) => n + (e.setCode && sets.has(e.setCode) ? e.qty + e.foilQty : 0), 0);
  }, [entries, p.sets]);
  const first = Math.min(...p.sets.map((s) => SETS[s]?.[1] ?? 9999));
  const people = p.people.map(walkerById).filter((w): w is Walker => !!w);
  const sagas = SAGAS.filter((s) => s.planes.includes(p.id));
  const self: View = { k: "plane", id: p.id };
  return (
    <>
      <Art art={art} refArt={p.art} h={190} credit>
        <Back overlay label={ui("Storia", "Lore")} onClick={() => go({ k: "home" })} />
        <div className="lore-hero">
          <span className="lore-kicker">{ui("PIANO", "PLANE")}</span>
          <b className="big">{L(p.name)}</b>
          <span>{L(p.sub)}</span>
        </div>
      </Art>
      <Facts
        items={[
          [ui("Edizioni", "Sets"), p.sets.length],
          [ui("Prima volta", "First seen"), first],
          [ui("Tue carte da qui", "Your cards from here"), <b className="lore-gold">{mine}</b>],
        ]}
      />
      <Paragraphs text={p.text} />

      {p.factions && (
        <>
          <SecHead title={L(p.factionsTitle ?? ["Fazioni", "Factions"])} />
          <div className="lore-guilds">
            {p.factions.map((f) => (
              <div key={f.name[1]} className="lore-guild">
                <Pips c={f.colors} size={18} />
                <span>
                  <b>{L(f.name)}</b>
                  <span className="muted small">{L(f.sub)}</span>
                </span>
              </div>
            ))}
          </div>
        </>
      )}

      {people.length > 0 && (
        <>
          <SecHead title={ui("Chi incontri qui", "Who you meet here")} />
          <div className="lore-hscroll">
            {people.map((w) => (
              <WalkerChip key={w.id} w={w} ctx={ctx} size={58} />
            ))}
          </div>
        </>
      )}

      {sagas.length > 0 && (
        <>
          <SecHead title={ui("Saghe ambientate qui", "Sagas set here")} />
          <div className="lore-sagas">
            {sagas.map((s) => (
              <SagaRow key={s.id} s={s} ctx={ctx} />
            ))}
          </div>
        </>
      )}

      <SecHead title={ui(`Edizioni ambientate su ${L(p.name)}`, `Sets on ${L(p.name)}`)} />
      <SetList codes={p.sets} onOpen={(code) => go({ k: "set", code, back: self })} />
    </>
  );
}

function SetList({ codes, onOpen }: { codes: string[]; onOpen: (code: string) => void }) {
  return (
    <div className="lore-sets">
      {codes
        .filter((c) => SETS[c])
        .map((c) => (
          <button type="button" key={c} className="lore-set" onClick={() => onOpen(c)}>
            <span className="lore-year">{SETS[c][1]}</span>
            <span className="lore-set-name">{SETS[c][0]}</span>
            <span className="lore-link-arrow">{ui("Carte", "Cards")} ›</span>
          </button>
        ))}
    </div>
  );
}

// --- Planeswalker ------------------------------------------------------------

function useCards(query: string, order: "released" | "rarity") {
  const [state, setState] = useState<{ cards: CardInfo[] | null; error?: string }>({ cards: null });
  useEffect(() => {
    let alive = true;
    setState({ cards: null });
    searchCards(query, { order, dir: order === "released" ? "desc" : "desc" })
      .then((cards) => alive && setState({ cards }))
      .catch((e) => alive && setState({ cards: [], error: e instanceof Error ? e.message : String(e) }));
    return () => {
      alive = false;
    };
  }, [query, order]);
  return state;
}

function CardGrid({ cards, ctx, limit }: { cards: CardInfo[]; ctx: Ctx; limit?: number }) {
  const { entries } = useCollection();
  const owned = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of entries) m.set(e.name.toLowerCase(), (m.get(e.name.toLowerCase()) ?? 0) + e.qty + e.foilQty);
    return m;
  }, [entries]);
  const [all, setAll] = useState(false);
  const shown = limit && !all ? cards.slice(0, limit) : cards;
  return (
    <>
      <div className="lore-cards">
        {shown.map((c) => {
          const n = owned.get(c.name.toLowerCase()) ?? 0;
          return (
            <button type="button" key={c.scryfallId ?? c.name} className="lore-card" onClick={() => ctx.openCard(c)}>
              {c.imageSmallUrl || c.imageUrl ? (
                <img src={c.imageSmallUrl ?? c.imageUrl} alt={c.name} loading="lazy" />
              ) : (
                <span className="lore-card-ph">{c.name}</span>
              )}
              {n > 0 ? (
                <span className="lore-own">✓ {ui(`ne hai ${n}`, `you own ${n}`)}</span>
              ) : (
                <span className="muted lore-own-no">{ui("non posseduta", "not owned")}</span>
              )}
            </button>
          );
        })}
      </div>
      {limit && cards.length > limit && !all && (
        <button type="button" className="ghost lore-more" onClick={() => setAll(true)}>
          {ui(`Mostra tutte (${cards.length})`, `Show all (${cards.length})`)}
        </button>
      )}
    </>
  );
}

function WalkerView({ w, ctx }: { w: Walker; ctx: Ctx }) {
  const { art, go } = ctx;
  const { cards, error } = useCards(`t:planeswalker t:"${w.subtype}"`, "released");
  const home = w.home ? planeById(w.home) : undefined;
  const sagas = SAGAS.filter((s) => s.walkers.includes(w.id));
  return (
    <>
      <Art art={art} refArt={w.art} h={210} colors={w.colors} credit>
        <Back overlay label={ui("Storia", "Lore")} onClick={() => go({ k: "home" })} />
        <div className="lore-hero">
          <span className="lore-kicker">PLANESWALKER</span>
          <b className="big">{w.full}</b>
          <span className="lore-hero-line">
            {w.colors && <Pips c={w.colors} size={18} />} {L(w.title)}
          </span>
        </div>
      </Art>
      <Facts
        items={[
          [
            ui("Viene da", "Comes from"),
            home ? (
              <button type="button" className="linklike" onClick={() => go({ k: "plane", id: home.id })}>
                {L(home.name)}
              </button>
            ) : (
              L(w.homeName)
            ),
          ],
          ...(w.group ? ([[ui("Fa parte di", "Member of"), L(w.group)]] as [string, ReactNode][]) : []),
          [ui("Sue carte", "Their cards"), <b className="lore-gold">{cards ? cards.length : "…"}</b>],
        ]}
      />
      <Paragraphs text={w.text} />

      <SecHead title={ui("Momenti chiave", "Key moments")} />
      <div className="lore-tl">
        {w.moments.map((m, i) => (
          <div key={i} className="lore-tl-row">
            <span className="lore-dot" />
            <span>
              <b>{L(m.what)}</b>
              <span className="muted small">
                {L(m.where)} · {m.year}
              </span>
            </span>
          </div>
        ))}
      </div>

      {sagas.length > 0 && (
        <>
          <SecHead title={ui("Nelle saghe", "In the sagas")} />
          <div className="lore-sagas">
            {sagas.map((s) => (
              <SagaRow key={s.id} s={s} ctx={ctx} />
            ))}
          </div>
        </>
      )}

      <SecHead title={ui("Le sue carte planeswalker", "Their planeswalker cards")} />
      {!cards && <p className="muted small">{ui("Carico le carte…", "Loading cards…")}</p>}
      {error && <p className="status-line error">{error}</p>}
      {cards && <CardGrid cards={cards} ctx={ctx} limit={12} />}
    </>
  );
}

// --- Cronologia e saghe ------------------------------------------------------

function TimelineView({ ctx }: { ctx: Ctx }) {
  const { art, go, read } = ctx;
  return (
    <>
      <Back label={ui("Storia", "Lore")} onClick={() => go({ k: "home" })} />
      <h2 className="lore-title">{ui("Cronologia", "Timeline")}</h2>
      <p className="muted small lore-subtitle">
        {ui("Le grandi saghe in ordine, con le edizioni che le raccontano", "The great sagas in order, with the sets that tell them")}
      </p>
      <div className="lore-era-list">
        {SAGAS.map((s) => {
          const done = sagaRead(s, read);
          return (
            <div key={s.id} className="lore-era">
              <div className="lore-era-line">
                <span className="lore-dot big" />
              </div>
              <button type="button" className="panel lore-era-card" onClick={() => go({ k: "saga", id: s.id })}>
                <Art art={art} refArt={s.art} h={64} />
                <span className="lore-year">{L(s.years)}</span>
                <b>{L(s.title)}</b>
                <span className="muted small">{L(s.sub)}</span>
                {done > 0 && (
                  <span className="small lore-gold">
                    {ui(`Letti ${done} capitoli su ${s.chapters.length}`, `Read ${done} of ${s.chapters.length} chapters`)}
                  </span>
                )}
              </button>
            </div>
          );
        })}
      </div>
    </>
  );
}

function SagaView({ s, ctx }: { s: Saga; ctx: Ctx }) {
  const { art, go, read } = ctx;
  const planes = s.planes.map(planeById).filter((p): p is Plane => !!p);
  const walkers = s.walkers.map(walkerById).filter((w): w is Walker => !!w);
  const sets = [...new Set(s.chapters.flatMap((c) => c.sets))];
  const self: View = { k: "saga", id: s.id };
  return (
    <>
      <Art art={art} refArt={s.art} h={180} credit>
        <Back overlay label={ui("Storia", "Lore")} onClick={() => go({ k: "home" })} />
        <div className="lore-hero">
          <span className="lore-kicker">{ui("SAGA", "SAGA")} · {L(s.years).toUpperCase()}</span>
          <b className="big">{L(s.title)}</b>
          <span>{L(s.sub)}</span>
        </div>
      </Art>
      <SecHead title={ui("Capitoli", "Chapters")} />
      <div className="lore-chapters">
        {s.chapters.map((c, i) => (
          <button type="button" key={c.id} className="panel lore-chapter" onClick={() => go({ k: "saga", id: s.id, ch: i })}>
            <span className={`lore-ch-n ${read.read.includes(c.id) ? "done" : ""}`}>{read.read.includes(c.id) ? "✓" : i + 1}</span>
            <span className="lore-saga-text">
              <b>{L(c.title)}</b>
              <span className="muted small">{c.sets.map((x) => SETS[x]?.[0]).filter(Boolean).join(" · ")}</span>
            </span>
            <span className="lore-link-arrow">›</span>
          </button>
        ))}
      </div>
      {planes.length > 0 && (
        <>
          <SecHead title={ui("Dove", "Where")} />
          <div className="lore-hscroll">
            {planes.map((p) => (
              <button type="button" key={p.id} className="lore-plane small" onClick={() => go({ k: "plane", id: p.id })}>
                <Art art={art} refArt={p.art} h={64} />
                <b>{L(p.name)}</b>
              </button>
            ))}
          </div>
        </>
      )}
      {walkers.length > 0 && (
        <>
          <SecHead title={ui("Chi c'è", "Who's there")} />
          <div className="lore-hscroll">
            {walkers.map((w) => (
              <WalkerChip key={w.id} w={w} ctx={ctx} size={58} />
            ))}
          </div>
        </>
      )}
      <SecHead title={ui("Le edizioni", "The sets")} />
      <SetList codes={sets} onOpen={(code) => go({ k: "set", code, back: self })} />
    </>
  );
}

function ChapterView({ s, idx, ctx }: { s: Saga; idx: number; ctx: Ctx }) {
  const { go, markRead } = ctx;
  const c = s.chapters[idx];
  useEffect(() => {
    markRead(c.id, s.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.id]);
  const self: View = { k: "saga", id: s.id, ch: idx };
  return (
    <>
      <Back label={L(s.title)} onClick={() => go({ k: "saga", id: s.id })} />
      <span className="lore-kicker lore-gold">
        {ui("CAPITOLO", "CHAPTER")} {idx + 1} / {s.chapters.length}
      </span>
      <h2 className="lore-title">{L(c.title)}</h2>
      <Paragraphs text={c.text} />
      <div className="lore-ch-nav">
        <button type="button" className="ghost" disabled={idx === 0} onClick={() => go({ k: "saga", id: s.id, ch: idx - 1 })}>
          ‹ {ui("Precedente", "Previous")}
        </button>
        {idx < s.chapters.length - 1 ? (
          <button type="button" className="primary" onClick={() => go({ k: "saga", id: s.id, ch: idx + 1 })}>
            {ui("Successivo", "Next")} ›
          </button>
        ) : (
          <button type="button" className="primary" onClick={() => go({ k: "saga", id: s.id })}>
            {ui("Fine della saga", "End of saga")} ✓
          </button>
        )}
      </div>
      <SecHead title={ui("Le carte di questo capitolo", "Cards from this chapter")} />
      <SetList codes={c.sets} onOpen={(code) => go({ k: "set", code, back: self })} />
    </>
  );
}

// --- Carte di un'edizione ----------------------------------------------------

function SetView({ code, back, ctx }: { code: string; back: View; ctx: Ctx }) {
  const { cards, error } = useCards(`e:${code} -t:basic`, "rarity");
  const info = SETS[code];
  return (
    <>
      <Back label={ui("Indietro", "Back")} onClick={() => ctx.go(back)} />
      <h2 className="lore-title">{info?.[0] ?? code.toUpperCase()}</h2>
      <p className="muted small lore-subtitle">
        {info?.[1]} · {ui("dalle più rare", "rarest first")}
        {cards && ` · ${cards.length} ${ui("carte", "cards")}`}
      </p>
      {!cards && <p className="muted small">{ui("Carico le carte…", "Loading cards…")}</p>}
      {error && <p className="status-line error">{error}</p>}
      {cards && <CardGrid cards={cards} ctx={ctx} limit={40} />}
    </>
  );
}

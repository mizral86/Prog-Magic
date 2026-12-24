// Pagina di un archetipo del meta (Mazzi → Meta → tocco su un mazzo):
// vittorie e quota, quanto ti manca dalla collezione, lista "media" con le
// immagini e i filtri per tipo, curva, quanto si gioca ogni carta (main e
// side), scontri migliori/peggiori e liste recenti dei tornei.

import { byName } from "../artists";
import { ArtTag } from "../components/ArtCredit";
import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useNavigationType, useParams } from "react-router-dom";
import { ownedByName, useCollection } from "../collection";
import { CONSTRUCTED_FORMATS, Format } from "../decks";
import {
  consensusList,
  FEW_GAMES,
  listText,
  MetaArchetypeStats,
  MetaCardStat,
  MetaDetails,
  shareDelta,
  tierOf,
  useMetaDetails,
  winInterval,
} from "../metagame";
import { useCreateDeckFromList } from "../metaDeck";
import { formatMoney } from "../prices";
import { resolveCards } from "../scryfall";
import { useSessionState } from "../sessionState";
import { CardCategory, CardInfo } from "../types";
import { useWishlist } from "../wishlist";
import { CardDetail, CardNav, CardZoomFor } from "../components/CardDetail";
import { ManaCost } from "../components/ManaSymbol";
import {
  ColorPips,
  META_FORMAT_LABEL,
  pctLabel,
  TierBadge,
  Trend,
  WinBar,
  MetaArt,
  signatureCard,
} from "../components/MetaBits";
import { locale } from "../i18n";

// Carte già scaricate da Scryfall (nome minuscolo → carta), per non
// richiederle a ogni apertura della pagina.
const cardCache = new Map<string, CardInfo>();

function useCards(names: string[]): Map<string, CardInfo> {
  const [, setTick] = useState(0);
  const key = names.join("|");
  useEffect(() => {
    const missing = names.filter((n) => !cardCache.has(n.toLowerCase()));
    if (missing.length === 0) return;
    let alive = true;
    resolveCards(missing)
      .then(({ cards }) => {
        for (const [k, v] of cards) cardCache.set(k, v);
        if (alive) setTick((t) => t + 1);
      })
      .catch(() => {
        /* offline: restano i nomi senza immagine */
      });
    return () => {
      alive = false;
    };
  }, [key]);
  return cardCache;
}

const isFormat = (f: string | undefined): f is Format =>
  !!f && (CONSTRUCTED_FORMATS as readonly string[]).includes(f);

export default function MetaArchetypePage() {
  const params = useParams();
  const format: Format = isFormat(params.format) ? params.format : "modern";
  const name = params.arch ?? "";
  const details = useMetaDetails(format);
  const navigate = useNavigate();
  const location = useLocation();
  const back = () => {
    if (location.key !== "default") navigate(-1);
    else navigate("/mazzi", { replace: true });
  };

  // Pagina nuova: dall'inizio. Col tasto Indietro la posizione la rimette il Layout.
  const navType = useNavigationType();
  useEffect(() => {
    if (navType !== "POP") window.scrollTo(0, 0);
  }, [name, navType]);

  const arch =
    details.status === "ok" ? details.data.archetypes.find((a) => a.name === name) : undefined;

  return (
    <div className="page meta-page">
      <button type="button" className="link-btn meta-back" onClick={back}>
        {`‹ Meta · ${META_FORMAT_LABEL[format]}`}
      </button>
      {details.status === "loading" && <p className="muted">Carico le statistiche…</p>}
      {(details.status === "error" || details.status === "none") && (
        <p className="muted">
          Statistiche non disponibili (sei offline?).{" "}
          <button type="button" className="link-btn" onClick={details.retry}>
            Riprova
          </button>
        </p>
      )}
      {details.status === "ok" && !arch && (
        <p className="muted">{`Questo mazzo non è più tra i più giocati in ${META_FORMAT_LABEL[format]}.`}</p>
      )}
      {details.status === "ok" && arch && (
        <ArchetypeView key={arch.name} format={format} a={arch} data={details.data} />
      )}
    </div>
  );
}

function ArchetypeView({ format, a, data }: { format: Format; a: MetaArchetypeStats; data: MetaDetails }) {
  const list = useMemo(() => consensusList(a), [a]);
  const names = useMemo(
    () => [...new Set([...a.main, ...a.side].map((c) => c.n))],
    [a],
  );
  const cards = useCards(names);
  const card = (n: string) => cards.get(n.toLowerCase());
  const [open, setOpen] = useState<OpenCard | null>(null);
  const [zoom, setZoom] = useState<OpenCard | null>(null);
  // Scelte della pagina (Main/Side, filtri, elenchi aperti): restano tornando indietro.
  const skey = `mm.arch.${format}.${a.name}.`;
  const sig = useMemo(() => signatureCard(a, data.archetypes), [a, data]);

  return (
    <>
      <div className="meta-banner-wrap">
        <MetaArt
          card={sig}
          url={sig ? card(sig)?.artCropUrl : undefined}
          colors={a.colors}
          className="meta-banner"
        />
        <ArtTag src={sig ? (card(sig)?.artCropUrl ?? byName(sig)) : undefined} className="meta-banner-art" />
      </div>
      <div className="meta-head">
        <h1 className="page-title" style={{ margin: 0 }}>
          {a.name}
        </h1>
        <ColorPips colors={a.colors} size={19} />
        <TierBadge tier={tierOf(a)} />
      </div>

      <div className="panel meta-stats">
        <div>
          <div className="muted small">Vittorie</div>
          <WinBar wins={a.wins} games={a.games} />
        </div>
        <div>
          <div className="muted small">Quota del meta</div>
          <div className="meta-big">
            {pctLabel(a.share)} <Trend delta={shareDelta(a)} />
          </div>
          <div className="muted meta-win-note">
            {`${a.lists} liste in ${data.days} giorni`}
          </div>
        </div>
      </div>

      <CollectionBox format={format} a={a} list={list} card={card} />

      <CardsSection skey={skey} list={list} card={card} onOpen={setOpen} />
      <CurveSection a={a} card={card} />
      <StatsSection skey={skey + "main"} title="Quanto si gioca ogni carta" cards={a.main.filter((c) => !c.l && !card(c.n)?.isLand)} card={card} onZoom={setZoom} />
      {a.side.length > 0 && <StatsSection skey={skey + "side"} title="Sideboard" cards={a.side} card={card} onZoom={setZoom} />}
      <MatchupsSection skey={skey} format={format} a={a} data={data} />
      <RecentSection format={format} a={a} />

      {open && <CardDetail card={open.list[open.i]} onClose={() => setOpen(null)} nav={navOf(open, setOpen)} />}
      {zoom && <CardZoomFor card={zoom.list[zoom.i]} onClose={() => setZoom(null)} nav={navOf(zoom, setZoom)} />}
    </>
  );
}

/** Carta aperta e l'elenco da cui viene, per passare alla precedente/successiva. */
interface OpenCard {
  list: CardInfo[];
  i: number;
}

function openFrom(cards: (CardInfo | undefined)[], c: CardInfo): OpenCard {
  const list = cards.filter((x): x is CardInfo => !!x?.imageUrl);
  const i = list.indexOf(c);
  return i < 0 ? { list: [c], i: 0 } : { list, i };
}

function navOf(o: OpenCard, set: (o: OpenCard) => void): CardNav {
  const { list, i } = o;
  return {
    index: i,
    total: list.length,
    onPrev: i > 0 ? () => set({ list, i: i - 1 }) : undefined,
    onNext: i < list.length - 1 ? () => set({ list, i: i + 1 }) : undefined,
  };
}

type List = ReturnType<typeof consensusList>;

function CollectionBox({
  format,
  a,
  list,
  card,
}: {
  format: Format;
  a: MetaArchetypeStats;
  list: List;
  card: (n: string) => CardInfo | undefined;
}) {
  const { entries } = useCollection();
  const wishlist = useWishlist();
  const createDeck = useCreateDeckFromList();
  const [msg, setMsg] = useState<string | null>(null);
  const owned = useMemo(() => ownedByName(entries), [entries]);

  // Le copie possedute valgono una volta sola anche se la carta è sia in main che in side.
  const need = new Map<string, number>();
  for (const [n, q] of [...list.main, ...list.side]) need.set(n, (need.get(n) ?? 0) + q);
  let total = 0;
  let have = 0;
  let eur = 0;
  let noPrice = 0;
  const missing: [string, number][] = [];
  for (const [n, q] of need) {
    const own = owned.get(n.toLowerCase()) ?? owned.get(n.split(" // ")[0].toLowerCase()) ?? 0;
    total += q;
    have += Math.min(q, own);
    const miss = Math.max(0, q - own);
    if (miss === 0) continue;
    missing.push([n, miss]);
    const p = card(n)?.prices?.eur;
    if (p != null) eur += p * miss;
    else noPrice += miss;
  }
  const missN = total - have;
  const pricesReady = names(list).every((n) => card(n));

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(listText(list));
      setMsg("Lista copiata.");
    } catch {
      setMsg("Non riesco a copiare: il browser non lo permette.");
    }
  };
  const toWishlist = () => {
    let added = 0;
    for (const [n, q] of missing) {
      const c = card(n);
      if (c) {
        wishlist.add(c, q);
        added += q;
      }
    }
    setMsg(added ? `${added} carte aggiunte alla wishlist.` : "Carte non ancora caricate: riprova tra un attimo.");
  };

  return (
    <div className="panel meta-collection">
      <div className="meta-collection-title">📦 Dalla tua collezione</div>
      {missN === 0 ? (
        <div>{`Hai già tutte le ${total} carte della lista!`}</div>
      ) : (
        <div>
          {`Hai ${have} carte su ${total}. Ti mancano ${missN} carte`}
          {pricesReady ? (
            <>
              {", circa "}
              <b>{formatMoney(eur, "EUR")}</b>
              {noPrice > 0 && <span className="muted small">{` (+${noPrice} senza prezzo)`}</span>}
            </>
          ) : (
            <span className="muted small"> (calcolo il prezzo…)</span>
          )}
          .
        </div>
      )}
      <div className="meta-progress">
        <span style={{ width: `${total ? (have / total) * 100 : 0}%` }} />
      </div>
      <div className="row" style={{ gap: 8, flexWrap: "wrap", marginTop: 10 }}>
        <button type="button" className="primary" onClick={() => createDeck(a.name, format, listText(list))}>
          ＋ Crea mazzo
        </button>
        <button type="button" className="ghost" onClick={copy}>
          Copia lista
        </button>
        {missing.length > 0 && (
          <button type="button" className="ghost" onClick={toWishlist}>
            Mancanti in wishlist
          </button>
        )}
      </div>
      {msg && <div className="muted small" style={{ marginTop: 6 }}>{msg}</div>}
      <div className="muted meta-foot">
        Lista "media": le carte in ordine di quante liste le giocano, con le copie medie. Le terre
        vanno sistemate a mano.
      </div>
    </div>
  );
}

const names = (list: List) => [...list.main, ...list.side].map(([n]) => n);

const GROUPS: { key: string; label: string; test: (c: CardCategory[]) => boolean }[] = [
  { key: "creature", label: "Creature", test: (c) => c.includes("creature") },
  { key: "planeswalker", label: "Planeswalker", test: (c) => c.includes("planeswalker") && !c.includes("creature") },
  { key: "instant", label: "Istantanei", test: (c) => c.includes("instant") },
  { key: "sorcery", label: "Stregonerie", test: (c) => c.includes("sorcery") },
  { key: "artifact", label: "Artefatti", test: (c) => c.includes("artifact") && !c.includes("creature") && !c.includes("land") },
  { key: "enchantment", label: "Incantesimi", test: (c) => c.includes("enchantment") && !c.includes("creature") && !c.includes("artifact") && !c.includes("land") },
  { key: "land", label: "Terre", test: (c) => c.includes("land") && !c.includes("creature") },
];

function CardsSection({
  skey,
  list,
  card,
  onOpen,
}: {
  skey: string;
  list: List;
  card: (n: string) => CardInfo | undefined;
  onOpen: (o: OpenCard) => void;
}) {
  const [board, setBoard] = useSessionState<"main" | "side">(skey + "board", "main");
  const [filter, setFilter] = useSessionState(skey + "filter", "all");
  const rows = board === "main" ? list.main : list.side;
  const groupOf = (n: string) => {
    const c = card(n);
    if (!c) return "";
    return GROUPS.find((g) => g.test(c.categories))?.key ?? "";
  };
  const count = (key: string) =>
    rows.filter(([n]) => key === "all" || groupOf(n) === key).reduce((s, [, q]) => s + q, 0);
  const shown = rows.filter(([n]) => filter === "all" || groupOf(n) === filter);
  return (
    <div className="panel meta-section">
      <div className="meta-section-head">
        <h2>Carte</h2>
        <div className="meta-seg">
          <button type="button" className={board === "main" ? "on" : ""} onClick={() => { setBoard("main"); setFilter("all"); }}>
            Main
          </button>
          <button type="button" className={board === "side" ? "on" : ""} onClick={() => { setBoard("side"); setFilter("all"); }}>
            Side
          </button>
        </div>
      </div>
      <div className="meta-filters">
        <button type="button" className={filter === "all" ? "on" : ""} onClick={() => setFilter("all")}>
          {`Tutte (${count("all")})`}
        </button>
        {GROUPS.map((g) => {
          const n = count(g.key);
          if (!n) return null;
          return (
            <button key={g.key} type="button" className={filter === g.key ? "on" : ""} onClick={() => setFilter(g.key)}>
              {`${g.label} (${n})`}
            </button>
          );
        })}
      </div>
      <div className="meta-card-grid">
        {shown.map(([n, q]) => {
          const c = card(n);
          const url = c?.imageUrl ?? c?.imageSmallUrl;
          return (
            <button key={n} type="button" className="meta-card" onClick={() => c && onOpen(openFrom(shown.map(([x]) => card(x)), c))} title={n}>
              {url ? (
                <img src={url} alt={n} loading="lazy" />
              ) : (
                <span className="meta-card-text">{n}</span>
              )}
              <span className="meta-card-qty">{q}×</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function CurveSection({ a, card }: { a: MetaArchetypeStats; card: (n: string) => CardInfo | undefined }) {
  const curve = new Array(8).fill(0) as number[];
  let known = 0;
  for (const c of a.main) {
    const info = card(c.n);
    if (!info) continue;
    known++;
    if (info.isLand) continue;
    curve[Math.min(7, Math.floor(info.cmc))] += c.p * c.a;
  }
  if (known === 0) return null;
  const max = Math.max(...curve, 0.1);
  return (
    <div className="panel meta-section">
      <h2>Curva di mana media</h2>
      <div className="meta-curve">
        {curve.map((v, i) => (
          <div key={i} className="meta-curve-col">
            <span className="muted">{v.toFixed(1).replace(".", ",")}</span>
            <i style={{ height: `${(v / max) * 90 + 2}px` }} />
            <b>{i === 7 ? "7+" : i}</b>
          </div>
        ))}
      </div>
      <div className="muted meta-foot">Carte non terra per costo, nella lista media del mazzo.</div>
    </div>
  );
}

function StatsSection({
  skey,
  title,
  cards,
  card,
  onZoom,
}: {
  skey: string;
  title: string;
  cards: MetaCardStat[];
  card: (n: string) => CardInfo | undefined;
  onZoom: (o: OpenCard) => void;
}) {
  const [all, setAll] = useSessionState(skey + "All", false);
  const shown = all ? cards : cards.slice(0, 12);
  return (
    <div className="panel meta-section">
      <h2>{title}</h2>
      {shown.map((c) => {
        const info = card(c.n);
        return (
          <button
            key={c.n}
            type="button"
            className="meta-stat-row"
            disabled={!info?.imageUrl}
            onClick={() => info && onZoom(openFrom(cards.map((x) => card(x.n)), info))}
          >
            <span className="msr-name">{c.n.split(" // ")[0]}</span>
            {info?.manaCost ? <ManaCost cost={info.manaCost.split(" // ")[0]} size={13} /> : null}
            <span className="msr-bar">
              <span style={{ width: `${c.p * 100}%` }} />
            </span>
            <b className="msr-pct">{Math.round(c.p * 100)}%</b>
            <span className="muted msr-avg">×{c.a.toFixed(1).replace(".", ",")}</span>
          </button>
        );
      })}
      {cards.length > 12 && (
        <button type="button" className="link-btn" style={{ marginTop: 6 }} onClick={() => setAll(!all)}>
          {all ? "Mostra meno" : `Mostra tutte (${cards.length})`}
        </button>
      )}
      <div className="muted meta-foot">% = liste che la giocano · ×N = copie medie quando c'è</div>
      <div className="muted meta-foot">Tocca una carta per vederla ingrandita.</div>
    </div>
  );
}

function MatchupsSection({
  skey,
  format,
  a,
  data,
}: {
  skey: string;
  format: Format;
  a: MetaArchetypeStats;
  data: MetaDetails;
}) {
  const [all, setAll] = useSessionState(skey + "mu", false);
  const navigate = useNavigate();
  const rows = Object.entries(a.matchups).map(([opp, [w, n]]) => ({ opp, w, n, r: winInterval(w, n).rate }));
  if (rows.length === 0) {
    return (
      <div className="panel meta-section">
        <h2>Scontri</h2>
        <p className="muted small">
          {`Ancora nessuno scontro registrato per questo mazzo negli ultimi ${data.muDays} giorni.`}
        </p>
      </div>
    );
  }
  // Migliori e peggiori solo con abbastanza partite (5, o 3 se sono tutte poche).
  const min = rows.some((m) => m.n >= 5) ? 5 : 3;
  const ranked = rows.filter((m) => m.n >= min).sort((x, y) => y.r - x.r);
  const best = ranked.filter((m) => m.r > 0.5).slice(0, 3);
  const worst = [...ranked].reverse().filter((m) => m.r < 0.5).slice(0, 3);
  const Row = ({ m }: { m: (typeof rows)[number] }) => (
    <div className="meta-mu-row">
      <span className="mmr-name">{m.opp}</span>
      <WinBar wins={m.w} games={m.n} />
    </div>
  );
  return (
    <div className="panel meta-section">
      <h2>Scontri</h2>
      {best.length > 0 && (
        <>
          <div className="muted small meta-sub">Migliori</div>
          {best.map((m) => <Row key={m.opp} m={m} />)}
        </>
      )}
      {worst.length > 0 && (
        <>
          <div className="muted small meta-sub">Peggiori</div>
          {worst.map((m) => <Row key={m.opp} m={m} />)}
        </>
      )}
      <button type="button" className="link-btn" style={{ marginTop: 8 }} onClick={() => setAll(!all)}>
        {all ? "Nascondi gli altri scontri" : `Tutti gli scontri (${rows.length})`}
      </button>
      {all && [...rows].sort((x, y) => y.n - x.n).map((m) => <Row key={m.opp} m={m} />)}
      <div>
        <button type="button" className="ghost" style={{ marginTop: 10 }} onClick={() => navigate(`/mazzi/scontri/${format}`)}>
          ⚔️ Tabella di tutti gli scontri ›
        </button>
      </div>
      <div className="muted meta-foot">
        {`Partite nei tornei degli ultimi ${data.muDays} giorni (cartacei su melee.gg e top 8 dei Challenge MTGO), specchi esclusi. Con meno di ${FEW_GAMES} partite il numero è indicativo: guarda la barra.`}
      </div>
    </div>
  );
}

function RecentSection({ format, a }: { format: Format; a: MetaArchetypeStats }) {
  const createDeck = useCreateDeckFromList();
  const date = (iso: string) =>
    new Date(iso + "T12:00:00Z").toLocaleDateString(locale(), { day: "numeric", month: "short" });
  return (
    <div className="panel meta-section">
      <h2>Liste recenti</h2>
      {a.recent.map((r, i) => {
        const m = r.result.match(/^(\S+)\s*(.*)$/);
        return (
          <div key={i} className="meta-recent">
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="mr-title">
                <b>{m ? m[1] : r.result}</b> {r.event}
              </div>
              <div className="muted mr-sub">
                <span translate="no">{`${date(r.date)} · ${r.player}${m && m[2] ? ` ${m[2]}` : ""}`}</span>
                {r.online ? " · MTGO" : ` · ${r.players} giocatori`}
              </div>
            </div>
            <button
              type="button"
              className="ghost meta-create"
              onClick={() => createDeck(`${a.name} (${r.player})`, format, r.deck)}
            >
              ＋ Mazzo
            </button>
          </div>
        );
      })}
    </div>
  );
}

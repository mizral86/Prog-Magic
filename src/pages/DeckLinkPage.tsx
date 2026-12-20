// Pagina di un mazzo condiviso con un link (/mazzo#d=…, vedi src/deckLink.ts),
// ispirata alla vista dei mazzi di ManaBox: copertina, colori, formato, prezzi,
// Salva / Scarica / Compra, lista per tipo o costo (o a immagini) con i costi
// di mana e, se chi apre ha una collezione, le carte che gli mancano.
// Si apre anche senza account.

import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArtTag } from "../components/ArtCredit";
import { CardZoomFor } from "../components/CardDetail";
import { missingCards, neededByName } from "../components/DeckParts";
import { ManaCost, ManaSymbol } from "../components/ManaSymbol";
import { ownedByName, useCollection } from "../collection";
import { costGroup, costRank, DEFAULT_EXPORT, exportDeck, exportFileName, primaryType, TYPE_ORDER, typeLabel } from "../deckExport";
import { decodeDeckLink, LinkDeck } from "../deckLink";
import { Board, DeckCard, deckCoverUrl, FORMATS, Format, makeDeckCard, SavedDeck, useDecks } from "../decks";
import { tr } from "../i18n";
import { formatMoney } from "../prices";
import { CardIdentifier, resolveIdentifiers } from "../scryfall";
import { CardCategory, CardInfo } from "../types";

const COLORS = ["W", "U", "B", "R", "G"] as const;
const CARDMARKET_WANTS = "https://www.cardmarket.com/it/Magic/Wants";

type Group = "type" | "cost" | "none";
type Sort = "name" | "cost" | "qty";
type View = "list" | "images";

interface Resolved {
  deck: SavedDeck;
  infos: Map<string, CardInfo>;
  missing: number;
}

/** Carte del link risolte su Scryfall: il mazzo "di passaggio" e le schede complete. */
async function resolveLinkDeck(d: LinkDeck): Promise<Resolved> {
  const ids: CardIdentifier[] = d.cards.map((c) =>
    c.set && c.number ? { set: c.set, collector_number: c.number } : { name: c.name ?? "" },
  );
  const found = await resolveIdentifiers(ids);
  const bySet = new Map<string, CardInfo>();
  const byName = new Map<string, CardInfo>();
  for (const f of found) {
    if (f.setCode && f.collectorNumber) bySet.set(`${f.setCode.toLowerCase()}|${f.collectorNumber}`, f);
    byName.set(f.name.toLowerCase(), f);
  }
  const cards: DeckCard[] = [];
  const infos = new Map<string, CardInfo>();
  let missing = 0;
  for (const c of d.cards) {
    const info = c.set && c.number ? bySet.get(`${c.set}|${c.number}`) : byName.get((c.name ?? "").toLowerCase());
    if (!info) {
      missing += c.qty;
      continue;
    }
    const existing = cards.find((x) => x.id === (info.scryfallId ?? info.name) && x.board === c.board);
    if (existing) {
      existing.qty += c.qty;
      continue;
    }
    const dc = makeDeckCard(info, c.board, c.qty);
    if (c.commander) dc.commander = true;
    cards.push(dc);
    infos.set(dc.id, info);
  }
  const format: Format = (FORMATS as readonly string[]).includes(d.format) ? d.format : "modern";
  const now = d.updatedAt ?? Date.now();
  return { deck: { id: "link", name: d.name, format, cards, createdAt: now, updatedAt: now }, infos, missing };
}

function deckColors(d: SavedDeck): string[] {
  const main = d.cards.filter((c) => c.board === "main");
  const found = new Set<string>();
  for (const c of main) if (!c.isLand) for (const col of c.colors ?? []) found.add(col);
  if (found.size === 0) for (const c of main) for (const col of c.colorIdentity ?? []) found.add(col);
  return COLORS.filter((c) => found.has(c));
}

function dateIt(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

export default function DeckLinkPage() {
  const loc = useLocation();
  const nav = useNavigate();
  const decks = useDecks();
  const collection = useCollection();
  const [link, setLink] = useState<LinkDeck | null | undefined>(undefined);
  const [data, setData] = useState<Resolved | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [group, setGroup] = useState<Group>("type");
  const [sort, setSort] = useState<Sort>("name");
  const [view, setView] = useState<View>("list");
  const [zoom, setZoom] = useState<CardInfo | null>(null);

  useEffect(() => {
    const code = new URLSearchParams(loc.hash.replace(/^#/, "")).get("d");
    if (!code) {
      setLink(null);
      return;
    }
    decodeDeckLink(code).then(setLink);
  }, [loc.hash]);

  useEffect(() => {
    if (!link) return;
    let alive = true;
    setErr(null);
    resolveLinkDeck(link)
      .then((r) => alive && setData(r))
      .catch((e) => alive && setErr(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [link]);

  const owned = useMemo(() => ownedByName(collection.entries), [collection.entries]);
  const hasCollection = collection.entries.length > 0;

  const flash = (m: string) => {
    setMsg(m);
    window.setTimeout(() => setMsg((x) => (x === m ? null : x)), 4000);
  };

  if (link === null)
    return (
      <div className="page">
        <h1 className="page-title">{tr("Link non valido", "Invalid link")}</h1>
        <p className="muted">
          {tr(
            "Questo link non contiene un mazzo leggibile. Chiedi a chi te l'ha mandato di crearne uno nuovo.",
            "This link has no readable deck. Ask the sender to create a new one.",
          )}
        </p>
        <button type="button" className="primary" onClick={() => nav("/mazzi")}>
          {tr("Vai ai mazzi", "Go to decks")}
        </button>
      </div>
    );
  if (err)
    return (
      <div className="page">
        <div className="status-line error">{err}</div>
      </div>
    );
  if (!data) return <div className="page muted">{tr("Apro il mazzo…", "Opening the deck…")}</div>;

  const { deck, infos, missing: notFound } = data;
  const cover = deckCoverUrl(deck);
  const colors = deckColors(deck);
  const count = (b: Board) => deck.cards.filter((c) => c.board === b).reduce((s, c) => s + c.qty, 0);
  const played = deck.cards.filter((c) => c.board !== "maybe");
  const sum = (f: (c: DeckCard) => number | undefined) => played.reduce((s, c) => s + c.qty * (f(c) ?? 0), 0);
  const eur = sum((c) => c.prices?.eur ?? c.prices?.usd);
  const usd = sum((c) => c.prices?.usd);
  const tix = sum((c) => c.prices?.tix);
  const lack = hasCollection ? missingCards(deck, owned) : null;
  const need = neededByName(deck);

  function save() {
    setBusy(true);
    const id = decks.create(deck.name, deck.format);
    decks.replaceCards(
      id,
      deck.cards.map((c) => ({ ...c })),
    );
    if (notFound > 0)
      decks.setNotes(id, tr(`${notFound} carte del link non trovate su Scryfall.`, `${notFound} cards from the link were not found on Scryfall.`));
    nav(`/mazzi/${id}`, { replace: true });
  }

  function download() {
    const text = exportDeck(deck, { ...DEFAULT_EXPORT, boards: ["main", "side", "maybe"] });
    const file = new File([text], exportFileName(deck, "text"), { type: "text/plain" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function buy() {
    // Cardmarket non accetta un carrello da fuori: copiamo la lista (solo le
    // carte che mancano, se c'è una collezione) e apriamo la pagina dei Wants.
    const text = exportDeck(deck, { ...DEFAULT_EXPORT, format: "mtgo", boards: ["main", "side"], onlyMissing: hasCollection, owned });
    try {
      await navigator.clipboard.writeText(text);
      flash(
        tr(
          'Lista copiata: su Cardmarket crea una Wants list, scegli "Aggiungi da lista" e incolla.',
          'List copied: on Cardmarket create a Wants list, choose "Add from list" and paste.',
        ),
      );
    } catch {
      /* copia non riuscita: si apre comunque Cardmarket */
    }
    window.open(CARDMARKET_WANTS, "_blank", "noopener");
  }

  // Sezioni: comandante, poi main raggruppato, sideboard e maybeboard.
  type Icon = CardCategory | "cmd" | "side" | "maybe" | undefined;
  const sections: { key: string; title: string; icon: Icon; cards: DeckCard[] }[] = [];
  const cmd = deck.cards.filter((c) => c.board === "main" && c.commander);
  if (cmd.length) sections.push({ key: "cmd", title: tr("Comandante", "Commander"), icon: "cmd", cards: cmd });
  const main = deck.cards.filter((c) => c.board === "main" && !c.commander);
  if (group === "none") sections.push({ key: "main", title: "Main", icon: undefined, cards: main });
  else {
    const m = new Map<string, { rank: number; icon: Icon; cards: DeckCard[] }>();
    for (const c of main) {
      const t = primaryType(c);
      const key = group === "type" ? typeLabel(t) : costGroup(c);
      const g = m.get(key) ?? {
        rank: group === "type" ? TYPE_ORDER.indexOf(t) : costRank(c),
        icon: group === "type" ? t : c.isLand ? "land" : undefined,
        cards: [],
      };
      g.cards.push(c);
      m.set(key, g);
    }
    for (const [title, g] of [...m].sort((a, b) => a[1].rank - b[1].rank))
      sections.push({ key: title, title, icon: g.icon, cards: g.cards });
  }
  const side = deck.cards.filter((c) => c.board === "side");
  if (side.length) sections.push({ key: "side", title: "Sideboard", icon: "side", cards: side });
  const maybe = deck.cards.filter((c) => c.board === "maybe");
  if (maybe.length) sections.push({ key: "maybe", title: "Maybeboard", icon: "maybe", cards: maybe });

  const sorted = (cs: DeckCard[]) =>
    [...cs].sort((a, b) =>
      sort === "cost"
        ? a.cmc - b.cmc || a.name.localeCompare(b.name)
        : sort === "qty"
          ? b.qty - a.qty || a.name.localeCompare(b.name)
          : a.name.localeCompare(b.name),
    );

  const lackOf = (c: DeckCard) => {
    if (!hasCollection || c.board === "maybe" || /\bBasic\b/.test(c.typeLine)) return null;
    const k = c.name.toLowerCase();
    return Math.max(0, (need.get(k) ?? 0) - (owned.get(k) ?? 0));
  };
  const open = (c: DeckCard) => setZoom(infos.get(c.id) ?? null);

  return (
    <div className="page shd">
      <header className={`shd-hero${cover ? "" : " shd-hero--empty"}`} style={cover ? { backgroundImage: `url(${cover})` } : undefined}>
        <h1 className="shd-name">
          <span>{deck.name}</span>
          <span className="shd-colors">
            {colors.map((c) => (
              <ManaSymbol key={c} sym={c} size={22} />
            ))}
          </span>
        </h1>
        <span className="shd-fmt">{deck.format.charAt(0).toUpperCase() + deck.format.slice(1)}</span>
        <div className="shd-meta">
          <span>
            {count("main")}
            {count("side") ? ` / ${count("side")}` : ""} {tr("carte", "cards")}
          </span>
          <span>{dateIt(deck.updatedAt)}</span>
        </div>
        <ArtTag src={cover} className="art-tag--inline shd-art" />
        <div className="shd-btns">
          <button type="button" className="shd-btn main" onClick={save} disabled={busy}>
            💾 {tr("Salva", "Save")}
          </button>
          <button type="button" className="shd-btn" onClick={download}>
            ⬇ {tr("Scarica", "Download")}
          </button>
          <button type="button" className="shd-btn" onClick={buy}>
            🛒 {tr("Compra", "Buy")}
          </button>
        </div>
        <div className="shd-prices">
          <div>
            <small>Cardmarket</small>
            <b>{formatMoney(eur, "EUR")}</b>
          </div>
          <div>
            <small>TCGplayer</small>
            <b>{usd > 0 ? `$${usd.toFixed(2)}` : "—"}</b>
          </div>
          <div>
            <small>MTGO</small>
            <b>{tix > 0 ? `${tix.toLocaleString(undefined, { maximumFractionDigits: tix < 10 ? 2 : 0 })} tix` : "—"}</b>
          </div>
          {lack && (
            <div>
              <small>{tr("Ti mancano", "You're missing")}</small>
              <b>{lack.copies > 0 ? formatMoney(lack.valueEur, "EUR") : tr("niente ✓", "nothing ✓")}</b>
            </div>
          )}
        </div>
      </header>

      {msg && (
        <div className="shd-toast" role="status">
          {msg}
        </div>
      )}
      {notFound > 0 && (
        <div className="muted small">{tr(`${notFound} carte del link non trovate.`, `${notFound} cards from the link not found.`)}</div>
      )}

      <div className="shd-ctl">
        <label className="xs-sel">
          <small>{tr("Raggruppa", "Group")}</small>
          <select value={group} onChange={(e) => setGroup(e.target.value as Group)}>
            <option value="type">{tr("Tipo", "Type")}</option>
            <option value="cost">{tr("Costo", "Cost")}</option>
            <option value="none">{tr("Nessuno", "None")}</option>
          </select>
        </label>
        <label className="xs-sel">
          <small>{tr("Ordina", "Sort")}</small>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="name">{tr("Nome", "Name")}</option>
            <option value="cost">{tr("Costo", "Cost")}</option>
            <option value="qty">{tr("Copie", "Copies")}</option>
          </select>
        </label>
        <label className="xs-sel">
          <small>{tr("Vista", "View")}</small>
          <select value={view} onChange={(e) => setView(e.target.value as View)}>
            <option value="list">{tr("Lista", "List")}</option>
            <option value="images">{tr("Immagini", "Images")}</option>
          </select>
        </label>
      </div>

      {sections.map((s) => (
        <section key={s.key} className="shd-sec">
          <h2 className="shd-grp">
            <TypeIcon kind={s.icon} />
            {s.title}
            <span>{s.cards.reduce((n, c) => n + c.qty, 0)}</span>
          </h2>
          {view === "list" ? (
            sorted(s.cards).map((c) => {
              const l = lackOf(c);
              return (
                <button key={`${c.board}-${c.id}`} type="button" className="shd-ln" onClick={() => open(c)}>
                  <span className="shd-q">{c.qty}</span>
                  <span className="shd-n" translate="no">
                    {c.name}
                  </span>
                  {l !== null &&
                    (l === 0 ? (
                      <span className="shd-own" title={tr("Ce l'hai", "You own it")}>
                        ✓
                      </span>
                    ) : (
                      <span className="shd-miss" title={tr("Ti mancano", "You're missing")}>
                        −{l}
                      </span>
                    ))}
                  {c.manaCost && <ManaCost cost={c.manaCost} size={16} />}
                </button>
              );
            })
          ) : (
            <div className="shd-grid">
              {sorted(s.cards).map((c) => (
                <button key={`${c.board}-${c.id}`} type="button" className="shd-cell" onClick={() => open(c)} aria-label={c.name}>
                  {c.imageSmallUrl ? <img src={c.imageSmallUrl} alt="" loading="lazy" /> : <span className="no-img small">{c.name}</span>}
                  <b>{c.qty}</b>
                </button>
              ))}
            </div>
          )}
        </section>
      ))}

      {zoom && <CardZoomFor card={zoom} onClose={() => setZoom(null)} />}
    </div>
  );
}

const TYPE_PATHS: Record<string, string> = {
  creature: "M4 20l7-16M9 20l7-16M14 20l6-13",
  planeswalker: "M12 3v6M8 5l4 4 4-4M6 21l2-9h8l2 9z",
  instant: "M13 2L5 13h6l-1 9 8-12h-6z",
  sorcery: "M12 3c4 3 6 6 6 10a6 6 0 01-12 0c0-2 1-4 3-5 0 2 1 3 2 3 0-3 0-5 1-8z",
  artifact: "M7 3h10l-1 7a4 4 0 01-8 0zM12 14v5M8 21h8",
  enchantment: "M12 3l2.2 5.8L20 9l-4.6 3.8L17 19l-5-3.3L7 19l1.6-6.2L4 9l5.8-.2z",
  battle: "M4 20L20 4M14 4h6v6M4 14l6 6",
  land: "M2 20l7-11 4 6 3-4 6 9z",
  other: "M12 3a9 9 0 100 18 9 9 0 000-18z",
  cmd: "M3 18h18M5 18l-1-10 5 4 3-7 3 7 5-4-1 10",
  side: "M4 5h7v14H4zM13 5h7v14h-7z",
  maybe: "M9 9a3 3 0 115 2c-1 .7-2 1.3-2 3M12 18h.01",
};

function TypeIcon({ kind }: { kind?: string }) {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={TYPE_PATHS[kind ?? "other"] ?? TYPE_PATHS.other} />
    </svg>
  );
}

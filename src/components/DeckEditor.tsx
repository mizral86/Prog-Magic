// Editor di un mazzo, in tre schede: Carte (liste e ricerca), Statistiche
// (curva, costi e produzione di mana, tipi, pedine) e Info (valore, note,
// legalità, prova del mazzo, import/export).

import { ArtCredit, ArtTag } from "./ArtCredit";
import { tr } from "../i18n";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { RowArt } from "./RowArt";
import {
  Board,
  BOARD_LABEL,
  BOARDS,
  deckCommanders,
  deckCoverUrl,
  Format,
  isScryfallId,
  useDecks,
} from "../decks";
import type { DeckCard, SavedDeck } from "../decks";
import { COLORS } from "../types";
import { CardIdentifier, resolveIdentifiers } from "../scryfall";
import { deckStats, typeLabel } from "../deckStats";
import { formatMoney } from "../prices";
import { ownedByName, useCollection } from "../collection";
import { ManaCost, ManaSymbol } from "./ManaSymbol";
import { DeckCardSheet } from "./DeckCardSheet";
import { AddCardSearch, BOARD_TITLE, CoverPicker, isBasicLand, neededByName, OwnBadge } from "./DeckParts";
import { DeckStatsTab } from "./DeckStatsTab";
import { DeckInfoTab } from "./DeckInfoTab";
import { DeckMatchesTab } from "./DeckMatchesTab";
import { CommanderZone } from "./CommanderZone";
import { MetaSideboard } from "./MetaSideboard";
import { bracketName, DeckBracketTab, useBracket } from "./DeckBracketTab";

export const FORMAT_LABEL: Record<Format, string> = {
  standard: "Standard",
  pioneer: "Pioneer",
  modern: "Modern",
  pauper: "Pauper",
  legacy: "Legacy",
  vintage: "Vintage",
  commander: "Commander",
  limited: "Limited",
};

type Tab = "cards" | "stats" | "bracket" | "games" | "info";
const TAB_KEY = "pm.deckTab";
const SHEET_KEY = "mm.deckSheet";

export function DeckEditor({ deckId, onBack }: { deckId: string; onBack: () => void }) {
  const decks = useDecks();
  const deck = decks.get(deckId);
  const [tab, setTabState] = useState<Tab>(() => {
    try {
      const t = localStorage.getItem(TAB_KEY);
      return t === "stats" || t === "bracket" || t === "games" || t === "info" ? t : "cards";
    } catch {
      return "cards";
    }
  });
  const setTab = (t: Tab) => {
    setTabState(t);
    try {
      localStorage.setItem(TAB_KEY, t);
    } catch {
      /* ignora */
    }
  };
  // Carta aperta nel mazzo: resta aperta anche se la pagina si ricarica.
  const [sheet, setSheetState] = useState<{ id: string; board: Board } | null>(() => {
    try {
      const v = JSON.parse(sessionStorage.getItem(SHEET_KEY) ?? "null");
      return v && v.deckId === deckId ? { id: v.id, board: v.board } : null;
    } catch {
      return null;
    }
  });
  const setSheet = (v: { id: string; board: Board } | null) => {
    setSheetState(v);
    try {
      if (v) sessionStorage.setItem(SHEET_KEY, JSON.stringify({ deckId, ...v }));
      else sessionStorage.removeItem(SHEET_KEY);
    } catch {
      /* ignora */
    }
  };
  const [sort, setSortState] = useState<SortBy>(() => {
    try {
      const s = localStorage.getItem(SORT_KEY);
      return s === "cmc" || s === "name" ? s : "type";
    } catch {
      return "type";
    }
  });
  const setSort = (s: SortBy) => {
    setSortState(s);
    try {
      localStorage.setItem(SORT_KEY, s);
    } catch {
      /* ignora */
    }
  };
  const [coverOpen, setCoverOpen] = useState(false);
  // Ordine delle carte come nella lista (main, side, maybe; gruppi e
  // ordinamento scelti): serve per passare alla carta precedente/successiva.
  const order = useMemo(
    () =>
      deck
        ? [
            ...deckCommanders(deck),
            ...BOARDS.flatMap((b) =>
              groupCards(
                deck.cards.filter((c) => c.board === b && !(isCommanderDeck(deck) && c.commander)),
                sort,
              ).flatMap((g) => g.cards),
            ),
          ]
        : [],
    [deck, sort],
  );
  const sheetIdx = sheet ? order.findIndex((c) => c.id === sheet.id && c.board === sheet.board) : -1;
  const goTo = (i: number) => {
    const c = order[i];
    if (c) setSheet({ id: c.id, board: c.board });
  };
  const stats = useMemo(() => (deck ? deckStats(deck) : null), [deck]);
  const bracket = useBracket(deck);

  // Mazzi creati con versioni precedenti: si scaricano una volta da Scryfall
  // i dati mancanti (pedine, illustrazione, edizione, mana prodotto).
  const enriching = useRef(new Set<string>());
  const [enrichBusy, setEnrichBusy] = useState(false);
  useEffect(() => {
    if (!deck) return;
    const todo = deck.cards.filter(
      (c) =>
        (c.tokens === undefined || c.drawRamp === undefined || c.producedMana === undefined) &&
        !enriching.current.has(c.id),
    );
    if (todo.length === 0) return;
    todo.forEach((c) => enriching.current.add(c.id));
    const ids: CardIdentifier[] = todo.map((c) =>
      isScryfallId(c.id) ? { id: c.id } : { name: c.name },
    );
    setEnrichBusy(true);
    resolveIdentifiers(ids)
      .then((cards) => decks.refreshCards(deckId, cards))
      .catch(() => undefined)
      .finally(() => setEnrichBusy(false));
  }, [deck, deckId, decks]);

  // Prezzi: una volta al giorno si rileggono da Scryfall. Le stampe senza
  // prezzo in euro (spesso quelle in italiano o promo) prendono il prezzo
  // della stampa inglese più comune della stessa carta.
  const pricing = useRef(false);
  useEffect(() => {
    if (!deck || pricing.current || deck.cards.length === 0) return;
    const stale = !deck.pricesAt || Date.now() - deck.pricesAt > 20 * 3600 * 1000;
    const noEur = deck.cards.some((c) => c.prices?.eur == null && !/\bBasic\b/.test(c.typeLine));
    if (!stale && !noEur) return;
    pricing.current = true;
    refreshDeckPrices(deck)
      .then((m) => decks.updatePrices(deckId, m))
      .catch(() => undefined);
  }, [deck, deckId, decks]);

  if (!deck || !stats) {
    return (
      <div className="page">
        <button className="ghost" onClick={onBack}>
          ← Indietro
        </button>
        <p className="muted" style={{ marginTop: 16 }}>
          Mazzo non trovato.
        </p>
      </div>
    );
  }

  const isCmd = deck.format === "commander";
  const tabs = (
    [
      ["cards", "🂠", "Carte"],
      ["stats", "📊", "Statistiche"],
      ...(isCmd ? ([["bracket", "⚖", "Bracket"]] as const) : []),
      ["games", "🏆", "Partite"],
      ["info", "ℹ", "Info"],
    ] as const
  ).slice() as readonly (readonly [Tab, string, string])[];
  const shownTab: Tab = tab === "bracket" && !isCmd ? "cards" : tab;
  const cover = deckCoverUrl(deck);
  const commanders = deckCommanders(deck);
  // Commander: i colori del mazzo sono l'identità del comandante.
  const identity = commanders.length
    ? COLORS.filter((col) => commanders.some((c) => (c.colorIdentity ?? []).includes(col)))
    : COLORS.filter((col) =>
    deck.cards.some(
      (c) =>
        // Limited: il side è il resto del pool, i colori sono quelli del main.
        (c.board === "main" || (c.board === "side" && deck.format !== "limited")) &&
        (c.colorIdentity ?? []).includes(col),
    ),
  );
  const target = deck.format === "commander" ? 100 : deck.format === "limited" ? 40 : 60;

  return (
    <div className="page deck-page">
      <header
        className={`deck-head${cover ? "" : " deck-head--empty"}`}
        style={cover ? { backgroundImage: `url(${cover})` } : undefined}
      >
        <button type="button" className="deck-head-back" onClick={onBack} aria-label="Tutti i mazzi">
          ←
        </button>
        <div className="deck-head-main">
          <h1 className="deck-head-name">{deck.name}</h1>
          {commanders.length > 0 && (
            <div className="deck-head-cmd">
              👑 {commanders.map((c) => c.printedName ?? c.name).join(" + ")}
              {bracket.result && (
                <button
                  type="button"
                  className="deck-head-bracket"
                  onClick={() => setTab("bracket")}
                  title="Bracket Commander del mazzo"
                >
                  B{bracket.result.n} · {bracketName(bracket.result.n)}
                </button>
              )}
            </div>
          )}
          <div className="deck-head-sub">
            {FORMAT_LABEL[deck.format]} · {stats.mainCount}/{target}
            {stats.sideCount > 0 && ` · side ${stats.sideCount}`}
            <span className="deck-head-pips">
              {identity.map((c) => (
                <ManaSymbol key={c} sym={c} size={18} />
              ))}
            </span>
          </div>
        </div>
        <span className="deck-head-price">{formatMoney(stats.totalPriceEur, "EUR")}</span>
        <ArtTag src={cover} className="deck-head-art" />
      </header>

      <nav className="deck-tabs" role="tablist" style={{ gridTemplateColumns: `repeat(${tabs.length}, 1fr)` }}>
        {tabs.map(([t, icon, label]) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={shownTab === t}
            className={`deck-tab${shownTab === t ? " on" : ""}`}
            onClick={() => setTab(t)}
          >
            <span className="deck-tab-ico" aria-hidden="true">
              {icon}
            </span>
            {label}
          </button>
        ))}
      </nav>

      {shownTab === "cards" && <CardsTab deck={deck} sort={sort} setSort={setSort} onOpen={(c) => setSheet({ id: c.id, board: c.board })} />}
      {shownTab === "cards" && deck.cards.length > 0 && (
        <ArtCredit
          sources={deck.cards.map((c) => c.artCropUrl ?? c.id)}
          hint={tr("Tocca una carta per vedere chi l'ha disegnata.", "Tap a card to see who drew it.")}
        />
      )}
      {tab === "stats" && <DeckStatsTab deck={deck} enrichBusy={enrichBusy} />}
      {shownTab === "bracket" && <DeckBracketTab deck={deck} bracket={bracket} />}
      {tab === "games" && <DeckMatchesTab deck={deck} />}
      {tab === "info" && (
        <DeckInfoTab deck={deck} onBack={onBack} onCover={() => setCoverOpen(true)} />
      )}

      {sheet && (
        <DeckCardSheet
          deckId={deckId}
          cardId={sheet.id}
          board={sheet.board}
          onMoved={(id, board) => setSheet({ id, board })}
          onClose={() => setSheet(null)}
          pos={sheetIdx >= 0 ? { index: sheetIdx, total: order.length } : undefined}
          onPrev={sheetIdx > 0 ? () => goTo(sheetIdx - 1) : undefined}
          onNext={sheetIdx >= 0 && sheetIdx < order.length - 1 ? () => goTo(sheetIdx + 1) : undefined}
        />
      )}
      {coverOpen && <CoverPicker deck={deck} onClose={() => setCoverOpen(false)} />}
    </div>
  );
}

/** Prezzi aggiornati per ogni carta del mazzo (id → prezzi). */
async function refreshDeckPrices(deck: SavedDeck): Promise<Map<string, DeckCard["prices"]>> {
  const out = new Map<string, DeckCard["prices"]>();
  const ids = [...new Set(deck.cards.map((c) => c.id).filter(isScryfallId))];
  if (ids.length) {
    for (const c of await resolveIdentifiers(ids.map((id) => ({ id }))))
      if (c.scryfallId) out.set(c.scryfallId, c.prices);
  }
  // Senza euro: prezzo della stampa predefinita (inglese) cercata per nome.
  const missing = deck.cards.filter((c) => (out.get(c.id) ?? c.prices)?.eur == null);
  const names = [...new Set(missing.map((c) => c.name))];
  if (names.length) {
    const byName = new Map<string, DeckCard["prices"]>();
    for (const c of await resolveIdentifiers(names.map((name) => ({ name }))))
      byName.set(c.name.toLowerCase(), c.prices);
    for (const c of missing) {
      const ref = byName.get(c.name.toLowerCase());
      if (ref?.eur != null) out.set(c.id, { ...(out.get(c.id) ?? c.prices), eur: ref.eur });
    }
  }
  return out;
}

function isCommanderDeck(deck: SavedDeck): boolean {
  return deck.format === "commander";
}

// --- Scheda Carte ---------------------------------------------------------------

type SortBy = "type" | "cmc" | "name";
const SORT_KEY = "pm.deckSort";
/** Righe da una riga ("compact", predefinita) o con immagine e pulsanti ("full"). */
type RowView = "compact" | "full";
const VIEW_KEY = "pm.deckView";

function CardsTab({
  deck,
  sort,
  setSort,
  onOpen,
}: {
  deck: SavedDeck;
  sort: SortBy;
  setSort: (s: SortBy) => void;
  onOpen: (c: DeckCard) => void;
}) {
  const [searchOpen, setSearchOpen] = useState(deck.cards.length === 0);
  const [view, setViewState] = useState<RowView>(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === "full" ? "full" : "compact";
    } catch {
      return "compact";
    }
  });
  const setView = (v: RowView) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* ignora */
    }
  };
  const collection = useCollection();
  const owned = useMemo(() => ownedByName(collection.entries), [collection.entries]);
  const need = useMemo(() => neededByName(deck), [deck]);

  return (
    <>
      <div className="deck-toolbar">
        <button
          type="button"
          className={`primary deck-search-btn${searchOpen ? " active" : ""}`}
          onClick={() => setSearchOpen((v) => !v)}
        >
          🔍 Aggiungi
        </button>
        <select className="deck-sort-sel" value={sort} onChange={(e) => setSort(e.target.value as SortBy)} aria-label="Ordina">
          <option value="type">Ordina: tipo</option>
          <option value="cmc">Ordina: costo</option>
          <option value="name">Ordina: nome</option>
        </select>
        <select className="deck-sort-sel" value={view} onChange={(e) => setView(e.target.value as RowView)} aria-label="Vista">
          <option value="compact">Vista: lista</option>
          <option value="full">Vista: immagini</option>
        </select>
      </div>
      {searchOpen && (
        <div className="panel" style={{ marginTop: 10 }}>
          <AddCardSearch deckId={deck.id} onClose={() => setSearchOpen(false)} />
        </div>
      )}

      {isCommanderDeck(deck) && <CommanderZone deck={deck} onOpen={onOpen} />}

      {BOARDS.map((b) => (
        <Fragment key={b}>
          {b === "side" && <MetaSideboard deck={deck} />}
          <BoardList deck={deck} board={b} sort={sort} owned={owned} need={need} onOpen={onOpen} view={view} />
        </Fragment>
      ))}
    </>
  );
}

/** Dove spostare con un tocco: dal main al side, dagli altri al main. */
const QUICK_MOVE: Record<Board, Board[]> = {
  main: ["side"],
  side: ["main"],
  maybe: ["main", "side"],
};

const TYPE_KEYS = [
  "creature",
  "planeswalker",
  "instant",
  "sorcery",
  "artifact",
  "enchantment",
  "battle",
  "land",
  "other",
] as const;

function groupCards(cards: DeckCard[], sort: SortBy): { title: string | null; cards: DeckCard[] }[] {
  const byName = (a: DeckCard, b: DeckCard) =>
    (a.printedName ?? a.name).localeCompare(b.printedName ?? b.name);
  if (sort === "name") return [{ title: null, cards: [...cards].sort(byName) }];
  const keyOf = (c: DeckCard) =>
    sort === "cmc"
      ? c.isLand
        ? "Terre"
        : `Costo ${c.cmc >= 7 ? "7+" : Math.floor(c.cmc)}`
      : typeLabel(TYPE_KEYS.find((t) => c.categories.includes(t)) ?? "other");
  const order =
    sort === "cmc"
      ? ["Costo 0", "Costo 1", "Costo 2", "Costo 3", "Costo 4", "Costo 5", "Costo 6", "Costo 7+", "Terre"]
      : TYPE_KEYS.map(typeLabel);
  const m = new Map<string, DeckCard[]>();
  for (const c of cards) {
    const k = keyOf(c);
    m.set(k, [...(m.get(k) ?? []), c]);
  }
  return order
    .filter((k) => m.has(k))
    .map((k) => ({
      title: k,
      cards: m.get(k)!.sort((a, b) => a.cmc - b.cmc || byName(a, b)),
    }));
}

function BoardList({
  deck,
  board,
  sort,
  owned,
  need,
  onOpen,
  view = "compact",
}: {
  deck: SavedDeck;
  board: Board;
  sort: SortBy;
  owned: Map<string, number>;
  need: Map<string, number>;
  onOpen: (c: DeckCard) => void;
  view?: RowView;
}) {
  const decks = useDecks();
  // Il comandante sta nel suo spazio in cima, non nella lista del main.
  const cards = deck.cards.filter(
    (c) => c.board === board && !(isCommanderDeck(deck) && c.commander),
  );
  const count = cards.reduce((s, c) => s + c.qty, 0);
  const [open, setOpen] = useState(true);
  const groups = groupCards(cards, sort);
  const cover = deck.coverImageUrl;
  // Copie da comprare in questa sezione (terre base escluse).
  const lacking =
    board === "maybe"
      ? 0
      : cards.reduce((s, c) => {
          if (isBasicLand(c)) return s;
          const k = c.name.toLowerCase();
          return s + Math.min(c.qty, Math.max(0, (need.get(k) ?? 0) - (owned.get(k) ?? 0)));
        }, 0);

  return (
    <section className={`deck-board deck-board--${board}`}>
      <button type="button" className="deck-board-head" onClick={() => setOpen((v) => !v)}>
        <span>{BOARD_TITLE[board]}</span>
        <span className="deck-board-count">
          {count}
          {view === "compact" && lacking > 0 && <span className="dk-lack"> · {lacking} da comprare</span>}
        </span>
        <span className="deck-board-chev" aria-hidden="true">
          {open ? "▾" : "▸"}
        </span>
      </button>
      {open && cards.length === 0 && (
        <div className="muted small deck-board-empty">
          {board === "main"
            ? "Vuoto: tocca “Aggiungi carta”."
            : board === "side"
              ? "Vuoto. Tocca una carta del main e usa “Sposta in Side”, oppure “Sideboard dal meta”."
              : "Vuota. Metti qui le carte che stai valutando: non contano nel mazzo."}
        </div>
      )}
      {open &&
        groups.map((g) => (
          <div key={g.title ?? "all"} className="deck-group">
            {g.title && (
              <div className="deck-group-title">
                {g.title} <span className="muted">{g.cards.reduce((s, c) => s + c.qty, 0)}</span>
              </div>
            )}
            {view === "compact" &&
              g.cards.map((c) => {
                const k = c.name.toLowerCase();
                const basic = isBasicLand(c);
                const ok = (owned.get(k) ?? 0) >= (need.get(k) ?? 0);
                const eur = c.prices?.eur;
                const isCover = !!cover && [c.artCropUrl, c.imageUrl, c.imageSmallUrl].includes(cover);
                return (
                  <button type="button" className="dk-line" key={c.id} onClick={() => onOpen(c)}>
                    <span className="dk-line-q">{c.qty}</span>
                    <span className="dk-line-name">
                      {c.printedName ?? c.name}
                      {isCover && <span className="dk-line-star"> ★</span>}
                    </span>
                    <span className="dk-line-cost">{c.manaCost ? <ManaCost cost={c.manaCost.split(" // ")[0]} size={14} /> : null}</span>
                    {board !== "maybe" && (
                      <span
                        className={`dk-dot${basic ? " none" : ok ? " ok" : ""}`}
                        title={basic ? "" : ok ? "Ce l'hai in collezione" : `Ne hai ${owned.get(k) ?? 0} su ${need.get(k) ?? 0}`}
                        aria-label={basic ? undefined : ok ? "in collezione" : "da comprare"}
                      />
                    )}
                    <span className="dk-line-eur">{eur != null ? formatMoney(eur * c.qty, "EUR") : ""}</span>
                  </button>
                );
              })}
            {view === "full" && g.cards.map((c) => {
              const isCover = !!cover && [c.artCropUrl, c.imageUrl, c.imageSmallUrl].includes(cover);
              const eur = c.prices?.eur;
              return (
                <div className="dk-row" key={c.id}>
                  <button
                    type="button"
                    className="dk-art"
                    onClick={() => onOpen(c)}
                    aria-label={`Apri ${c.name}`}
                  >
                    <RowArt small={c.imageSmallUrl} art={c.artCropUrl} />
                    {eur != null && (
                      <span className="dk-price" title={c.qty > 1 ? `${c.qty} copie: ${formatMoney(eur * c.qty, "EUR")}` : undefined}>
                        {formatMoney(eur, "EUR")}
                      </span>
                    )}
                    {isCover && <span className="dk-cover">★</span>}
                  </button>
                  <button type="button" className="dk-main" onClick={() => onOpen(c)}>
                    <span className="dk-name">{c.printedName ?? c.name}</span>
                    <span className="dk-meta">
                      {c.manaCost ? <ManaCost cost={c.manaCost.split(" // ")[0]} size={15} /> : null}
                      {c.printedName && <span className="muted dk-en">{c.name}</span>}
                    </span>
                  </button>
                  <div className="dk-side">
                    <span className="dk-qty">
                      <button
                        type="button"
                        aria-label="Una copia in meno"
                        onClick={() => decks.setQty(deck.id, c.id, board, c.qty - 1)}
                      >
                        −
                      </button>
                      <span className="dk-n">{c.qty}</span>
                      <button
                        type="button"
                        aria-label="Una copia in più"
                        onClick={() => decks.setQty(deck.id, c.id, board, c.qty + 1)}
                      >
                        +
                      </button>
                    </span>
                    <span className="dk-tags">
                      {board !== "maybe" && (
                        <OwnBadge
                          card={c}
                          have={owned.get(c.name.toLowerCase()) ?? 0}
                          need={need.get(c.name.toLowerCase()) ?? 0}
                        />
                      )}
                      {QUICK_MOVE[board].map((to) => (
                        <button
                          key={to}
                          type="button"
                          className="dk-move"
                          title={`Sposta una copia in ${BOARD_TITLE[to]}`}
                          onClick={() => decks.moveCard(deck.id, c.id, board, to, 1)}
                        >
                          → {BOARD_LABEL[to]}
                        </button>
                      ))}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        ))}
    </section>
  );
}

// Scheda di una carta DENTRO un mazzo: quantità, spostamento tra main, side e
// maybeboard, cambio edizione, copertina del mazzo e carte simili.

import { useBackClose } from "../backClose";
import { useEffect, useRef, useState } from "react";
import { Board, BOARD_LABEL, BOARDS, canBeCommander, deckCardToInfo, isScryfallId, useDecks } from "../decks";
import { useCollection } from "../collection";
import { CardInfo } from "../types";
import { cardById, cardByFuzzyName, getPrintings } from "../scryfall";
import { bestPrice, formatMoney, formatPrice } from "../prices";
import { findSimilar, SimilarResult } from "../similar";
import { ManaCost } from "./ManaSymbol";
import { IconCover } from "./PlayModeIcons";
import { CardDetail } from "./CardDetail";
import { faceSrc, FlipButton, flipClass, useCardFaces } from "./CardFaces";

export function DeckCardSheet({
  deckId,
  cardId,
  board,
  onMoved,
  onClose,
  pos,
  onPrev,
  onNext,
}: {
  deckId: string;
  cardId: string;
  board: Board;
  /** La voce ha cambiato id o sezione (spostata tutta, nuova edizione). */
  onMoved: (cardId: string, board: Board) => void;
  onClose: () => void;
  /** Posizione della carta nella lista del mazzo (per "3 / 42"). */
  pos?: { index: number; total: number };
  /** Carta precedente/successiva nella lista (assenti agli estremi). */
  onPrev?: () => void;
  onNext?: () => void;
}) {
  const decks = useDecks();
  const deck = decks.get(deckId);
  const entry = deck?.cards.find((c) => c.id === cardId && c.board === board);
  const [full, setFull] = useState<CardInfo | null>(null);
  // Retro delle bifronti / carta flip girata (dai dati completi della stampa).
  const faces = useCardFaces(full);
  const [flipped, setFlipped] = useState(false);
  useEffect(() => setFlipped(false), [cardId]);
  const [printings, setPrintings] = useState<CardInfo[] | null>(null);
  const [similar, setSimilar] = useState<SimilarResult | null>(null);
  const [simBusy, setSimBusy] = useState(false);
  const [simErr, setSimErr] = useState<string | null>(null);
  const [opened, setOpened] = useState<CardInfo | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const name = entry?.name;
  const collection = useCollection();

  useBackClose(true, onClose);
  const backdrop = useRef<HTMLDivElement>(null);
  // Direzione dell'ultimo passaggio di carta (per l'animazione).
  const [slide, setSlide] = useState<{ dir: "prev" | "next"; n: number } | null>(null);
  const go = (dir: "prev" | "next") => {
    const fn = dir === "prev" ? onPrev : onNext;
    if (!fn) return;
    fn();
    setSlide((s) => ({ dir, n: (s?.n ?? 0) + 1 }));
    backdrop.current?.scrollTo({ top: 0 });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (opened) return;
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      if (e.key === "ArrowLeft") go("prev");
      if (e.key === "ArrowRight") go("next");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Scorrimento orizzontale col dito: solo se il gesto è chiaramente di
  // lato (non disturba lo scorrimento in su e giù della scheda).
  const touch = useRef<{ x: number; y: number; t: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) {
      touch.current = null;
      return;
    }
    const p = e.touches[0];
    touch.current = { x: p.clientX, y: p.clientY, t: Date.now() };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touch.current;
    touch.current = null;
    if (!start || opened) return;
    const p = e.changedTouches[0];
    const dx = p.clientX - start.x;
    const dy = p.clientY - start.y;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.8 || Date.now() - start.t > 800) return;
    go(dx < 0 ? "next" : "prev");
  };

  // Nuova carta: via i suggerimenti della carta precedente.
  useEffect(() => {
    setSimilar(null);
    setSimErr(null);
    setAdded(null);
    setOpened(null);
  }, [name]);

  // Dati completi della stampa (testo regole per le carte simili).
  useEffect(() => {
    if (!name) return;
    let off = false;
    setFull(null);
    (isScryfallId(cardId) ? cardById(cardId) : cardByFuzzyName(name))
      .then((c) => !off && setFull(c))
      .catch(() => undefined);
    return () => {
      off = true;
    };
  }, [cardId, name]);

  useEffect(() => {
    if (!name) return;
    let off = false;
    setPrintings(null);
    getPrintings(name)
      .then((p) => !off && setPrintings(p))
      .catch(() => !off && setPrintings([]));
    return () => {
      off = true;
    };
  }, [name]);

  // Ultima copia tolta: la scheda si chiude.
  const gone = !deck || !entry;
  useEffect(() => {
    if (gone) onClose();
  }, [gone, onClose]);

  if (!deck || !entry) return null;

  const qtyIn = (b: Board) =>
    deck.cards.filter((c) => c.board === b && c.name === entry.name).reduce((s, c) => s + c.qty, 0);
  const art = entry.artCropUrl ?? entry.imageUrl;
  const isCover = !!art && deck.coverImageUrl === art;

  function move(to: Board, all: boolean) {
    if (!entry) return;
    decks.moveCard(deckId, entry.id, board, to, all ? entry.qty : 1);
    if (all || entry.qty <= 1) onMoved(entry.id, to);
  }

  async function loadSimilar() {
    const base = full;
    if (!base) return;
    setSimBusy(true);
    setSimErr(null);
    try {
      setSimilar(await findSimilar(base));
    } catch (err) {
      setSimErr(err instanceof Error ? err.message : String(err));
    } finally {
      setSimBusy(false);
    }
  }

  function addSimilar(c: CardInfo, b: Board) {
    decks.addCard(deckId, c, b);
    setAdded(`✓ ${c.printedName ?? c.name} → ${BOARD_LABEL[b]}`);
  }

  return (
    <div className="modal-backdrop" onClick={onClose} ref={backdrop}>
      <div
        className="modal deck-sheet"
        onClick={(e) => e.stopPropagation()}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        onTouchCancel={() => (touch.current = null)}
      >
        <button type="button" className="modal-close" onClick={onClose} aria-label="Chiudi">
          ✕
        </button>
        {pos && pos.total > 1 && (
          <div className="sheet-nav">
            <button
              type="button"
              className="sheet-nav-btn"
              onClick={() => go("prev")}
              disabled={!onPrev}
              aria-label="Carta precedente"
              title="Carta precedente (←)"
            >
              ‹
            </button>
            <span className="sheet-nav-pos">
              {pos.index + 1} / {pos.total}
              <span className="sheet-nav-board"> · {BOARD_LABEL[board]}</span>
            </span>
            <button
              type="button"
              className="sheet-nav-btn"
              onClick={() => go("next")}
              disabled={!onNext}
              aria-label="Carta successiva"
              title="Carta successiva (→)"
            >
              ›
            </button>
          </div>
        )}
        <div
          className={`detail${slide ? ` sheet-slide-${slide.dir}` : ""}`}
          key={slide ? `s${slide.n}` : "s0"}
        >
          <div className="detail-img">
            {entry.imageUrl ? (
              <div className="card-face-wrap">
                <img
                  key={flipped ? "back" : "front"}
                  className={`card-face-img ${flipClass(faces, flipped)}`}
                  src={faceSrc(entry, faces, flipped)}
                  alt={flipped && faces.backName ? faces.backName : entry.name}
                />
                <FlipButton faces={faces} flipped={flipped} onFlip={() => setFlipped((f) => !f)} />
              </div>
            ) : (
              <div className="no-img">{entry.name}</div>
            )}
          </div>
          <div className="detail-body">
            <h2 style={{ margin: "0 0 2px" }}>{entry.name}</h2>
            {entry.printedName && <div className="muted small">{entry.printedName}</div>}
            <div className="muted small">
              {entry.manaCost && (
                <>
                  <ManaCost cost={entry.manaCost} size={16} /> ·{" "}
                </>
              )}
              {entry.typeLine}
            </div>
            <div className="muted small" style={{ marginTop: 2 }}>
              {entry.setName ?? (entry.setCode ?? "").toUpperCase()}
              {entry.collectorNumber ? ` #${entry.collectorNumber}` : ""}
              {" · "}
              {entry.prices?.eur != null ? formatMoney(entry.prices.eur, "EUR") : "prezzo non disponibile"}
              {entry.prices?.eur != null && entry.qty > 1 && ` (×${entry.qty} = ${formatMoney(entry.prices.eur * entry.qty, "EUR")})`}
            </div>

            {/* Quantità e spostamento */}
            <div className="collect-box">
              <div className="collect-status">
                In <strong>{BOARD_LABEL[board]}</strong>:
                <span className="stepper" style={{ marginLeft: 8 }}>
                  <button
                    type="button"
                    aria-label="Una copia in meno"
                    onClick={() => decks.setQty(deckId, entry.id, board, entry.qty - 1)}
                  >
                    −
                  </button>
                  <span className="stepper-val">{entry.qty}</span>
                  <button
                    type="button"
                    aria-label="Una copia in più"
                    onClick={() => decks.setQty(deckId, entry.id, board, entry.qty + 1)}
                  >
                    +
                  </button>
                </span>
              </div>
              <div className="sheet-moves">
                {BOARDS.filter((b) => b !== board).map((b) => (
                  <div key={b} className="sheet-move">
                    <span className="muted small">
                      Sposta in {BOARD_LABEL[b]}
                      {qtyIn(b) > 0 && ` (ne ha ${qtyIn(b)})`}
                    </span>
                    <button type="button" className="ghost" onClick={() => move(b, false)}>
                      1 copia
                    </button>
                    {entry.qty > 1 && (
                      <button type="button" className="ghost" onClick={() => move(b, true)}>
                        Tutte ({entry.qty})
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {deck.format === "commander" && (entry.commander || canBeCommander(entry)) && (
                <div className="collect-actions">
                  <button
                    type="button"
                    className={`ghost${entry.commander ? " active" : ""}`}
                    onClick={() => {
                      decks.setCommander(deckId, entry.id, board, !entry.commander);
                      if (!entry.commander && board !== "main") onMoved(entry.id, "main");
                    }}
                  >
                    {entry.commander ? "👑 Comandante del mazzo (togli)" : "👑 Usa come comandante"}
                  </button>
                </div>
              )}
              <div className="collect-actions">
                <button
                  type="button"
                  className={`ghost icon-btn-txt${isCover ? " active" : ""}`}
                  disabled={!art}
                  onClick={() => decks.setCover(deckId, isCover ? undefined : art)}
                >
                  <IconCover on={isCover} /> {isCover ? "Copertina del mazzo" : "Usa come copertina"}
                </button>
                <button
                  type="button"
                  className="ghost"
                  onClick={() => {
                    decks.removeCard(deckId, entry.id, board);
                    onClose();
                  }}
                >
                  ✕ Togli dal mazzo
                </button>
              </div>
            </div>

            {/* Collezione */}
            {(() => {
              const info = deckCardToInfo(entry);
              const own = collection.get(entry.id);
              const allOwned = collection.entries
                .filter((e) => e.name === entry.name)
                .reduce((s, e) => s + e.qty + e.foilQty, 0);
              return (
                <div className="collect-box">
                  <div className="collect-status">
                    In collezione: <strong>{own?.qty ?? 0}</strong> normali ·{" "}
                    <strong>{own?.foilQty ?? 0}</strong> foil di questa edizione
                    {allOwned > (own ? own.qty + own.foilQty : 0) &&
                      ` (${allOwned} in tutte le edizioni)`}
                  </div>
                  <div className="collect-actions">
                    <button
                      type="button"
                      className="ghost"
                      disabled={!info}
                      onClick={() => info && collection.add(info, { foil: false })}
                    >
                      + Aggiungi alla collezione
                    </button>
                    <button
                      type="button"
                      className="ghost"
                      disabled={!info}
                      onClick={() => info && collection.add(info, { foil: true })}
                    >
                      + Foil
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* Carte simili */}
            <h3 className="mini-title">Carte simili</h3>
            {!similar && (
              <button
                type="button"
                className="ghost similar-btn"
                onClick={loadSimilar}
                disabled={simBusy || !full}
              >
                {simBusy
                  ? "Cerco…"
                  : full
                    ? "💡 Suggerisci carte che fanno la stessa cosa"
                    : "Carico il testo della carta…"}
              </button>
            )}
            {simErr && <div className="status-line error">{simErr}</div>}
            {similar && (
              <div className="similar">
                <div className="muted small">
                  {similar.reasons.length
                    ? `Cercate in tutti i colori: ${similar.reasons.join(" + ")}.`
                    : "Non riesco a capire cosa fa questa carta dal suo testo."}
                  {similar.reasons.length > 0 && similar.cards.length === 0 && " Nessuna carta trovata."}
                </div>
                {added && <div className="add-card-ok small">{added}</div>}
                <div className="sim-add-list">
                  {similar.cards.map((c) => (
                    <div key={c.scryfallId ?? c.name} className="sim-add-row">
                      <button type="button" className="sim-open" onClick={() => setOpened(c)}>
                        {c.imageSmallUrl ? (
                          <img src={c.imageSmallUrl} alt="" loading="lazy" />
                        ) : (
                          <span className="acr-noimg" />
                        )}
                        <span className="sim-main">
                          <span className="sr-top">
                            <span className="sr-name">{c.printedName ?? c.name}</span>
                            {c.manaCost && <ManaCost cost={c.manaCost} size={13} />}
                          </span>
                          <span className="muted small">
                            {c.typeLine} · {formatPrice(c)}
                          </span>
                          {similar.why?.[c.name] && (
                            <span className="sim-why">💡 {similar.why[c.name]}</span>
                          )}
                        </span>
                      </button>
                      <span className="sim-btns">
                        {BOARDS.map((b) => (
                          <button
                            key={b}
                            type="button"
                            className="ghost"
                            onClick={() => addSimilar(c, b)}
                            title={`Aggiungi a ${BOARD_LABEL[b]}`}
                          >
                            +{BOARD_LABEL[b]}
                          </button>
                        ))}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Edizione */}
            <h3 className="mini-title">Edizione nel mazzo</h3>
            <p className="muted small" style={{ margin: "0 0 6px" }}>
              Tocca un'edizione per usarla in questo mazzo (cambia immagine e prezzo).
            </p>
            {!printings && <div className="muted small">Carico le stampe…</div>}
            {printings && printings.length > 0 && (
              <div className="print-pick">
                {printings.map((pr) => {
                  const p = bestPrice(pr);
                  const active = pr.scryfallId === entry.id;
                  return (
                    <button
                      key={pr.scryfallId}
                      type="button"
                      className={`print-opt${active ? " active" : ""}`}
                      title={pr.setName}
                      onClick={() => {
                        if (active || !pr.scryfallId) return;
                        decks.changePrinting(deckId, entry.id, board, pr);
                        onMoved(pr.scryfallId, board);
                      }}
                    >
                      {pr.imageSmallUrl ? (
                        <img src={pr.imageSmallUrl} alt="" loading="lazy" />
                      ) : (
                        <span className="acr-noimg" />
                      )}
                      <span className="po-set">
                        {(pr.setCode ?? "").toUpperCase()} #{pr.collectorNumber}
                      </span>
                      <span className="po-price">{p ? formatMoney(p.value, p.currency) : "—"}</span>
                    </button>
                  );
                })}
              </div>
            )}
            {printings && printings.length === 0 && (
              <div className="muted small">Nessuna stampa trovata.</div>
            )}
          </div>
        </div>
      </div>
      {opened && (
        <div onClick={(e) => e.stopPropagation()}>
          <CardDetail card={opened} deckId={deckId} onClose={() => setOpened(null)} />
        </div>
      )}
    </div>
  );
}

// Dettaglio carta: immagine grande, testo, prezzi e stampe/edizioni.

import { useEffect, useRef, useState } from "react";
import { CardInfo } from "../types";
import { cardByFuzzyName, cardById, getPrintings } from "../scryfall";
import { bestPrice, formatMoney, formatPrice } from "../prices";
import { useCollection } from "../collection";
import { useWishlist } from "../wishlist";
import { ManaCost } from "./ManaSymbol";
import { findSimilar, SimilarResult } from "../similar";
import { AddToDeckBox } from "./AddToDeckBox";
import { CardRulings } from "./CardRulings";
import { CardPauper } from "./CardPauper";
import { CardLore } from "./CardLore";
import { useBackClose } from "../backClose";
import { CardFaces, faceSrc, FlipButton, flipClass, useCardFaces } from "./CardFaces";

interface CardDetailProps {
  card: CardInfo;
  onClose: () => void;
  /** Mazzo proposto nel riquadro "Aggiungi al mazzo" (aperto dall'editor). */
  deckId?: string;
  /** Scorrimento tra le carte di un elenco (Collezione): frecce e swipe. */
  nav?: CardNav;
}

export interface CardNav {
  index: number;
  total: number;
  onPrev?: () => void;
  onNext?: () => void;
}

interface StackEntry {
  card: CardInfo;
  /** Suggerimenti già calcolati: restano visibili tornando indietro. */
  similar?: SimilarResult;
  /** True quando si torna a questa scheda da una carta suggerita. */
  returned?: boolean;
}

/**
 * Scheda carta. Tiene una piccola cronologia: aprendo una carta suggerita,
 * "Chiudi" (o "← Torna a…") riporta alla scheda di partenza con i
 * suggerimenti ancora aperti; solo dalla prima scheda si chiude davvero.
 */
export function CardDetail({ card, onClose, deckId, nav }: CardDetailProps) {
  useBackClose(true, onClose);
  const [stack, setStack] = useState<StackEntry[]>([{ card }]);
  useEffect(() => {
    setStack([{ card }]);
  }, [card]);
  const top = stack[stack.length - 1];
  const previous = stack.length > 1 ? stack[stack.length - 2] : undefined;
  const goBack = () =>
    setStack((s) => {
      const rest = s.slice(0, -1);
      rest[rest.length - 1] = { ...rest[rest.length - 1], returned: true };
      return rest;
    });
  // Direzione dell'ultimo passaggio di carta (per l'animazione).
  const [slide, setSlide] = useState<"prev" | "next" | undefined>();
  const go = (dir: "prev" | "next") => {
    const fn = dir === "prev" ? nav?.onPrev : nav?.onNext;
    if (!fn) return;
    setSlide(dir);
    fn();
  };
  return (
    <CardDetailView
      key={`${stack.length}:${top.card.scryfallId ?? top.card.name}`}
      card={top.card}
      deckId={deckId}
      nav={previous ? undefined : nav}
      onGo={go}
      slide={previous ? undefined : slide}
      similar={top.similar}
      returned={top.returned}
      onSimilar={(r) =>
        setStack((s) => s.map((e, i) => (i === s.length - 1 ? { ...e, similar: r } : e)))
      }
      onClose={previous ? goBack : onClose}
      onOpenCard={(c) => setStack((s) => [...s, { card: c }])}
      back={
        previous
          ? { name: previous.card.printedName ?? previous.card.name, go: goBack }
          : undefined
      }
    />
  );
}

interface CardDetailViewProps extends CardDetailProps {
  onOpenCard: (c: CardInfo) => void;
  back?: { name: string; go: () => void };
  similar?: SimilarResult;
  onSimilar: (r: SimilarResult) => void;
  returned?: boolean;
  onGo: (dir: "prev" | "next") => void;
  slide?: "prev" | "next";
}

function CardDetailView({
  card,
  onClose,
  onOpenCard,
  back,
  similar,
  onSimilar,
  returned,
  deckId,
  nav,
  onGo,
  slide,
}: CardDetailViewProps) {
  const [shown, setShown] = useState<CardInfo>(card);
  const [printings, setPrintings] = useState<CardInfo[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);
  // Retro delle bifronti / carta flip girata.
  const faces = useCardFaces(shown);
  const [flipped, setFlipped] = useState(false);
  useEffect(() => setFlipped(false), [shown]);
  const [similarLoading, setSimilarLoading] = useState(false);
  const [similarError, setSimilarError] = useState<string | null>(null);
  const similarRef = useRef<HTMLDivElement>(null);

  // Carta precedente/successiva: frecce della tastiera e scorrimento col dito,
  // solo se il gesto è chiaramente di lato (non disturba lo scroll in verticale).
  useEffect(() => {
    if (!nav) return;
    const onKey = (e: KeyboardEvent) => {
      if (zoomOpen) return;
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      if (e.key === "ArrowLeft") onGo("prev");
      if (e.key === "ArrowRight") onGo("next");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const touch = useRef<{ x: number; y: number; t: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    const p = e.touches[0];
    touch.current = e.touches.length === 1 ? { x: p.clientX, y: p.clientY, t: Date.now() } : null;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touch.current;
    touch.current = null;
    if (!start || !nav || zoomOpen) return;
    const p = e.changedTouches[0];
    const dx = p.clientX - start.x;
    const dy = p.clientY - start.y;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.8 || Date.now() - start.t > 800) return;
    onGo(dx < 0 ? "next" : "prev");
  };

  // Tornando da una carta suggerita, riporta in vista l'elenco dei suggerimenti.
  useEffect(() => {
    if (returned) similarRef.current?.scrollIntoView({ block: "start" });
  }, [returned]);

  async function loadSimilar() {
    setSimilarLoading(true);
    setSimilarError(null);
    try {
      // Dalla Collezione la carta arriva con dati ridotti (senza testo regole
      // né costo): prima si scaricano quelli completi, altrimenti non si
      // capisce cosa fa (Fatal Push dava "Non riesco a capire…").
      let base: CardInfo = shown;
      if (!base.oracleText || !base.manaCost) {
        const full =
          (base.scryfallId ? await cardById(base.scryfallId) : null) ??
          (await cardByFuzzyName(base.name));
        if (full) base = full;
      }
      onSimilar(await findSimilar(base));
    } catch (err) {
      setSimilarError(err instanceof Error ? err.message : String(err));
    } finally {
      setSimilarLoading(false);
    }
  }
  const collection = useCollection();
  const owned = shown.scryfallId ? collection.get(shown.scryfallId) : undefined;
  // Copie della stampa aperta all'inizio: si possono spostare su un'altra edizione.
  // Si può ripetere quante volte si vuole: la stampa di partenza si sceglie tra
  // quelle possedute (all'inizio quella aperta) e resta valida finché ha copie.
  const ownedEntries = collection.entries.filter((e) => e.name === card.name);
  const ownedPrints = new Map<string, number>();
  for (const e of ownedEntries) ownedPrints.set(e.id, e.qty + e.foilQty);
  const [fromId, setFromId] = useState<string | undefined>(card.scryfallId);
  const sources = ownedEntries.filter((e) => e.id !== shown.scryfallId);
  const fromEntry =
    sources.find((e) => e.id === fromId) ?? sources.find((e) => e.id === card.scryfallId) ?? sources[0];
  const wishlist = useWishlist();
  const wishId = shown.scryfallId ?? shown.name.toLowerCase();
  const inWishlist = wishlist.has(wishId);

  useEffect(() => {
    setShown(card);
  }, [card]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setPrintings(null);
    getPrintings(card.name)
      .then((p) => {
        if (!cancelled) setPrintings(p);
      })
      .catch(() => {
        if (!cancelled) setPrintings([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [card.name]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className={`modal${nav ? " deck-sheet" : ""}`}
        onClick={(e) => e.stopPropagation()}
        onTouchStart={nav ? onTouchStart : undefined}
        onTouchEnd={nav ? onTouchEnd : undefined}
        onTouchCancel={() => (touch.current = null)}
      >
        <button
          type="button"
          className="modal-close"
          onClick={onClose}
          aria-label={back ? `Torna a ${back.name}` : "Chiudi"}
        >
          ✕
        </button>
        {nav && nav.total > 1 && (
          <div className="sheet-nav">
            <button
              type="button"
              className="sheet-nav-btn"
              onClick={() => onGo("prev")}
              disabled={!nav.onPrev}
              aria-label="Carta precedente"
              title="Carta precedente (←)"
            >
              ‹
            </button>
            <span className="sheet-nav-pos">
              {nav.index + 1} / {nav.total}
            </span>
            <button
              type="button"
              className="sheet-nav-btn"
              onClick={() => onGo("next")}
              disabled={!nav.onNext}
              aria-label="Carta successiva"
              title="Carta successiva (→)"
            >
              ›
            </button>
          </div>
        )}
        {back && (
          <button type="button" className="link-btn detail-back" onClick={back.go}>
            ← Torna a {back.name}
          </button>
        )}
        <div className={`detail${slide ? ` sheet-slide-${slide}` : ""}`}>
          <div className="detail-img">
            {shown.imageUrl ? (
              <div className="card-face-wrap">
                <button
                  type="button"
                  className="detail-zoom-btn"
                  onClick={() => setZoomOpen(true)}
                  aria-label="Ingrandisci la carta"
                  title="Tocca per ingrandire"
                >
                  <img
                    key={flipped ? "back" : "front"}
                    className={`card-face-img ${flipClass(faces, flipped)}`}
                    src={faceSrc(shown, faces, flipped)}
                    alt={flipped && faces.backName ? faces.backName : shown.name}
                  />
                  <span className="zoom-hint" aria-hidden="true">⤢ Ingrandisci</span>
                </button>
                <FlipButton faces={faces} flipped={flipped} onFlip={() => setFlipped((f) => !f)} />
              </div>
            ) : (
              <div className="no-img">{shown.name}</div>
            )}
          </div>
          <div className="detail-body">
            <h2 style={{ margin: "0 0 2px" }}>{shown.name}</h2>
            <div className="muted small">
              {shown.manaCost && (
                <>
                  <ManaCost cost={shown.manaCost} size={16} />{" "}·{" "}
                </>
              )}
              {shown.typeLine}
            </div>
            {shown.oracleText && (
              <p className="oracle">{shown.oracleText}</p>
            )}

            <div className="price-row">
              <PriceTag label="Prezzo" card={shown} />
              {shown.setName && (
                <span className="badge">
                  {shown.setName}
                  {shown.collectorNumber ? ` #${shown.collectorNumber}` : ""}
                </span>
              )}
              {shown.rarity && <span className="badge">{shown.rarity}</span>}
            </div>

            <div className="collect-box">
              <div className="collect-status">
                In collezione:{" "}
                <strong>{owned?.qty ?? 0}</strong> normali
                {" · "}
                <strong>{owned?.foilQty ?? 0}</strong> foil
              </div>
              <div className="collect-actions">
                <button
                  type="button"
                  className="ghost"
                  onClick={() => collection.add(shown, { foil: false })}
                >
                  + Aggiungi
                </button>
                <button
                  type="button"
                  className="ghost"
                  onClick={() => collection.add(shown, { foil: true })}
                >
                  + Foil
                </button>
                {owned && owned.qty > 0 && (
                  <button
                    type="button"
                    className="ghost"
                    onClick={() =>
                      collection.setQty(owned.id, owned.qty - 1)
                    }
                  >
                    − Normale
                  </button>
                )}
                <button
                  type="button"
                  className={`ghost${inWishlist ? " active" : ""}`}
                  onClick={() => (inWishlist ? wishlist.remove(wishId) : wishlist.add(shown))}
                  title={inWishlist ? "Togli dalla wishlist" : "Aggiungi alla wishlist"}
                >
                  {inWishlist ? "♥ In wishlist" : "♡ Wishlist"}
                </button>
                {owned && owned.foilQty > 0 && (
                  <button
                    type="button"
                    className="ghost"
                    onClick={() =>
                      collection.setFoilQty(owned.id, owned.foilQty - 1)
                    }
                  >
                    − Foil
                  </button>
                )}
              </div>
            </div>

            <AddToDeckBox card={shown} deckId={deckId} />

            {owned && (
              <label className="binder-pick">
                Raccoglitore
                <select
                  value={owned.binder ?? ""}
                  onChange={(e) => collection.setBinder(owned.id, e.target.value || undefined)}
                >
                  <option value="">Nessuno</option>
                  {collection.binders.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {/* Dalla Collezione la carta non ha le legalità: si prendono dalle stampe. */}
            <CardPauper card={shown} legal={(shown.legalities ?? printings?.[0]?.legalities)?.pauper === "legal"} />

            <CardLore card={shown} onClose={onClose} />

            <CardRulings
              name={card.name}
              printedName={card.printedName}
              scryfallId={card.scryfallId}
            />

            <h3 className="mini-title" ref={similarRef}>Carte simili</h3>
            {!similar && (
              <button
                type="button"
                className="ghost similar-btn"
                onClick={loadSimilar}
                disabled={similarLoading}
              >
                {similarLoading ? "Cerco…" : "💡 Suggerisci carte che fanno la stessa cosa"}
              </button>
            )}
            {similarError && <div className="status-line error">{similarError}</div>}
            {similar && (
              <div className="similar">
                <div className="muted small">
                  {similar.reasons.length
                    ? `Cercate in tutti i colori: ${similar.reasons.join(" + ")}.`
                    : "Non riesco a capire cosa fa questa carta dal suo testo."}
                  {similar.reasons.length > 0 && similar.cards.length === 0 && " Nessuna carta trovata."}
                </div>
                {similar.cards.length > 0 && (
                  <div className="search-list similar-list">
                    {similar.cards.map((c) => (
                      <button
                        key={c.scryfallId ?? c.name}
                        type="button"
                        className="search-row compact"
                        onClick={() => onOpenCard(c)}
                      >
                        {c.imageSmallUrl ? (
                          <img src={c.imageSmallUrl} alt="" loading="lazy" />
                        ) : (
                          <div className="no-img small sr-img">{c.name}</div>
                        )}
                        <span className="sr-main">
                          <span className="sr-top">
                            <span className="sr-name">{c.name}</span>
                            {c.manaCost && <ManaCost cost={c.manaCost} size={14} />}
                          </span>
                          <span className="sr-type">{c.typeLine}</span>
                          {similar.why?.[c.name] && (
                            <span className="sim-why">💡 {similar.why[c.name]}</span>
                          )}
                        </span>
                        <span className="sr-price">{formatPrice(c)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {fromEntry && shown.scryfallId && shown.scryfallId !== fromEntry.id && (
              <div className="collect-box move-print">
                <div className="collect-status">
                  Sposta copie da{" "}
                  {sources.length > 1 ? (
                    <select
                      className="atd-select"
                      value={fromEntry.id}
                      onChange={(e) => setFromId(e.target.value)}
                      aria-label="Edizione da cui spostare"
                    >
                      {sources.map((e) => (
                        <option key={e.id} value={e.id}>
                          {(e.setCode ?? "").toUpperCase()} #{e.collectorNumber} ({e.qty + e.foilQty})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <strong>
                      {(fromEntry.setCode ?? "").toUpperCase()} #{fromEntry.collectorNumber}
                    </strong>
                  )}{" "}
                  ({fromEntry.qty} normali · {fromEntry.foilQty} foil) a{" "}
                  <strong>
                    {(shown.setCode ?? "").toUpperCase()} #{shown.collectorNumber}
                  </strong>
                </div>
                <div className="collect-actions">
                  {fromEntry.qty > 0 && (
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => collection.moveToPrinting(fromEntry.id, shown, 1, false)}
                    >
                      ⇄ 1 normale
                    </button>
                  )}
                  {fromEntry.qty > 1 && (
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => collection.moveToPrinting(fromEntry.id, shown, fromEntry.qty, false)}
                    >
                      ⇄ Tutte le normali ({fromEntry.qty})
                    </button>
                  )}
                  {fromEntry.foilQty > 0 && (
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => collection.moveToPrinting(fromEntry.id, shown, 1, true)}
                    >
                      ⇄ 1 foil
                    </button>
                  )}
                </div>
              </div>
            )}

            <h3 className="mini-title">Stampe / edizioni</h3>
            {ownedPrints.size > 0 && (
              <p className="muted small" style={{ margin: "0 0 6px" }}>
                Le edizioni con ✓ sono nella tua collezione. Puoi avere più edizioni della stessa carta.
              </p>
            )}
            {loading && <div className="muted small">Carico le stampe…</div>}
            {printings && printings.length > 0 && (
              <div className="printings">
                {printings.map((pr) => {
                  const p = bestPrice(pr);
                  const active = pr.scryfallId === shown.scryfallId;
                  return (
                    <button
                      key={pr.scryfallId ?? pr.setCode + pr.collectorNumber!}
                      type="button"
                      className={`printing ${active ? "active" : ""}`}
                      onClick={() => setShown(pr)}
                      title={pr.setName}
                    >
                      <span className="set">
                        {(pr.setCode ?? "").toUpperCase()}
                        <span className="muted"> #{pr.collectorNumber}</span>
                      </span>
                      {pr.scryfallId && ownedPrints.has(pr.scryfallId) && (
                        <span className="powned">✓ {ownedPrints.get(pr.scryfallId)}</span>
                      )}
                      <span className="pprice">
                        {p ? formatMoney(p.value, p.currency) : "—"}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            {printings && printings.length === 0 && !loading && (
              <div className="muted small">Nessuna stampa trovata.</div>
            )}
          </div>
        </div>
      </div>
      {zoomOpen && shown.imageUrl && (
        <CardZoom
          src={faceSrc(shown, faces, flipped, true) ?? shown.imageUrl}
          alt={flipped && faces.backName ? faces.backName : shown.name}
          faces={faces}
          flipped={flipped}
          onFlip={() => setFlipped((f) => !f)}
          onClose={() => setZoomOpen(false)}
        />
      )}
    </div>
  );
}

/** Solo la carta a tutto schermo (con retro), per gli elenchi che non aprono la scheda. */
export function CardZoomFor({
  card,
  onClose,
  nav,
}: {
  card: CardInfo;
  onClose: () => void;
  /** Scorrimento tra le carte dell'elenco: dito, pulsanti ‹ › e frecce. */
  nav?: CardNav;
}) {
  const faces = useCardFaces(card);
  const [flipped, setFlipped] = useState(false);
  useEffect(() => setFlipped(false), [card]);
  const src = faceSrc(card, faces, flipped, true) ?? card.imageUrl;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (!src) return null;
  return (
    <CardZoom
      src={src}
      alt={flipped && faces.backName ? faces.backName : card.name}
      faces={faces}
      flipped={flipped}
      onFlip={() => setFlipped((f) => !f)}
      onClose={onClose}
      nav={nav}
      navKey={card.scryfallId ?? card.name}
    />
  );
}

function PriceTag({ label, card }: { label: string; card: CardInfo }) {
  return (
    <span className="price-tag">
      <span className="muted small">{label}</span>
      <strong>{formatPrice(card)}</strong>
    </span>
  );
}


/**
 * Carta a tutto schermo. Tocca per ingrandire il punto toccato (e di nuovo per
 * tornare a vista intera); da ingrandita si scorre col dito per leggere i
 * dettagli. Sul telefono funziona anche il pizzico con due dita.
 */
function CardZoom({
  src,
  alt,
  faces,
  flipped,
  onFlip,
  onClose,
  nav,
  navKey = "",
}: {
  src: string;
  alt: string;
  faces: CardFaces;
  flipped: boolean;
  onFlip: () => void;
  onClose: () => void;
  nav?: CardNav;
  /** Cambia con la carta mostrata: fa ripartire l'animazione. */
  navKey?: string;
}) {
  useBackClose(true, onClose);
  const [zoomed, setZoomed] = useState(false);
  const [slide, setSlide] = useState<"prev" | "next" | undefined>();
  const go = (dir: "prev" | "next") => {
    const fn = dir === "prev" ? nav?.onPrev : nav?.onNext;
    if (!fn) return;
    setZoomed(false);
    setSlide(dir);
    fn();
  };
  useEffect(() => {
    if (!nav) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") go("prev");
      if (e.key === "ArrowRight") go("next");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  // Dito di lato: carta precedente/successiva. Da ingrandita il dito sposta la carta.
  const touch = useRef<{ x: number; y: number; t: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    const p = e.touches[0];
    touch.current = e.touches.length === 1 ? { x: p.clientX, y: p.clientY, t: Date.now() } : null;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touch.current;
    touch.current = null;
    if (!start || zoomed) return;
    const p = e.changedTouches[0];
    const dx = p.clientX - start.x;
    const dy = p.clientY - start.y;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5 || Date.now() - start.t > 800) return;
    go(dx < 0 ? "next" : "prev");
  };
  const many = !!nav && nav.total > 1;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function toggle(e: React.MouseEvent<HTMLImageElement>) {
    e.stopPropagation();
    const img = e.currentTarget;
    const box = img.parentElement as HTMLElement;
    const rect = img.getBoundingClientRect();
    const fx = (e.clientX - rect.left) / rect.width;
    const fy = (e.clientY - rect.top) / rect.height;
    const next = !zoomed;
    setZoomed(next);
    if (next) {
      // Dopo il render ingrandito, porta in vista il punto toccato.
      requestAnimationFrame(() => {
        box.scrollLeft = fx * img.offsetWidth - box.clientWidth / 2;
        box.scrollTop = fy * img.offsetHeight - box.clientHeight / 2;
      });
    }
  }

  return (
    <div
      className="card-zoom"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      role="dialog"
      aria-label={`${alt} ingrandita`}
      onTouchStart={many ? onTouchStart : undefined}
      onTouchEnd={many ? onTouchEnd : undefined}
      onTouchCancel={() => (touch.current = null)}
    >
      <div
        key={navKey}
        className={`card-zoom-box${zoomed ? " zoomed" : ""}${many ? " with-nav" : ""}${slide ? ` sheet-slide-${slide}` : ""}`}
      >
        <img
          key={flipped ? "back" : "front"}
          className={`card-face-img ${flipClass(faces, flipped)}`}
          src={src}
          alt={alt}
          onClick={toggle}
          draggable={false}
        />
      </div>
      <FlipButton faces={faces} flipped={flipped} onFlip={onFlip} className="card-zoom-flip" />
      <button
        type="button"
        className="card-zoom-close"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        aria-label="Chiudi"
      >
        ✕
      </button>
      {many && !zoomed && (
        <>
          <button
            type="button"
            className="card-zoom-nav prev"
            onClick={(e) => {
              e.stopPropagation();
              go("prev");
            }}
            disabled={!nav.onPrev}
            aria-label="Carta precedente"
          >
            ‹
          </button>
          <span className="card-zoom-pos">
            {nav.index + 1} / {nav.total}
          </span>
          <button
            type="button"
            className="card-zoom-nav next"
            onClick={(e) => {
              e.stopPropagation();
              go("next");
            }}
            disabled={!nav.onNext}
            aria-label="Carta successiva"
          >
            ›
          </button>
        </>
      )}
      <div className="card-zoom-hint">
        {zoomed
          ? "Scorri per muoverti · tocca per rimpicciolire"
          : many
            ? "Scorri di lato per cambiare carta · tocca per ingrandire"
            : "Tocca la carta per ingrandire"}
      </div>
    </div>
  );
}

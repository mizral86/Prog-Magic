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
import { CardLore } from "./CardLore";
import { CardFaces, faceSrc, FlipButton, flipClass, useCardFaces } from "./CardFaces";

interface CardDetailProps {
  card: CardInfo;
  onClose: () => void;
  /** Mazzo proposto nel riquadro "Aggiungi al mazzo" (aperto dall'editor). */
  deckId?: string;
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
export function CardDetail({ card, onClose, deckId }: CardDetailProps) {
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
  return (
    <CardDetailView
      key={`${stack.length}:${top.card.scryfallId ?? top.card.name}`}
      card={top.card}
      deckId={deckId}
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
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className="modal-close"
          onClick={onClose}
          aria-label={back ? `Torna a ${back.name}` : "Chiudi"}
        >
          ✕
        </button>
        {back && (
          <button type="button" className="link-btn detail-back" onClick={back.go}>
            ← Torna a {back.name}
          </button>
        )}
        <div className="detail">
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
}: {
  src: string;
  alt: string;
  faces: CardFaces;
  flipped: boolean;
  onFlip: () => void;
  onClose: () => void;
}) {
  const [zoomed, setZoomed] = useState(false);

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
    >
      <div className={`card-zoom-box${zoomed ? " zoomed" : ""}`}>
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
      <div className="card-zoom-hint">
        {zoomed ? "Scorri per muoverti · tocca per rimpicciolire" : "Tocca la carta per ingrandire"}
      </div>
    </div>
  );
}

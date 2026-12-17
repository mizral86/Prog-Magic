// Spazio del comandante in cima alla scheda Carte dei mazzi Commander:
// la carta (o le due carte, con partner) in grande, e la scelta del
// comandante tra le leggendarie del mazzo o con una ricerca.

import { FormEvent, useState } from "react";
import { canBeCommander, deckCommanders, MAX_COMMANDERS, useDecks } from "../decks";
import type { DeckCard, SavedDeck } from "../decks";
import { CardInfo } from "../types";
import { searchCards } from "../scryfall";
import { formatMoney, formatPrice } from "../prices";
import { ManaCost } from "./ManaSymbol";

export function CommanderZone({
  deck,
  onOpen,
}: {
  deck: SavedDeck;
  onOpen: (c: DeckCard) => void;
}) {
  const decks = useDecks();
  const commanders = deckCommanders(deck);
  const [picking, setPicking] = useState(false);
  const canAdd = commanders.length < MAX_COMMANDERS;

  return (
    <section className="cmd-zone">
      <div className="cmd-zone-head">
        <span>👑 {commanders.length > 1 ? "Comandanti" : "Comandante"}</span>
        {commanders.length > 0 && (
          <button type="button" className="link-btn small" onClick={() => setPicking((v) => !v)}>
            {picking ? "Chiudi" : canAdd ? "＋ Partner / cambia" : "Cambia"}
          </button>
        )}
      </div>
      <div className="cmd-slots">
        {commanders.map((c) => (
          <div key={c.id} className="cmd-card">
            <button type="button" className="cmd-img" onClick={() => onOpen(c)} aria-label={`Apri ${c.name}`}>
              {c.imageUrl || c.imageSmallUrl ? (
                <img src={c.imageUrl ?? c.imageSmallUrl} alt={c.name} loading="lazy" />
              ) : (
                <span className="cmd-noimg">{c.name}</span>
              )}
            </button>
            <div className="cmd-info">
              <strong className="cmd-name">{c.printedName ?? c.name}</strong>
              {c.printedName && <span className="muted small">{c.name}</span>}
              {c.manaCost && <ManaCost cost={c.manaCost.split(" // ")[0]} size={16} />}
              <span className="muted small">{c.typeLine}</span>
              {c.prices?.eur != null && <span className="small">{formatMoney(c.prices.eur, "EUR")}</span>}
              <button
                type="button"
                className="ghost small cmd-remove"
                onClick={() => decks.setCommander(deck.id, c.id, "main", false)}
                title="Resta nel mazzo come carta normale"
              >
                ✕ Non è il comandante
              </button>
            </div>
          </div>
        ))}
        {commanders.length === 0 && !picking && (
          <button type="button" className="cmd-empty" onClick={() => setPicking(true)}>
            <span className="cmd-empty-crown" aria-hidden="true">
              👑
            </span>
            <strong>Scegli il comandante</strong>
            <span className="muted small">Una creatura leggendaria del mazzo o da cercare</span>
          </button>
        )}
      </div>
      {picking && <CommanderPicker deck={deck} onDone={() => setPicking(false)} />}
    </section>
  );
}

function CommanderPicker({ deck, onDone }: { deck: SavedDeck; onDone: () => void }) {
  const decks = useDecks();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CardInfo[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Candidate già nel mazzo: leggendarie (creature o sfondi), una per nome.
  const seen = new Set<string>();
  const candidates = deck.cards.filter((c) => {
    if (c.commander || !canBeCommander(c) || seen.has(c.name)) return false;
    seen.add(c.name);
    return true;
  });

  async function search(e?: FormEvent) {
    e?.preventDefault();
    const q = query.trim();
    if (!q) return;
    setBusy(true);
    setError(null);
    try {
      const found = await searchCards(q);
      setResults(found.filter((c) => canBeCommander(c)).slice(0, 20));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel cmd-picker">
      {candidates.length > 0 && (
        <>
          <div className="muted small">Nel mazzo:</div>
          <div className="cmd-chips">
            {candidates.map((c) => (
              <button
                key={`${c.id}-${c.board}`}
                type="button"
                className="ghost cmd-chip"
                onClick={() => {
                  decks.setCommander(deck.id, c.id, c.board, true);
                  onDone();
                }}
              >
                👑 {c.printedName ?? c.name}
              </button>
            ))}
          </div>
        </>
      )}
      <form className="row add-card-form" style={{ marginTop: 8 }} onSubmit={search}>
        <input
          type="search"
          className="deck-name-input"
          style={{ margin: 0 }}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cerca un comandante, anche in italiano…"
          aria-label="Cerca un comandante"
          autoFocus={candidates.length === 0}
        />
        <button className="primary" type="submit" disabled={busy || !query.trim()}>
          {busy ? "Cerco…" : "Cerca"}
        </button>
        <button type="button" className="ghost search-close" onClick={onDone}>
          ✕ Chiudi
        </button>
      </form>
      {error && <div className="status-line error" style={{ marginTop: 8 }}>{error}</div>}
      {results && results.length === 0 && (
        <div className="muted small" style={{ marginTop: 8 }}>
          Nessuna carta che possa essere un comandante.
        </div>
      )}
      {results && results.length > 0 && (
        <div className="add-card-results">
          {results.map((c) => (
            <div key={c.scryfallId ?? c.name} className="add-card-row deck-add-row">
              <span className="acr-open">
                {c.imageSmallUrl ? <img src={c.imageSmallUrl} alt="" loading="lazy" /> : <span className="acr-noimg" />}
                <span className="acr-main">
                  <span className="acr-name">
                    {c.printedName ?? c.name} {c.manaCost && <ManaCost cost={c.manaCost} size={13} />}
                  </span>
                  <span className="muted small">
                    {c.printedName ? `${c.name} · ` : ""}
                    {(c.setCode ?? "").toUpperCase()} · {formatPrice(c)}
                  </span>
                </span>
              </span>
              <span className="dar-btns">
                <button
                  type="button"
                  className="ghost dar-main"
                  onClick={() => {
                    decks.addCommander(deck.id, c);
                    onDone();
                  }}
                >
                  👑 Comandante
                </button>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

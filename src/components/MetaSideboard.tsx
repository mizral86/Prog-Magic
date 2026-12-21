// Nella scheda Carte di un mazzo costruito, sopra la sideboard: "Sideboard dal
// meta". Propone 15 carte nei colori del mazzo contro i mazzi più giocati del
// formato in questo momento (logica in src/metaSideboard.ts).

import { useState } from "react";
import { makeDeckCard, useDecks } from "../decks";
import type { SavedDeck } from "../decks";
import { key } from "../edh";
import { getMetaDetails, useMeta } from "../metagame";
import type { MetaDetails } from "../metagame";
import { loadSidePool, metaSideboard, PLAN_LABEL } from "../metaSideboard";
import type { MetaSideResult } from "../metaSideboard";
import { formatMoney } from "../prices";
import { COLORS } from "../types";
import type { CardInfo, Color } from "../types";
import { CardZoomFor } from "./CardDetail";
import { Thumb } from "./DeckBracketTab";

const META_FORMATS = new Set(["standard", "pioneer", "modern", "pauper", "legacy", "vintage"]);

function deckColors(deck: SavedDeck): Color[] {
  const set = new Set<string>();
  for (const c of deck.cards) if (c.board === "main" && !c.isLand) for (const col of c.colorIdentity ?? []) set.add(col);
  return COLORS.filter((c) => set.has(c));
}

export function MetaSideboard({ deck }: { deck: SavedDeck }) {
  const decks = useDecks();
  const meta = useMeta();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<{ sig: string; meta: MetaDetails; pool: CardInfo[] } | null>(null);
  const [result, setResult] = useState<MetaSideResult | null>(null);
  const [variety, setVariety] = useState(0);
  const [zoom, setZoom] = useState<CardInfo | null>(null);

  if (!META_FORMATS.has(deck.format) || !meta.formats[deck.format]?.details) return null;
  const main = deck.cards.filter((c) => c.board === "main");
  if (main.length === 0) return null;
  const colors = deckColors(deck);
  const sideNow = deck.cards.filter((c) => c.board === "side").reduce((s, c) => s + c.qty, 0);

  async function run(v: number) {
    setError(null);
    try {
      const sig = `${deck.format}|${colors.join("")}`;
      let d = data?.sig === sig ? data : null;
      if (!d) {
        setStep("Leggo i mazzi del meta…");
        const m = await getMetaDetails(deck.format);
        if (!m) throw new Error("Mazzi del meta non disponibili per questo formato, riprova tra poco.");
        const pool = await loadSidePool(deck.format, colors, m, setStep);
        d = { sig, meta: m, pool };
        setData(d);
      }
      setStep("Scelgo le risposte…");
      await new Promise((r) => setTimeout(r, 20));
      const infos = new Map(d.pool.map((c) => [key(c.name), c]));
      const mainKeys = new Set(main.map((c) => key(c.name)));
      setResult(metaSideboard({ format: deck.format, colors, meta: d.meta, pool: d.pool, infos, mainKeys, variety: v }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Dati non disponibili, riprova tra poco.");
    } finally {
      setStep(null);
    }
  }

  function apply(board: "side" | "maybe") {
    if (!result) return;
    const keep = deck.cards.filter((c) => (board === "side" ? c.board !== "side" : true));
    const added = result.picks.map((p) => makeDeckCard(p.card, board, p.qty));
    // Nel Maybe si aggiungono senza doppioni.
    const have = new Set(keep.filter((c) => c.board === board).map((c) => key(c.name)));
    decks.replaceCards(deck.id, [...keep, ...added.filter((c) => !have.has(key(c.name)))]);
    setOpen(false);
    setResult(null);
  }

  const busy = step !== null;
  const total = result ? result.picks.reduce((s, p) => s + p.qty, 0) : 0;
  const price = result ? result.picks.reduce((s, p) => s + (p.card.prices?.eur ?? 0) * p.qty, 0) : 0;

  if (!open)
    return (
      <button
        type="button"
        className="cg-open ms-open"
        onClick={() => {
          setOpen(true);
          if (!result) void run(variety);
        }}
      >
        <span className="cg-open-ico">🛡️</span>
        <span>
          <b>Sideboard dal meta</b>
          <small className="muted">15 carte nei colori del mazzo contro i mazzi più giocati oggi</small>
        </span>
        <span className="cg-open-arrow">›</span>
      </button>
    );

  return (
    <section className="panel ms-panel">
      <div className="ms-head">
        <strong>🛡️ Sideboard dal meta</strong>
        <button type="button" className="ghost" onClick={() => setOpen(false)} aria-label="Chiudi">
          ✕
        </button>
      </div>
      {busy && <p className="muted small">{step}</p>}
      {error && <p className="small cg-error">{error}</p>}
      {result && !busy && (
        <>
          <p className="muted small ms-plans">
            Mazzi più giocati:{" "}
            {result.plans
              .slice(0, 5)
              .map((p) => `${PLAN_LABEL[p.plan]} ${Math.round(Math.min(1, p.share) * 100)}%`)
              .join(", ")}
            .
          </p>
          <div className="ms-list">
            {result.picks.map((p) => (
              <button key={p.card.name} type="button" className="cg-row" onClick={() => setZoom(p.card)} title="Tocca per ingrandire">
                <Thumb card={p.card} w={26} />
                <span className="cg-row-main">
                  <span className="cg-row-name">
                    <b>{p.qty}× </b>
                    {p.card.printedName ?? p.card.name}
                  </span>
                  <small className="muted">{p.why}</small>
                </span>
                <span className="muted small">{p.card.prices?.eur ? formatMoney(p.card.prices.eur * p.qty, "EUR") : ""}</span>
              </button>
            ))}
          </div>
          <p className="muted small">
            {total} carte · {formatMoney(price, "EUR")}
          </p>
          <div className="cg-acts">
            <button type="button" className="primary" onClick={() => apply("side")}>
              {sideNow > 0 ? `Sostituisci la sideboard (${sideNow})` : "Usa come sideboard"}
            </button>
            <button type="button" className="ghost" onClick={() => apply("maybe")}>
              Metti nel Maybe
            </button>
            <button
              type="button"
              className="ghost"
              onClick={() => {
                const v = variety + 1;
                setVariety(v);
                void run(v);
              }}
            >
              🎲 Altra versione
            </button>
          </div>
        </>
      )}
      {zoom && <CardZoomFor card={zoom} onClose={() => setZoom(null)} />}
    </section>
  );
}

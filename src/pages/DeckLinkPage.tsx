// Apre un mazzo condiviso con un link (/mazzo#d=…, vedi src/deckLink.ts):
// mostra cosa contiene e lo salva tra i mazzi dell'utente.

import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { DeckCard, FORMATS, Format, makeDeckCard, useDecks } from "../decks";
import { decodeDeckLink, LinkDeck } from "../deckLink";
import { tr } from "../i18n";
import { CardIdentifier, resolveIdentifiers } from "../scryfall";
import { CardInfo } from "../types";

export default function DeckLinkPage() {
  const loc = useLocation();
  const nav = useNavigate();
  const decks = useDecks();
  const [deck, setDeck] = useState<LinkDeck | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const code = new URLSearchParams(loc.hash.replace(/^#/, "")).get("d");
    if (!code) {
      setDeck(null);
      return;
    }
    decodeDeckLink(code).then(setDeck);
  }, [loc.hash]);

  async function save() {
    if (!deck) return;
    setBusy(true);
    setErr(null);
    try {
      const ids: CardIdentifier[] = deck.cards.map((c) =>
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
      let missing = 0;
      for (const c of deck.cards) {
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
      }
      const format: Format = (FORMATS as readonly string[]).includes(deck.format) ? deck.format : "modern";
      const id = decks.create(deck.name, format);
      decks.replaceCards(id, cards);
      if (missing > 0) decks.setNotes(id, tr(`${missing} carte del link non trovate su Scryfall.`, `${missing} cards from the link were not found on Scryfall.`));
      nav(`/mazzi/${id}`, { replace: true });
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  if (deck === undefined) return <div className="page muted">{tr("Apro il mazzo…", "Opening the deck…")}</div>;
  if (deck === null)
    return (
      <div className="page">
        <h1 className="page-title">{tr("Link non valido", "Invalid link")}</h1>
        <p className="muted">{tr("Questo link non contiene un mazzo leggibile. Chiedi a chi te l'ha mandato di crearne uno nuovo.", "This link has no readable deck. Ask the sender to create a new one.")}</p>
        <button type="button" className="primary" onClick={() => nav("/mazzi")}>
          {tr("Vai ai mazzi", "Go to decks")}
        </button>
      </div>
    );

  const n = (b: string) => deck.cards.filter((c) => c.board === b).reduce((s, c) => s + c.qty, 0);
  return (
    <div className="page dlink">
      <h1 className="page-title">{tr("Mazzo condiviso", "Shared deck")}</h1>
      <div className="panel dlink-card">
        <strong className="dlink-name">{deck.name}</strong>
        <div className="muted small">
          {deck.format.charAt(0).toUpperCase() + deck.format.slice(1)} · Main {n("main")}
          {n("side") ? ` · Side ${n("side")}` : ""}
          {n("maybe") ? ` · Maybe ${n("maybe")}` : ""}
        </div>
        <p className="small">
          {tr(
            "Salvalo tra i tuoi mazzi: poi puoi modificarlo, provarlo e confrontarlo con la tua collezione.",
            "Save it to your decks: then you can edit it, playtest it and compare it with your collection.",
          )}
        </p>
        {err && <div className="status-line error">{err}</div>}
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="primary" onClick={save} disabled={busy}>
            {busy ? tr("Salvo…", "Saving…") : tr("💾 Salva nei miei mazzi", "💾 Save to my decks")}
          </button>
          <button type="button" className="ghost" onClick={() => nav("/mazzi")} disabled={busy}>
            {tr("Annulla", "Cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}

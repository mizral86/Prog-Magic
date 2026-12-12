// Sezione "Mazzi": elenco dei mazzi salvati, creazione, apertura editor.

import { tr } from "../i18n";
import { useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { deckCoverUrl, FORMATS, Format, useDecks } from "../decks";
import { deckStats } from "../deckStats";
import { formatMoney } from "../prices";
import { parseAndResolve } from "../deckIO";
import { DeckEditor } from "../components/DeckEditor";
import { MetaPanel } from "../components/MetaPanel";
import { ManaSymbol } from "../components/ManaSymbol";
import { COLORS } from "../types";
import type { SavedDeck } from "../decks";

const COLOR_NAME: Record<string, string> = {
  W: "Bianco",
  U: "Blu",
  B: "Nero",
  R: "Rosso",
  G: "Verde",
  C: "Incolore",
};

/** Colori del mazzo (WUBRG): quelli delle magie del main. Se il main non ha
 *  magie colorate si guarda l'identità di colore (es. mazzo di sole terre);
 *  un mazzo con carte ma senza colori è incolore. */
function deckColors(d: SavedDeck): string[] {
  const main = d.cards.filter((c) => c.board === "main");
  const found = new Set<string>();
  for (const c of main) if (!c.isLand) for (const col of c.colors ?? []) found.add(col);
  if (found.size === 0)
    for (const c of main) for (const col of c.colorIdentity ?? []) found.add(col);
  const out: string[] = COLORS.filter((c) => found.has(c));
  if (out.length === 0 && main.length > 0) out.push("C");
  return out;
}

const FORMAT_LABEL: Record<Format, string> = {
  standard: "Standard",
  pioneer: "Pioneer",
  modern: "Modern",
  pauper: "Pauper",
  legacy: "Legacy",
  vintage: "Vintage",
  commander: "Commander",
  limited: "Limited",
};

export default function DecksPage() {
  const decks = useDecks();
  // Il mazzo aperto sta nell'indirizzo (/mazzi/<id>): se la pagina si
  // ricarica (es. trascinando giù sul telefono) si resta nello stesso mazzo,
  // e il tasto Indietro del telefono torna all'elenco.
  const { deckId: selected } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const setSelected = (id: string) => navigate(`/mazzi/${id}`, { state: { fromList: true } });
  const backToList = () => {
    if ((location.state as { fromList?: boolean } | null)?.fromList) navigate(-1);
    else navigate("/mazzi", { replace: true });
  };
  const [newFormat, setNewFormat] = useState<Format>("modern");

  if (selected) {
    return <DeckEditor key={selected} deckId={selected} onBack={backToList} />;
  }

  return (
    <div className="page">
      <h1 className="page-title">Mazzi</h1>

      <div className="panel">
        <strong style={{ fontSize: 14 }}>Nuovo mazzo</strong>
        <div className="row" style={{ marginTop: 8, gap: 8 }}>
          <select
            className="deck-name-input"
            style={{ margin: 0, width: "auto" }}
            value={newFormat}
            onChange={(e) => setNewFormat(e.target.value as Format)}
          >
            {FORMATS.map((f) => (
              <option key={f} value={f}>
                {FORMAT_LABEL[f]}
              </option>
            ))}
          </select>
          <button
            className="primary"
            onClick={() => {
              const id = decks.create(tr("Nuovo mazzo", "New deck"), newFormat);
              setSelected(id);
            }}
          >
            + Crea
          </button>
        </div>
      </div>

      {decks.decks.length === 0 ? (
        <div className="coming-soon">
          <div className="cs-emoji">🗂️</div>
          <h2>Nessun mazzo</h2>
          <p className="muted">
            Crea il tuo primo mazzo qui sopra, poi aggiungi carte con la ricerca
            o incollando una lista.
          </p>
        </div>
      ) : (
        FORMATS.filter((f) => decks.decks.some((d) => d.format === f)).map((f) => {
          const group = decks.decks.filter((d) => d.format === f);
          return (
            <div key={f} className="format-group">
              <h2 className="format-heading">
                {FORMAT_LABEL[f]}
                <span className="muted small"> · {group.length}</span>
              </h2>
              <div className="deck-cards">
                {group.map((d) => {
                  const s = deckStats(d);
                  const cover = deckCoverUrl(d);
                  const colors = deckColors(d);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      className="deck-card-item"
                      onClick={() => setSelected(d.id)}
                    >
                      {cover ? (
                        <span
                          className="dci-cover"
                          style={{ backgroundImage: `url(${cover})` }}
                        />
                      ) : (
                        <span className="dci-cover dci-cover--empty">🗂️</span>
                      )}
                      <div className="dci-main">
                        <div className="dci-name">{d.name}</div>
                        {colors.length > 0 && (
                          <div
                            className="dci-colors"
                            aria-label={colors.map((c) => COLOR_NAME[c]).join(", ")}
                          >
                            {colors.map((c) => (
                              <ManaSymbol key={c} sym={c} size={17} title={COLOR_NAME[c]} />
                            ))}
                          </div>
                        )}
                        <div className="muted small">
                          {s.mainCount} main
                          {s.sideCount > 0 && ` · ${s.sideCount} side`}
                        </div>
                      </div>
                      <div className="dci-price">
                        {formatMoney(s.totalPriceEur, "EUR")}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })
      )}

      <MetaPanel
        onCreateDeck={(name, format, deck) => {
          const id = decks.create(name, format);
          setSelected(id);
          if (deck) {
            parseAndResolve(deck)
              .then(({ cards, unresolved }) => {
                decks.replaceCards(id, cards);
                // Le carte non trovate non spariscono in silenzio: le scriviamo
                // nelle note del mazzo (scheda Info), da aggiungere a mano.
                if (unresolved.length) {
                  decks.setNotes(
                    id,
                    tr("Carte non trovate durante l'importazione:", "Cards not found during import:") +
                      "\n" +
                      unresolved.join("\n"),
                  );
                }
              })
              .catch(() => {
                /* import fallito: resta il mazzo vuoto, l'utente riprova */
              });
          }
        }}
      />
    </div>
  );
}

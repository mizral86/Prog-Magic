// Strumenti della Collezione: import di liste (decklist) e browser dei Set.

import { FormEvent, useEffect, useState } from "react";
import { parseDecklist } from "../deckParser";
import {
  resolveCards,
  searchCards,
  resolveIdentifiers,
} from "../scryfall";
import {
  collectionToCSV,
  downloadText,
  importCollectionCSV,
  makeBackup,
  restoreBackup,
} from "../collectionIO";
import { CardInfo } from "../types";
import { useCollection } from "../collection";
import { formatPrice } from "../prices";
import { CardDetail } from "./CardDetail";
import { AdvancedFilters, buildQuery, emptyFilters, Filters } from "./AdvancedFilters";
import { dayKey } from "../priceHistory";
import { useNavigate } from "react-router-dom";

const AUTO_KEY = "pm.prices.lastAuto";

export function CollectionTools() {
  const navigate = useNavigate();
  const collection = useCollection();
  // Con la collezione vuota la ricerca è già aperta: è il primo passo.
  const [searchOpen, setSearchOpen] = useState(() => collection.entries.length === 0);
  const [importOpen, setImportOpen] = useState(false);
  const [csvOpen, setCsvOpen] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshMsg, setRefreshMsg] = useState<string | null>(null);

  // Una volta al giorno i prezzi si aggiornano da soli all'apertura della
  // Collezione, così lo storico per spike e cali si riempie senza pensarci.
  useEffect(() => {
    if (collection.entries.length === 0) return;
    let last: string | null = null;
    try {
      last = localStorage.getItem(AUTO_KEY);
    } catch {
      /* ignora */
    }
    if (last === dayKey()) return;
    try {
      localStorage.setItem(AUTO_KEY, dayKey());
    } catch {
      /* ignora */
    }
    void refreshPrices(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function refreshPrices(auto = false) {
    const ids = collection.entries.map((e) => ({ id: e.id }));
    if (ids.length === 0) {
      if (!auto) setRefreshMsg("La collezione è vuota.");
      return;
    }
    setRefreshing(true);
    setRefreshMsg(null);
    try {
      const cards = await resolveIdentifiers(ids, (done, total) =>
        setRefreshMsg(`Aggiorno i prezzi: ${done} di ${total}…`),
      );
      collection.refreshCards(cards);
      setRefreshMsg(
        auto
          ? `Prezzi di oggi aggiornati in automatico (${cards.length} stampe).`
          : `Prezzi aggiornati (${cards.length} stampe).`,
      );
    } catch (err) {
      setRefreshMsg(
        (auto ? "Aggiornamento automatico dei prezzi non riuscito: " : "") +
          (err instanceof Error ? err.message : String(err)),
      );
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <div className="coll-tools">
      <div className="coll-tool-bar">
        <button
          type="button"
          className={`ghost${searchOpen ? " active" : ""}`}
          onClick={() => setSearchOpen((v) => !v)}
        >
          🔍 Aggiungi carta
        </button>
        <button
          type="button"
          className={`ghost${importOpen ? " active" : ""}`}
          onClick={() => setImportOpen((v) => !v)}
        >
          ＋ Importa lista
        </button>
        <button
          type="button"
          className="ghost"
          onClick={() => navigate("/cerca?tab=set&kind=mine")}
        >
          🗂 Sfoglia i set
        </button>
        <button
          type="button"
          className={`ghost${csvOpen ? " active" : ""}`}
          onClick={() => setCsvOpen((v) => !v)}
        >
          📄 Importa CSV
        </button>
        <button
          type="button"
          className="ghost"
          onClick={() =>
            downloadText(
              "collezione-prog-magic.csv",
              collectionToCSV(collection.entries),
              "text/csv",
            )
          }
          disabled={collection.entries.length === 0}
        >
          ⬇ Esporta CSV
        </button>
        <button
          type="button"
          className={`ghost${backupOpen ? " active" : ""}`}
          onClick={() => setBackupOpen((v) => !v)}
        >
          💾 Backup
        </button>
        <button
          type="button"
          className="ghost"
          onClick={() => refreshPrices()}
          disabled={refreshing}
        >
          {refreshing ? "Aggiorno…" : "↻ Aggiorna prezzi"}
        </button>
      </div>
      {refreshMsg && (
        <div className="muted small" style={{ marginTop: 6 }}>
          {refreshMsg}
        </div>
      )}

      {searchOpen && <AddCardPanel />}
      {csvOpen && <CsvPanel />}
      {backupOpen && <BackupPanel />}
      {importOpen && <ImportPanel />}
    </div>
  );
}

// --- Aggiunta di carte singole con una ricerca ------------------------------

function AddCardPanel() {
  const collection = useCollection();
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<CardInfo[] | null>(null);
  const [selected, setSelected] = useState<CardInfo | null>(null);
  const [lastAdded, setLastAdded] = useState<string | null>(null);
  // Ricerca avanzata: gli stessi filtri della pagina Cerca.
  const [advanced, setAdvanced] = useState(false);
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const composed = advanced ? buildQuery(q, filters) : q.trim();

  async function search(e?: FormEvent) {
    e?.preventDefault();
    const query = composed;
    if (!query) return;
    setBusy(true);
    setError(null);
    try {
      const r = await searchCards(query);
      setResults(r.slice(0, advanced ? 60 : 30));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setResults(null);
    } finally {
      setBusy(false);
    }
  }

  function add(card: CardInfo, foil: boolean) {
    collection.add(card, { foil });
    setLastAdded(`${card.printedName ?? card.name}${foil ? " (foil)" : ""}`);
  }

  return (
    <div className="tool-panel add-card-panel">
      <form className="row add-card-form" onSubmit={search}>
        <input
          autoFocus
          className="deck-name-input"
          style={{ margin: 0 }}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Nome della carta, anche in italiano…"
          aria-label="Cerca una carta da aggiungere"
        />
        <button type="submit" className="primary" disabled={busy || !composed}>
          {busy ? "Cerco…" : "Cerca"}
        </button>
      </form>
      <div className="search-tools add-card-adv">
        <button
          type="button"
          className="link-btn"
          onClick={() => setAdvanced((v) => !v)}
          aria-expanded={advanced}
        >
          {advanced ? "▾ Ricerca avanzata" : "▸ Ricerca avanzata"}
        </button>
      </div>
      {advanced && (
        <form onSubmit={search}>
          <AdvancedFilters filters={filters} setFilters={setFilters} composed={composed} />
          <button className="primary adv-search-btn" type="submit" disabled={busy || !composed}>
            {busy ? "Cerco…" : "Cerca con i filtri"}
          </button>
        </form>
      )}
      <p className="muted small" style={{ margin: "6px 0 0" }}>
        <strong>+1</strong> aggiunge la stampa mostrata. Tocca la carta per scegliere
        un'altra edizione.
      </p>
      {error && <div className="status-line error" style={{ marginTop: 8 }}>{error}</div>}
      {lastAdded && <div className="add-card-ok small">✓ Aggiunta: {lastAdded}</div>}
      {results && results.length === 0 && (
        <div className="muted small" style={{ marginTop: 8 }}>
          Nessuna carta trovata.
        </div>
      )}
      {results && results.length > 0 && (
        <div className="add-card-results">
          {results.map((c) => {
            const owned = c.scryfallId ? collection.get(c.scryfallId) : undefined;
            const n = owned ? owned.qty + owned.foilQty : 0;
            return (
              <div key={c.scryfallId ?? c.name} className="add-card-row">
                <button type="button" className="acr-open" onClick={() => setSelected(c)}>
                  {c.imageSmallUrl ? (
                    <img src={c.imageSmallUrl} alt="" loading="lazy" />
                  ) : (
                    <span className="acr-noimg" />
                  )}
                  <span className="acr-main">
                    <span className="acr-name">{c.printedName ?? c.name}</span>
                    <span className="muted small">
                      {(c.setCode ?? "").toUpperCase()}
                      {c.collectorNumber ? ` #${c.collectorNumber}` : ""} · {formatPrice(c)}
                      {n > 0 && ` · ne hai ${n}`}
                    </span>
                  </span>
                </button>
                <button type="button" className="ghost" onClick={() => add(c, false)}>
                  +1
                </button>
                <button type="button" className="ghost" onClick={() => add(c, true)}>
                  +Foil
                </button>
              </div>
            );
          })}
        </div>
      )}
      {selected && <CardDetail card={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

// --- Import di una lista incollata ------------------------------------------

function ImportPanel() {
  const collection = useCollection();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function doImport() {
    const parsed = parseDecklist(text);
    const lines = [...parsed.main, ...parsed.side];
    if (lines.length === 0) {
      setMsg("Nessuna carta riconosciuta nel testo.");
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const { cards, notFound } = await resolveCards(lines.map((l) => l.name));
      let added = 0;
      for (const l of lines) {
        const card = cards.get(l.name.toLowerCase());
        if (card) {
          collection.add(card, { qty: l.quantity });
          added += l.quantity;
        }
      }
      const miss =
        notFound.length > 0
          ? ` · ${notFound.length} non trovate: ${notFound
              .slice(0, 4)
              .join(", ")}${notFound.length > 4 ? "…" : ""}`
          : "";
      setMsg(`Aggiunte ${added} copie alla collezione${miss}`);
      if (added > 0) setText("");
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="tool-panel">
      <p className="muted small" style={{ margin: "0 0 8px" }}>
        Incolla una decklist (formato Arena/MTGO o testo semplice). Le quantità
        vengono sommate; sideboard incluso.
      </p>
      <textarea
        className="import-area"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={"4 Lightning Bolt\n2 Ragavan, Nimble Pilferer\n1 Fulmine"}
        rows={7}
      />
      <div className="row" style={{ gap: 8, marginTop: 8, alignItems: "center" }}>
        <button
          type="button"
          className="primary"
          onClick={doImport}
          disabled={busy || !text.trim()}
        >
          {busy ? "Importazione…" : "Importa"}
        </button>
        {msg && <span className="muted small">{msg}</span>}
      </div>
    </div>
  );
}

// --- Import CSV (anche esportato da altre app) ------------------------------

function CsvPanel() {
  const collection = useCollection();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setMsg("Leggo il file…");
    try {
      const res = await importCollectionCSV(await file.text(), setMsg);
      for (const it of res.items) collection.add(it.card, { qty: it.qty, foil: it.foil });
      const miss =
        res.missing.length > 0
          ? ` · ${res.missing.length} righe non riconosciute: ${res.missing
              .slice(0, 4)
              .join(", ")}${res.missing.length > 4 ? "…" : ""}`
          : "";
      setMsg(`Aggiunte ${res.copies} copie alla collezione${miss}`);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="tool-panel">
      <p className="muted small" style={{ margin: "0 0 8px" }}>
        Carica un CSV esportato da un'altra app di collezione (per esempio
        ManaBox) o da un foglio di calcolo. Servono le colonne{" "}
        <strong>Scryfall ID</strong>, oppure <strong>Name</strong> con{" "}
        <strong>Set code</strong> e <strong>Collector number</strong>. Le colonne{" "}
        <strong>Quantity</strong> e <strong>Foil</strong> sono lette se ci sono.
        Le quantità vengono sommate a quelle che hai già.
      </p>
      <input
        type="file"
        accept=".csv,text/csv"
        disabled={busy}
        onChange={(e) => onFile(e.target.files?.[0])}
      />
      {msg && (
        <div className="muted small" style={{ marginTop: 8 }}>
          {msg}
        </div>
      )}
    </div>
  );
}

// --- Backup e ripristino ------------------------------------------------------

function BackupPanel() {
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setPending(await file.text());
    setMsg(null);
  }

  function confirmRestore() {
    if (!pending) return;
    try {
      restoreBackup(pending);
      location.reload();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
      setPending(null);
    }
  }

  return (
    <div className="tool-panel">
      <p className="muted small" style={{ margin: "0 0 8px" }}>
        Collezione e mazzi restano solo in questo browser. Scarica un backup ogni
        tanto, oppure usalo per spostare tutto su un altro dispositivo.
      </p>
      <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button
          type="button"
          className="primary"
          onClick={() =>
            downloadText(
              `prog-magic-backup-${new Date().toISOString().slice(0, 10)}.json`,
              makeBackup(),
              "application/json",
            )
          }
        >
          Scarica backup
        </button>
        <label className="ghost-file">
          Ripristina da file…
          <input
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => onFile(e.target.files?.[0])}
          />
        </label>
      </div>
      {pending && (
        <div className="row" style={{ gap: 8, marginTop: 10, alignItems: "center", flexWrap: "wrap" }}>
          <span className="small">
            Il ripristino sostituisce collezione e mazzi attuali.
          </span>
          <button type="button" className="primary" onClick={confirmRestore}>
            Ripristina
          </button>
          <button type="button" className="ghost" onClick={() => setPending(null)}>
            Annulla
          </button>
        </div>
      )}
      {msg && <div className="status-line error">{msg}</div>}
    </div>
  );
}


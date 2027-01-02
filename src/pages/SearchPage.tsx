// Sezione "Cerca": ricerca carte su Scryfall con prezzi, filtri avanzati e dettaglio.

import FanNotice from "../components/FanNotice";
import storiaIco from "../assets/icone/storia.webp";
import capitoloIco from "../assets/icone/capitolo.webp";
import storiaIcoLight from "../assets/icone/storia-light.webp";
import capitoloIcoLight from "../assets/icone/capitolo-light.webp";
import { FormEvent, lazy, Suspense, useMemo, useState } from "react";
const SetsBrowser = lazy(() => import("../components/SetsBrowser").then((m) => ({ default: m.SetsBrowser })));
const PauperBrowser = lazy(() => import("../components/PauperBrowser").then((m) => ({ default: m.PauperBrowser })));
import { useNavigate, useSearchParams } from "react-router-dom";
import { tr } from "../i18n";
import { ManaCost } from "../components/ManaSymbol";
import { searchCards, SortOrder } from "../scryfall";
import { CardInfo } from "../types";
import { formatPrice } from "../prices";
import { CardDetail } from "../components/CardDetail";
import { AdvancedFilters, buildQuery, emptyFilters, Filters, SORTS } from "../components/AdvancedFilters";


/** Invito alla Storia del Multiverso sotto la ricerca, finché non si cerca niente. */
function LoreTeaser() {
  const navigate = useNavigate();
  const open = (target: string) => navigate(`/gioca?storia=${encodeURIComponent(target)}`);
  return (
    <div className="lore-teaser">
      <button type="button" className="card-lore-link wide" onClick={() => open("home")}>
        <img className="lore-tile only-dark" src={storiaIco} alt="" width={48} height={48} />
        <img className="lore-tile only-light" src={storiaIcoLight} alt="" width={48} height={48} />
        <span>
          <b>{tr("La storia del Multiverso", "The story of the Multiverse")}</b>
          <span className="muted small">
            {tr("Piani, planeswalker e saghe dietro le tue carte", "Planes, planeswalkers and sagas behind your cards")}
          </span>
        </span>
        <i className="lore-chev" aria-hidden="true">›</i>
      </button>
      <button type="button" className="card-lore-link wide" onClick={() => open("saga:frattura")}>
        <img className="lore-tile only-dark" src={capitoloIco} alt="" width={48} height={48} />
        <img className="lore-tile only-light" src={capitoloIcoLight} alt="" width={48} height={48} />
        <span>
          <b>{tr("Ultimo capitolo: La frattura della realtà", "Latest chapter: Reality Fracture")}</b>
          <span className="muted small">{tr("Il piano segreto di Jace (2026)", "Jace's secret plan (2026)")}</span>
        </span>
        <i className="lore-chev" aria-hidden="true">›</i>
      </button>
    </div>
  );
}

type Tab = "cards" | "sets" | "pauper";

/** Schede Carte | Set | Pauper in cima a Cerca (la scelta sta nell'URL: ?tab=set). */
function SearchTabs({ tab, onTab }: { tab: Tab; onTab: (t: Tab) => void }) {
  return (
    <div className="search-tabs" role="tablist">
      <button type="button" role="tab" aria-selected={tab === "cards"} className={tab === "cards" ? "on" : ""} onClick={() => onTab("cards")}>
        <span className="st-mask st-mask--carte" aria-hidden="true" /> {tr("Carte", "Cards")}
      </button>
      <button type="button" role="tab" aria-selected={tab === "sets"} className={tab === "sets" ? "on" : ""} onClick={() => onTab("sets")}>
        <span className="st-mask st-mask--set" aria-hidden="true" /> Set
      </button>
      <button type="button" role="tab" aria-selected={tab === "pauper"} className={tab === "pauper" ? "on" : ""} onClick={() => onTab("pauper")}>
        <i className="pp-dot" aria-hidden="true">P</i> Pauper
      </button>
    </div>
  );
}

export default function SearchPage() {
  const [params, setParams] = useSearchParams();
  const tabParam = params.get("tab");
  const tab: Tab = tabParam === "set" ? "sets" : tabParam === "pauper" ? "pauper" : "cards";
  const setTab = (t: Tab) => setParams(t === "sets" ? { tab: "set" } : t === "pauper" ? { tab: "pauper" } : {});
  const [query, setQuery] = useState("");
  const [advanced, setAdvanced] = useState(false);
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [order, setOrder] = useState<SortOrder>("relevance");

  const [results, setResults] = useState<CardInfo[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<CardInfo | null>(null);
  const [lastQuery, setLastQuery] = useState("");
  // Vista dei risultati: lista (predefinita) o griglia di immagini.
  const [view, setViewState] = useState<"list" | "grid">(() => {
    try {
      return localStorage.getItem("pm.searchView") === "grid" ? "grid" : "list";
    } catch {
      return "list";
    }
  });
  const setView = (v: "list" | "grid") => {
    setViewState(v);
    try {
      localStorage.setItem("pm.searchView", v);
    } catch {
      /* ignora */
    }
  };

  const composed = useMemo(
    () => (advanced ? buildQuery(query, filters) : query.trim()),
    [advanced, query, filters],
  );


  async function doSearch(e?: FormEvent) {
    e?.preventDefault();
    const q = composed.trim();
    if (!q) return;
    setLoading(true);
    setError(null);
    setLastQuery(q);
    try {
      const r = await searchCards(q, { order });
      setResults(r);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setResults(null);
    } finally {
      setLoading(false);
    }
  }

  if (tab === "sets")
    return (
      <div className="page">
        <h1 className="page-title">{tr("Cerca set", "Search sets")}</h1>
        <SearchTabs tab={tab} onTab={setTab} />
        <Suspense fallback={<div className="muted small">…</div>}>
          <SetsBrowser />
        </Suspense>
        <FanNotice />
      </div>
    );

  if (tab === "pauper")
    return (
      <div className="page">
        <h1 className="page-title">{tr("Potenziale Pauper", "Pauper potential")}</h1>
        <SearchTabs tab={tab} onTab={setTab} />
        <Suspense fallback={<div className="muted small">…</div>}>
          <PauperBrowser />
        </Suspense>
        <FanNotice />
      </div>
    );

  return (
    <div className="page">
      {results === null && !loading && (
        <div className="hero-banner" aria-hidden="true">
          <img className="only-light" loading="lazy" src={`${import.meta.env.BASE_URL}menga-banner-light.webp`} alt="" />
          <img className="only-dark" loading="lazy" src={`${import.meta.env.BASE_URL}menga-banner-dark.webp`} alt="" />
        </div>
      )}
      <h1 className="page-title">Cerca carte</h1>
      <SearchTabs tab={tab} onTab={setTab} />
      <form className="search-bar" onSubmit={doSearch}>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Nome carta (es. Fulmine o Lightning Bolt)"
        />
        <button className="primary" type="submit" disabled={loading}>
          {loading ? "…" : "Cerca"}
        </button>
      </form>

      <div className="search-tools">
        <button
          type="button"
          className="link-btn"
          onClick={() => setAdvanced((v) => !v)}
          aria-expanded={advanced}
        >
          {advanced ? "▾ Ricerca avanzata" : "▸ Ricerca avanzata"}
        </button>
        <label className="field">
          Ordina
          <select
            value={order}
            onChange={(e) => setOrder(e.target.value as SortOrder)}
          >
            {SORTS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {results === null && !loading && !advanced && <LoreTeaser />}

      {advanced && (
        <AdvancedFilters filters={filters} setFilters={setFilters} composed={composed} />
      )}

      {error && (
        <div className="status-line error" style={{ marginTop: 12 }}>
          {error}
        </div>
      )}

      {results && (
        <div className="results-head">
          <span className="muted small">{results.length} risultati</span>
          {results.length > 0 && (
            <span className="view-toggle" role="group" aria-label="Vista">
              <button type="button" aria-pressed={view === "list"} onClick={() => setView("list")}>
                Lista
              </button>
              <button type="button" aria-pressed={view === "grid"} onClick={() => setView("grid")}>
                Griglia
              </button>
            </span>
          )}
        </div>
      )}

      {view === "list" ? (
        <div className="search-list">
          {results?.map((c) => (
            <button
              key={c.scryfallId ?? c.name}
              type="button"
              className="search-row"
              onClick={() => setSelected(c)}
            >
              {c.imageSmallUrl ? (
                <img src={c.imageSmallUrl} alt="" loading="lazy" />
              ) : (
                <div className="no-img small sr-img">{c.name}</div>
              )}
              <span className="sr-main">
                <span className="sr-top">
                  <span className="sr-name">{c.printedName ?? c.name}</span>
                  {c.manaCost && <ManaCost cost={c.manaCost} size={16} />}
                </span>
                {c.printedName && <span className="sr-sub">{c.name}</span>}
                <span className="sr-type">{c.typeLine}</span>
              </span>
              <span className="sr-price">{formatPrice(c)}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="card-grid">
          {results?.map((c) => (
            <button
              key={c.scryfallId ?? c.name}
              type="button"
              className="card-cell"
              onClick={() => setSelected(c)}
            >
              {c.imageSmallUrl ? (
                <img src={c.imageSmallUrl} alt={c.name} loading="lazy" />
              ) : (
                <div className="no-img small">{c.name}</div>
              )}
              <span className="card-cell-price">{formatPrice(c)}</span>
            </button>
          ))}
        </div>
      )}

      {results && results.length === 0 && !loading && (
        <div className="muted" style={{ marginTop: 16 }}>
          Nessun risultato per <span className="mono">{lastQuery}</span>.
        </div>
      )}

      {selected && (
        <CardDetail card={selected} onClose={() => setSelected(null)} />
      )}

      <FanNotice />
    </div>
  );
}

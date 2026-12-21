// Sezione "Mazzi": elenco dei mazzi salvati, creazione, apertura editor.

import { ArtCredit } from "../components/ArtCredit";
import { useBackClose } from "../backClose";
import { tr } from "../i18n";
import { useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { deckCoverUrl, FORMATS, Format, useDecks } from "../decks";
import { deckStats } from "../deckStats";
import { formatMoney } from "../prices";
import { DeckEditor } from "../components/DeckEditor";
import { MetaPanel } from "../components/MetaPanel";
import { ColorPips, pctLabel, TierBadge } from "../components/MetaBits";
import { consensusList, listText, tierOf, useMetaDetails } from "../metagame";
import { useCreateDeckFromList } from "../metaDeck";
import { useSessionState } from "../sessionState";
import { CommanderGenerator } from "../components/CommanderGenerator";
import { ConstructedGenerator } from "../components/ConstructedGenerator";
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

const GEN_KEY = "mm.cmdGen";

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
  const [tab, setTab] = useSessionState<DecksTab>(TAB_KEY, "mine");
  // Generatore aperto ("1" = Commander, "con" = costruito): resta aperto se la pagina si ricarica.
  const [genOpen, setGenOpenState] = useState<null | "cmd" | "con">(() => {
    try {
      const v = sessionStorage.getItem(GEN_KEY);
      return v === "1" ? "cmd" : v === "con" ? "con" : null;
    } catch {
      return null;
    }
  });
  const setGenOpen = (which: null | "cmd" | "con") => {
    setGenOpenState(which);
    try {
      if (which) sessionStorage.setItem(GEN_KEY, which === "cmd" ? "1" : "con");
      else sessionStorage.removeItem(GEN_KEY);
    } catch {
      /* ignora */
    }
  };

  useBackClose(!!genOpen && !selected, () => setGenOpen(null));

  if (selected) {
    return <DeckEditor key={selected} deckId={selected} onBack={backToList} />;
  }
  if (genOpen) {
    const Gen = genOpen === "cmd" ? CommanderGenerator : ConstructedGenerator;
    return (
      <Gen
        onClose={() => setGenOpen(null)}
        onSaved={(id) => {
          setGenOpen(null);
          setSelected(id);
        }}
      />
    );
  }

  return (
    <div className="page">
      <h1 className="page-title">Mazzi</h1>

      <nav className="mz-tabs" role="tablist">
        {(
          [
            ["mine", tr("I miei mazzi", "My decks")],
            ["create", tr("Crea", "Create")],
            ["meta", "Meta"],
          ] as [DecksTab, string][]
        ).map(([t, label]) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={`mz-tab${tab === t ? " on" : ""}`} onClick={() => setTab(t)}>
            {label}
          </button>
        ))}
      </nav>

      {tab === "mine" && <MyDecks onOpen={setSelected} onCreate={() => setTab("create")} />}
      {tab === "create" && (
        <CreateDeck
          format={newFormat}
          setFormat={setNewFormat}
          onEmpty={() => setSelected(decks.create(tr("Nuovo mazzo", "New deck"), newFormat))}
          onGen={setGenOpen}
          onMeta={() => setTab("meta")}
        />
      )}
      {tab === "meta" && <MetaPanel embedded />}
    </div>
  );
}

type DecksTab = "mine" | "create" | "meta";
const TAB_KEY = "mm.decksTab";
type SortKey = "recent" | "name" | "price";

/** Scheda "I miei mazzi": ricerca, filtro per formato, ordine e griglia di copertine. */
function MyDecks({ onOpen, onCreate }: { onOpen: (id: string) => void; onCreate: () => void }) {
  const decks = useDecks();
  const [q, setQ] = useSessionState("mm.decksQ", "");
  const [fmt, setFmt] = useSessionState<Format | "all">("mm.decksFmt", "all");
  const [sort, setSort] = useSessionState<SortKey>("mm.decksSort", "recent");

  if (decks.decks.length === 0)
    return (
      <div className="coming-soon">
        <div className="cs-emoji">🗂️</div>
        <h2>Nessun mazzo</h2>
        <p className="muted">Crea il tuo primo mazzo: vuoto, da una lista incollata, generato o da un mazzo del meta.</p>
        <button type="button" className="primary" onClick={onCreate}>
          ＋ Crea un mazzo
        </button>
      </div>
    );

  const formats = FORMATS.filter((f) => decks.decks.some((d) => d.format === f));
  const activeFmt = fmt !== "all" && formats.includes(fmt) ? fmt : "all";
  const needle = q.trim().toLowerCase();
  const stats = new Map(decks.decks.map((d) => [d.id, deckStats(d)]));
  const shown = decks.decks
    .filter((d) => activeFmt === "all" || d.format === activeFmt)
    .filter((d) => !needle || d.name.toLowerCase().includes(needle) || d.cards.some((c) => c.name.toLowerCase().includes(needle) || (c.printedName ?? "").toLowerCase().includes(needle)))
    .sort((a, b) =>
      sort === "name"
        ? a.name.localeCompare(b.name)
        : sort === "price"
          ? (stats.get(b.id)?.totalPriceEur ?? 0) - (stats.get(a.id)?.totalPriceEur ?? 0)
          : b.updatedAt - a.updatedAt,
    );

  return (
    <>
      <div className="mz-search">
        <input
          className="deck-name-input"
          type="search"
          placeholder={tr("Cerca un mazzo o una carta…", "Search a deck or a card…")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select className="deck-name-input" value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Ordina">
          <option value="recent">Recenti</option>
          <option value="name">Nome</option>
          <option value="price">Prezzo</option>
        </select>
      </div>
      {formats.length > 1 && (
        <div className="mz-chips">
          <button type="button" className={`chip toggle${activeFmt === "all" ? " on" : ""}`} onClick={() => setFmt("all")}>
            Tutti {decks.decks.length}
          </button>
          {formats.map((f) => (
            <button key={f} type="button" className={`chip toggle${activeFmt === f ? " on" : ""}`} onClick={() => setFmt(f)}>
              {FORMAT_LABEL[f]} {decks.decks.filter((d) => d.format === f).length}
            </button>
          ))}
        </div>
      )}
      {shown.length === 0 && <p className="muted small">Nessun mazzo trovato.</p>}
      <div className="mz-grid">
        {shown.map((d) => {
          const s = stats.get(d.id)!;
          const cover = deckCoverUrl(d);
          const colors = deckColors(d);
          const target = d.format === "commander" ? 100 : d.format === "limited" ? 40 : 60;
          return (
            <button key={d.id} type="button" className="mz-tile" onClick={() => onOpen(d.id)}>
              <span className={`mz-cover${cover ? "" : " mz-cover--empty"}`} style={cover ? { backgroundImage: `url(${cover})` } : undefined}>
                {!cover && <span aria-hidden>🗂️</span>}
                <span className="mz-fmt">{FORMAT_LABEL[d.format]}</span>
                <span className="mz-price">{formatMoney(s.totalPriceEur, "EUR")}</span>
              </span>
              <span className="mz-body">
                <b className="mz-name">{d.name}</b>
                <span className="mz-meta">
                  {colors.length > 0 && (
                    <span className="mz-pips" aria-label={colors.map((c) => COLOR_NAME[c]).join(", ")}>
                      {colors.map((c) => (
                        <ManaSymbol key={c} sym={c} size={15} title={COLOR_NAME[c]} />
                      ))}
                    </span>
                  )}
                  <span className={s.mainCount < target ? "mz-count warn" : "mz-count"}>
                    {s.mainCount}
                    {s.sideCount > 0 && ` · side ${s.sideCount}`}
                  </span>
                </span>
              </span>
            </button>
          );
        })}
      </div>
      <ArtCredit lead={tr("Copertine:", "Covers:")} sources={decks.decks.map((d) => deckCoverUrl(d))} />
    </>
  );
}

/** Scheda "Crea": tutti i modi di creare un mazzo. */
function CreateDeck({
  format,
  setFormat,
  onEmpty,
  onGen,
  onMeta,
}: {
  format: Format;
  setFormat: (f: Format) => void;
  onEmpty: () => void;
  onGen: (which: "cmd" | "con") => void;
  onMeta: () => void;
}) {
  const [mode, setMode] = useSessionState<"none" | "empty" | "paste">("mm.decksCreate", "none");
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const createFromList = useCreateDeckFromList();
  const metaFormat: Format = format === "limited" || format === "commander" ? "modern" : format;
  const details = useMetaDetails(metaFormat);
  const top = details.status === "ok" ? [...details.data.archetypes].sort((a, b) => b.share - a.share).slice(0, 4) : [];

  const formatSelect = (
    <select className="deck-name-input mz-fmt-sel" value={format} onChange={(e) => setFormat(e.target.value as Format)} aria-label="Formato">
      {FORMATS.map((f) => (
        <option key={f} value={f}>
          {FORMAT_LABEL[f]}
        </option>
      ))}
    </select>
  );

  return (
    <>
      <div className="mz-opts">
        <button type="button" className={`mz-opt${mode === "empty" ? " on" : ""}`} onClick={() => setMode(mode === "empty" ? "none" : "empty")}>
          <span className="mz-opt-ico">📄</span>
          <b>Mazzo vuoto</b>
          <small>Scegli il formato e aggiungi le carte</small>
        </button>
        <button type="button" className={`mz-opt${mode === "paste" ? " on" : ""}`} onClick={() => setMode(mode === "paste" ? "none" : "paste")}>
          <span className="mz-opt-ico">📋</span>
          <b>Incolla una lista</b>
          <small>Da Arena, MTGO, Moxfield…</small>
        </button>
        <button type="button" className="mz-opt hi" onClick={() => onGen("con")}>
          <span className="mz-opt-ico">🃏</span>
          <b>Genera costruito</b>
          <small>Formato, archetipi, colori e carte: 60 + side</small>
        </button>
        <button type="button" className="mz-opt hi" onClick={() => onGen("cmd")}>
          <span className="mz-opt-ico">✨</span>
          <b>Genera Commander</b>
          <small>Comandante e Bracket: 100 carte</small>
        </button>
      </div>

      {mode === "empty" && (
        <div className="panel mz-form">
          <div className="row" style={{ gap: 8 }}>
            {formatSelect}
            <button type="button" className="primary" onClick={onEmpty}>
              + Crea
            </button>
          </div>
        </div>
      )}
      {mode === "paste" && (
        <div className="panel mz-form">
          <input className="deck-name-input" placeholder="Nome del mazzo" value={name} onChange={(e) => setName(e.target.value)} />
          <textarea
            className="deck-name-input mz-paste"
            placeholder={"4 Lightning Bolt\n4 Ragavan, Nimble Pilferer\n…\n\nSideboard\n2 Blood Moon"}
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={7}
          />
          <div className="row" style={{ gap: 8 }}>
            {formatSelect}
            <button
              type="button"
              className="primary"
              disabled={!text.trim()}
              onClick={() => {
                createFromList(name.trim() || tr("Mazzo importato", "Imported deck"), format, text);
                setMode("none");
              }}
            >
              Importa
            </button>
          </div>
        </div>
      )}

      <div className="mz-lbl">
        <span>Parti da un mazzo del meta · {FORMAT_LABEL[metaFormat]}</span>
        <button type="button" className="link-btn" onClick={onMeta}>
          Tutto il meta ›
        </button>
      </div>
      {details.status === "loading" && <p className="muted small">Carico il meta…</p>}
      {details.status === "error" && <p className="muted small">Meta non disponibile (sei offline?).</p>}
      <div className="mz-meta-list">
        {top.map((a) => (
          <div key={a.name} className="mz-meta-row">
            <TierBadge tier={tierOf(a)} />
            <span className="mz-meta-main">
              <b>{a.name}</b>
              <small className="muted">
                <ColorPips colors={a.colors} /> {pctLabel(a.share)} del meta
              </small>
            </span>
            <button type="button" className="ghost" onClick={() => createFromList(a.name, metaFormat, listText(consensusList(a)))}>
              + Crea
            </button>
          </div>
        ))}
      </div>
    </>
  );
}

// Pannello "Meta" nella pagina Mazzi: archetipi più giocati per formato con
// tier, quota e il suo andamento, vittorie nei tornei e radar (in crescita /
// in calo). Ogni archetipo apre la sua pagina (MetaArchetypePage). Se le
// statistiche non sono disponibili (Commander, offline) resta l'elenco
// semplice con "+ Crea mazzo".

import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { CONSTRUCTED_FORMATS, Format } from "../decks";
import {
  archetypePath,
  checkMetaUpdate,
  EDHREC_URL,
  goldfishUrl,
  MetaArchetypeStats,
  MetaDetails,
  metaList,
  mtgtop8Url,
  shareDelta,
  tierOf,
  useMeta,
  useMetaDetails,
} from "../metagame";
import { useCreateDeckFromList } from "../metaDeck";
import { ColorPips, FormatChips, pctLabel, TierBadge, Trend, WinBar } from "./MetaBits";

const FORMAT_KEY = "mm.metaFormat";
// Pannello aperto e "Mostra tutti": restano tornando indietro da un archetipo.
const OPEN_KEY = "mm.metaOpen";
const ALL_KEY = "mm.metaAll";

/** Stato sì/no che resta per la sessione (sessionStorage). */
function useSessionFlag(key: string): [boolean, (v: boolean) => void] {
  const [v, setV] = useState(() => {
    try {
      return sessionStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  });
  const set = (next: boolean) => {
    setV(next);
    try {
      if (next) sessionStorage.setItem(key, "1");
      else sessionStorage.removeItem(key);
    } catch {
      /* ignora */
    }
  };
  return [v, set];
}

function initialFormat(): Format {
  try {
    const v = localStorage.getItem(FORMAT_KEY) as Format | null;
    if (v && (CONSTRUCTED_FORMATS as readonly string[]).includes(v)) return v;
  } catch {
    /* ignora */
  }
  return "modern";
}

export function MetaPanel() {
  const [open, setOpen] = useSessionFlag(OPEN_KEY);
  const [format, setFormatState] = useState<Format>(initialFormat);
  const setFormat = (f: Format) => {
    setFormatState(f);
    try {
      localStorage.setItem(FORMAT_KEY, f);
    } catch {
      /* ignora */
    }
  };
  const meta = useMeta();
  const list = metaList(meta, format);
  const details = useMetaDetails(format);
  const onCreateDeck = useCreateDeckFromList();
  const [checking, setChecking] = useState(false);
  const [checkMsg, setCheckMsg] = useState<string | null>(null);

  async function checkNow() {
    setChecking(true);
    setCheckMsg(null);
    const r = await checkMetaUpdate(true);
    setChecking(false);
    setCheckMsg(
      r === "updated"
        ? "Mazzi aggiornati."
        : r === "error"
          ? "Controllo non riuscito: sei offline? Riprova più tardi."
          : "Hai già i mazzi più recenti.",
    );
  }

  return (
    <div className="panel meta-panel" style={{ marginTop: 16 }}>
      <button
        type="button"
        className="link-btn"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        {open ? "▾ " : "▸ "}
        <span>Meta: mazzi più giocati per formato</span>
      </button>

      {open && (
        <>
          <FormatChips value={format} onChange={setFormat} />

          {details.status === "ok" && <MetaOverview format={format} data={details.data} />}
          {details.status === "loading" && (
            <p className="muted small">Carico le statistiche del meta…</p>
          )}
          {details.status === "error" && (
            <p className="muted small">
              Statistiche non disponibili (sei offline?).{" "}
              <button type="button" className="link-btn" onClick={details.retry}>
                Riprova
              </button>
            </p>
          )}

          {details.status !== "ok" && (
          <ol className="meta-list">
            {list.map((a, i) => (
              <li key={i}>
                <div className="meta-row">
                  <div style={{ minWidth: 0 }}>
                    <span className="meta-name">{a.name}</span>
                    {a.share && <span className="meta-share">{a.share}</span>}
                    {a.note && <span className="muted small"> — {a.note}</span>}
                    {a.source && (
                      <div className="muted small meta-source">Lista: {a.source}</div>
                    )}
                  </div>
                  {!a.name.startsWith("Vedi") && (
                    <button
                      type="button"
                      className="ghost meta-create"
                      title={
                        a.deck
                          ? "Crea un mazzo con questa lista (main + sideboard)"
                          : "Crea un mazzo vuoto con questo nome"
                      }
                      onClick={() => onCreateDeck(a.name, format, a.deck)}
                    >
                      + Crea mazzo
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ol>
          )}

          <div className="meta-links">
            <span className="muted small">Metagame aggiornato:</span>
            <a href={goldfishUrl(format)} target="_blank" rel="noreferrer">
              MTGGoldfish
            </a>
            <a href={mtgtop8Url(format)} target="_blank" rel="noreferrer">
              MTGTop8
            </a>
            {format === "commander" && (
              <a href={EDHREC_URL} target="_blank" rel="noreferrer">
                EDHREC
              </a>
            )}
          </div>

          <p className="muted small meta-disclaimer">
            Mazzi aggiornati al <strong>{meta.updatedLabel}</strong> (fonte:{" "}
            {meta.formats[format]?.source ?? "—"}). L'app controlla da sola ogni
            giorno se ce ne sono di nuovi. Tocca un mazzo per la sua pagina: carte,
            scontri, liste recenti e quanto ti manca dalla collezione.
          </p>
          <div className="row" style={{ gap: 8, alignItems: "center" }}>
            <button type="button" className="ghost" onClick={checkNow} disabled={checking}>
              {checking ? "Controllo…" : "Controlla ora"}
            </button>
            {checkMsg && <span className="muted small">{checkMsg}</span>}
          </div>
        </>
      )}
    </div>
  );
}

function MetaOverview({ format, data }: { format: Format; data: MetaDetails }) {
  const navigate = useNavigate();
  const [all, setAll] = useSessionFlag(ALL_KEY);
  const archs = data.archetypes;
  const withDelta = archs.filter((a) => shareDelta(a) != null && a.lists >= 3);
  const up = [...withDelta].sort((a, b) => shareDelta(b)! - shareDelta(a)!).filter((a) => shareDelta(a)! > 0.004).slice(0, 3);
  const down = [...withDelta].sort((a, b) => shareDelta(a)! - shareDelta(b)!).filter((a) => shareDelta(a)! < -0.004).slice(0, 3);
  const shown = all ? archs : archs.slice(0, 10);
  return (
    <>
      <p className="muted small" style={{ margin: "0 0 8px" }}>
        {`Ultimi ${data.days} giorni · ${data.lists} liste · ${data.matches} scontri in ${data.events} tornei`}
        {data.muDays !== data.days ? ` (vittorie e scontri: ultimi ${data.muDays} giorni)` : ""}
      </p>

      <button
        type="button"
        className="meta-matrix-btn"
        onClick={() => navigate(`/mazzi/scontri/${format}`)}
      >
        <span aria-hidden="true">⚔️</span>
        <span className="mmb-text">
          <b>Tabella scontri</b>
          <span className="muted small">Chi batte chi tra i mazzi più giocati</span>
        </span>
        <span className="mar-chev" aria-hidden="true">
          ›
        </span>
      </button>

      {(up.length > 0 || down.length > 0) && (
        <div className="meta-radar">
          <div className="meta-radar-title">📡 Radar</div>
          <div className="meta-radar-cols">
            <RadarCol title="In crescita" list={up} format={format} />
            <RadarCol title="In calo" list={down} format={format} />
          </div>
          <div className="muted meta-foot">Quota degli ultimi 7 giorni rispetto ai 7 precedenti, in punti.</div>
        </div>
      )}

      <div className="meta-rows">
        {shown.map((a) => (
          <MetaRow key={a.name} a={a} onOpen={() => navigate(archetypePath(format, a.name))} />
        ))}
      </div>
      <div className="row" style={{ gap: 8, margin: "8px 0 12px", flexWrap: "wrap" }}>
        {archs.length > 10 && (
          <button type="button" className="ghost" onClick={() => setAll(!all)}>
            {all ? "Mostra meno" : `Mostra tutti (${archs.length})`}
          </button>
        )}
        <button type="button" className="ghost" onClick={() => navigate(`/mazzi/scontri/${format}`)}>
          Tabella scontri ›
        </button>
      </div>
    </>
  );
}

function RadarCol({ title, list, format }: { title: string; list: MetaArchetypeStats[]; format: Format }) {
  const navigate = useNavigate();
  return (
    <div>
      <div className="muted small">{title}</div>
      {list.length === 0 && <div className="muted small">—</div>}
      {list.map((a) => (
        <button
          key={a.name}
          type="button"
          className="meta-radar-item"
          onClick={() => navigate(archetypePath(format, a.name))}
        >
          <span>{a.name}</span>
          <Trend delta={shareDelta(a)} />
        </button>
      ))}
    </div>
  );
}

function MetaRow({ a, onOpen }: { a: MetaArchetypeStats; onOpen: () => void }) {
  const key = a.main
    .filter((c) => c.p >= 0.5 && !c.l)
    .sort((x, y) => y.p * y.a - x.p * x.a)
    .slice(0, 3)
    .map((c) => c.n.split(" // ")[0]);
  return (
    <button type="button" className="meta-arch-row" onClick={onOpen}>
      <div className="mar-main">
        <div className="mar-title">
          <TierBadge tier={tierOf(a)} />
          <span className="mar-name">{a.name}</span>
          <ColorPips colors={a.colors} size={14} />
        </div>
        <div className="mar-share">
          <b>{pctLabel(a.share)}</b>{" del meta "}<Trend delta={shareDelta(a)} />
        </div>
        {key.length > 0 && <div className="muted mar-key">{key.join(" · ")}</div>}
      </div>
      <WinBar wins={a.wins} games={a.games} />
      <span className="mar-chev" aria-hidden="true">
        ›
      </span>
    </button>
  );
}

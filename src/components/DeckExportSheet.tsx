// Finestra "Esporta mazzo": formato, sezioni, raggruppamento, ordine, lingua,
// opzioni (edizione, solo mancanti, pedine), anteprima dal vivo e azioni
// (copia, condividi, file, link e QR). Logica in src/deckExport.ts e src/deckLink.ts.

import { useEffect, useMemo, useState } from "react";
import { useBackClose } from "../backClose";
import { ownedByName, useCollection } from "../collection";
import { Board, SavedDeck } from "../decks";
import {
  DEFAULT_EXPORT,
  ExportFormat,
  ExportGroup,
  ExportOptions,
  ExportSort,
  exportDeck,
  exportFileName,
  exportLines,
} from "../deckExport";
import { deckLinkUrl, deckToLinkData, encodeDeckLink } from "../deckLink";
import { tr } from "../i18n";
import { formatMoney } from "../prices";

const PREF_KEY = "mm.export.v1";

type Prefs = Omit<ExportOptions, "owned">;

function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(PREF_KEY);
    return raw ? { ...DEFAULT_EXPORT, ...(JSON.parse(raw) as Partial<Prefs>) } : DEFAULT_EXPORT;
  } catch {
    return DEFAULT_EXPORT;
  }
}

const FORMATS: [ExportFormat, string][] = [
  ["text", "Testo"],
  ["arena", "MTG Arena"],
  ["mtgo", "MTGO"],
  ["csv", "CSV"],
];

export function DeckExportSheet({ deck, onClose }: { deck: SavedDeck; onClose: () => void }) {
  useBackClose(true, onClose);
  const collection = useCollection();
  const owned = useMemo(() => ownedByName(collection.entries), [collection.entries]);
  const [p, setP] = useState<Prefs>(loadPrefs);
  const [view, setView] = useState<"options" | "link">("options");
  const [msg, setMsg] = useState<string | null>(null);
  const set = (patch: Partial<Prefs>) =>
    setP((old) => {
      const next = { ...old, ...patch };
      try {
        localStorage.setItem(PREF_KEY, JSON.stringify(next));
      } catch {
        /* memoria piena: le scelte valgono solo ora */
      }
      return next;
    });

  const opts: ExportOptions = { ...p, owned };
  const text = useMemo(() => exportDeck(deck, opts), [deck, p, owned]); // eslint-disable-line react-hooks/exhaustive-deps

  const count = (b: Board) => deck.cards.filter((c) => c.board === b).reduce((s, c) => s + c.qty, 0);
  const missing = useMemo(() => {
    const ls = exportLines(deck, { ...opts, onlyMissing: true });
    return {
      copies: ls.reduce((s, l) => s + l.qty, 0),
      eur: ls.reduce((s, l) => s + l.qty * (l.card.prices?.eur ?? l.card.prices?.usd ?? 0), 0),
    };
  }, [deck, p.boards, owned]); // eslint-disable-line react-hooks/exhaustive-deps

  const flash = (m: string) => {
    setMsg(m);
    window.setTimeout(() => setMsg((x) => (x === m ? null : x)), 2500);
  };

  async function copy(s: string) {
    try {
      await navigator.clipboard.writeText(s);
      flash(tr("Copiato negli appunti", "Copied to clipboard"));
    } catch {
      flash(tr("Non riesco a copiare: tieni premuto sul testo", "Can't copy: long-press the text"));
    }
  }

  async function shareText() {
    if (navigator.share) {
      try {
        await navigator.share({ title: deck.name, text });
      } catch {
        /* annullato */
      }
    } else copy(text);
  }

  async function shareFile() {
    const name = exportFileName(deck, p.format);
    const type = p.format === "csv" ? "text/csv" : "text/plain";
    const file = new File([text], name, { type });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: deck.name });
        return;
      } catch {
        /* annullato: scarico il file */
      }
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(file);
    a.download = name;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  const toggleBoard = (b: Board) =>
    set({ boards: p.boards.includes(b) ? p.boards.filter((x) => x !== b) : [...p.boards, b] });

  const textOnly = p.format === "text";
  const enOnly = p.format === "arena" || p.format === "mtgo";

  return (
    <div className="modal-backdrop xs-backdrop" onClick={onClose}>
      <div className="xs-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={tr("Esporta mazzo", "Export deck")}>
        <div className="xs-grab" aria-hidden="true" />
        <div className="xs-head">
          {view === "link" && (
            <button type="button" className="xs-back" onClick={() => setView("options")} aria-label={tr("Indietro", "Back")}>
              ‹
            </button>
          )}
          <h2>{view === "link" ? tr("Link e QR", "Link and QR") : tr("Esporta mazzo", "Export deck")}</h2>
          <button type="button" className="modal-close xs-close" onClick={onClose} aria-label={tr("Chiudi", "Close")}>
            ✕
          </button>
        </div>

        {view === "link" ? (
          <LinkView deck={deck} onCopy={copy} />
        ) : (
          <>
            <div className="xs-seg" role="tablist">
              {FORMATS.map(([f, label]) => (
                <button key={f} type="button" className={p.format === f ? "on" : ""} onClick={() => set({ format: f })}>
                  {f === "text" ? tr("Testo", "Text") : label}
                </button>
              ))}
            </div>

            <div className="xs-lbl">{tr("Sezioni", "Sections")}</div>
            <div className="xs-chips">
              {(["main", "side", "maybe"] as Board[]).map((b) =>
                b === "maybe" && (p.format === "arena" || p.format === "mtgo") ? null : (
                  <button
                    key={b}
                    type="button"
                    className={`chip toggle${p.boards.includes(b) ? " on" : ""}`}
                    onClick={() => toggleBoard(b)}
                    disabled={count(b) === 0}
                  >
                    {b === "main" ? "Main" : b === "side" ? "Side" : "Maybe"} {count(b)}
                  </button>
                ),
              )}
            </div>

            <div className="xs-selects">
              {textOnly && (
                <label className="xs-sel">
                  <small>{tr("Raggruppa", "Group")}</small>
                  <select value={p.group} onChange={(e) => set({ group: e.target.value as ExportGroup })}>
                    <option value="type">{tr("Per tipo", "By type")}</option>
                    <option value="cost">{tr("Per costo", "By cost")}</option>
                    <option value="none">{tr("Nessuno", "None")}</option>
                  </select>
                </label>
              )}
              <label className="xs-sel">
                <small>{tr("Ordina", "Sort")}</small>
                <select value={p.sort} onChange={(e) => set({ sort: e.target.value as ExportSort })}>
                  <option value="name">{tr("Nome", "Name")}</option>
                  <option value="cost">{tr("Costo", "Cost")}</option>
                  <option value="qty">{tr("Copie", "Copies")}</option>
                </select>
              </label>
              {!enOnly && (
                <label className="xs-sel">
                  <small>{tr("Nomi", "Names")}</small>
                  <select value={p.lang} onChange={(e) => set({ lang: e.target.value as "en" | "it" })}>
                    <option value="en">{tr("Inglese", "English")}</option>
                    <option value="it">{tr("Come stampati", "As printed")}</option>
                  </select>
                </label>
              )}
            </div>

            <div className="xs-lbl">{tr("Opzioni", "Options")}</div>
            {p.format !== "mtgo" && p.format !== "csv" && (
              <Toggle
                on={p.withSet}
                onChange={(v) => set({ withSet: v })}
                label={tr("Edizione e numero", "Set and number")}
                hint={tr("es. 4 Lightning Bolt (2X2) 117", "e.g. 4 Lightning Bolt (2X2) 117")}
              />
            )}
            <Toggle
              on={p.onlyMissing}
              onChange={(v) => set({ onlyMissing: v })}
              label={tr("Solo le carte che mi mancano", "Only cards I'm missing")}
              hint={
                missing.copies > 0
                  ? tr(
                      `lista della spesa: ${missing.copies} ${missing.copies === 1 ? "carta" : "carte"}, ${formatMoney(missing.eur, "EUR")}`,
                      `shopping list: ${missing.copies} ${missing.copies === 1 ? "card" : "cards"}, ${formatMoney(missing.eur, "EUR")}`,
                    )
                  : tr("hai già tutte le carte", "you already own every card")
              }
            />
            {textOnly && (
              <Toggle on={p.tokens} onChange={(v) => set({ tokens: v })} label={tr("Includi le pedine", "Include tokens")} />
            )}

            <div className="xs-lbl">{tr("Anteprima", "Preview")}</div>
            <pre className="xs-pre" translate="no">
              {text || tr("Niente da esportare con queste scelte.", "Nothing to export with these choices.")}
            </pre>

            <div className="xs-acts">
              <button type="button" className="xs-act main" onClick={() => copy(text)} disabled={!text}>
                <i aria-hidden="true">📋</i>
                {tr("Copia", "Copy")}
              </button>
              <button type="button" className="xs-act" onClick={shareText} disabled={!text}>
                <i aria-hidden="true">⤴</i>
                {tr("Condividi", "Share")}
              </button>
              <button type="button" className="xs-act" onClick={shareFile} disabled={!text}>
                <i aria-hidden="true">📄</i>
                {p.format === "csv" ? tr("File .csv", ".csv file") : tr("File .txt", ".txt file")}
              </button>
              <button type="button" className="xs-act" onClick={() => setView("link")}>
                <i aria-hidden="true">🔗</i>
                {tr("Link e QR", "Link & QR")}
              </button>
            </div>
          </>
        )}
        {msg && <div className="xs-toast" role="status">{msg}</div>}
      </div>
    </div>
  );
}

function Toggle({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="xs-tog">
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <input type="checkbox" className="xs-switch" checked={on} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

function LinkView({ deck, onCopy }: { deck: SavedDeck; onCopy: (s: string) => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [svg, setSvg] = useState<string | null>(null);
  const [tooBig, setTooBig] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      const code = await encodeDeckLink(deckToLinkData(deck));
      const u = deckLinkUrl(code);
      if (!alive) return;
      setUrl(u);
      const { default: qrcode } = await import("qrcode-generator");
      try {
        const qr = qrcode(0, "L");
        qr.addData(u);
        qr.make();
        if (alive) setSvg(qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true }));
      } catch {
        if (alive) setTooBig(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [deck]);

  async function share() {
    if (!url) return;
    if (navigator.share) {
      try {
        await navigator.share({ title: deck.name, url });
      } catch {
        /* annullato */
      }
    } else onCopy(url);
  }

  function saveQr() {
    if (!svg) return;
    const blob = new Blob([svg.replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" ')], { type: "image/svg+xml" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${exportFileName(deck, "text").replace(/\.txt$/, "")} QR.svg`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return (
    <div className="xs-link">
      {svg ? (
        <div className="xs-qr" dangerouslySetInnerHTML={{ __html: svg }} />
      ) : (
        <div className="xs-qr xs-qr--empty">
          {tooBig ? tr("Mazzo troppo grande per un QR: usa il link.", "Deck too big for a QR code: use the link.") : "…"}
        </div>
      )}
      <p className="muted small xs-center">
        {tr(
          "Inquadralo con la fotocamera: si apre Menga Deck con il mazzo pronto da salvare.",
          "Scan it with the camera: Menga Deck opens with the deck ready to save.",
        )}
      </p>
      <div className="xs-lbl">Link</div>
      <div className="xs-url" translate="no">
        🔗 <span>{url ?? "…"}</span>
      </div>
      <div className="xs-row">
        <button type="button" className="primary" onClick={() => url && onCopy(url)} disabled={!url}>
          📋 {tr("Copia link", "Copy link")}
        </button>
        <button type="button" className="ghost" onClick={share} disabled={!url}>
          ⤴ {tr("Condividi", "Share")}
        </button>
      </div>
      {svg && (
        <button type="button" className="ghost xs-wide" onClick={saveQr}>
          🖼 {tr("Salva immagine QR", "Save QR image")}
        </button>
      )}
      <p className="muted small">
        {tr(
          "Il mazzo è dentro il link stesso: non serve un account e il link non scade. Se modifichi il mazzo, crea un link nuovo.",
          "The deck is inside the link itself: no account needed and the link never expires. If you change the deck, create a new link.",
        )}
      </p>
    </div>
  );
}

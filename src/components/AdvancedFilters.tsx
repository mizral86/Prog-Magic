// Filtri della "Ricerca avanzata" (colori, costo con i simboli, tipo, CMC,
// rarità, formato, testo). Usati dalla pagina Cerca e dai pannelli
// "Aggiungi carta" di Mazzi e Collezione.

import { Dispatch, SetStateAction } from "react";
import { SortOrder } from "../scryfall";
import { Color, COLORS } from "../types";
import { ManaSymbol } from "./ManaSymbol";

// --- Opzioni dei filtri avanzati -------------------------------------------

type ColorMode = ">=" | "=" | "<="; // includono / esatti / al massimo
type NumOp = ">=" | "=" | "<=" | ">" | "<";

const COLOR_LABELS: Record<Color | "C", string> = {
  W: "Bianco",
  U: "Blu",
  B: "Nero",
  R: "Rosso",
  G: "Verde",
  C: "Incolore",
};
const COLOR_KEYS: (Color | "C")[] = [...COLORS, "C"];

const TYPES: { key: string; label: string }[] = [
  { key: "creature", label: "Creatura" },
  { key: "instant", label: "Istantaneo" },
  { key: "sorcery", label: "Stregoneria" },
  { key: "artifact", label: "Artefatto" },
  { key: "enchantment", label: "Incantesimo" },
  { key: "planeswalker", label: "Planeswalker" },
  { key: "land", label: "Terra" },
  { key: "battle", label: "Battaglia" },
];

const RARITIES: { key: string; label: string }[] = [
  { key: "", label: "Qualsiasi" },
  { key: "common", label: "Comune" },
  { key: "uncommon", label: "Non comune" },
  { key: "rare", label: "Rara" },
  { key: "mythic", label: "Mitica" },
];

const FORMATS: { key: string; label: string }[] = [
  { key: "", label: "Qualsiasi" },
  { key: "standard", label: "Standard" },
  { key: "pioneer", label: "Pioneer" },
  { key: "modern", label: "Modern" },
  { key: "legacy", label: "Legacy" },
  { key: "vintage", label: "Vintage" },
  { key: "commander", label: "Commander" },
  { key: "pauper", label: "Pauper" },
];

export const SORTS: { key: SortOrder; label: string }[] = [
  { key: "relevance", label: "Pertinenza" },
  { key: "name", label: "Nome" },
  { key: "cmc", label: "Costo (CMC)" },
  { key: "rarity", label: "Rarità" },
  { key: "eur", label: "Prezzo" },
  { key: "released", label: "Uscita" },
];

export interface Filters {
  colors: Set<Color | "C">;
  colorMode: ColorMode;
  types: Set<string>;
  cmcOp: NumOp;
  cmc: string;
  rarity: string;
  format: string;
  oracle: string;
  // Costo di mana composto con i simboli: generico + simboli colorati/speciali.
  costGeneric: number;
  costSyms: string[];
  costMode: CostMode;
}

type CostMode = ">=" | "=";

// Simboli disponibili per comporre il costo di mana.
const COST_SYMS: { sym: string; label: string }[] = [
  { sym: "W", label: "Bianco" },
  { sym: "U", label: "Blu" },
  { sym: "B", label: "Nero" },
  { sym: "R", label: "Rosso" },
  { sym: "G", label: "Verde" },
  { sym: "C", label: "Incolore" },
  { sym: "X", label: "X" },
];
// Ibridi: prima i colori alleati, poi i nemici (notazione Scryfall {W/U}…).
const HYBRID_SYMS: { sym: string; label: string }[] = [
  { sym: "W/U", label: "Bianco/Blu" },
  { sym: "U/B", label: "Blu/Nero" },
  { sym: "B/R", label: "Nero/Rosso" },
  { sym: "R/G", label: "Rosso/Verde" },
  { sym: "G/W", label: "Verde/Bianco" },
  { sym: "W/B", label: "Bianco/Nero" },
  { sym: "U/R", label: "Blu/Rosso" },
  { sym: "B/G", label: "Nero/Verde" },
  { sym: "R/W", label: "Rosso/Bianco" },
  { sym: "G/U", label: "Verde/Blu" },
];
const GENERIC_MAX = 9;

export const EMPTY_FILTERS: Filters = {
  colors: new Set(),
  colorMode: ">=",
  types: new Set(),
  cmcOp: "=",
  cmc: "",
  rarity: "",
  format: "",
  oracle: "",
  costGeneric: 0,
  costSyms: [],
  costMode: ">=",
};

// Costo di mana in notazione Scryfall, es. {2}{R}{R}. X va per primo come
// sulle carte, poi il generico, poi i colori nell'ordine WUBRG.
function costString(f: Filters): string {
  const order = ["X", ...HYBRID_SYMS.map((h) => h.sym), "W", "U", "B", "R", "G", "C"];
  const syms = [...f.costSyms].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const xs = syms.filter((s) => s === "X");
  const rest = syms.filter((s) => s !== "X");
  const generic = f.costGeneric > 0 ? [String(f.costGeneric)] : [];
  return [...xs, ...generic, ...rest].map((s) => `{${s}}`).join("");
}

// Compone la query Scryfall a partire dal testo libero + i filtri avanzati.
export function buildQuery(text: string, f: Filters): string {
  const parts: string[] = [];
  const t = text.trim();
  if (t) parts.push(t);

  if (f.colors.size) {
    const letters = COLOR_KEYS.filter((c) => f.colors.has(c))
      .join("")
      .toLowerCase();
    parts.push(`c${f.colorMode}${letters}`);
  }

  if (f.types.size) {
    const clauses = [...f.types].map((ty) => `t:${ty}`);
    parts.push(clauses.length > 1 ? `(${clauses.join(" or ")})` : clauses[0]);
  }

  if (f.cmc.trim() !== "" && !isNaN(Number(f.cmc))) {
    parts.push(`cmc${f.cmcOp}${f.cmc.trim()}`);
  }

  const cost = costString(f);
  if (cost) parts.push(`m${f.costMode === "=" ? "=" : ">="}${cost}`);

  if (f.rarity) parts.push(`r:${f.rarity}`);
  if (f.format) parts.push(`f:${f.format}`);

  const oracle = f.oracle.trim();
  if (oracle) parts.push(`o:"${oracle.replace(/"/g, "")}"`);

  return parts.join(" ");
}

/** Filtri vuoti nuovi (con Set propri). */
export function emptyFilters(): Filters {
  return { ...EMPTY_FILTERS, colors: new Set(), types: new Set(), costSyms: [] };
}

/** true se almeno un filtro è impostato. */
export function hasFilters(f: Filters): boolean {
  return buildQuery("", f) !== "";
}

export function AdvancedFilters({
  filters,
  setFilters,
  composed,
}: {
  filters: Filters;
  setFilters: Dispatch<SetStateAction<Filters>>;
  /** Query completa da mostrare in fondo al pannello. */
  composed: string;
}) {
  function patch(p: Partial<Filters>) {
    setFilters((f) => ({ ...f, ...p }));
  }
  function toggleColor(c: Color | "C") {
    setFilters((f) => {
      const colors = new Set(f.colors);
      if (colors.has(c)) colors.delete(c);
      else colors.add(c);
      return { ...f, colors };
    });
  }
  function toggleType(ty: string) {
    setFilters((f) => {
      const types = new Set(f.types);
      if (types.has(ty)) types.delete(ty);
      else types.add(ty);
      return { ...f, types };
    });
  }
  function resetFilters() {
    setFilters(emptyFilters());
  }
  function addCostSym(sym: string) {
    setFilters((f) => ({ ...f, costSyms: [...f.costSyms, sym] }));
  }
  function removeCostSym(idx: number) {
    setFilters((f) => ({ ...f, costSyms: f.costSyms.filter((_, i) => i !== idx) }));
  }

  return (
    <div className="adv-panel">
      <div className="adv-row">
        <span className="adv-label">Colori</span>
        <div className="color-toggles">
          {COLOR_KEYS.map((c) => (
            <button
              key={c}
              type="button"
              className={`color-tog c-${c}${filters.colors.has(c) ? " on" : ""}`}
              onClick={() => toggleColor(c)}
              title={COLOR_LABELS[c]}
              aria-label={COLOR_LABELS[c]}
              aria-pressed={filters.colors.has(c)}
            >
              <ManaSymbol sym={c} size={26} title={COLOR_LABELS[c]} />
            </button>
          ))}
        </div>
        <div className="segmented">
          {(
            [
              [">=", "che includono"],
              ["=", "esatti"],
              ["<=", "al massimo"],
            ] as [ColorMode, string][]
          ).map(([m, lab]) => (
            <button
              key={m}
              type="button"
              className={filters.colorMode === m ? "on" : ""}
              onClick={() => patch({ colorMode: m })}
            >
              {lab}
            </button>
          ))}
        </div>
      </div>

      <div className="adv-row">
        <span className="adv-label">Costo</span>
        <div className="mana-palette">
          {COST_SYMS.map(({ sym, label }) => (
            <button
              key={sym}
              type="button"
              className="mana-btn"
              onClick={() => addCostSym(sym)}
              title={`Aggiungi ${label}`}
              aria-label={`Aggiungi ${label}`}
            >
              <ManaSymbol sym={sym} size={24} title={label} />
            </button>
          ))}
          <span className="mana-generic">
            <button
              type="button"
              className="mana-btn small"
              onClick={() =>
                patch({ costGeneric: Math.max(0, filters.costGeneric - 1) })
              }
              disabled={filters.costGeneric === 0}
              aria-label="Meno mana generico"
            >
              −
            </button>
            <ManaSymbol
              sym={String(filters.costGeneric)}
              size={24}
              title="Mana generico"
            />
            <button
              type="button"
              className="mana-btn small"
              onClick={() =>
                patch({
                  costGeneric: Math.min(GENERIC_MAX, filters.costGeneric + 1),
                })
              }
              disabled={filters.costGeneric >= GENERIC_MAX}
              aria-label="Più mana generico"
            >
              +
            </button>
          </span>
        </div>
      </div>
      <div className="adv-row">
        <span className="adv-label">Ibridi</span>
        <div className="mana-palette">
          {HYBRID_SYMS.map(({ sym, label }) => (
            <button
              key={sym}
              type="button"
              className="mana-btn"
              onClick={() => addCostSym(sym)}
              title={`Aggiungi ${label}`}
              aria-label={`Aggiungi ${label}`}
            >
              <ManaSymbol sym={sym} size={24} title={label} />
            </button>
          ))}
        </div>
      </div>
      <div className="adv-row">
        <span className="adv-label" />
        <div className="mana-cost">
          {filters.costGeneric === 0 && filters.costSyms.length === 0 ? (
            <span className="muted small">
              Tocca i simboli per comporre il costo (es. 2 + rosso + rosso)
            </span>
          ) : (
            <>
              {filters.costGeneric > 0 && (
                <button
                  type="button"
                  className="mana-btn"
                  onClick={() => patch({ costGeneric: 0 })}
                  title="Togli il mana generico"
                >
                  <ManaSymbol sym={String(filters.costGeneric)} size={24} />
                </button>
              )}
              {filters.costSyms.map((sym, i) => (
                <button
                  key={i}
                  type="button"
                  className="mana-btn"
                  onClick={() => removeCostSym(i)}
                  title="Togli questo simbolo"
                >
                  <ManaSymbol sym={sym} size={24} />
                </button>
              ))}
              <button
                type="button"
                className="link-btn small"
                onClick={() => patch({ costGeneric: 0, costSyms: [] })}
              >
                svuota
              </button>
            </>
          )}
        </div>
        <div className="segmented">
          {(
            [
              [">=", "contiene"],
              ["=", "esatto"],
            ] as [CostMode, string][]
          ).map(([m, lab]) => (
            <button
              key={m}
              type="button"
              className={filters.costMode === m ? "on" : ""}
              onClick={() => patch({ costMode: m })}
            >
              {lab}
            </button>
          ))}
        </div>
      </div>

      <div className="adv-row">
        <span className="adv-label">Tipo</span>
        <div className="chips">
          {TYPES.map((ty) => (
            <button
              key={ty.key}
              type="button"
              className={`chip toggle${filters.types.has(ty.key) ? " on" : ""}`}
              onClick={() => toggleType(ty.key)}
            >
              {ty.label}
            </button>
          ))}
        </div>
      </div>

      <div className="adv-row">
        <label className="field">
          Costo (CMC)
          <select
            value={filters.cmcOp}
            onChange={(e) => patch({ cmcOp: e.target.value as NumOp })}
          >
            <option value="=">=</option>
            <option value="<=">≤</option>
            <option value=">=">≥</option>
            <option value="<">&lt;</option>
            <option value=">">&gt;</option>
          </select>
          <input
            type="number"
            min={0}
            value={filters.cmc}
            onChange={(e) => patch({ cmc: e.target.value })}
            placeholder="—"
            style={{ width: 64 }}
          />
        </label>

        <label className="field">
          Rarità
          <select
            value={filters.rarity}
            onChange={(e) => patch({ rarity: e.target.value })}
          >
            {RARITIES.map((r) => (
              <option key={r.key} value={r.key}>
                {r.label}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          Formato
          <select
            value={filters.format}
            onChange={(e) => patch({ format: e.target.value })}
          >
            {FORMATS.map((fm) => (
              <option key={fm.key} value={fm.key}>
                {fm.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="adv-row">
        <label className="field" style={{ flex: 1 }}>
          Testo contiene
          <input
            type="text"
            value={filters.oracle}
            onChange={(e) => patch({ oracle: e.target.value })}
            placeholder='es. "draw a card", vola, distruggi…'
            style={{ flex: 1, minWidth: 160 }}
          />
        </label>
        <button type="button" className="ghost" onClick={resetFilters}>
          Azzera filtri
        </button>
      </div>

      <div className="adv-preview">
        Query:{" "}
        <span className="mono">{composed || "(vuota)"}</span>
      </div>
    </div>
  );
}

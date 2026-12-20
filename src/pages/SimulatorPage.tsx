import { locale } from "../i18n";
import { ArtTag } from "../components/ArtCredit";
import { useEffect, useMemo, useState } from "react";
import { parseDecklist, ParsedLine } from "../deckParser";
import { resolveCards } from "../scryfall";
import { CardInfo, Deck, DeckEntry } from "../types";
import { DEFAULT_CONFIG, expandDeck, SimConfig, SimStats } from "../sim/engine";
import { runBattleInWorker, runInWorker } from "../sim/runner";
import { BattleResult, DEFAULT_BATTLE } from "../sim/battle";
import { compareDecks, Comparison } from "../compare";
import { adviceFor, MatchupAdvice, postSideEntries } from "../advice";
import { StatsView, CurveBucket } from "../components/StatsView";
import { Replay } from "../components/Replay";
import { ComparisonView } from "../components/ComparisonView";
import { AdviceView } from "../components/AdviceView";
import { MetricsGlossary } from "../components/MetricsGlossary";
import { BattleResultView } from "../components/BattleResultView";
import { FormatSuggestions } from "../components/FormatSuggestions";
import { getCompareSlots } from "../compareTray";
import { deckCoverUrl, useDecks } from "../decks";
import { deckToText } from "../deckIO";
import { metaList, useMeta } from "../metagame";
import { CONSTRUCTED_FORMATS, FORMATS, Format } from "../decks";
import { ManaSymbol } from "../components/ManaSymbol";
import { Color, COLORS } from "../types";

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

interface DeckResult {
  deck: Deck;
  stats: SimStats;
  curve: CurveBucket[];
  landCount: number;
  resolvedSize: number;
}

type Status = "idle" | "resolving" | "sim-pre" | "sim-post" | "done" | "error";

function buildDeck(
  name: string,
  parsedMain: ParsedLine[],
  parsedSide: ParsedLine[],
  cards: Map<string, CardInfo>,
): Deck {
  const unresolved: string[] = [];
  let size = 0;
  const toEntry = (l: ParsedLine): DeckEntry => {
    const card = cards.get(l.name.toLowerCase());
    if (!card) unresolved.push(l.name);
    return { quantity: l.quantity, name: l.name, card };
  };
  const entries = parsedMain.map((l) => {
    size += l.quantity;
    return toEntry(l);
  });
  const side = parsedSide.map(toEntry);
  return { name, entries, side, unresolved, size };
}

function computeCurve(deck: Deck): CurveBucket[] {
  const order = ["0", "1", "2", "3", "4", "5", "6", "7+"];
  const buckets = new Map<string, number>(order.map((k) => [k, 0]));
  for (const e of deck.entries) {
    if (!e.card || e.card.isLand) continue;
    const key = e.card.cmc >= 7 ? "7+" : String(Math.floor(e.card.cmc));
    buckets.set(key, (buckets.get(key) ?? 0) + e.quantity);
  }
  return order.map((label) => ({ label, count: buckets.get(label) ?? 0 }));
}

function countLands(deck: Deck): number {
  let n = 0;
  for (const e of deck.entries) if (e.card?.isLand) n += e.quantity;
  return n;
}

function resolvedSize(deck: Deck): number {
  let n = 0;
  for (const e of deck.entries) if (e.card) n += e.quantity;
  return n;
}

function expandEntries(entries: DeckEntry[]): CardInfo[] {
  return expandDeck(
    entries.filter((e) => e.card).map((e) => ({ card: e.card!, quantity: e.quantity })),
  );
}

export default function SimulatorPage() {
  const slots = getCompareSlots();
  // Nessuna lista di esempio: si parte dai mazzi scelti l'ultima volta (solo
  // su questo dispositivo) o da "Scegli un mazzo".
  const last = useMemo(loadLast, []);
  const [textA, setTextA] = useState(slots.A?.text ?? last.A?.text ?? "");
  const [textB, setTextB] = useState(slots.B?.text ?? last.B?.text ?? "");
  const [nameA, setNameA] = useState(slots.A?.name ?? last.A?.name ?? "");
  const [nameB, setNameB] = useState(slots.B?.name ?? last.B?.name ?? "");
  const [coverA, setCoverA] = useState<string | undefined>(slots.A ? undefined : last.A?.cover);
  const [coverB, setCoverB] = useState<string | undefined>(slots.B ? undefined : last.B?.cover);
  const [mode, setMode] = useState<"battle" | "goldfish">(() =>
    localGet(MODE_KEY) === "goldfish" ? "goldfish" : "battle",
  );
  useEffect(() => {
    saveLast({
      A: textA.trim() ? { name: nameA, text: textA, cover: coverA } : undefined,
      B: textB.trim() ? { name: nameB, text: textB, cover: coverB } : undefined,
    });
  }, [textA, textB, nameA, nameB, coverA, coverB]);
  const chooseMode = (m: "battle" | "goldfish") => {
    setMode(m);
    localSet(MODE_KEY, m);
  };
  const [numGames, setNumGames] = useState(10000);
  const [onPlay, setOnPlay] = useState(true);

  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [progressA, setProgressA] = useState(0);
  const [progressB, setProgressB] = useState(0);

  const [resultA, setResultA] = useState<DeckResult | null>(null);
  const [resultB, setResultB] = useState<DeckResult | null>(null);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [postComparison, setPostComparison] = useState<Comparison | null>(null);
  const [adviceA, setAdviceA] = useState<MatchupAdvice | null>(null);
  const [adviceB, setAdviceB] = useState<MatchupAdvice | null>(null);
  const [lookup, setLookup] = useState<Map<string, CardInfo>>(new Map());
  const [simEntries, setSimEntries] = useState<{
    a: DeckEntry[];
    b: DeckEntry[];
  } | null>(null);

  const [battleStatus, setBattleStatus] = useState<
    "idle" | "resolving" | "running" | "done" | "error"
  >("idle");
  const [battleProgress, setBattleProgress] = useState(0);
  const [battleResult, setBattleResult] = useState<BattleResult | null>(null);
  const [battleError, setBattleError] = useState<string | null>(null);

  const battleBusy = battleStatus === "resolving" || battleStatus === "running";
  const busy =
    status === "resolving" ||
    status === "sim-pre" ||
    status === "sim-post" ||
    battleBusy;

  const statusText = useMemo(() => {
    switch (status) {
      case "resolving":
        return "Risoluzione carte su Scryfall…";
      case "sim-pre":
        return `Simulazione pre-side (${numGames.toLocaleString(locale())} partite/mazzo)…`;
      case "sim-post":
        return "Simulazione post-side…";
      case "error":
        return error ?? "Errore.";
      default:
        return "";
    }
  }, [status, error, numGames]);

  async function handleSimulate() {
    setError(null);
    setResultA(null);
    setResultB(null);
    setComparison(null);
    setPostComparison(null);
    setAdviceA(null);
    setAdviceB(null);
    setProgressA(0);
    setProgressB(0);
    setStatus("resolving");

    const pA = parseDecklist(textA);
    const pB = parseDecklist(textB);
    if (pA.main.length === 0 || pB.main.length === 0) {
      setError("Scegli entrambi i mazzi.");
      setStatus("error");
      return;
    }

    const allNames = [...pA.main, ...pA.side, ...pB.main, ...pB.side].map(
      (l) => l.name,
    );

    let resolved;
    try {
      resolved = await resolveCards(allNames);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStatus("error");
      return;
    }
    setLookup(resolved.cards);

    const deckA = buildDeck(shortName(nameA, "A"), pA.main, pA.side, resolved.cards);
    const deckB = buildDeck(shortName(nameB, "B"), pB.main, pB.side, resolved.cards);
    setSimEntries({ a: deckA.entries, b: deckB.entries });

    const expA = expandEntries(deckA.entries);
    const expB = expandEntries(deckB.entries);
    if (expA.length < 7 || expB.length < 7) {
      setError(
        "Troppe poche carte risolte per simulare. Controlla i nomi (vedi carte non trovate).",
      );
      setResultA(mkResult(deckA, undefined));
      setResultB(mkResult(deckB, undefined));
      setStatus("error");
      return;
    }

    const cfg: SimConfig = { ...DEFAULT_CONFIG, numGames, onPlay };

    setStatus("sim-pre");
    let statsA: SimStats, statsB: SimStats;
    try {
      [statsA, statsB] = await Promise.all([
        runInWorker(expA, cfg, setProgressA),
        runInWorker(expB, cfg, setProgressB),
      ]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStatus("error");
      return;
    }

    setResultA(mkResult(deckA, statsA));
    setResultB(mkResult(deckB, statsB));
    setComparison(compareDecks(deckA.entries, statsA, deckB.entries, statsB));

    const advA = adviceFor(deckA, statsA, deckB, statsB);
    const advB = adviceFor(deckB, statsB, deckA, statsA);
    setAdviceA(advA);
    setAdviceB(advB);

    const hasSidePlan =
      advA.sideboard.in.length > 0 || advB.sideboard.in.length > 0;
    if (hasSidePlan) {
      setStatus("sim-post");
      setProgressA(0);
      setProgressB(0);
      const postAEntries = postSideEntries(deckA, advA.sideboard);
      const postBEntries = postSideEntries(deckB, advB.sideboard);
      try {
        const [postStatsA, postStatsB] = await Promise.all([
          runInWorker(expandEntries(postAEntries), cfg, setProgressA),
          runInWorker(expandEntries(postBEntries), cfg, setProgressB),
        ]);
        setPostComparison(
          compareDecks(postAEntries, postStatsA, postBEntries, postStatsB),
        );
      } catch (e) {
        console.error("Post-side sim fallita:", e);
      }
    }

    setStatus("done");
  }

  async function handleBattle() {
    setBattleError(null);
    setBattleResult(null);
    setBattleProgress(0);
    setBattleStatus("resolving");

    const pA = parseDecklist(textA);
    const pB = parseDecklist(textB);
    if (pA.main.length === 0 || pB.main.length === 0) {
      setBattleError("Scegli entrambi i mazzi.");
      setBattleStatus("error");
      return;
    }
    const allNames = [...pA.main, ...pA.side, ...pB.main, ...pB.side].map(
      (l) => l.name,
    );
    let resolved;
    try {
      resolved = await resolveCards(allNames);
    } catch (e) {
      setBattleError(e instanceof Error ? e.message : String(e));
      setBattleStatus("error");
      return;
    }
    setLookup(resolved.cards);
    const deckA = buildDeck(shortName(nameA, "A"), pA.main, pA.side, resolved.cards);
    const deckB = buildDeck(shortName(nameB, "B"), pB.main, pB.side, resolved.cards);
    setSimEntries({ a: deckA.entries, b: deckB.entries });
    const expA = expandEntries(deckA.entries);
    const expB = expandEntries(deckB.entries);
    if (expA.length < 7 || expB.length < 7) {
      setBattleError("Troppe poche carte risolte. Controlla i nomi.");
      setBattleStatus("error");
      return;
    }
    setBattleStatus("running");
    try {
      const result = await runBattleInWorker(
        expA,
        expB,
        { ...DEFAULT_BATTLE },
        setBattleProgress,
      );
      setBattleResult(result);
      setBattleStatus("done");
    } catch (e) {
      setBattleError(e instanceof Error ? e.message : String(e));
      setBattleStatus("error");
    }
  }

  function mkResult(deck: Deck, stats: SimStats | undefined): DeckResult {
    return {
      deck,
      stats: stats as SimStats,
      curve: computeCurve(deck),
      landCount: countLands(deck),
      resolvedSize: resolvedSize(deck),
    };
  }

  const haveResults = resultA?.stats && resultB?.stats;

  return (
    <div className="page">
      <h1 className="page-title">Simula</h1>
      <p className="subtitle">
        Scegli due mazzi e falli sfidare: partite giocate turno per turno
        oppure una stima veloce del matchup.
      </p>

      <div className="sim-duel">
        <DeckSlot
          slot="A"
          name={nameA}
          setName={setNameA}
          text={textA}
          setText={setTextA}
          cover={coverA}
          setCover={setCoverA}
          result={resultA}
          otherName={nameB}
        />
        <DeckSlot
          slot="B"
          name={nameB}
          setName={setNameB}
          text={textB}
          setText={setTextB}
          cover={coverB}
          setCover={setCoverB}
          result={resultB}
          otherName={nameA}
        />
        <div className="sim-vs" aria-hidden="true">VS</div>
      </div>

      <div className="sim-seg" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "battle"}
          className={mode === "battle" ? "on" : ""}
          onClick={() => chooseMode("battle")}
          disabled={busy}
        >
          ⚔️ Partite reali
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "goldfish"}
          className={mode === "goldfish" ? "on" : ""}
          onClick={() => chooseMode("goldfish")}
          disabled={busy}
        >
          📊 Stima veloce
        </button>
      </div>
      {mode === "goldfish" && (
        <div className="sim-opts">
          <label className="field">
            Partite
            <select
              value={numGames}
              onChange={(e) => setNumGames(Number(e.target.value))}
              disabled={busy}
            >
              <option value={1000}>1.000</option>
              <option value={5000}>5.000</option>
              <option value={10000}>10.000</option>
              <option value={50000}>50.000</option>
            </select>
          </label>
          <label className="field">
            <input
              type="checkbox"
              checked={onPlay}
              onChange={(e) => setOnPlay(e.target.checked)}
              disabled={busy}
            />
            In gioco per primo
          </label>
        </div>
      )}
      <button
        className="primary sim-go"
        onClick={mode === "battle" ? handleBattle : handleSimulate}
        disabled={busy || !textA.trim() || !textB.trim()}
      >
        {busy
          ? "Simulazione in corso…"
          : !textA.trim() || !textB.trim()
            ? "Scegli i due mazzi"
            : "Avvia simulazione"}
      </button>
      {mode === "goldfish" && statusText && (
        <div className={`status-line ${status === "error" ? "error" : ""}`} style={{ marginTop: 8 }}>
          {statusText}
        </div>
      )}

      {mode === "goldfish" && (status === "sim-pre" || status === "sim-post") && (
        <div className="progress-wrap">
          <div className="progress">
            <div style={{ width: `${progressA * 100}%` }} />
          </div>
          <div className="progress">
            <div style={{ width: `${progressB * 100}%` }} />
          </div>
        </div>
      )}

      {mode === "battle" && battleStatus === "error" && (
        <div className="status-line error" style={{ marginTop: 8 }}>
          {battleError}
        </div>
      )}
      {mode === "battle" && battleBusy && (
        <div className="progress-wrap">
          <div className="progress">
            <div style={{ width: `${battleProgress * 100}%` }} />
          </div>
        </div>
      )}
      {mode === "battle" && battleResult && (
        <BattleResultView
          result={battleResult}
          nameA={shortName(nameA, "A")}
          nameB={shortName(nameB, "B")}
          lookup={lookup}
          listA={textA}
          listB={textB}
        />
      )}

      {mode === "goldfish" && haveResults && comparison && (
        <>
          <ComparisonView
            comparison={comparison}
            nameA={resultA!.deck.name}
            nameB={resultB!.deck.name}
            title="Stima pre-side"
            showNote
          />
          <div style={{ marginTop: 12 }}>
            <MetricsGlossary />
          </div>
        </>
      )}

      {mode === "goldfish" && postComparison && comparison && (
        <ComparisonView
          comparison={postComparison}
          nameA={resultA!.deck.name}
          nameB={resultB!.deck.name}
          title="Stima post-side"
          prevProbA={comparison.probAFavored}
        />
      )}

      {mode === "goldfish" && haveResults && adviceA && adviceB && (
        <>
          <h2 className="section-title">Suggerimenti & sideboard</h2>
          <p className="section-sub">
            Consigli euristici basati su velocità relativa e ruoli delle carte
            (rimozioni, counter, spazzavia, minacce…). Punto di partenza, non
            oro colato.
          </p>
          <div className="advice-grid">
            <AdviceView
              advice={adviceA}
              selfName={resultA!.deck.name}
              oppName={resultB!.deck.name}
            />
            <AdviceView
              advice={adviceB}
              selfName={resultB!.deck.name}
              oppName={resultA!.deck.name}
            />
          </div>
        </>
      )}

      {mode === "goldfish" && haveResults && (
        <div className="results">
          <h2 className="section-title">Statistiche di consistenza</h2>
          <div className="results-grid">
            <div className="panel">
              <h2>{resultA!.deck.name}</h2>
              <StatsView
                stats={resultA!.stats}
                curve={resultA!.curve}
                landCount={resultA!.landCount}
                deckSize={resultA!.resolvedSize}
              />
            </div>
            <div className="panel">
              <h2>{resultB!.deck.name}</h2>
              <StatsView
                stats={resultB!.stats}
                curve={resultB!.curve}
                landCount={resultB!.landCount}
                deckSize={resultB!.resolvedSize}
              />
            </div>
          </div>

          <h2 className="section-title">Replay illustrato (partita media)</h2>
          <div className="results-grid">
            <div className="panel">
              <h2>{resultA!.deck.name}</h2>
              <Replay
                game={resultA!.stats.representativeGame}
                deckName={resultA!.deck.name}
                lookup={lookup}
                keyCmc={resultA!.stats.keyCmc}
              />
            </div>
            <div className="panel">
              <h2>{resultB!.deck.name}</h2>
              <Replay
                game={resultB!.stats.representativeGame}
                deckName={resultB!.deck.name}
                lookup={lookup}
                keyCmc={resultB!.stats.keyCmc}
              />
            </div>
          </div>
        </div>
      )}

      {simEntries && (
        <FormatSuggestions
          entriesA={simEntries.a}
          entriesB={simEntries.b}
          nameA={shortName(nameA, "A")}
          nameB={shortName(nameB, "B")}
          lookup={lookup}
        />
      )}

      {mode === "goldfish" && haveResults && (
      <div className="footer-note">
        <strong>Come leggere i numeri.</strong> Le simulazioni sono "goldfish":
        ogni mazzo gioca da solo, senza avversario. Misurano consistenza, salute
        del mana e velocità. Il confronto (pre e post-side) è una stima che
        aggiunge l'interazione sulla carta, <em>non</em> una win-rate reale.
        Limiti attuali: il mana include terre e ramp (mana dork/rock e ricerca
        terre) in modo semplificato; le creature-mana non tappano il turno in
        cui entrano; le carte a doppia faccia usano la faccia frontale; i costi
        ibridi contano come generico; i ruoli delle carte sono dedotti dal testo
        (approssimazione). Dati e immagini © Scryfall.
      </div>
      )}
    </div>
  );
}

// -------------------------------------------------------------------------
// Ultimi mazzi scelti e modalità: solo questo dispositivo (mm.*).
const LAST_KEY = "mm.simDecks";
const MODE_KEY = "mm.simMode";
type LastDeck = { name: string; text: string; cover?: string };
function localGet(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function localSet(k: string, v: string): void {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* ignora */
  }
}
function loadLast(): { A?: LastDeck; B?: LastDeck } {
  try {
    return JSON.parse(localGet(LAST_KEY) ?? "{}");
  } catch {
    return {};
  }
}
function saveLast(v: { A?: LastDeck; B?: LastDeck }): void {
  localSet(LAST_KEY, JSON.stringify(v));
}

// Aspetto del mazzo (colori, illustrazione, carte, terre) dalla lista:
// una richiesta a Scryfall per lista, ricordata finché l'app è aperta.
interface DeckLook {
  colors: string[];
  art?: string;
  lands: number;
}
const lookCache = new Map<string, Promise<DeckLook>>();
function lookOf(text: string): Promise<DeckLook> {
  let p = lookCache.get(text);
  if (!p) {
    const main = parseDecklist(text).main;
    p = resolveCards(main.map((l) => l.name))
      .then(({ cards }) => {
        const found = new Set<Color>();
        let lands = 0;
        let best: { cmc: number; art?: string } | undefined;
        for (const l of main) {
          const c = cards.get(l.name.toLowerCase());
          if (!c) continue;
          if (c.isLand) {
            lands += l.quantity;
            continue;
          }
          c.colors.forEach((x) => found.add(x));
          const art = c.artCropUrl ?? c.imageUrl;
          if (art && (!best || c.cmc > best.cmc)) best = { cmc: c.cmc, art };
        }
        const colors: string[] = COLORS.filter((c) => found.has(c));
        return { colors: colors.length ? colors : ["C"], art: best?.art, lands };
      })
      .catch(() => {
        lookCache.delete(text);
        return { colors: [], lands: 0 };
      });
    lookCache.set(text, p);
  }
  return p;
}
function useDeckLook(text: string): DeckLook | null {
  const [look, setLook] = useState<DeckLook | null>(null);
  useEffect(() => {
    setLook(null);
    if (!text.trim()) return;
    let alive = true;
    const t = setTimeout(() => {
      void lookOf(text).then((l) => alive && setLook(l));
    }, 500);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [text]);
  return look;
}

const COLOR_VAR: Record<string, string> = {
  W: "var(--W)",
  U: "var(--U)",
  B: "var(--B)",
  R: "var(--R)",
  G: "var(--G)",
  C: "var(--faint)",
};
function artFallback(colors: string[]): string {
  if (colors.length === 0) return "linear-gradient(135deg, var(--panel-3), var(--border-strong))";
  const stops = colors.map((c) => COLOR_VAR[c]);
  return `linear-gradient(135deg, ${stops.length === 1 ? `${stops[0]}, ${stops[0]}` : stops.join(", ")})`;
}

interface DeckSlotProps {
  slot: "A" | "B";
  name: string;
  setName: (v: string) => void;
  text: string;
  setText: (v: string) => void;
  cover?: string;
  setCover: (v: string | undefined) => void;
  result: DeckResult | null;
  /** Nome dell'altro mazzo: i mazzi del meta del suo formato vengono prima. */
  otherName: string;
}

// Nome da mostrare nei risultati: senza "(Modern)" dei mazzi del meta.
function shortName(name: string, slot: "A" | "B"): string {
  const f = FORMATS.find((x) => name.endsWith(` (${FORMAT_LABEL[x]})`));
  const n = f ? name.slice(0, -` (${FORMAT_LABEL[f]})`.length) : name;
  return n.trim() || `Mazzo ${slot}`;
}

// Formato di un mazzo dal nome: un mio mazzo, oppure "Nome (Modern)" del meta.
function formatOfName(
  name: string,
  decks: { name: string; format: Format }[],
): Format | undefined {
  const mine = decks.find((d) => d.name === name);
  if (mine) return mine.format;
  return FORMATS.find((f) => name.endsWith(`(${FORMAT_LABEL[f]})`));
}

function DeckSlot({
  slot,
  name,
  setName,
  text,
  setText,
  cover,
  setCover,
  result,
  otherName,
}: DeckSlotProps) {
  const { decks } = useDecks();
  const meta = useMeta();
  const empty = !text.trim();
  const [open, setOpen] = useState(false);
  const look = useDeckLook(text);
  const named = formatOfName(otherName, decks);
  const prefer = named === "limited" ? undefined : named;
  const formats = prefer
    ? [prefer, ...CONSTRUCTED_FORMATS.filter((f) => f !== prefer)]
    : CONSTRUCTED_FORMATS;
  const myFormat = formatOfName(name, decks);
  // Carte del mazzo (fino alla riga "Sideboard").
  let mainCount = 0;
  for (const l of text.split("\n")) {
    if (/^\s*side/i.test(l)) break;
    const m = l.match(/^\s*(\d+)x?\s/);
    if (m) mainCount += parseInt(m[1], 10);
  }
  const sideCount = result
    ? result.deck.side.reduce((s, e) => s + (e.card ? e.quantity : 0), 0)
    : 0;
  const art = cover ?? look?.art;
  const shownName = myFormat && myFormat !== "limited"
    ? name.replace(` (${FORMAT_LABEL[myFormat]})`, "")
    : name;
  return (
    <div className={`sim-deck sim-deck-${slot.toLowerCase()}${open ? " open" : ""}`}>
      <div className="sim-deck-row">
        <span
          className="sim-deck-art"
          style={
            art
              ? { backgroundImage: `url(${art})`, backgroundColor: "var(--panel-3)" }
              : { background: artFallback(look?.colors ?? []) }
          }
        >
          <span className="sim-deck-tag">{slot}</span>
        </span>
        <div className="sim-deck-info">
          <div className="sim-deck-name">
            {empty ? "Scegli un mazzo" : shownName || `Mazzo ${slot}`}
          </div>
          {!empty && (
            <div className="sim-deck-sub">
              {look && look.colors.length > 0 && (
                <span className="sim-pips">
                  {look.colors.map((c) => (
                    <ManaSymbol key={c} sym={c} size={14} />
                  ))}
                </span>
              )}
              <span>
                {[
                  myFormat ? FORMAT_LABEL[myFormat] : null,
                  mainCount ? `${mainCount} carte` : null,
                  look ? `${look.lands} terre` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </div>
          )}
          {!empty && <ArtTag src={art} short className="art-tag--inline" />}
        </div>
        <button type="button" className="sim-change" onClick={() => setOpen(!open)}>
          {open ? "Fatto" : empty ? "Scegli" : "Cambia"}
        </button>
      </div>
      {open && (
        <div className="sim-deck-edit">
          <label className="field deck-source">
            Mazzi del meta · {meta.updatedLabel}
            <select
              value=""
              onChange={(e) => {
                const [f, idx] = e.target.value.split(":");
                const a = metaList(meta, f as Format)[Number(idx)];
                if (a?.deck) {
                  setText(a.deck);
                  setName(`${a.name} (${FORMAT_LABEL[f as Format]})`);
                  setCover(undefined);
                  setOpen(false);
                }
              }}
            >
              <option value="">— scegli un mazzo del meta —</option>
              {formats.map((f) => (
                <optgroup key={f} label={FORMAT_LABEL[f]}>
                  {metaList(meta, f).map((a, i) =>
                    a.deck ? (
                      <option key={i} value={`${f}:${i}`}>
                        {a.name}
                        {a.share ? ` · ${a.share}` : ""}
                      </option>
                    ) : null,
                  )}
                </optgroup>
              ))}
            </select>
          </label>
          {decks.length > 0 && (
            <label className="field deck-source">
              I miei mazzi
              <select
                value=""
                onChange={(e) => {
                  const d = decks.find((x) => x.id === e.target.value);
                  if (d) {
                    setText(deckToText(d));
                    setName(d.name);
                    setCover(deckCoverUrl(d));
                    setOpen(false);
                  }
                }}
              >
                <option value="">— scegli un tuo mazzo —</option>
                {decks.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <input
            className="deck-name-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nome del mazzo"
          />
          <details className="deck-text">
            <summary>
              Lista del mazzo{mainCount > 0 ? ` (${mainCount} carte)` : ""}
            </summary>
            <textarea
              className="deck-input"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setCover(undefined);
              }}
              placeholder={"Es.\n4 Lightning Bolt\n20 Mountain\n\nSideboard\n3 Abrade"}
              spellCheck={false}
            />
          </details>
        </div>
      )}
      {result && (result.deck.size !== result.resolvedSize || sideCount > 0) && (
        <div className="deck-meta">
          {result.resolvedSize} carte risolte
          {result.deck.size !== result.resolvedSize &&
            ` (su ${result.deck.size} inserite)`}
          {sideCount > 0 && ` · ${sideCount} sideboard`}
        </div>
      )}
      {result && result.deck.unresolved.length > 0 && (
        <div className="unresolved">
          ⚠️ Non trovate su Scryfall (escluse):{" "}
          {result.deck.unresolved.join(", ")}
        </div>
      )}
    </div>
  );
}

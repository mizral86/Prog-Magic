// Risultati del simulatore interattivo: win-rate reale + log di una partita.

import { locale } from "../i18n";
import { Fragment, useEffect, useState } from "react";
import {
  BattleLogLine,
  BattleResult,
  PHASE_LABEL,
  PhaseId,
  TOKEN_A,
  TOKEN_B,
} from "../sim/battle";
import { CardInfo } from "../types";
import { CardThumb } from "./CardThumb";
import { useAuth } from "../auth";
import { isAdmin } from "../moderation";

// Preferenza solo di questo dispositivo (mm.*: non si sincronizza).
const DETAIL_KEY = "mm.simLogDettagliato";
function loadDetailed(): boolean {
  try {
    return localStorage.getItem(DETAIL_KEY) === "1";
  } catch {
    return false;
  }
}

// Nel log compatto l'etichetta compare solo per le fasi "nuove": pescata,
// prima principale e combattimento si capiscono già dal testo.
const NEWS_PHASES = new Set<PhaseId>(["upkeep", "main2", "end"]);

interface Props {
  result: BattleResult;
  nameA: string;
  nameB: string;
  lookup: Map<string, CardInfo>;
  /** Liste dei mazzi (solo per il testo copiato dall'admin). */
  listA?: string;
  listB?: string;
}

// Testo completo delle partite di esempio (log dettagliato, nomi dei mazzi,
// liste): l'admin lo copia per segnalare le giocate da correggere.
function battleText(
  result: BattleResult,
  nameA: string,
  nameB: string,
  listA?: string,
  listB?: string,
): string {
  const names = (t: string) => t.split(TOKEN_A).join(nameA).split(TOKEN_B).join(nameB);
  const pct = (w: number, g: number) => (g > 0 ? `${Math.round((w / g) * 100)}%` : "-");
  const p = result.play;
  const out: string[] = [
    `SIMULAZIONE: ${nameA} (A) contro ${nameB} (B)`,
    `${result.games} partite · vittorie A ${result.winsA}, B ${result.winsB}, pareggi ${result.draws} · win-rate A ${Math.round(result.winRateA * 100)}% · turni medi ${result.avgTurns.toFixed(1)}`,
    `A vince il ${pct(p.aPlayWins, p.aPlayGames)} quando inizia e il ${pct(p.aDrawWins, p.aDrawGames)} quando pesca`,
  ];
  if (listA) out.push("", `LISTA ${nameA}:`, listA.trim());
  if (listB) out.push("", `LISTA ${nameB}:`, listB.trim());
  const scen = result.scenarios?.length
    ? result.scenarios
    : [{ winner: "draw" as const, onPlay: "A" as const, turns: 0, lines: result.sampleLog }];
  scen.forEach((sc, i) => {
    const who = (w: "A" | "B") => (w === "A" ? nameA : nameB);
    out.push(
      "",
      `===== PARTITA ${i + 1}: ${sc.winner === "draw" ? "pareggio" : `vince ${who(sc.winner)}`} al turno ${sc.turns} · inizia ${who(sc.onPlay)} =====`,
    );
    let phase: PhaseId | undefined;
    for (const l of sc.lines) {
      if (l.head) {
        out.push("", names(l.text));
        phase = undefined;
        continue;
      }
      if (l.phase && l.phase !== phase) out.push(`  [${PHASE_LABEL[l.phase]}]`);
      phase = l.phase;
      out.push(`    ${names(l.text)}`);
    }
  });
  return out.join("\n");
}

function CopyLogButton(props: {
  result: BattleResult;
  nameA: string;
  nameB: string;
  listA?: string;
  listB?: string;
}) {
  const { user } = useAuth();
  const [admin, setAdmin] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (user) void isAdmin(user.id).then((ok) => alive && setAdmin(ok));
    return () => {
      alive = false;
    };
  }, [user]);
  if (!admin) return null;
  const copy = async () => {
    const text = battleText(props.result, props.nameA, props.nameB, props.listA, props.listB);
    try {
      await navigator.clipboard.writeText(text);
      setMsg("Copiato: incollalo nella chat.");
    } catch {
      setMsg("Copia non riuscita.");
    }
  };
  return (
    <div style={{ marginTop: 10 }}>
      <button className="ghost" onClick={() => void copy()}>
        📋 Copia log delle partite (testo)
      </button>
      {msg && <span className="muted small" style={{ marginLeft: 8 }}>{msg}</span>}
      <p className="muted small" style={{ margin: "4px 0 0" }}>
        Lo vedi solo tu perché sei moderatore. Copia le 3 partite con il log dettagliato e le liste.
      </p>
    </div>
  );
}

export function BattleResultView({ result, nameA, nameB, lookup, listA, listB }: Props) {
  const a = Math.round(result.winRateA * 100);
  const b = 100 - a;
  const [pick, setPick] = useState(0);
  useEffect(() => setPick(0), [result]);
  const scenarios = result.scenarios ?? [];
  const scen = scenarios[pick] ?? scenarios[0];
  const [detailed, setDetailed] = useState(loadDetailed);
  const toggleDetailed = (v: boolean) => {
    setDetailed(v);
    try {
      localStorage.setItem(DETAIL_KEY, v ? "1" : "0");
    } catch {
      /* ignora */
    }
  };
  const allLines: BattleLogLine[] = scen ? scen.lines : result.sampleLog;
  // Compatto: solo ciò che succede. Dettagliato: tutte le fasi, anche vuote.
  const lines = detailed ? allLines : allLines.filter((l) => !l.extra);
  const nameOf = (w: "A" | "B") => (w === "A" ? nameA : nameB);
  const pct = (w: number, g: number) =>
    g > 0 ? `${Math.round((w / g) * 100)}%` : "—";
  const pl = result.play;
  // Iniziare dovrebbe aiutare; se le due percentuali differiscono meno di
  // quanto può fare il caso (2 errori standard), lo diciamo.
  const playEdge = (() => {
    if (!pl || pl.aPlayGames < 20 || pl.aDrawGames < 20) return null;
    const a = pl.aPlayWins / pl.aPlayGames;
    const b = pl.aDrawWins / pl.aDrawGames;
    const se = Math.sqrt(
      (a * (1 - a)) / pl.aPlayGames + (b * (1 - b)) / pl.aDrawGames,
    );
    return Math.abs(a - b) <= 2 * se ? "noise" : null;
  })();

  // Sostituisce i segnaposto dei giocatori con i nomi colorati dei mazzi.
  const render = (text: string) =>
    text.split(/(⟦A⟧|⟦B⟧)/).map((part, i) =>
      part === TOKEN_A ? (
        <strong key={i} className="bl-a">
          {nameA}
        </strong>
      ) : part === TOKEN_B ? (
        <strong key={i} className="bl-b">
          {nameB}
        </strong>
      ) : (
        <Fragment key={i}>{part}</Fragment>
      ),
    );

  return (
    <div className="comparison">
      <h2 style={{ marginTop: 0 }}>Win-rate simulata (partite interattive)</h2>
      <div className="versus">
        <div className="side">
          <div className="pct" style={{ color: "var(--accent)" }}>
            {a}%
          </div>
          <div style={{ fontSize: 13 }}>{nameA}</div>
        </div>
        <div className="vs">vs</div>
        <div className="side">
          <div className="pct" style={{ color: "var(--accent-2)" }}>
            {b}%
          </div>
          <div style={{ fontSize: 13 }}>{nameB}</div>
        </div>
      </div>
      <div className="prob-bar">
        <div className="a" style={{ width: `${a}%` }} />
        <div className="b" style={{ width: `${b}%` }} />
      </div>

      <div className="stat-cards" style={{ marginTop: 12 }}>
        <div className="stat-card">
          <div className="value" style={{ color: "var(--accent)" }}>
            {result.winsA.toLocaleString(locale())}
          </div>
          <div className="label">Vinte da {nameA}</div>
        </div>
        <div className="stat-card">
          <div className="value" style={{ color: "var(--accent-2)" }}>
            {result.winsB.toLocaleString(locale())}
          </div>
          <div className="label">Vinte da {nameB}</div>
        </div>
        <div className="stat-card">
          <div className="value">{result.games.toLocaleString(locale())}</div>
          <div className="label">Partite giocate</div>
        </div>
        <div className="stat-card">
          <div className="value">{result.avgTurns.toFixed(1)}</div>
          <div className="label">Turni medi</div>
        </div>
      </div>

      {pl && pl.aPlayGames + pl.aDrawGames > 0 && (
        <div className="play-draw small">
          <div>
            <strong className="bl-a">{nameA}</strong> vince il{" "}
            {pct(pl.aPlayWins, pl.aPlayGames)} quando inizia e il{" "}
            {pct(pl.aDrawWins, pl.aDrawGames)} quando pesca.
          </div>
          <div>
            <strong className="bl-b">{nameB}</strong> vince il{" "}
            {pct(pl.aDrawGames - pl.aDrawWins, pl.aDrawGames)} quando inizia e
            il {pct(pl.aPlayGames - pl.aPlayWins, pl.aPlayGames)} quando pesca.
          </div>
          {playEdge === "noise" && (
            <div className="muted">
              Qui la differenza tra iniziare e pescare è così piccola da
              rientrare nel caso: con un mazzo molto più forte dell'altro chi
              inizia conta poco.
            </div>
          )}
        </div>
      )}

      <div className="panel scen-box">
        <h3 className="stat-title">Partite di esempio</h3>
        <p className="muted small" style={{ margin: "0 0 8px" }}>
          Tre partite tipiche, vinte in proporzione alla win-rate e di durata
          vicina alla media. Turno per turno, i due mazzi si rispondono.
        </p>
        {scenarios.length > 0 && (
          <select
            className="scen-select"
            value={pick}
            onChange={(e) => setPick(Number(e.target.value))}
            aria-label="Partita di esempio"
          >
            {scenarios.map((sc, i) => (
              <option key={i} value={i}>
                {`Partita ${i + 1}: ${
                  sc.winner === "draw"
                    ? "pareggio"
                    : `vince ${nameOf(sc.winner)}`
                } al turno ${sc.turns} · inizia ${nameOf(sc.onPlay)}`}
              </option>
            ))}
          </select>
        )}
        <label className="bl-detail-toggle small">
          <input
            type="checkbox"
            checked={detailed}
            onChange={(e) => toggleDetailed(e.target.checked)}
          />
          Log dettagliato (tutte le fasi del turno)
        </label>
        <div className="battle-log">
          {lines.map((line, i) => (
            <Fragment key={i}>
              {line.phase &&
                line.phase !== lines[i - 1]?.phase &&
                (detailed || NEWS_PHASES.has(line.phase)) && (
                  <div className={`bl-phase bl-ph-${line.phase}`}>
                    {PHASE_LABEL[line.phase]}
                  </div>
                )}
              <div
                className={`bl-line${line.head ? " bl-head" : ""}${line.extra ? " bl-extra" : ""}`}
              >
                <span className="bl-text">{render(line.text)}</span>
                {line.cards && line.cards.length > 0 && (
                  <span className="bl-thumbs">
                    {line.cards.map((n, j) => (
                      <CardThumb key={j} name={n} lookup={lookup} size={30} />
                    ))}
                  </span>
                )}
              </div>
            </Fragment>
          ))}
        </div>
        <CopyLogButton result={result} nameA={nameA} nameB={nameB} listA={listA} listB={listB} />
      </div>
    </div>
  );
}

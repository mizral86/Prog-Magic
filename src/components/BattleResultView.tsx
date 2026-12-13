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
import { WinRing } from "./WinRing";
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

  // Log come chat: le azioni di A a sinistra, quelle di B a destra.
  const items = chatItems(lines, detailed);
  const scenLabel = (sc: (typeof scenarios)[number], i: number) =>
    sc.winner === "draw"
      ? `Partita ${i + 1} · pareggio · T${sc.turns}`
      : `Partita ${i + 1} · vince ${sc.winner} · T${sc.turns}`;

  return (
    <div className="comparison sim-result">
      <h2 className="sim-h">Partite reali</h2>
      <WinRing
        pctA={a}
        nameA={nameA}
        nameB={nameB}
        valueA={result.winsA.toLocaleString(locale())}
        valueB={result.winsB.toLocaleString(locale())}
        note={
          result.draws > 0
            ? `${result.games.toLocaleString(locale())} partite · ${result.draws.toLocaleString(locale())} pareggi · ${result.avgTurns.toFixed(1)} turni medi`
            : `${result.games.toLocaleString(locale())} partite · ${result.avgTurns.toFixed(1)} turni medi`
        }
      />

      {pl && pl.aPlayGames + pl.aDrawGames > 0 && (
        <div className="sim-pd">
          <div className="sim-pd-head small muted">
            Vittorie di <strong className="bl-a">{nameA}</strong> contro{" "}
            <strong className="bl-b">{nameB}</strong>
          </div>
          {(
            [
              ["Inizia", pl.aPlayWins, pl.aPlayGames],
              ["Pesca", pl.aDrawWins, pl.aDrawGames],
            ] as const
          ).map(([label, w, g]) => (
            <div key={label} className="sim-pd-row">
              <span>{label}</span>
              <div className="sim-bar">
                <div style={{ width: `${g > 0 ? (w / g) * 100 : 50}%` }} />
              </div>
              <b>{pct(w, g)}</b>
            </div>
          ))}
          {playEdge === "noise" && (
            <div className="muted small">
              Qui la differenza tra iniziare e pescare è così piccola da
              rientrare nel caso: con un mazzo molto più forte dell'altro chi
              inizia conta poco.
            </div>
          )}
        </div>
      )}

      <h3 className="sim-h sim-h3">Partite di esempio</h3>
      {scenarios.length > 0 && (
        <div className="sim-chips" role="tablist" aria-label="Partita di esempio">
          {scenarios.map((sc, i) => (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={i === pick}
              className={i === pick ? "on" : ""}
              onClick={() => setPick(i)}
            >
              {scenLabel(sc, i)}
            </button>
          ))}
        </div>
      )}
      {scen && (
        <p className="muted small" style={{ margin: "0 0 6px" }}>
          {scen.winner === "draw"
            ? `Pareggio al turno ${scen.turns} · inizia ${nameOf(scen.onPlay)}`
            : `Vince ${nameOf(scen.winner)} al turno ${scen.turns} · inizia ${nameOf(scen.onPlay)}`}
        </p>
      )}
      <label className="bl-detail-toggle small">
        <input
          type="checkbox"
          checked={detailed}
          onChange={(e) => toggleDetailed(e.target.checked)}
        />
        Log dettagliato (tutte le fasi del turno)
      </label>
      <div className="sim-chat">
        {items.map((it, i) => {
          if (it.kind === "turn")
            return (
              <div key={i} className="sim-turn">
                <span>
                  {`Turno ${it.n} · `}
                  {it.who ? <strong className={it.who === "A" ? "bl-a" : "bl-b"}>{nameOf(it.who)}</strong> : null}
                </span>
                {it.lifeA !== undefined && (
                  <span className="sim-life" title="Punti vita">
                    <b className="bl-a">{it.lifeA}</b> ❤ <b className="bl-b">{it.lifeB}</b>
                  </span>
                )}
              </div>
            );
          if (it.kind === "phase")
            return (
              <div key={i} className={`sim-phase bl-ph-${it.phase}`}>
                {PHASE_LABEL[it.phase]}
              </div>
            );
          if (it.kind === "note")
            return (
              <div key={i} className="sim-note">
                {render(it.text)}
              </div>
            );
          return (
            <div
              key={i}
              className={`sim-bub ${it.side === "A" ? "a" : it.side === "B" ? "b" : "n"}${it.extra ? " extra" : ""}`}
            >
              <div>{render(it.text)}</div>
              {it.cards && it.cards.length > 0 && (
                <div className="sim-thumbs">
                  {it.cards.map((n, j) => (
                    <CardThumb key={j} name={n} lookup={lookup} size={34} />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <CopyLogButton result={result} nameA={nameA} nameB={nameB} listA={listA} listB={listB} />
    </div>
  );
}

type ChatItem =
  | { kind: "turn"; n: number; who?: "A" | "B"; lifeA?: number; lifeB?: number }
  | { kind: "phase"; phase: PhaseId }
  | { kind: "note"; text: string }
  | { kind: "line"; side: "A" | "B" | "N"; text: string; cards?: string[]; extra?: boolean };

const TURN_RE = /^Turno (\d+) · (⟦A⟧|⟦B⟧) \(vita (-?\d+), avversario (-?\d+)\)/;

// Divide il log in turni (con i punti vita), etichette di fase e "fumetti"
// assegnati al giocatore che agisce: chi apre la riga, altrimenti l'unico
// nominato, altrimenti chi è di turno.
function chatItems(lines: BattleLogLine[], detailed: boolean): ChatItem[] {
  const out: ChatItem[] = [];
  let active: "A" | "B" | undefined;
  let phase: PhaseId | undefined;
  for (const l of lines) {
    if (l.head) {
      const m = l.text.match(TURN_RE);
      phase = undefined;
      if (m) {
        const who = m[2] === TOKEN_A ? "A" : "B";
        const me = Number(m[3]);
        const opp = Number(m[4]);
        active = who;
        out.push({
          kind: "turn",
          n: Number(m[1]),
          who,
          lifeA: who === "A" ? me : opp,
          lifeB: who === "A" ? opp : me,
        });
      } else out.push({ kind: "note", text: l.text });
      continue;
    }
    if (l.phase && l.phase !== phase && (detailed || NEWS_PHASES.has(l.phase)))
      out.push({ kind: "phase", phase: l.phase });
    phase = l.phase;
    const t = l.text.trimStart();
    const hasA = t.includes(TOKEN_A);
    const hasB = t.includes(TOKEN_B);
    const side: "A" | "B" | "N" = t.startsWith(TOKEN_A)
      ? "A"
      : t.startsWith(TOKEN_B)
        ? "B"
        : hasA !== hasB
          ? hasA
            ? "A"
            : "B"
          : (active ?? "N");
    out.push({ kind: "line", side, text: l.text, cards: l.cards, extra: l.extra });
  }
  return out;
}

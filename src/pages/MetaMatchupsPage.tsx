// Tabella degli scontri tra gli archetipi più giocati di un formato
// (Mazzi → Meta → Tabella scontri): % vittorie del mazzo in riga contro
// quello in colonna, dai turni dei tornei. Caselle chiare = poche partite.

import { useLocation, useNavigate, useParams } from "react-router-dom";
import { CONSTRUCTED_FORMATS, Format } from "../decks";
import { archetypePath, useMetaDetails } from "../metagame";
import { META_FORMAT_LABEL } from "../components/MetaBits";
import { useSessionState } from "../sessionState";

const isFormat = (f: string | undefined): f is Format =>
  !!f && (CONSTRUCTED_FORMATS as readonly string[]).includes(f);

const SIZES = [8, 12];

/** Sotto questo numero di partite la casella è sbiadita. */
const FEW = 10;
/** Da qui in su il colore è pieno: con meno partite è più tenue. */
const SOLID = 20;

const MONO: Record<string, string> = { White: "W", Blue: "U", Black: "B", Red: "R", Green: "G" };

const short = (n: string) =>
  n
    .replace(/\bControl\b/, "Ctrl")
    .replace(/\bMidrange\b/, "Mid")
    .replace(/\bSacrifice\b/, "Sac")
    .replace(/\bReanimator\b/, "Reanim.")
    .replace(/\bLandfall\b/, "Land.")
    .replace(/\bSpellementals\b/, "Spellem.")
    .replace(/^Mono (White|Blue|Black|Red|Green)\b/, (_, c: string) => `Mono ${MONO[c]}`);

export default function MetaMatchupsPage() {
  const params = useParams();
  const format: Format = isFormat(params.format) ? params.format : "modern";
  const details = useMetaDetails(format);
  const navigate = useNavigate();
  const location = useLocation();
  const [size, setSize] = useSessionState(`mm.matrix.${format}`, 8);
  const back = () => {
    if (location.key !== "default") navigate(-1);
    else navigate("/mazzi", { replace: true });
  };

  return (
    <div className="page meta-page">
      <button type="button" className="link-btn meta-back" onClick={back}>
        {`‹ Meta · ${META_FORMAT_LABEL[format]}`}
      </button>
      <h1 className="page-title" style={{ marginTop: 4 }}>
        Tabella scontri
      </h1>
      {details.status !== "ok" ? (
        <p className="muted">
          {details.status === "loading" ? "Carico le statistiche…" : "Statistiche non disponibili (sei offline?)."}
        </p>
      ) : (
        (() => {
          const data = details.data;
          const names = data.archetypes.slice(0, size).map((a) => a.name);
          return (
            <>
              <p className="muted small" style={{ marginTop: 0 }}>
                {`${META_FORMAT_LABEL[format]} · % vittorie del mazzo in riga contro quello in colonna · ultimi ${data.muDays} giorni, ${data.matches} scontri`}
              </p>
              <div className="meta-seg" style={{ marginBottom: 8 }}>
                {SIZES.map((s) => (
                  <button key={s} type="button" className={size === s ? "on" : ""} onClick={() => setSize(s)}>
                    {`Primi ${s}`}
                  </button>
                ))}
              </div>
              <div className="panel meta-matrix-wrap">
                <table className="meta-matrix">
                  <thead>
                    <tr>
                      <th />
                      {names.map((n) => (
                        <th key={n} className="mm-col">
                          <span>{short(n)}</span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.archetypes.slice(0, size).map((a) => (
                      <tr key={a.name}>
                        <th className="mm-row">
                          <button type="button" className="link-btn" onClick={() => navigate(archetypePath(format, a.name))}>
                            {short(a.name)}
                          </button>
                        </th>
                        {names.map((opp) => {
                          if (opp === a.name) return <td key={opp} className="mm-self" />;
                          const v = a.matchups[opp];
                          if (!v) return <td key={opp} className="mm-none">–</td>;
                          const r = v[0] / v[1];
                          const strength = Math.min(1, Math.abs(r - 0.5) * 2.4) * Math.min(1, v[1] / SOLID);
                          const bg =
                            r >= 0.5
                              ? `rgba(47, 170, 90, ${0.12 + strength * 0.6})`
                              : `rgba(215, 65, 45, ${0.12 + strength * 0.6})`;
                          return (
                            <td
                              key={opp}
                              className={v[1] < FEW ? "mm-few" : ""}
                              style={{ background: bg }}
                              title={`${a.name} contro ${opp}: ${v[0]} vinte su ${v[1]}`}
                            >
                              {Math.round(r * 100)}
                              <small>{v[1]}</small>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="muted small">
                Il numero piccolo è quante partite. Caselle sbiadite = meno di 10 partite, "–" =
                nessuna partita. Dati dai tornei cartacei su melee.gg e dalla top 8 dei Challenge
                MTGO, specchi esclusi. Tocca un mazzo per la sua pagina.
              </p>
            </>
          );
        })()
      )}
    </div>
  );
}

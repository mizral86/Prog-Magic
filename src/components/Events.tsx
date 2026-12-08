// Gioca > Eventi: tornei Magic dal vivo vicino a te.
//
// In alto la posizione (GPS o città), poi il riquadro "RCQ vicino a te" con i
// link ai siti che li elencano (Wizards non ha un elenco pubblico da cui
// l'app possa leggerli), poi i grandi eventi di Fanfinity e il Paupergeddon:
// tutti, anche lontani, con la distanza da te, filtri per tipo e formato.

import { useMemo, useState } from "react";
import { locale, tr } from "../i18n";
import {
  CITIES,
  distanceKm,
  EVENTS,
  FANFINITY_EVENTS,
  loadPlace,
  MagicEvent,
  nearestCity,
  PAUPERGEDDON,
  Place,
  savePlace,
  UNITY_LEAGUE,
  upcoming,
  WIZARDS_LOCATOR,
} from "../events";

const KIND_LABEL: Record<string, string> = {
  rc: "Regional Championship",
  spotlight: "Magic Spotlight",
  commandfest: "CommandFest",
  pauper: "Paupergeddon",
  qualifier: "Qualificazione",
  other: "Altro",
};

const KIND_ORDER = ["rc", "spotlight", "commandfest", "pauper", "qualifier", "other"];

function dateRange(e: MagicEvent): string {
  const loc = locale();
  const s = new Date(`${e.start}T12:00:00`);
  const en = new Date(`${e.end}T12:00:00`);
  const sameMonth = s.getMonth() === en.getMonth() && s.getFullYear() === en.getFullYear();
  if (e.start === e.end) {
    return s.toLocaleDateString(loc, { day: "numeric", month: "long", year: "numeric" });
  }
  if (sameMonth) {
    return `${s.getDate()}–${en.toLocaleDateString(loc, { day: "numeric", month: "long", year: "numeric" })}`;
  }
  return `${s.toLocaleDateString(loc, { day: "numeric", month: "short" })} – ${en.toLocaleDateString(loc, {
    day: "numeric",
    month: "short",
    year: "numeric",
  })}`;
}

function daysUntil(e: MagicEvent): number {
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const [y, m, d] = e.start.split("-").map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - today) / 86400_000);
}

function whenLabel(e: MagicEvent): string | null {
  const n = daysUntil(e);
  if (n <= 0) return tr("In corso", "Happening now");
  if (n === 1) return tr("Domani", "Tomorrow");
  if (n <= 30) return tr(`Tra ${n} giorni`, `In ${n} days`);
  return null;
}

function kmLabel(km: number): string {
  if (km < 10) return "meno di 10 km";
  return `${Math.round(km / 10) * 10} km`;
}

export function Events() {
  const [place, setPlace] = useState<Place | null>(loadPlace);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [kind, setKind] = useState<string>("all");
  const [format, setFormat] = useState<string>("all");
  const [sort, setSort] = useState<"date" | "distance">("date");

  function choose(p: Place | null) {
    setPlace(p);
    savePlace(p);
  }

  function useGps() {
    if (!navigator.geolocation) {
      setGeoError(tr("Il telefono non dà la posizione: scegli la città.", "Location isn't available: pick a city."));
      return;
    }
    setLocating(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const { latitude: lat, longitude: lng } = pos.coords;
        const near = nearestCity(lat, lng);
        choose({ name: tr(`Vicino a ${near.name}`, `Near ${near.name}`), lat, lng });
      },
      () => {
        setLocating(false);
        setGeoError(
          tr(
            "Posizione non concessa: scegli la città dall'elenco.",
            "Location not allowed: pick a city from the list.",
          ),
        );
      },
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 3600_000 },
    );
  }

  const all = useMemo(() => upcoming(EVENTS.events), []);
  const kinds = useMemo(
    () => KIND_ORDER.filter((k) => all.some((e) => e.kind === k)),
    [all],
  );
  const formats = useMemo(
    () => [...new Set(all.map((e) => e.format).filter((f): f is string => !!f))].sort(),
    [all],
  );

  const list = useMemo(() => {
    const withKm = all
      .filter((e) => kind === "all" || e.kind === kind)
      .filter((e) => format === "all" || e.format === format)
      .map((e) => ({
        e,
        km: place && e.lat != null && e.lng != null ? distanceKm(place, { lat: e.lat, lng: e.lng }) : null,
      }));
    if (sort === "distance" && place) {
      withKm.sort((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity) || a.e.start.localeCompare(b.e.start));
    }
    return withKm;
  }, [all, kind, format, sort, place]);

  const pauperNext = all.some((e) => e.kind === "pauper");

  return (
    <div className="events">
      <p className="muted events-intro">
        Grandi tornei di Magic dal vivo: Regional Championship, Magic Spotlight e CommandFest di Fanfinity in
        tutta Europa e il Paupergeddon. Per gli RCQ nei negozi vicini c'è il riquadro qui sotto.
      </p>

      <section className="panel events-where">
        <h2>Dove sei</h2>
        <div className="row events-where-row">
          <button type="button" className="primary" onClick={useGps} disabled={locating}>
            {locating ? "Cerco la posizione…" : "📍 Usa la mia posizione"}
          </button>
          <select
            aria-label="Città"
            value={place && CITIES.some((c) => c.name === place.name) ? place.name : ""}
            onChange={(ev) => {
              const c = CITIES.find((x) => x.name === ev.target.value);
              choose(c ?? null);
            }}
          >
            <option value="">{place && !CITIES.some((c) => c.name === place.name) ? place.name : "Scegli la città…"}</option>
            {CITIES.map((c) => (
              <option key={c.name} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        {geoError && <p className="events-error">{geoError}</p>}
        <p className="muted events-small">
          La posizione resta solo su questo telefono: serve a calcolare le distanze.
        </p>
      </section>

      <section className="panel events-rcq">
        <h2>RCQ vicino a te</h2>
        <p className="events-small">
          Gli RCQ (Regional Championship Qualifier) si giocano nei negozi e cambiano ogni settimana. Wizards non
          offre un elenco pubblico che l'app possa leggere, quindi li trovi aggiornati su questi siti: cerca{" "}
          <strong>{place ? place.name.replace(/^Vicino a /, "") : "la tua città"}</strong> e scegli "Regional
          Championship Qualifier".
        </p>
        <div className="events-links">
          <a className="events-link" href={WIZARDS_LOCATOR} target="_blank" rel="noreferrer">
            <span className="events-link-title">Locator ufficiale Wizards ↗</span>
            <span className="events-link-sub">Tutti gli RCQ e i tornei dei negozi WPN, con la mappa</span>
          </a>
          <a className="events-link" href={UNITY_LEAGUE} target="_blank" rel="noreferrer">
            <span className="events-link-title">Unity League ↗</span>
            <span className="events-link-sub">RCQ e tornei in Italia, Svizzera e Germania, filtro per distanza</span>
          </a>
        </div>
      </section>

      <h3 className="events-heading">Grandi eventi</h3>
      <div className="events-filters">
        <div className="chips">
          <button type="button" className={`chip toggle ${kind === "all" ? "on" : ""}`} onClick={() => setKind("all")}>
            Tutti
          </button>
          {kinds.map((k) => (
            <button
              key={k}
              type="button"
              className={`chip toggle ${kind === k ? "on" : ""}`}
              onClick={() => setKind(k)}
            >
              {KIND_LABEL[k] ?? k}
            </button>
          ))}
        </div>
        <div className="row events-filter-row">
          <label className="events-select">
            Formato{" "}
            <select value={format} onChange={(ev) => setFormat(ev.target.value)}>
              <option value="all">Tutti</option>
              {formats.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </label>
          <div className="segmented">
            <button type="button" className={sort === "date" ? "on" : ""} onClick={() => setSort("date")}>
              Per data
            </button>
            <button
              type="button"
              className={sort === "distance" ? "on" : ""}
              onClick={() => setSort("distance")}
              disabled={!place}
              title={place ? undefined : "Prima indica dove sei"}
            >
              Più vicini
            </button>
          </div>
        </div>
      </div>

      {list.length === 0 ? (
        <p className="muted">Nessun evento con questi filtri.</p>
      ) : (
        <ul className="events-list">
          {list.map(({ e, km }) => {
            const when = whenLabel(e);
            return (
              <li key={e.id} className={`events-card kind-${e.kind}`}>
                <div className="events-card-date">
                  <span className="events-day">{new Date(`${e.start}T12:00:00`).getDate()}</span>
                  <span className="events-month">
                    {new Date(`${e.start}T12:00:00`).toLocaleDateString(locale(), { month: "short" })}
                  </span>
                </div>
                <div className="events-card-body">
                  <a className="events-title" href={e.url} target="_blank" rel="noreferrer">
                    {e.title}
                  </a>
                  <div className="events-meta">
                    <span>{dateRange(e)}</span>
                    {e.city && <span>· {e.city}</span>}
                    {km != null && <span className="events-km">· {kmLabel(km)}</span>}
                  </div>
                  <div className="events-tags">
                    <span className="chip">{KIND_LABEL[e.kind] ?? e.kind}</span>
                    {e.format && <span className="chip">{e.format}</span>}
                    {when && <span className="chip events-soon">{when}</span>}
                    <span className="events-source">{e.source === "paupergeddon" ? "paupergeddon.com" : "Fanfinity"}</span>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {!pauperNext && (kind === "all" || kind === "pauper") && (
        <p className="events-small events-pauper-note">
          <strong>Paupergeddon</strong>: la prossima edizione non è ancora annunciata.{" "}
          <a href={PAUPERGEDDON} target="_blank" rel="noreferrer">
            paupergeddon.com ↗
          </a>
        </p>
      )}

      <p className="muted events-small events-footer">
        Elenco aggiornato ogni giorno da{" "}
        <a href={FANFINITY_EVENTS} target="_blank" rel="noreferrer">
          fanfinity.gg
        </a>{" "}
        e{" "}
        <a href={PAUPERGEDDON} target="_blank" rel="noreferrer">
          paupergeddon.com
        </a>
        {EVENTS.updated ? ` (ultimo aggiornamento ${new Date(`${EVENTS.updated}T12:00:00`).toLocaleDateString(locale())})` : ""}.
        Controlla sempre date e iscrizioni sul sito dell'evento.
      </p>
    </div>
  );
}

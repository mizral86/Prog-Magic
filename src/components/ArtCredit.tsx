// Crediti delle illustrazioni (artista e ©), come chiede Scryfall per le
// immagini ritagliate. ArtTag: piccola etichetta sopra una sola immagine.
// ArtCredit: riga in fondo a una schermata con tante immagini piccole.

import { artistList, useArtists } from "../artists";
import { getLang, tr } from "../i18n";

const WOTC = "©Wizards of the Coast";

export function ArtTag({ src, short, className = "" }: { src?: string | null; short?: boolean; className?: string }) {
  const [artist] = useArtists([src]);
  if (!src || !artist) return null;
  return (
    <span className={`art-tag ${className}`} translate="no">
      🎨 {artist} · {short ? "©WotC" : WOTC}
    </span>
  );
}

export function ArtCredit({
  sources,
  lead,
  hint,
  className = "",
}: {
  sources: (string | undefined | null)[];
  /** Inizio della frase, es. "Copertine:". */
  lead?: string;
  /** Frase in più alla fine (es. "Tocca una carta per vedere chi l'ha disegnata."). */
  hint?: string;
  className?: string;
}) {
  const names = useArtists(sources);
  if (!sources.some(Boolean)) return null;
  const en = getLang() === "en";
  return (
    <p className={`art-credit muted small ${className}`}>
      {lead ? `${lead} ` : ""}
      {names.length
        ? `${tr("illustrazioni di", "art by")} ${artistList(names, 3, en)} · ${WOTC}.`
        : `${tr("illustrazioni", "art")} ${WOTC}.`}
      {hint ? ` ${hint}` : ""}
    </p>
  );
}

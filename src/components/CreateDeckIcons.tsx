// Icone dei pulsanti di Mazzi > Crea: linea dorata in un riquadro scuro con
// bordo oro, ritagliate dall'immagine di Luciano (maschere PNG, colore da CSS:
// classi .cd-tile e .cd-glyph--empty/paste/con/cmd in styles.css).
// Disegni originali, niente simboli Wizards.

export type CreateIconKind = "empty" | "paste" | "con" | "cmd";

export function CreateDeckIcon({ kind }: { kind: CreateIconKind }) {
  return (
    <span className="cd-tile" aria-hidden="true">
      <span className={`cd-glyph cd-glyph--${kind}`} />
    </span>
  );
}

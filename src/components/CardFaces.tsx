// Retro delle carte bifronti e carte "flip" (da girare di 180°).
//
// Le bifronti (transform, modal_dfc…) hanno un'immagine per faccia: il tasto
// "Gira" mostra l'altra. Le flip (Kamigawa: Akki Lavarunner…) hanno una sola
// immagine con la seconda metà capovolta: il tasto ruota la carta.
// Collezione e mazzi salvano dati ridotti senza la forma della carta: in quel
// caso si scaricano una volta i dati completi della stampa.

import { useEffect, useState } from "react";
import { CardInfo } from "../types";
import { cardById } from "../scryfall";

export interface CardFaces {
  /** "dfc" = due immagini, "flip" = ruota di 180°, null = carta normale. */
  kind: "dfc" | "flip" | null;
  backImageUrl?: string;
  backImageLargeUrl?: string;
  backName?: string;
}

function facesOf(c: CardInfo): CardFaces {
  if (c.backImageUrl)
    return {
      kind: "dfc",
      backImageUrl: c.backImageUrl,
      backImageLargeUrl: c.backImageLargeUrl,
      backName: c.backName,
    };
  return { kind: c.layout === "flip" ? "flip" : null };
}

const cache = new Map<string, CardFaces>();

export function useCardFaces(card: CardInfo | null | undefined): CardFaces {
  const known = !!card && card.layout !== undefined;
  const id = card?.scryfallId;
  const [faces, setFaces] = useState<CardFaces>(() =>
    card ? (known ? facesOf(card) : cache.get(id ?? "") ?? { kind: null }) : { kind: null },
  );
  useEffect(() => {
    if (!card) return setFaces({ kind: null });
    if (known) return setFaces(facesOf(card));
    if (!id) return setFaces({ kind: null });
    const hit = cache.get(id);
    if (hit) return setFaces(hit);
    setFaces({ kind: null });
    let off = false;
    cardById(id)
      .then((full) => {
        const f = full ? facesOf(full) : { kind: null };
        cache.set(id, f);
        if (!off) setFaces(f);
      })
      .catch(() => undefined);
    return () => {
      off = true;
    };
  }, [card, known, id]);
  return faces;
}

/** Tasto "Gira" sovrapposto all'immagine della carta. */
export function FlipButton({
  faces,
  flipped,
  onFlip,
  className = "",
}: {
  faces: CardFaces;
  flipped: boolean;
  onFlip: () => void;
  className?: string;
}) {
  if (!faces.kind) return null;
  const label =
    faces.kind === "flip" ? "Ruota la carta" : flipped ? "Mostra il fronte" : "Mostra il retro";
  return (
    <button
      type="button"
      className={`card-flip-btn ${className}`}
      onClick={(e) => {
        e.stopPropagation();
        onFlip();
      }}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
      aria-label={label}
      title={label}
    >
      ⟲ <span>{faces.kind === "flip" ? "Ruota" : flipped ? "Fronte" : "Retro"}</span>
    </button>
  );
}

/** Immagine da mostrare per il lato scelto (normale o grande). */
export function faceSrc(
  card: { imageUrl?: string; imageLargeUrl?: string },
  faces: CardFaces,
  flipped: boolean,
  large = false,
): string | undefined {
  if (flipped && faces.kind === "dfc")
    return large ? faces.backImageLargeUrl ?? faces.backImageUrl : faces.backImageUrl;
  return large ? card.imageLargeUrl ?? card.imageUrl : card.imageUrl;
}

export function flipClass(faces: CardFaces, flipped: boolean): string {
  return flipped && faces.kind === "flip" ? "card-rotated" : "";
}

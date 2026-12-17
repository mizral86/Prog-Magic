// Scheda carta > "Dalla storia": piano dell'edizione, planeswalker raffigurato
// e capitolo della saga, con i link alle pagine di Gioca > Impara > Storia.

import { useNavigate } from "react-router-dom";
import { getLang } from "../i18n";
import { chapterForSet, planeForSet, T, walkerForType } from "../lore/data";
import { CardInfo } from "../types";

const EN = getLang() === "en";
const L = (t: T) => (EN ? t[1] : t[0]);
const ui = (it: string, en: string) => (EN ? en : it);

export function CardLore({ card, onClose }: { card: CardInfo; onClose: () => void }) {
  const navigate = useNavigate();
  const plane = planeForSet(card.setCode);
  const walker = walkerForType(card.typeLine);
  const ch = chapterForSet(card.setCode);
  if (!plane && !walker && !ch && !card.flavorText) return null;
  const open = (target: string) => {
    onClose();
    navigate(`/gioca?storia=${encodeURIComponent(target)}`);
  };
  return (
    <div className="card-lore" translate="no">
      <h3 className="mini-title">{ui("Dalla storia", "From the story")}</h3>
      {card.flavorText && <p className="card-lore-flavor">{card.flavorText}</p>}
      {(plane || walker || ch) && (
        <div className="card-lore-links">
          {walker && (
            <button type="button" className="card-lore-link" onClick={() => open(`walker:${walker.id}`)}>
              <span className="card-lore-ico">✦</span>
              <span>
                <b>{walker.full}</b>
                <span className="muted small">Planeswalker</span>
              </span>
            </button>
          )}
          {plane && (
            <button type="button" className="card-lore-link" onClick={() => open(`plane:${plane.id}`)}>
              <span className="card-lore-ico">🌍</span>
              <span>
                <b>{L(plane.name)}</b>
                <span className="muted small">{ui("Piano", "Plane")}</span>
              </span>
            </button>
          )}
          {ch && (
            <button type="button" className="card-lore-link wide" onClick={() => open(`saga:${ch.saga.id}:${ch.index}`)}>
              <span className="card-lore-ico">📖</span>
              <span>
                <b>{L(ch.chapter.title)}</b>
                <span className="muted small">
                  {L(ch.saga.title)} · {ui("capitolo", "chapter")} {ch.index + 1} {ui("di", "of")} {ch.saga.chapters.length}
                </span>
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

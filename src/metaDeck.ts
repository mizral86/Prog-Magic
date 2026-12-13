// Crea un mazzo da una lista del meta (pannello Meta e pagina archetipo):
// il mazzo nasce subito, le carte arrivano appena Scryfall le riconosce.
// Le carte non trovate finiscono nelle note del mazzo (scheda Info).

import { useNavigate } from "react-router-dom";
import { Format, useDecks } from "./decks";
import { parseAndResolve } from "./deckIO";
import { tr } from "./i18n";

export function useCreateDeckFromList() {
  const decks = useDecks();
  const navigate = useNavigate();
  return (name: string, format: Format, deck?: string) => {
    const id = decks.create(name, format);
    navigate(`/mazzi/${id}`, { state: { fromList: true } });
    if (!deck) return;
    parseAndResolve(deck)
      .then(({ cards, unresolved }) => {
        decks.replaceCards(id, cards);
        if (unresolved.length) {
          decks.setNotes(
            id,
            tr("Carte non trovate durante l'importazione:", "Cards not found during import:") +
              "\n" +
              unresolved.join("\n"),
          );
        }
      })
      .catch(() => {
        /* import fallito: resta il mazzo vuoto, l'utente riprova */
      });
  };
}

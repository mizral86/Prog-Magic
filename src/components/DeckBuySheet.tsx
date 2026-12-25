// "Compra" del mazzo condiviso: scegli il negozio e porta la lista.
// Cardhoarder (Magic Online) accetta la lista nel link e la apre già compilata.
// Cardmarket e CardTrader non hanno un link che riempia la lista: copiamo la
// lista negli appunti, apriamo la pagina giusta e diciamo dove incollarla.

import { useMemo, useState } from "react";
import { useBackClose } from "../backClose";
import { BuyStore, buyLines, buyUrl } from "../deckExport";
import type { SavedDeck } from "../decks";
import { tr } from "../i18n";

const KEY = "mm.buy.v1";

interface Prefs {
  store: BuyStore;
  skipBasics: boolean;
}

function loadPrefs(): Prefs {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Prefs>;
    return {
      store: p.store === "cardtrader" || p.store === "cardhoarder" ? p.store : "cardmarket",
      skipBasics: p.skipBasics ?? true,
    };
  } catch {
    return { store: "cardmarket", skipBasics: true };
  }
}

const STORES: { id: BuyStore; label: string }[] = [
  { id: "cardmarket", label: "Cardmarket" },
  { id: "cardtrader", label: "CardTrader" },
  { id: "cardhoarder", label: "Cardhoarder" },
];

function steps(store: BuyStore): string[] {
  if (store === "cardmarket")
    return [
      tr("Accedi a Cardmarket e apri Wants (si apre da qui).", "Sign in to Cardmarket and open Wants (opens from here)."),
      tr('Crea una nuova lista, tocca il campo di testo e incolla la lista.', "Create a new list, tap the text box and paste the list."),
      tr('Premi "Aggiungi", poi "Shopping Wizard" per trovare i venditori.', 'Press "Add", then "Shopping Wizard" to find sellers.'),
    ];
  if (store === "cardtrader")
    return [
      tr("Accedi a CardTrader: si apre una nuova wishlist.", "Sign in to CardTrader: a new wishlist opens."),
      tr('Scegli "Incolla testo" (Paste Text) e incolla la lista.', 'Choose "Paste Text" and paste the list.'),
      tr('Premi "Importa testo", poi usa l\'Optimizer per il carrello.', 'Press "Import Text", then use the Optimizer for the cart.'),
    ];
  return [
    tr("Si apre Cardhoarder con il mazzo già caricato.", "Cardhoarder opens with the deck already loaded."),
    tr("Controlla le carte, aggiungile al carrello e paga.", "Check the cards, add them to the cart and pay."),
  ];
}

/**
 * `owned` (copie possedute per nome, minuscolo): se c'è, la lista ha solo le
 * copie che mancano in collezione (mazzi propri, scheda Info).
 */
export function DeckBuySheet({ deck, owned, onClose }: { deck: SavedDeck; owned?: Map<string, number>; onClose: () => void }) {
  useBackClose(true, onClose);
  const [p, setP] = useState<Prefs>(loadPrefs);
  const [msg, setMsg] = useState<string | null>(null);
  const set = (x: Partial<Prefs>) =>
    setP((old) => {
      const n = { ...old, ...x };
      localStorage.setItem(KEY, JSON.stringify(n));
      return n;
    });

  const lines = useMemo(() => buyLines(deck, p.store, { skipBasics: p.skipBasics, owned }), [deck, p.store, p.skipBasics, owned]);
  const copies = lines.reduce((s, l) => s + Number(l.split(" ")[0]), 0);
  const name = STORES.find((s) => s.id === p.store)!.label;
  const paste = p.store !== "cardhoarder";

  async function go() {
    const url = buyUrl(p.store, lines, tr("it", "en") as "it" | "en");
    if (paste) {
      // La copia parte prima che la nuova scheda prenda il fuoco, e la finestra
      // si apre subito (dopo un await il browser la bloccherebbe).
      const copied = navigator.clipboard.writeText(lines.join("\n"));
      window.open(url, "_blank", "noopener");
      try {
        await copied;
        setMsg(tr(`Lista copiata: incollala su ${name}.`, `List copied: paste it on ${name}.`));
      } catch {
        setMsg(tr("Copia non riuscita: tieni premuto sulla lista qui sotto e copiala.", "Copy failed: long-press the list below and copy it."));
      }
    } else window.open(url, "_blank", "noopener");
  }

  async function copyOnly() {
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setMsg(tr("Lista copiata.", "List copied."));
    } catch {
      setMsg(tr("Copia non riuscita.", "Copy failed."));
    }
  }

  return (
    <div className="modal-backdrop xs-backdrop" onClick={onClose}>
      <div className="xs-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={tr("Compra il mazzo", "Buy the deck")}>
        <div className="xs-grab" aria-hidden="true" />
        <div className="xs-head">
          <h2>{owned ? tr("Compra le carte che mancano", "Buy the missing cards") : tr("Compra il mazzo", "Buy the deck")}</h2>
          <button type="button" className="modal-close xs-close" onClick={onClose} aria-label={tr("Chiudi", "Close")}>
            ✕
          </button>
        </div>

        <div className="xs-seg" role="tablist">
          {STORES.map((s) => (
            <button key={s.id} type="button" role="tab" aria-selected={p.store === s.id} className={p.store === s.id ? "on" : ""} onClick={() => {
                set({ store: s.id });
                setMsg(null);
              }}>
              {s.label}
            </button>
          ))}
        </div>
        <p className="buy-note">
          {p.store === "cardhoarder"
            ? tr(
                "Carte digitali per Magic Online (MTGO), non carte da tavolo. La lista arriva già compilata.",
                "Digital cards for Magic Online (MTGO), not paper cards. The list arrives already filled in.",
              )
            : tr(
                `Carte da tavolo. ${name} non accetta liste da altri siti: la copiamo noi, tu la incolli.`,
                `Paper cards. ${name} does not accept lists from other sites: we copy it, you paste it.`,
              )}
        </p>

        <label className="xs-tog">
          <span>{tr("Togli le terre base", "Leave out basic lands")}</span>
          <input type="checkbox" className="xs-switch" checked={p.skipBasics} onChange={(e) => set({ skipBasics: e.target.checked })} />
        </label>

        {owned && (
          <p className="buy-note">
            {tr("Solo le copie che non hai in Collezione.", "Only the copies you don't have in your Collection.")}
          </p>
        )}
        <div className="buy-count">
          {lines.length === 0
            ? tr("Hai già tutte le carte ✓", "You already have every card ✓")
            : tr(`${lines.length} righe · ${copies} carte`, `${lines.length} lines · ${copies} cards`)}
          <button type="button" className="buy-copy" onClick={copyOnly}>
            {tr("Copia", "Copy")}
          </button>
        </div>
        <pre className="xs-pre" translate="no">
          {lines.join("\n")}
        </pre>

        <ol className="buy-steps">
          {steps(p.store).map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>

        {msg && (
          <div className="xs-toast" role="status">
            {msg}
          </div>
        )}

        <button type="button" className="primary buy-go" onClick={go} disabled={lines.length === 0}>
          {paste ? tr(`Copia la lista e apri ${name}`, `Copy the list and open ${name}`) : tr(`Apri ${name} con la lista`, `Open ${name} with the list`)}
        </button>
      </div>
    </div>
  );
}

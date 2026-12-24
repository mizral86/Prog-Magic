// Tasto Indietro (Android, browser) sulle finestre sopra la pagina: chiude la
// finestra più in alto invece di uscire dalla sezione.
//
// Ogni finestra aperta ha una voce nella cronologia con lo stesso indirizzo; la
// voce porta scritto quante finestre c'erano (mmOverlays). Così a ogni Indietro
// si confronta quel numero con le finestre aperte, senza contare gli eventi: un
// Indietro perso o arrivato in ritardo non fa più uscire dalla pagina.
// Se la finestra si chiude in altro modo (✕, tocco fuori) la voce si toglie
// da sola, così la cronologia resta pulita.

import { useEffect, useRef } from "react";

interface Entry {
  close: () => void;
}

const stack: Entry[] = [];
/** Timer di riserva mentre aspettiamo un Indietro chiesto da noi. */
let waiting: number | undefined;
let queued = false;
let listening = false;

function depth(): number {
  return (window.history.state as { mmOverlays?: number } | null)?.mmOverlays ?? 0;
}

/** Porta la cronologia ad avere una voce per ogni finestra aperta. */
function sync() {
  if (waiting !== undefined) return; // si riprende quando l'Indietro è arrivato
  let d = depth();
  while (d < stack.length) {
    d++;
    window.history.pushState({ ...(window.history.state ?? {}), mmOverlays: d }, "");
  }
  if (d > stack.length) {
    // Se nel frattempo si cambia pagina il browser può annullare l'Indietro:
    // dopo un po' si smette di aspettarlo.
    waiting = window.setTimeout(() => {
      waiting = undefined;
      if (stack.length > depth()) sync();
    }, 600);
    window.history.go(stack.length - d);
  }
}

function onPop() {
  if (waiting !== undefined) {
    window.clearTimeout(waiting);
    waiting = undefined;
    // Una finestra aperta mentre si tornava indietro riceve ora la sua voce.
    if (stack.length > depth()) sync();
    return;
  }
  const d = depth();
  while (stack.length > d) stack.pop()?.close();
}

export function useBackClose(open: boolean, onClose: () => void) {
  const cb = useRef(onClose);
  cb.current = onClose;
  useEffect(() => {
    if (!open) return;
    if (!listening) {
      window.addEventListener("popstate", onPop);
      listening = true;
    }
    const entry: Entry = { close: () => cb.current() };
    stack.push(entry);
    sync();
    return () => {
      const i = stack.indexOf(entry);
      if (i < 0) return; // già tolta con Indietro
      stack.splice(i, 1);
      // Appena dopo, non subito: se un'altra finestra prende il posto di questa
      // usa la stessa voce. Se si è passati a un'altra pagina la sua voce non ha
      // mmOverlays, quindi non si torna indietro.
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (depth() > stack.length) sync();
      });
    };
  }, [open]);
}

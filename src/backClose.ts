// Tasto Indietro (Android, browser) sulle finestre sopra la pagina: chiude la
// finestra più in alto invece di uscire dalla sezione.
//
// Quando una finestra si apre si aggiunge una voce alla cronologia con lo
// stesso indirizzo; Indietro la toglie e chiude solo l'ultima finestra aperta.
// Se la finestra si chiude in altro modo (✕, tocco fuori) la voce si toglie
// da sola, così la cronologia resta pulita.

import { useEffect, useRef } from "react";

interface Entry {
  marker: string;
  close: () => void;
}

const stack: Entry[] = [];
// Passi indietro fatti da noi (chiusura con ✕): il loro popstate non chiude niente.
let ignore = 0;
let listening = false;

function onPop() {
  if (ignore > 0) {
    ignore--;
    return;
  }
  stack.pop()?.close();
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
    const marker = `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const entry: Entry = { marker, close: () => cb.current() };
    window.history.pushState({ ...(window.history.state ?? {}), mmOverlay: marker }, "");
    stack.push(entry);
    return () => {
      const i = stack.indexOf(entry);
      if (i < 0) return; // già tolta con Indietro
      stack.splice(i, 1);
      // Solo se siamo ancora sulla nostra voce: se nel frattempo si è andati
      // su un'altra pagina (link dalla scheda carta), tornare indietro la annullerebbe.
      if ((window.history.state as { mmOverlay?: string } | null)?.mmOverlay === marker) {
        ignore++;
        window.history.back();
      }
    };
  }, [open]);
}

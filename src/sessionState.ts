// Stato di una schermata che resta per la sessione (sessionStorage), così
// tornando indietro si ritrova com'era: pannelli aperti, filtri, schede.

import { useState } from "react";

export function useSessionState<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    try {
      const raw = sessionStorage.getItem(key);
      return raw == null ? initial : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
  });
  const set = (next: T) => {
    setV(next);
    try {
      sessionStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* ignora */
    }
  };
  return [v, set];
}

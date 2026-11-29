// Illustrazione nelle righe del mazzo, veloce da mostrare:
// 1) subito la miniatura piccola della carta (pochi KB, spesso già in cache),
//    ingrandita sulla parte dell'illustrazione;
// 2) l'illustrazione nitida (art crop, più pesante) si scarica solo quando la
//    riga sta per comparire sullo schermo, e appare in dissolvenza.

import { useEffect, useRef, useState } from "react";

let observer: IntersectionObserver | null = null;
const callbacks = new WeakMap<Element, () => void>();

function watch(el: Element, cb: () => void): () => void {
  if (typeof IntersectionObserver === "undefined") {
    cb();
    return () => undefined;
  }
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        callbacks.get(e.target)?.();
        callbacks.delete(e.target);
        observer?.unobserve(e.target);
      }
    },
    { rootMargin: "300px 0px" },
  );
  callbacks.set(el, cb);
  observer.observe(el);
  return () => {
    callbacks.delete(el);
    observer?.unobserve(el);
  };
}

export function RowArt({ small, art }: { small?: string; art?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!art || !ref.current) return;
    setLoaded(false);
    setNear(false);
    return watch(ref.current, () => setNear(true));
  }, [art]);

  return (
    <span
      ref={ref}
      className="dk-art-fill"
      style={small && !loaded ? { backgroundImage: `url(${small})` } : undefined}
      aria-hidden="true"
    >
      {art && near && (
        <img
          className={`dk-art-img${loaded ? " on" : ""}`}
          src={art}
          alt=""
          decoding="async"
          onLoad={() => setLoaded(true)}
        />
      )}
    </span>
  );
}

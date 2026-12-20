// Set in Cerca (scheda "Set"): elenco dei set con filtri, "in arrivo",
// avanzamento della collezione e sotto-set (Commander, pedine, promo…)
// raggruppati sotto il set principale; pagina del set con statistiche,
// ricerca, filtri e "+" per aggiungere alla collezione.
// Il set aperto sta nell'URL (?tab=set&set=CODICE): Indietro torna all'elenco.

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CollectionEntry, useCollection } from "../collection";
import { tr } from "../i18n";
import { formatMoney, formatPrice } from "../prices";
import { getSetCards, getSets, SetInfo } from "../scryfall";
import { CardInfo } from "../types";
import { CardDetail, CardNav } from "./CardDetail";
import { useWishlist } from "../wishlist";

let setsCache: Promise<SetInfo[]> | null = null;
const cardsCache = new Map<string, Promise<CardInfo[]>>();
function loadSets() {
  if (!setsCache) setsCache = getSets().catch((e) => ((setsCache = null), Promise.reject(e)));
  return setsCache;
}
function loadSetCards(code: string) {
  let p = cardsCache.get(code);
  if (!p) {
    p = getSetCards(code).catch((e) => (cardsCache.delete(code), Promise.reject(e)));
    cardsCache.set(code, p);
  }
  return p;
}

type Kind = "all" | "expansion" | "commander" | "masters" | "other" | "mine";
const KIND_OF: Record<string, Kind> = {
  core: "expansion",
  expansion: "expansion",
  commander: "commander",
  masters: "masters",
  draft_innovation: "masters",
};

const TYPE_LABEL: Record<string, [string, string]> = {
  core: ["Set base", "Core set"],
  expansion: ["Espansione", "Expansion"],
  commander: ["Commander", "Commander"],
  masters: ["Masters", "Masters"],
  draft_innovation: ["Draft speciale", "Draft innovation"],
  token: ["Pedine", "Tokens"],
  promo: ["Promo", "Promos"],
  memorabilia: ["Art series e memorabilia", "Art series & memorabilia"],
  alchemy: ["Alchemy (digitale)", "Alchemy (digital)"],
  masterpiece: ["Masterpiece", "Masterpiece"],
  funny: ["Non ufficiale (Un-set)", "Un-set"],
  starter: ["Starter", "Starter"],
  box: ["Box set", "Box set"],
  duel_deck: ["Duel Deck", "Duel Deck"],
  from_the_vault: ["From the Vault", "From the Vault"],
  spellbook: ["Spellbook", "Spellbook"],
  premium_deck: ["Premium Deck", "Premium Deck"],
  planechase: ["Planechase", "Planechase"],
  archenemy: ["Archenemy", "Archenemy"],
  vanguard: ["Vanguard", "Vanguard"],
  treasure_chest: ["Treasure Chest", "Treasure Chest"],
  minigame: ["Minigiochi", "Minigames"],
  arsenal: ["Arsenal", "Arsenal"],
};

/** Nome breve di un sotto-set: "Pedine", "Commander", "Promo"… */
function childLabel(s: SetInfo, parent: SetInfo): string {
  const t = s.setType ?? "";
  if (t === "token") return tr("Pedine", "Tokens");
  if (t === "promo") return tr("Promo", "Promos");
  if (t === "memorabilia") return "Art Series";
  if (t === "alchemy") return "Alchemy";
  const name = s.name.startsWith(parent.name) ? s.name.slice(parent.name.length).trim() : s.name;
  return name || s.name;
}

/** Etichetta di un sotto-set rispetto al set principale (es. "Commander · Pedine"). */
function familyLabel(s: SetInfo, root: SetInfo, by: Map<string, SetInfo>): string {
  const parent = s.parentCode ? by.get(s.parentCode) : undefined;
  const own = childLabel(s, root);
  return parent && parent.code !== root.code ? `${childLabel(parent, root)} · ${own}` : own;
}

const today = () => new Date().toISOString().slice(0, 10);
function dateIt(d?: string): string {
  if (!d) return "";
  const [y, m, g] = d.split("-");
  return `${g}/${m}/${y}`;
}

/** Stampe diverse possedute per codice set (numero da collezionista). */
function ownedBySet(entries: CollectionEntry[]) {
  const m = new Map<string, Set<string>>();
  for (const e of entries) {
    if (!e.setCode) continue;
    const k = e.setCode.toLowerCase();
    if (!m.has(k)) m.set(k, new Set());
    m.get(k)!.add(e.collectorNumber ?? "");
  }
  return m;
}

export function SetsBrowser() {
  const [params, setParams] = useSearchParams();
  const code = params.get("set");
  const [sets, setSets] = useState<SetInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    loadSets()
      .then((s) => alive && setSets(s))
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, []);

  const open = (c: string | null) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (c) n.set("set", c);
        else n.delete("set");
        return n;
      },
      { replace: false },
    );

  if (error) return <div className="status-line error">{error}</div>;
  if (!sets) return <div className="muted small">{tr("Caricamento set…", "Loading sets…")}</div>;
  const current = code ? sets.find((s) => s.code === code) : undefined;
  if (current) return <SetPage set={current} sets={sets} onOpen={open} />;
  return <SetList sets={sets} onOpen={open} />;
}

function SetList({ sets, onOpen }: { sets: SetInfo[]; onOpen: (code: string) => void }) {
  const collection = useCollection();
  const owned = useMemo(() => ownedBySet(collection.entries), [collection.entries]);
  const [params, setParams] = useSearchParams();
  const kind = (params.get("kind") as Kind) || "all";
  const setKind = (k: Kind) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (k === "all") n.delete("kind");
        else n.set("kind", k);
        return n;
      },
      { replace: true },
    );
  const [q, setQ] = useState("");
  const [openKids, setOpenKids] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(60);

  const byCode = useMemo(() => new Map(sets.map((s) => [s.code, s])), [sets]);
  const children = useMemo(() => {
    const m = new Map<string, SetInfo[]>();
    for (const s of sets) {
      // Risale fino al set principale (es. pedine del Commander → espansione).
      let p = s.parentCode ? byCode.get(s.parentCode) : undefined;
      while (p?.parentCode && byCode.get(p.parentCode)) p = byCode.get(p.parentCode);
      if (!p) continue;
      if (!m.has(p.code)) m.set(p.code, []);
      m.get(p.code)!.push(s);
    }
    return m;
  }, [sets, byCode]);

  const qq = q.trim().toLowerCase();
  const has = (s: SetInfo) => owned.has(s.code);
  const shown = sets.filter((s) => {
    if (qq) return s.name.toLowerCase().includes(qq) || s.code.toLowerCase() === qq || s.code.toLowerCase().startsWith(qq);
    if (kind === "mine") return has(s);
    if (kind === "all") return !s.parentCode || !byCode.has(s.parentCode);
    const k = KIND_OF[s.setType ?? ""] ?? "other";
    return k === kind;
  });
  if (qq) {
    const rank = (s: SetInfo) =>
      (s.code.toLowerCase() === qq ? 0 : s.name.toLowerCase().startsWith(qq) ? 1 : 2) * 2 + (s.parentCode ? 1 : 0);
    shown.sort((a, b) => rank(a) - rank(b));
  }
  const tree = kind === "all" && !qq;

  const chips: [Kind, string][] = [
    ["all", tr("Tutti", "All")],
    ["expansion", tr("Espansioni", "Expansions")],
    ["commander", "Commander"],
    ["masters", "Masters"],
    ["other", tr("Altri", "Other")],
    ["mine", tr("I miei", "Mine")],
  ];

  return (
    <div className="sb">
      <input
        type="search"
        className="deck-name-input sb-search"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setLimit(60);
        }}
        placeholder={tr("Cerca set per nome o codice (es. Ravnica, MH3)", "Search sets by name or code (e.g. Ravnica, MH3)")}
      />
      {!qq && (
        <div className="sb-chips">
          {chips.map(([k, label]) => (
            <button key={k} type="button" className={`chip toggle${kind === k ? " on" : ""}`} onClick={() => setKind(k)}>
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="sb-list">
        {shown.slice(0, limit).map((s) => {
          const kids = tree ? children.get(s.code) ?? [] : [];
          const isOpen = openKids.has(s.code);
          return (
            <div key={s.code} className="sb-item">
              <div className="sb-row">
                <button type="button" className="sb-main" onClick={() => onOpen(s.code)}>
                  <SetIcon set={s} />
                  <span className="sb-m">
                    <span className="sb-n">
                      {s.name} <em translate="no">{s.code.toUpperCase()}</em>
                    </span>
                    <span className="sb-s">
                      <span>
                        {s.cardCount} {s.cardCount === 1 ? tr("carta", "card") : tr("carte", "cards")}
                      </span>
                      {s.released && s.released > today() && <span className="sb-badge">{tr("IN ARRIVO", "UPCOMING")}</span>}
                      <span>· {dateIt(s.released)}</span>
                      {has(s) && <Progress have={owned.get(s.code)!.size} total={s.cardCount} />}
                    </span>
                  </span>
                </button>
                {kids.length > 0 && (
                  <button
                    type="button"
                    className={`sb-chev${isOpen ? " open" : ""}`}
                    aria-expanded={isOpen}
                    aria-label={tr(`Sotto-set di ${s.name}`, `Sub-sets of ${s.name}`)}
                    onClick={() =>
                      setOpenKids((o) => {
                        const n = new Set(o);
                        if (n.has(s.code)) n.delete(s.code);
                        else n.add(s.code);
                        return n;
                      })
                    }
                  >
                    ⌄
                  </button>
                )}
              </div>
              {isOpen &&
                kids.map((k) => (
                  <button key={k.code} type="button" className="sb-child" onClick={() => onOpen(k.code)}>
                    <span>
                      {familyLabel(k, s, byCode)} <em translate="no">{k.code.toUpperCase()}</em>
                    </span>
                    <span>
                      {k.cardCount} {k.cardCount === 1 ? tr("carta", "card") : tr("carte", "cards")}
                    </span>
                  </button>
                ))}
            </div>
          );
        })}
        {shown.length === 0 && <div className="muted small">{tr("Nessun set trovato.", "No sets found.")}</div>}
      </div>
      {shown.length > limit && (
        <button type="button" className="ghost sb-more" onClick={() => setLimit((l) => l + 100)}>
          {tr(`Mostra altri (${shown.length - limit})`, `Show more (${shown.length - limit})`)}
        </button>
      )}
    </div>
  );
}

function SetIcon({ set, big }: { set: SetInfo; big?: boolean }) {
  const [bad, setBad] = useState(false);
  return (
    <span className={`sb-ico${big ? " big" : ""}`} aria-hidden="true">
      {set.iconUrl && !bad ? <img src={set.iconUrl} alt="" loading="lazy" onError={() => setBad(true)} /> : "✦"}
    </span>
  );
}

function Progress({ have, total }: { have: number; total: number }) {
  const pct = total > 0 ? Math.min(100, Math.round((have / total) * 100)) : 0;
  return (
    <span className="sb-prog" title={tr(`${have} di ${total} carte`, `${have} of ${total} cards`)}>
      <i style={{ ["--p" as string]: `${pct}%` }} />
      {have}/{total}
    </span>
  );
}

type Show = "all" | "owned" | "missing" | "rare";
type Sort = "number" | "name" | "price" | "rarity";
const RARITY: Record<string, number> = { mythic: 0, rare: 1, special: 2, bonus: 2, uncommon: 3, common: 4 };

function numKey(n?: string): [number, string] {
  const m = /^(\d+)(.*)$/.exec(n ?? "");
  return m ? [Number(m[1]), m[2]] : [1e9, n ?? ""];
}

function SetPage({ set, sets, onOpen }: { set: SetInfo; sets: SetInfo[]; onOpen: (code: string | null) => void }) {
  const collection = useCollection();
  const wishlist = useWishlist();
  const [cards, setCards] = useState<CardInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [sort, setSort] = useState<Sort>("number");
  const [selected, setSelected] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    setCards(null);
    setError(null);
    setSelected(null);
    loadSetCards(set.code)
      .then((c) => alive && setCards(c))
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [set.code]);

  // Famiglia: set principale + sotto-set, per i chip in alto.
  const root = useMemo(() => {
    const by = new Map(sets.map((s) => [s.code, s]));
    let r: SetInfo = set;
    while (r.parentCode && by.get(r.parentCode)) r = by.get(r.parentCode)!;
    return r;
  }, [set, sets]);
  const byCodeAll = useMemo(() => new Map(sets.map((s) => [s.code, s])), [sets]);
  const family = useMemo(() => {
    const by = byCodeAll;
    const top = (s: SetInfo) => {
      let r = s;
      while (r.parentCode && by.get(r.parentCode)) r = by.get(r.parentCode)!;
      return r.code;
    };
    return sets.filter((s) => s.code !== root.code && top(s) === root.code);
  }, [sets, root, byCodeAll]);

  const qtyOf = (c: CardInfo) => {
    const e = c.scryfallId ? collection.get(c.scryfallId) : undefined;
    return e ? e.qty + e.foilQty : 0;
  };
  const eur = (c: CardInfo) => c.prices?.eur ?? c.prices?.usd ?? 0;

  const stats = useMemo(() => {
    if (!cards) return null;
    let have = 0;
    let mine = 0;
    let lack = 0;
    for (const c of cards) {
      const n = qtyOf(c);
      if (n > 0) {
        have++;
        mine += n * eur(c);
      } else lack += eur(c);
    }
    return { have, mine, lack };
  }, [cards, collection.entries]); // eslint-disable-line react-hooks/exhaustive-deps

  const list = useMemo(() => {
    if (!cards) return [];
    const qq = q.trim().toLowerCase();
    const out = cards.filter((c) => {
      if (qq && !c.name.toLowerCase().includes(qq) && !(c.printedName ?? "").toLowerCase().includes(qq)) return false;
      if (show === "owned") return qtyOf(c) > 0;
      if (show === "missing") return qtyOf(c) === 0;
      if (show === "rare") return c.rarity === "rare" || c.rarity === "mythic";
      return true;
    });
    return out.sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name);
      if (sort === "price") return eur(b) - eur(a);
      if (sort === "rarity") return (RARITY[a.rarity ?? ""] ?? 5) - (RARITY[b.rarity ?? ""] ?? 5) || a.name.localeCompare(b.name);
      const [na, sa] = numKey(a.collectorNumber);
      const [nb, sb] = numKey(b.collectorNumber);
      return na - nb || sa.localeCompare(sb);
    });
  }, [cards, q, show, sort, collection.entries]); // eslint-disable-line react-hooks/exhaustive-deps

  const typeLabel = TYPE_LABEL[set.setType ?? ""];
  const nav: CardNav | undefined =
    selected !== null
      ? {
          index: selected,
          total: list.length,
          onPrev: selected > 0 ? () => setSelected(selected - 1) : undefined,
          onNext: selected < list.length - 1 ? () => setSelected(selected + 1) : undefined,
        }
      : undefined;

  return (
    <div className="sp">
      <button type="button" className="ghost sp-back" onClick={() => onOpen(null)}>
        ← {tr("Tutti i set", "All sets")}
      </button>
      <div className="sp-head">
        <SetIcon set={set} big />
        <div>
          <b>{set.name}</b>
          <small>
            <span translate="no">{set.code.toUpperCase()}</span> · {set.cardCount} {tr("carte", "cards")} · {dateIt(set.released)}
            {typeLabel ? ` · ${tr(...typeLabel)}` : ""}
            {set.released && set.released > today() && <span className="sb-badge">{tr("IN ARRIVO", "UPCOMING")}</span>}
          </small>
        </div>
      </div>
      {family.length > 0 && (
        <div className="sb-chips sp-family">
          <button type="button" className={`chip toggle${set.code === root.code ? " on" : ""}`} onClick={() => onOpen(root.code)}>
            {root.name === set.name || set.code === root.code ? tr("Carte", "Cards") : root.name}
          </button>
          {family.map((k) => (
            <button key={k.code} type="button" className={`chip toggle${set.code === k.code ? " on" : ""}`} onClick={() => onOpen(k.code)}>
              {familyLabel(k, root, byCodeAll)} {k.cardCount}
            </button>
          ))}
        </div>
      )}

      {error && <div className="status-line error">{error}</div>}
      {!cards && !error && <div className="muted small">{tr("Caricamento carte…", "Loading cards…")}</div>}

      {cards && stats && (
        <>
          <div className="sp-stats">
            <div>
              <small>{tr("Ne ho", "I own")}</small>
              <b>{stats.have}</b>
              <span>/{cards.length}</span>
            </div>
            <div>
              <small>{tr("Valore mio", "My value")}</small>
              <b>{formatMoney(stats.mine, "EUR")}</b>
            </div>
            <div>
              <small>{tr("Mi mancano", "Missing")}</small>
              <b>{formatMoney(stats.lack, "EUR")}</b>
            </div>
          </div>
          <div className="sp-tools">
            <input type="search" className="deck-name-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Cerca nel set", "Search in set")} />
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label={tr("Ordina", "Sort")}>
              <option value="number">{tr("Numero", "Number")}</option>
              <option value="name">{tr("Nome", "Name")}</option>
              <option value="price">{tr("Prezzo", "Price")}</option>
              <option value="rarity">{tr("Rarità", "Rarity")}</option>
            </select>
          </div>
          <div className="sb-chips">
            {(
              [
                ["all", tr("Tutte", "All")],
                ["owned", tr("Ne ho", "Owned")],
                ["missing", tr("Mi mancano", "Missing")],
                ["rare", tr("Rare+", "Rare+")],
              ] as [Show, string][]
            ).map(([k, label]) => (
              <button key={k} type="button" className={`chip toggle${show === k ? " on" : ""}`} onClick={() => setShow(k)}>
                {label}
              </button>
            ))}
          </div>
          {show === "missing" && list.length > 0 && (
            <button type="button" className="ghost sp-wish" onClick={() => list.forEach((c) => wishlist.add(c))}>
              ♡ {tr("Tutte le mancanti in wishlist", "All missing cards to wishlist")}
            </button>
          )}
          <div className="sp-grid">
            {list.map((c, i) => {
              const n = qtyOf(c);
              return (
                <div key={c.scryfallId ?? `${c.name}-${i}`} className={`sp-cell${n === 0 ? " miss" : ""}`}>
                  <button type="button" className="sp-img" onClick={() => setSelected(i)} aria-label={c.name}>
                    {c.imageSmallUrl ? <img src={c.imageSmallUrl} alt="" loading="lazy" /> : <span className="no-img small">{c.name}</span>}
                    {n > 0 && <span className="sp-q">×{n}</span>}
                    <span className="sp-p">{formatPrice(c)}</span>
                  </button>
                  <button
                    type="button"
                    className="sp-plus"
                    onClick={() => collection.add(c, { foil: false })}
                    aria-label={tr(`Aggiungi ${c.name} alla collezione`, `Add ${c.name} to collection`)}
                  >
                    +
                  </button>
                  <span className="sp-cn" translate="no">
                    #{c.collectorNumber} {c.printedName ?? c.name}
                  </span>
                </div>
              );
            })}
            {list.length === 0 && <div className="muted small">{tr("Nessuna carta con questi filtri.", "No cards with these filters.")}</div>}
          </div>
        </>
      )}
      {selected !== null && list[selected] && (
        <CardDetail card={list[selected]} onClose={() => setSelected(null)} nav={nav} />
      )}
    </div>
  );
}

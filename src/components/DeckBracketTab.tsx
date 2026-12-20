// Scheda "Bracket" dei mazzi Commander: in che Bracket è il mazzo (regole
// Wizards del 14/12/2026) e cosa cambiare per scendere o salire di uno, con
// combo da Commander Spellbook e percentuali d'uso da EDHREC.

import { useEffect, useMemo, useState } from "react";
import { deckCommanders, useDecks } from "../decks";
import type { SavedDeck } from "../decks";
import type { CardInfo } from "../types";
import { resolveCards } from "../scryfall";
import { locale, tr } from "../i18n";
import { findSimilar } from "../similar";
import {
  Combo,
  COMBO_TAG_LABEL,
  comboUrl,
  EdhrecCommander,
  FAST_MANA_GC,
  key,
  loadCombos,
  loadCombos3,
  Combo3,
  loadEdhrecCommander,
  loadGameChangers,
  loadSaltTop,
} from "../edh";
import {
  analyzeBracket,
  BracketInput,
  BracketN,
  BracketResult,
  BRACKETS,
  cutsForTarget,
  identityFits,
  LIMITS,
  mainNames,
  mainRole,
  Move,
  pickReplacements,
  ROLE_LABEL,
  RULES_DATE,
  safeForTarget,
  usageNote,
  weakestCards,
} from "../bracket";

// Dati Scryfall completi (testo oracle, Game Changer) delle carte già viste.
const infoCache = new Map<string, CardInfo>();
async function infosFor(names: string[]): Promise<Map<string, CardInfo>> {
  const todo = [...new Set(names)].filter((n) => !infoCache.has(key(n)));
  if (todo.length) {
    const r = await resolveCards(todo);
    for (const [, c] of r.cards) infoCache.set(key(c.name), c);
    for (const n of todo) {
      const hit = r.cards.get(n.toLowerCase());
      if (hit) infoCache.set(key(n), hit);
    }
  }
  return infoCache;
}

interface Loaded {
  infos: Map<string, CardInfo>;
  gcNames: Set<string>;
  gcCards: CardInfo[];
  combos: Combo[];
  combos3: Combo3[];
  salt: Map<string, number>;
  edhrec: EdhrecCommander | null;
}

/** Analisi Bracket del mazzo (null finché i dati non sono pronti o se non è Commander). */
export function useBracket(deck: SavedDeck | undefined): {
  result: BracketResult | null;
  input: BracketInput | null;
  loaded: Loaded | null;
  error: string | null;
} {
  const isCmd = deck?.format === "commander";
  const names = useMemo(() => (deck && isCmd ? mainNames(deck) : []), [deck, isCmd]);
  const cmdNames = useMemo(() => (deck ? deckCommanders(deck).map((c) => c.name) : []), [deck]);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sig = names.join("|");
  const cmdSig = cmdNames.join("|");
  useEffect(() => {
    if (!isCmd || names.length === 0) return;
    let alive = true;
    Promise.all([
      infosFor(names),
      loadGameChangers(),
      loadCombos(),
      loadCombos3(),
      loadSaltTop(),
      cmdNames.length ? loadEdhrecCommander(cmdNames) : Promise.resolve(null),
    ])
      .then(([infos, gc, combos, combos3, salt, edhrec]) => {
        if (!alive) return;
        setLoaded({ infos, gcNames: gc.names, gcCards: gc.cards, combos, combos3, salt, edhrec });
        setError(null);
      })
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : tr("Dati non disponibili", "Data not available")));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, cmdSig, isCmd]);

  const input = useMemo<BracketInput | null>(
    () =>
      deck && loaded
        ? { deck, infos: loaded.infos, gcNames: loaded.gcNames, combos: loaded.combos, combos3: loaded.combos3, salt: loaded.salt, edhrec: loaded.edhrec }
        : null,
    [deck, loaded],
  );
  const result = useMemo(() => (input ? analyzeBracket(input) : null), [input]);
  return { result, input, loaded, error };
}

export function bracketName(n: BracketN): string {
  return BRACKETS[n - 1].name;
}

// ------------------------------------------------------------------ UI

export function Thumb({ card, w = 30 }: { card?: { imageSmallUrl?: string; name: string }; w?: number }) {
  const h = Math.round(w * 1.39);
  if (card?.imageSmallUrl)
    return <img className="br-thumb" src={card.imageSmallUrl} alt="" width={w} height={h} loading="lazy" />;
  return (
    <span className="br-thumb br-thumb--empty" style={{ width: w, height: h }}>
      {(card?.name ?? "?")
        .split(/[ ,']+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0])
        .join("")}
    </span>
  );
}

export function Crest({ n, size = "big" }: { n: BracketN; size?: "big" | "mini" }) {
  return (
    <div className={size === "big" ? "br-crest" : "br-mini"}>
      {size === "big" && <small>BRACKET</small>}
      <b>{n}</b>
    </div>
  );
}

type View = "v" | "down" | "up";
const VIEW_KEY = "mm.bracketView";

export function DeckBracketTab({
  deck,
  bracket,
}: {
  deck: SavedDeck;
  bracket: ReturnType<typeof useBracket>;
}) {
  const { result: r, input, loaded, error } = bracket;
  const [view, setViewState] = useState<View>(() => {
    try {
      const v = sessionStorage.getItem(VIEW_KEY);
      return v === "down" || v === "up" ? v : "v";
    } catch {
      return "v";
    }
  });
  const setView = (v: View) => {
    setViewState(v);
    try {
      sessionStorage.setItem(VIEW_KEY, v);
    } catch {
      /* ignora */
    }
  };

  if (deckCommanders(deck).length === 0)
    return (
      <div className="br-empty">
        <p>
          {tr(
            "Scegli prima il comandante (scheda Carte, 👑): il Bracket dipende da lui e dalle sue combo.",
            "Choose the commander first (Cards tab, 👑): the Bracket depends on it and its combos.",
          )}
        </p>
      </div>
    );
  if (error)
    return (
      <div className="br-empty">
        <p>
          {tr(
            "Non riesco a leggere i dati delle carte da Scryfall. Controlla la connessione e riapri la scheda.",
            "I can't read the card data from Scryfall. Check your connection and open this tab again.",
          )}
        </p>
        <p className="muted">{error}</p>
      </div>
    );
  if (!r || !input || !loaded)
    return (
      <div className="br-empty">
        <p className="muted">{tr("Analizzo il mazzo: Game Changers, combo, tutor…", "Analyzing the deck: Game Changers, combos, tutors…")}</p>
      </div>
    );

  const down = r.n > 2 ? ((r.n - 1) as BracketN) : null;
  const up = r.n < 5 ? ((r.n + 1) as BracketN) : null;
  const v: View = view === "down" && !down ? "v" : view === "up" && !up ? "v" : view;

  return (
    <div className="br">
      <div className="segmented br-seg" style={{ gridTemplateColumns: `repeat(${1 + (down ? 1 : 0) + (up ? 1 : 0)}, 1fr)` }}>
        {down && (
          <button type="button" className={v === "down" ? "on" : ""} onClick={() => setView("down")}>
            ⬇ {tr("Scendi a", "Down to")} {down}
          </button>
        )}
        <button type="button" className={v === "v" ? "on" : ""} onClick={() => setView("v")}>
          Bracket {r.n}
        </button>
        {up && (
          <button type="button" className={v === "up" ? "on" : ""} onClick={() => setView("up")}>
            ⬆ {tr("Sali a", "Up to")} {up}
          </button>
        )}
      </div>
      {v === "v" && <Verdict r={r} loaded={loaded} />}
      {v === "down" && down && <Moves key={`d${down}`} deck={deck} r={r} input={input} loaded={loaded} target={down} />}
      {v === "up" && up && <Moves key={`u${up}`} deck={deck} r={r} input={input} loaded={loaded} target={up} />}
    </div>
  );
}

function Verdict({ r, loaded }: { r: BracketResult; loaded: Loaded }) {
  const b = BRACKETS[r.n - 1];
  const edh = loaded.edhrec;
  const thumbs = (n: string) => loaded.infos.get(key(n));
  return (
    <>
      <section className="br-hero">
        <Crest n={r.n} />
        <div>
          <div className="br-hname">{b.name}</div>
          <div className="br-hsub">
            {b.desc}
            {r.pos && (
              <>
                {" "}
                {tr("Il mazzo è un", "The deck is a")}{" "}
                <b>{tr(`${r.n} ${r.pos}`, `${r.pos === "basso" ? "low" : "high"} ${r.n}`)}</b>
                {r.pos === "basso" && r.n > 2
                  ? tr(`: vicino al ${r.n - 1}.`, `: close to ${r.n - 1}.`)
                  : r.pos === "alto" && r.n < 5
                    ? tr(`: vicino al ${r.n + 1}.`, `: close to ${r.n + 1}.`)
                    : "."}
              </>
            )}
          </div>
          {r.why.length > 0 && <div className="br-why">{tr("Perché:", "Why:")} {r.why.join(" · ")}</div>}
        </div>
      </section>
      <div className="br-scale">
        {BRACKETS.map((x) => (
          <div key={x.n} className={`br-step${x.n === r.n ? " on" : ""}`}>
            <b>{x.n}</b>
            <span>{x.name}</span>
            <small>{x.turns}</small>
          </div>
        ))}
      </div>
      <p className="br-foot br-date">
        {tr(
          `Calcolato con le regole Wizards del ${RULES_DATE[0]} (i Bracket sono ancora in beta: se Wizards li cambia, il risultato può cambiare).`,
          `Based on the Wizards rules of ${RULES_DATE[1]} (Brackets are still in beta: if Wizards changes them, the result may change).`,
        )}
      </p>
      {r.n === 2 && (
        <p className="br-foot">
          {tr(
            "Se il mazzo è costruito per il tema più che per vincere (carte deboli scelte apposta), è un",
            "If the deck is built for its theme more than for winning (weak cards chosen on purpose), it's a",
          )}{" "}
          <b>1 · Exhibition</b>
          {tr(": dalle carte non si può capire.", ": the cards alone can't tell.")}
        </p>
      )}

      <h3 className="br-h">{tr("Cosa decide il Bracket", "What decides the Bracket")}</h3>
      <div className="br-checks">
        {r.checks.map((c) => (
          <div key={c.id} className={`br-chk ${c.ok}`}>
            <span className="br-ico">{c.ok === "ok" ? "✓" : c.ok === "info" ? "i" : "!"}</span>
            <div className="br-chk-main">
              <div className="br-chk-row">
                <span>{c.label}</span>
                <b>{c.value}</b>
              </div>
              {c.note && <div className="br-note">{c.note}</div>}
              {c.cards && c.cards.length > 0 && (
                <div className="br-chips">
                  {c.cards.slice(0, 12).map((n) => (
                    <span key={n} className="br-chip">
                      <Thumb card={thumbs(n) ?? { name: n }} w={16} />
                      {n}
                    </span>
                  ))}
                  {c.cards.length > 12 && <span className="br-chip">+{c.cards.length - 12}</span>}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {(r.combos.length > 0 || r.softCombos.length > 0) && (
        <>
          <h3 className="br-h">{tr("Combo nel mazzo", "Combos in the deck")}</h3>
          <div className="br-sites">
            {[...r.combos, ...r.softCombos].slice(0, 8).map((c) => (
              <a key={c.id} className="br-site" href={comboUrl(c)} target="_blank" rel="noreferrer">
                <div>
                  <b>
                    {c.a} + {c.b}
                  </b>
                  <small>{c.result}</small>
                </div>
                <span>{COMBO_TAG_LABEL[c.tag] ?? c.tag}</span>
              </a>
            ))}
          </div>
        </>
      )}

      {r.n <= 3 && (r.near3.length > 0 || r.combos3.length > 0) && <NearCombos3 r={r} loaded={loaded} />}
      {r.near.length > 0 && <NearCombos r={r} loaded={loaded} />}

      <h3 className="br-h">{tr("Cosa dicono i siti EDH", "What the EDH sites say")}</h3>
      <div className="br-sites">
        <a className="br-site" href="https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-december-14-2026" target="_blank" rel="noreferrer">
          <div>
            <b>{tr("Regole Wizards (14/12/2026)", "Wizards rules (12/14/2026)")}</b>
            <small>{tr("Game Changers, combo, turni extra, terre", "Game Changers, combos, extra turns, lands")}</small>
          </div>
          <span>Bracket {r.n}</span>
        </a>
        <a className="br-site" href="https://commanderspellbook.com/" target="_blank" rel="noreferrer">
          <div>
            <b>Commander Spellbook</b>
            <small>
              {loaded.combos.length
                ? tr("combo a 2 carte nel mazzo", "two-card combos in the deck")
                : tr("elenco combo non ancora scaricato", "combo list not downloaded yet")}
            </small>
          </div>
          <span>
            {r.combos.length} combo{r.near.length ? tr(` · ${r.near.length} quasi`, ` · ${r.near.length} near`) : ""}
          </span>
        </a>
        {edh ? (
          <>
            <a className="br-site" href={edh.url} target="_blank" rel="noreferrer">
              <div>
                <b>EDHREC</b>
                <small>
                  {tr(
                    `carte tipiche dei mazzi ${edh.name.split(",")[0]} (${edh.decks.toLocaleString(locale())} mazzi)`,
                    `typical cards of ${edh.name.split(",")[0]} decks (${edh.decks.toLocaleString(locale())} decks)`,
                  )}
                </small>
              </div>
              <span>{r.edhrecShare != null ? tr(`${Math.round(r.edhrecShare * 100)}% della lista`, `${Math.round(r.edhrecShare * 100)}% of the list`) : "—"}</span>
            </a>
            {edh.salt != null && (
              <a className="br-site" href="https://edhrec.com/top/salt" target="_blank" rel="noreferrer">
                <div>
                  <b>EDHREC</b>
                  <small>{tr("Salt del comandante (0 = tranquillo, 4 = odiato)", "Commander salt (0 = chill, 4 = hated)")}</small>
                </div>
                <span>{edh.salt.toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </a>
            )}
          </>
        ) : (
          <div className="br-site">
            <div>
              <b>EDHREC</b>
              <small>{tr("non raggiungibile ora: consigli senza percentuali d'uso", "not reachable right now: advice without usage percentages")}</small>
            </div>
            <span>—</span>
          </div>
        )}
      </div>
      <p className="br-foot">
        {tr(
          "Il Bracket è una guida per parlarne al tavolo prima della partita, non una regola rigida.",
          "The Bracket is a guide for talking with your table before the game, not a strict rule.",
        )}
      </p>
    </>
  );
}

/** Combo di Commander Spellbook a cui manca una sola carta. */
function NearCombos({ r, loaded }: { r: BracketResult; loaded: Loaded }) {
  const [all, setAll] = useState(false);
  const shown = all ? r.near : r.near.slice(0, 8);
  // Fino al Bracket 3 le combo a 2 carte sono vietate: non sono consigli ma carte da evitare.
  const avoid = r.n <= 3;
  return (
    <>
      <h3 className="br-h">
        {avoid ? tr(`Carte da non aggiungere (${r.near.length})`, `Cards not to add (${r.near.length})`) : tr(`Quasi combo (${r.near.length})`, `Near combos (${r.near.length})`)}
      </h3>
      <p className="br-note br-near-intro">
        {avoid
          ? tr(
              "Ognuna farebbe una combo a 2 carte con una carta che hai già: dal regolamento del 14/12/2026 sono vietate fino al Bracket 3, quindi il mazzo passerebbe al 4.",
              "Each would make a two-card combo with a card you already have: since the 12/14/2026 rules they are banned up to Bracket 3, so the deck would move to 4.",
            )
          : tr(
              "Combo a 2 carte di cui hai già un pezzo: nel Bracket 4 sono ammesse. Ordinate per quanto sono giocate.",
              "Two-card combos you already have one piece of: they are allowed in Bracket 4. Sorted by how much they are played.",
            )}
      </p>
      <div className="br-sites">
        {shown.map((x) => (
          <a key={x.combo.id} className="br-site br-near" href={comboUrl(x.combo)} target="_blank" rel="noreferrer">
            <div>
              <div className="br-near-cards">
                <span className="br-chip">
                  <Thumb card={loaded.infos.get(key(x.have)) ?? { name: x.have }} w={16} />
                  {x.have}
                </span>
                <span className="br-arrow">+</span>
                <span className={`br-pill ${avoid ? "out" : "add"}`}>{avoid ? "⚠" : "＋"} {x.missing}</span>
              </div>
              <small>{x.combo.result}</small>
            </div>
            <span>{COMBO_TAG_LABEL[x.combo.tag] ?? x.combo.tag}</span>
          </a>
        ))}
      </div>
      {r.near.length > 8 && (
        <button type="button" className="ghost br-more" onClick={() => setAll(!all)}>
          {all ? tr("Mostra meno", "Show less") : tr(`Mostra tutte (${r.near.length})`, `Show all (${r.near.length})`)}
        </button>
      )}
    </>
  );
}

/** Combo a 3 carte: le uniche ammesse fino al Bracket 3. */
function NearCombos3({ r, loaded }: { r: BracketResult; loaded: Loaded }) {
  const [all, setAll] = useState(false);
  const shown = all ? r.near3 : r.near3.slice(0, 8);
  const chip = (n: string) => (
    <span key={n} className="br-chip">
      <Thumb card={loaded.infos.get(key(n)) ?? { name: n }} w={16} />
      {n}
    </span>
  );
  return (
    <>
      {r.combos3.length > 0 && (
        <>
          <h3 className="br-h">{tr(`Combo a 3 carte nel mazzo (${r.combos3.length})`, `Three-card combos in the deck (${r.combos3.length})`)}</h3>
          <div className="br-sites">
            {r.combos3.slice(0, 8).map((c) => (
              <a key={c.id} className="br-site br-near" href={comboUrl(c)} target="_blank" rel="noreferrer">
                <div>
                  <div className="br-near-cards">{c.cards.map(chip)}</div>
                  <small>{c.result}</small>
                </div>
                <span>{COMBO_TAG_LABEL[c.tag] ?? c.tag}</span>
              </a>
            ))}
          </div>
        </>
      )}
      {r.near3.length > 0 && (
        <>
          <h3 className="br-h">{tr(`Combo a 3 carte possibili (${r.near3.length})`, `Possible three-card combos (${r.near3.length})`)}</h3>
          <p className="br-note br-near-intro">
            {tr(
              "Fino al Bracket 3 sono ammesse solo le combo da 3 carte in su. Di queste ne hai già 2 pezzi: basta aggiungere la carta che manca. Ordinate per quanto sono giocate.",
              "Up to Bracket 3 only combos of 3 or more cards are allowed. You already have 2 pieces of these: just add the missing card. Sorted by how much they are played.",
            )}
          </p>
          <div className="br-sites">
            {shown.map((x) => (
              <a key={x.combo.id} className="br-site br-near" href={comboUrl(x.combo)} target="_blank" rel="noreferrer">
                <div>
                  <div className="br-near-cards">
                    {x.have.map(chip)}
                    <span className="br-arrow">+</span>
                    <span className="br-pill add">＋ {x.missing}</span>
                  </div>
                  <small>{x.combo.result}</small>
                </div>
                <span>{COMBO_TAG_LABEL[x.combo.tag] ?? x.combo.tag}</span>
              </a>
            ))}
          </div>
          {r.near3.length > 8 && (
            <button type="button" className="ghost br-more" onClick={() => setAll(!all)}>
              {all ? tr("Mostra meno", "Show less") : tr(`Mostra tutte (${r.near3.length})`, `Show all (${r.near3.length})`)}
            </button>
          )}
        </>
      )}
    </>
  );
}

interface Plan {
  moves: Move[];
  infos: Map<string, CardInfo>;
}

function Moves({
  deck,
  r,
  input,
  loaded,
  target,
}: {
  deck: SavedDeck;
  r: BracketResult;
  input: BracketInput;
  loaded: Loaded;
  target: BracketN;
}) {
  const decks = useDecks();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [alt, setAlt] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState(false);
  const goingDown = target < r.n;
  const sig = mainNames(deck).join("|");

  useEffect(() => {
    let alive = true;
    setPlan(null);
    setAlt({});
    (goingDown ? planDown(deck, r, input, loaded, target) : planUp(deck, r, input, loaded, target))
      .then((p) => alive && setPlan(p))
      .catch(() => alive && setPlan({ moves: [], infos: new Map() }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, target]);

  const lim = LIMITS[target];
  const goal = BRACKETS[target - 1];
  const rules =
    target === 2
      ? tr("0 Game Changers · niente combo a 2 carte · max 1 turno extra", "0 Game Changers · no two-card combos · max 1 extra turn")
      : target === 3
        ? tr(
            "max 3 Game Changers, nessuno di fast mana · niente combo a 2 carte · max 1 turno extra",
            "max 3 Game Changers, no fast mana · no two-card combos · max 1 extra turn",
          )
        : target === 4
          ? tr(
              "fino a 6 Game Changers (max 3 fast mana) · combo e turni extra ammessi · niente distruzione terre",
              "up to 6 Game Changers (max 3 fast mana) · combos and extra turns allowed · no land destruction",
            )
          : tr("nessun limite: Game Changers oltre 6, fast mana, distruzione terre", "no limits: more than 6 Game Changers, fast mana, land destruction");

  const chosen = (m: Move, i: number) => (alt[i] && m.more?.length ? [m.add, ...m.more][alt[i] % (m.more.length + 1)] : m.add);

  const after = useMemo(() => {
    if (!plan) return null;
    const names = new Set(mainNames(deck));
    plan.moves.forEach((m, i) => {
      if (m.out) names.delete(m.out);
      const a = chosen(m, i);
      if (a) names.add(a);
    });
    const infos = new Map([...input.infos, ...plan.infos]);
    return analyzeBracket({ ...input, infos }, [...names]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, alt, deck, input]);

  const deckCard = (n: string) => deck.cards.find((c) => c.board === "main" && key(c.name) === key(n));
  const apply = (list: { m: Move; i: number }[]) => {
    if (!plan) return;
    setBusy(true);
    for (const { m, i } of list) {
      if (m.out) {
        const c = deckCard(m.out);
        if (c) decks.setQty(deck.id, c.id, "main", c.qty - 1);
      }
      const a = chosen(m, i);
      const info = a ? plan.infos.get(key(a)) ?? input.infos.get(key(a)) : undefined;
      if (info) decks.addCard(deck.id, info, "main", 1);
    }
    setBusy(false);
  };

  const priceDelta = (() => {
    if (!plan) return 0;
    let d = 0;
    plan.moves.forEach((m, i) => {
      if (m.out) d -= deckCard(m.out)?.prices?.eur ?? 0;
      const a = chosen(m, i);
      if (a) d += plan.infos.get(key(a))?.prices?.eur ?? 0;
    });
    return Math.round(d);
  })();

  const adds = plan?.moves.filter((m) => m.kind === "add") ?? [];
  const cuts = plan?.moves.filter((m) => m.kind === "cut") ?? [];
  const swaps = plan?.moves.filter((m) => m.kind === "swap") ?? [];
  const idx = (m: Move) => plan!.moves.indexOf(m);

  return (
    <>
      <div className={`br-goal${goingDown ? "" : " up"}`}>
        <Crest n={target} size="mini" />
        <div>
          <b>
            {goingDown ? tr(`Per scendere a ${goal.name}`, `To go down to ${goal.name}`) : tr(`Per salire a ${goal.name}`, `To go up to ${goal.name}`)}
          </b>
          <small>{rules}</small>
        </div>
      </div>
      {!plan && <p className="muted br-foot">{tr("Cerco le carte su EDHREC e Scryfall…", "Looking for cards on EDHREC and Scryfall…")}</p>}
      {plan && plan.moves.length === 0 && (
        <p className="br-foot">
          {goingDown
            ? tr("Non trovo carte da cambiare: il mazzo dovrebbe già stare in questo Bracket.", "No cards to change: the deck should already fit this Bracket.")
            : target === 5
              ? tr(
                  "Per il Bracket 5 servono più di 6 Game Changers o più di 3 fast mana: non trovo altri Game Changers adatti ai colori del mazzo.",
                  "Bracket 5 needs more than 6 Game Changers or more than 3 fast mana: I can't find other Game Changers in the deck's colors.",
                )
              : tr("Non trovo carte adatte ai colori del mazzo.", "I can't find cards that fit the deck's colors.")}
        </p>
      )}
      {swaps.length > 0 && <h3 className="br-h">{tr(`Da cambiare (${swaps.length})`, `To swap (${swaps.length})`)}</h3>}
      {swaps.map((m) => (
        <MoveRow key={idx(m)} m={m} add={chosen(m, idx(m))} plan={plan!} deckCard={deckCard} input={input} busy={busy}
          onApply={() => apply([{ m, i: idx(m) }])} onMore={() => setAlt((a) => ({ ...a, [idx(m)]: (a[idx(m)] ?? 0) + 1 }))} />
      ))}
      {adds.length > 0 && <h3 className="br-h">{tr(`Da aggiungere (${adds.length})`, `To add (${adds.length})`)}</h3>}
      {adds.map((m) => (
        <MoveRow key={idx(m)} m={m} add={chosen(m, idx(m))} plan={plan!} deckCard={deckCard} input={input} busy={busy}
          onApply={() => apply([{ m, i: idx(m) }])} onMore={() => setAlt((a) => ({ ...a, [idx(m)]: (a[idx(m)] ?? 0) + 1 }))} />
      ))}
      {cuts.length > 0 && <h3 className="br-h">
          {goingDown ? tr(`Da togliere (${cuts.length})`, `To cut (${cuts.length})`) : tr(`Da togliere per fare spazio (${cuts.length})`, `To cut to make room (${cuts.length})`)}
        </h3>}
      {cuts.map((m) => (
        <MoveRow key={idx(m)} m={m} plan={plan!} deckCard={deckCard} input={input} busy={busy} onApply={() => apply([{ m, i: idx(m) }])} />
      ))}
      {plan && plan.moves.length > 0 && after && (
        <>
          <div className="br-after">
            {tr("Dopo:", "After:")} <b>{after.gc.length} Game Changers</b>
            {after.fast.length ? ` (${after.fast.length} fast mana)` : ""} ·{" "}
            {tr(`${after.combos.length} combo · velocità ~${after.setupTurns} turni`, `${after.combos.length} combos · speed ~${after.setupTurns} turns`)}
            {priceDelta ? tr(` · prezzo ${priceDelta > 0 ? "+" : "−"}${Math.abs(priceDelta)} €`, ` · price ${priceDelta > 0 ? "+" : "−"}€${Math.abs(priceDelta)}`) : ""} →{" "}
            <b>
              Bracket {after.n}
              {after.n !== target ? tr(` (non ancora ${target})`, ` (not ${target} yet)`) : ""}
            </b>
          </div>
          <button type="button" className="primary br-all" disabled={busy} onClick={() => apply(plan.moves.map((m, i) => ({ m, i })))}>
            {tr(`Applica tutte le modifiche (${plan.moves.length})`, `Apply all changes (${plan.moves.length})`)}
          </button>
        </>
      )}
      <p className="br-foot">
        {goingDown
          ? tr(
              `Sostituti scelti tra le carte che EDHREC vede con questo comandante, con lo stesso ruolo e costo simile, senza Game Changers${lim.combos ? "" : " né combo"}.`,
              `Replacements picked from the cards EDHREC sees with this commander, with the same role and a similar cost, no Game Changers${lim.combos ? "" : " or combos"}.`,
            )
          : tr(
              "Game Changers e combo adatti ai colori del mazzo, ordinati per quanto li usa EDHREC con questo comandante; i tagli sono le carte meno giocate con lui.",
              "Game Changers and combos that fit the deck's colors, sorted by how much EDHREC uses them with this commander; the cuts are the cards least played with it.",
            )}
      </p>
    </>
  );
}

function MoveRow({
  m,
  add,
  plan,
  deckCard,
  input,
  busy,
  onApply,
  onMore,
}: {
  m: Move;
  add?: string;
  plan: Plan;
  deckCard: (n: string) => { imageSmallUrl?: string; name: string } | undefined;
  input: BracketInput;
  busy: boolean;
  onApply: () => void;
  onMore?: () => void;
}) {
  const addInfo = add ? plan.infos.get(key(add)) : undefined;
  const note = add ? usageNote(input.edhrec, add) : m.out ? usageNote(input.edhrec, m.out) : undefined;
  return (
    <div className="br-swap">
      <div className="br-swap-cards">
        {m.out && (
          <span className="br-pill out">
            <Thumb card={deckCard(m.out) ?? { name: m.out }} />－ {m.out}
          </span>
        )}
        {m.out && add && <span className="br-arrow">→</span>}
        {add && (
          <span className="br-pill add">
            <Thumb card={addInfo ?? { name: add }} />＋ {add}
          </span>
        )}
      </div>
      <div className="br-why">{m.why}</div>
      {note && <div className="br-pct">{note}</div>}
      <div className="br-acts">
        <button type="button" disabled={busy} onClick={onApply}>
          {tr("Applica", "Apply")}
        </button>
        {onMore && m.more && m.more.length > 0 && (
          <button type="button" className="ghost" onClick={onMore}>
            {tr(`Altre idee (${m.more.length})`, `More ideas (${m.more.length})`)}
          </button>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ piani

async function edhrecPool(input: BracketInput, deckKeys: Set<string>): Promise<CardInfo[]> {
  const edh = input.edhrec;
  if (!edh) return [];
  const names = [...edh.cards.values()]
    .filter((c) => !deckKeys.has(key(c.name)))
    .sort((a, b) => b.inclusion - a.inclusion)
    .slice(0, 150)
    .map((c) => c.name);
  const infos = await infosFor(names);
  return names.map((n) => infos.get(key(n))).filter((c): c is CardInfo => !!c);
}

async function planDown(
  deck: SavedDeck,
  r: BracketResult,
  input: BracketInput,
  loaded: Loaded,
  target: BracketN,
): Promise<Plan> {
  const cuts = cutsForTarget(r, input, target);
  const deckKeys = new Set(mainNames(deck).map(key));
  const did = new Set(deckCommanders(deck).flatMap((c) => c.colorIdentity ?? []));
  const pool = await edhrecPool(input, deckKeys);
  const used = new Set(deckKeys);
  const infos = new Map<string, CardInfo>();
  const moves: Move[] = [];
  for (const cut of cuts) {
    const orig = loaded.infos.get(key(cut.name));
    let cands: CardInfo[] = [];
    if (orig) {
      const safe = pool.filter((c) => safeForTarget(c, input, target, deckKeys) && identityFits(c.colorIdentity.join(""), did));
      cands = pickReplacements(orig, safe, input, used);
      if (cands.length < 2) {
        try {
          const sim = await findSimilar(orig);
          const extra = sim.cards.filter(
            (c) => !used.has(key(c.name)) && identityFits(c.colorIdentity.join(""), did) && safeForTarget(c, input, target, deckKeys),
          );
          cands = [...cands, ...extra.filter((c) => !cands.some((x) => x.name === c.name))];
        } catch {
          /* senza Carte simili si propone solo il taglio */
        }
      }
    }
    const top = cands.slice(0, 4);
    top.forEach((c) => infos.set(key(c.name), c));
    if (top[0]) used.add(key(top[0].name));
    const role = orig ? ROLE_LABEL[mainRole(orig)] : undefined;
    moves.push({
      kind: top.length ? "swap" : "cut",
      out: cut.name,
      add: top[0]?.name,
      more: top.slice(1).map((c) => c.name),
      why: cut.why + (top.length && role ? tr(`. Al suo posto un'altra carta di ${role}.`, `. Replaced by another ${role} card.`) : ""),
    });
  }
  return { moves, infos };
}

async function planUp(
  deck: SavedDeck,
  r: BracketResult,
  input: BracketInput,
  loaded: Loaded,
  target: BracketN,
): Promise<Plan> {
  const deckKeys = new Set(mainNames(deck).map(key));
  const did = new Set(deckCommanders(deck).flatMap((c) => c.colorIdentity ?? []));
  const infos = new Map<string, CardInfo>();
  const moves: Move[] = [];
  const incl = (n: string) => input.edhrec?.cards.get(key(n))?.inclusion ?? 0;
  const gcPool = loaded.gcCards
    .filter((c) => !deckKeys.has(key(c.name)) && identityFits(c.colorIdentity.join(""), did) && c.legalities?.commander === "legal")
    .sort((a, b) => incl(b.name) - incl(a.name) || (a.edhrecRank ?? 1e9) - (b.edhrecRank ?? 1e9));
  const nonFast = gcPool.filter((c) => !FAST_MANA_GC.has(key(c.name)));
  const fast = gcPool.filter((c) => FAST_MANA_GC.has(key(c.name)));
  const pushGc = (list: CardInfo[], count: number, why: (c: CardInfo) => string) => {
    const take = list.filter((c) => !moves.some((m) => m.add === c.name)).slice(0, count);
    for (const c of take) {
      infos.set(key(c.name), c);
      moves.push({ kind: "add", add: c.name, why: why(c) });
    }
  };
  const gcWhy = (c: CardInfo) => {
    const role = ROLE_LABEL[mainRole(c)];
    const fm = FAST_MANA_GC.has(key(c.name));
    return (fm ? tr("Game Changer di fast mana", "fast mana Game Changer") : "Game Changer") + (role ? ` · ${role}` : "");
  };

  if (target === 3) {
    pushGc(nonFast, Math.max(1, 3 - r.gc.length), gcWhy);
    const x = r.near3.find((n) => !input.gcNames.has(key(n.missing)));
    if (x) {
      const c = (await infosFor([x.missing])).get(key(x.missing));
      if (c && c.legalities?.commander === "legal" && !moves.some((m) => m.add === c.name)) {
        infos.set(key(c.name), c);
        moves.push({
          kind: "add",
          add: c.name,
          why: tr(
            `chiude una combo a 3 carte con ${x.have.join(" e ")} che hai già: ${x.combo.result || "infinita"} (ammessa nel Bracket 3)`,
            `completes a three-card combo with ${x.have.join(" and ")}, which you already have: ${x.combo.result || "infinite"} (allowed in Bracket 3)`,
          ),
        });
      }
    }
  } else if (target === 4) {
    // Una o due combo che si chiudono con una carta che manca.
    const near = r.near.slice(0, 6);
    const need = await infosFor(near.map((x) => x.missing));
    let added = 0;
    const haveUsed = new Set<string>();
    for (const x of near) {
      const c = need.get(key(x.missing));
      if (!c || c.legalities?.commander !== "legal" || moves.some((m) => m.add === c.name)) continue;
      // Una combo per ogni carta che hai già: due modi di chiudere la stessa sono un doppione.
      if (haveUsed.has(key(x.have))) continue;
      haveUsed.add(key(x.have));
      infos.set(key(c.name), c);
      moves.push({
        kind: "add",
        add: c.name,
        why: tr(
          `chiude la combo con ${x.have} che hai già: ${x.combo.result || "infinita"} (Commander Spellbook, ${COMBO_TAG_LABEL[x.combo.tag]})`,
          `completes the combo with ${x.have}, which you already have: ${x.combo.result || "infinite"} (Commander Spellbook, ${COMBO_TAG_LABEL[x.combo.tag]})`,
        ),
      });
      if (++added >= 2) break;
    }
    const gcTarget = Math.min(6, Math.max(r.gc.length + 2, 4));
    pushGc(nonFast, Math.max(0, gcTarget - r.gc.length - (r.fast.length ? 0 : 1)), gcWhy);
    if (r.fast.length === 0) pushGc(fast, 1, (c) => `${gcWhy(c)} (max 3 in Bracket 4)`);
  } else if (target === 5) {
    const needFast = Math.max(0, 4 - r.fast.length);
    pushGc(fast, needFast, (c) => gcWhy(c) + tr(": oltre 3 fast mana si passa al 5", ": more than 3 fast mana moves the deck to 5"));
    const total = r.gc.length + moves.length;
    if (total <= 6) pushGc(nonFast, 7 - total, gcWhy);
  }

  // Tagli per fare spazio, uno per ogni carta aggiunta.
  const cuts = weakestCards(deck, input.infos, input, new Set(), moves.length);
  for (const c of cuts) moves.push({ kind: "cut", out: c.name, why: c.why });
  return { moves, infos };
}

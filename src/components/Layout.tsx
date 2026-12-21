// Shell dell'app: barra superiore + contenuto + navigazione inferiore a schede.

import { useAuth } from "../auth";
import { useFriends } from "../friendsContext";
import { isAdmin, useOpenReports } from "../moderation";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigationType } from "react-router-dom";
import ErrorBoundary, { clearChunkReloadFlag } from "./ErrorBoundary";
import StorageWarning from "./StorageWarning";
import { applyGuild, applyTheme, getGuild, getTheme, GUILDS, GuildId, isDark, ThemeChoice } from "../theme";
import { ChallengeBanner } from "./ChallengeBanner";
import UserAvatar from "./UserAvatar";
import { useBugMode } from "../feedback";
import { startUsageTracking, trackSection } from "../usage";
import { tr } from "../i18n";

// Il pulsante 🐞 (e il foglio della segnalazione) si scarica solo quando serve.
const BugButton = lazy(() => import("./Feedback").then((m) => ({ default: m.BugButton })));

interface Tab {
  to: string;
  label: string;
  icon: JSX.Element;
  className?: string;
}

const TABS: Tab[] = [
  { to: "/cerca", label: "Cerca", icon: <IconSearch /> },
  { to: "/collezione", label: "Collezione", icon: <IconCollection /> },
  { to: "/scansiona", label: "Scansiona", icon: <IconCamera />, className: "nav-scan" },
  { to: "/mazzi", label: "Mazzi", icon: <IconDecks /> },
  { to: "/simula", label: "Simula", icon: <IconSim /> },
  { to: "/gioca", label: "Gioca", icon: <IconPlay /> },
];

const SCROLL_KEY = "mm.scroll";
/** Ultima posizione di ogni pagina visitata, per il tasto Indietro. */
const SCROLL_MAP_KEY = "mm.scrollByPath";

function readScrollMap(): Record<string, number> {
  try {
    return JSON.parse(sessionStorage.getItem(SCROLL_MAP_KEY) ?? "{}") as Record<string, number>;
  } catch {
    return {};
  }
}

/**
 * Riporta la pagina alla posizione `top` appena il contenuto è abbastanza
 * lungo (immagini e dati arrivano dopo). Smette se l'utente tocca o scorre.
 */
function scrollBackTo(top: number): () => void {
  let stop = false;
  const quit = () => (stop = true);
  window.addEventListener("touchstart", quit, { once: true, passive: true });
  window.addEventListener("wheel", quit, { once: true, passive: true });
  const started = Date.now();
  let timer = 0;
  const tick = () => {
    if (stop) return;
    window.scrollTo(0, top);
    if (Math.abs(window.scrollY - top) < 2 || Date.now() - started > 4000) return;
    timer = window.setTimeout(tick, 120);
  };
  tick();
  return () => {
    stop = true;
    window.clearTimeout(timer);
    window.removeEventListener("touchstart", quit);
    window.removeEventListener("wheel", quit);
  };
}

/**
 * Posizione di scorrimento della pagina: si ricorda (per sezione, solo in
 * questa sessione). Se la pagina viene ricaricata, o se ci si torna col tasto
 * Indietro (es. dalla pagina di un archetipo al Meta in Mazzi), si torna allo
 * stesso punto appena il contenuto è pronto.
 */
function useRestoreScroll(path: string) {
  const pathRef = useRef(path);
  pathRef.current = path;
  const navType = useNavigationType();
  const first = useRef(true);

  // Al primo avvio della pagina: ripristino della posizione salvata.
  useEffect(() => {
    let saved: { path?: string; top?: number } = {};
    try {
      saved = JSON.parse(sessionStorage.getItem(SCROLL_KEY) ?? "{}");
    } catch {
      /* niente da ripristinare */
    }
    if (saved.path !== pathRef.current || !saved.top) return;
    return scrollBackTo(saved.top);
  }, []);

  // Tasto Indietro/Avanti: posizione che aveva quella pagina.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (navType !== "POP") return;
    const top = readScrollMap()[path];
    if (!top) return;
    return scrollBackTo(top);
  }, [path, navType]);

  // Salvataggio mentre si scorre.
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        const top = Math.round(window.scrollY);
        try {
          sessionStorage.setItem(SCROLL_KEY, JSON.stringify({ path: pathRef.current, top }));
          const map = readScrollMap();
          map[pathRef.current] = top;
          sessionStorage.setItem(SCROLL_MAP_KEY, JSON.stringify(map));
        } catch {
          /* ignora */
        }
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, []);
}

export function Layout() {
  const [theme, setTheme] = useState<ThemeChoice>(getTheme);
  const location = useLocation();
  const bugMode = useBugMode();
  // L'app è partita: se serve, in futuro si potrà ricaricare di nuovo per una versione nuova.
  useEffect(() => {
    const t = window.setTimeout(clearChunkReloadFlag, 10_000);
    return () => window.clearTimeout(t);
  }, []);
  // Statistiche di utilizzo (spente se l'utente le ha disattivate in Account).
  useEffect(() => startUsageTracking(), []);
  useEffect(() => trackSection(location.pathname), [location.pathname]);
  useRestoreScroll(location.pathname);
  return (
    <div className="shell">
      <header className="topbar">
        <span className="brand">
          <img className="brand-mark" src={`${import.meta.env.BASE_URL}logo-96.png`} alt="" /> Menga Deck
        </span>
        <div className="topbar-actions">
          <Link to="/scansiona" className="icon-btn" aria-label="Scansiona carte" title="Scansiona carte">
            <IconCamera />
          </Link>
          <ThemeButton theme={theme} setTheme={setTheme} />
          <ShareButton />
          <FriendsButton />
          <AccountButton />
        </div>
      </header>

      <ChallengeBanner />
      <StorageWarning />
      <main className="content">
        <ErrorBoundary resetKey={location.pathname}>
          <Suspense fallback={<p className="muted page-loading">Caricamento…</p>}>
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </main>

      {bugMode && (
        <Suspense fallback={null}>
          <BugButton />
        </Suspense>
      )}
      <nav className="bottomnav">
        {TABS.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            className={({ isActive }) =>
              `navitem ${t.className ?? ""} ${isActive ? "active" : ""}`
            }
            aria-label={t.label}
          >
            {t.icon}
            <span>{t.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

function IconSearch() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="11" cy="11" r="7" />
      <path d="M21 21l-4.3-4.3" />
    </svg>
  );
}
function IconCollection() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
      <path d="M12 3l9 5-9 5-9-5 9-5z" />
      <path d="M3 13l9 5 9-5" />
    </svg>
  );
}
function IconDecks() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
      <rect x="4" y="3" width="12" height="16" rx="2" />
      <path d="M8 21h11a1 1 0 0 0 1-1V7" />
    </svg>
  );
}
function IconSim() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 3v6l-5 9a2 2 0 0 0 2 3h12a2 2 0 0 0 2-3l-5-9V3" />
      <path d="M8 3h8" />
    </svg>
  );
}
function IconPlay() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M10 9l5 3-5 3V9z" fill="currentColor" />
    </svg>
  );
}
function IconCamera() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
      <circle cx="12" cy="13.5" r="3.5" />
    </svg>
  );
}

/** Indirizzo pubblico dell'app (la pagina iniziale, non quella aperta adesso). */
function appUrl(): string {
  return new URL(import.meta.env.BASE_URL, window.location.origin).href;
}

/**
 * Condividi l'app: sul telefono apre il menu di condivisione del sistema
 * (WhatsApp, Telegram, email…); dove non c'è, copia il link negli appunti.
 */
function ShareButton() {
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (!note) return;
    const t = window.setTimeout(() => setNote(null), 2500);
    return () => window.clearTimeout(t);
  }, [note]);

  async function share() {
    const url = appUrl();
    const data = {
      title: "Menga Deck",
      text: tr(
        "Prova Menga Deck: collezione, mazzi, simulazioni e partite con gli amici, gratis.",
        "Try Menga Deck: collection, decks, simulations and games with friends, for free.",
      ),
      url,
    };
    if (typeof navigator.share === "function") {
      try {
        await navigator.share(data);
        return;
      } catch (e) {
        // Chiuso dall'utente: niente da fare. Altri errori: si prova a copiare.
        if ((e as DOMException)?.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setNote(tr("Link dell'app copiato", "App link copied"));
    } catch {
      window.prompt(tr("Copia il link dell'app:", "Copy the app link:"), url);
    }
  }

  return (
    <>
      <button
        type="button"
        className="icon-btn"
        onClick={() => void share()}
        aria-label="Condividi l'app"
        title="Condividi l'app"
      >
        <IconShare />
      </button>
      {note && (
        <div className="share-toast" role="status">
          {note}
        </div>
      )}
    </>
  );
}

function IconShare() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="18" cy="5" r="2.6" />
      <circle cx="6" cy="12" r="2.6" />
      <circle cx="18" cy="19" r="2.6" />
      <path d="M8.3 10.8l7.4-4.3M8.3 13.2l7.4 4.3" />
    </svg>
  );
}

function FriendsButton() {
  const fr = useFriends();
  if (fr.status === "off" || fr.status === "loading") return null;
  const label = fr.badge > 0 ? `Amici (${fr.badge} novità)` : "Amici";
  return (
    <Link to="/amici" className="icon-btn friends-btn" aria-label={label} title={label}>
      <IconFriends />
      {fr.badge > 0 && <span className="friends-badge">{fr.badge > 99 ? "99+" : fr.badge}</span>}
    </Link>
  );
}

function IconFriends() {
  return (
    <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c0-3.6 3-5.5 6.5-5.5s6.5 1.9 6.5 5.5" />
      <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8" />
      <path d="M18 14.8c2.2.6 3.5 2.3 3.5 5.2" />
    </svg>
  );
}

/** Tema: per tutti alterna chiaro/scuro; per gli admin apre anche i temi di gilda. */
function ThemeButton({ theme, setTheme }: { theme: ThemeChoice; setTheme: (t: ThemeChoice) => void }) {
  const auth = useAuth();
  const uid = auth.status === "in" ? auth.user?.id ?? null : null;
  const [admin, setAdmin] = useState(false);
  const [guild, setGuild] = useState<GuildId | null>(getGuild);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (auth.status === "loading") return;
    if (!uid) {
      setAdmin(false);
      if (getGuild()) {
        applyGuild(null);
        setGuild(null);
      }
      return;
    }
    let alive = true;
    void isAdmin(uid).then((ok) => {
      if (!alive) return;
      setAdmin(ok);
      if (!ok && getGuild()) {
        applyGuild(null);
        setGuild(null);
      }
    });
    return () => {
      alive = false;
    };
  }, [uid, auth.status]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);
  const dark = isDark(theme);
  const pickMode = (next: ThemeChoice) => {
    applyGuild(null);
    setGuild(null);
    applyTheme(next);
    setTheme(next);
    setOpen(false);
  };
  const pickGuild = (id: GuildId) => {
    applyGuild(id);
    setGuild(id);
    setOpen(false);
  };
  if (!admin)
    return (
      <button
        type="button"
        className="icon-btn"
        onClick={() => pickMode(dark ? "light" : "dark")}
        aria-label={dark ? "Passa al tema chiaro" : "Passa al tema scuro"}
        title={dark ? "Tema chiaro" : "Tema scuro"}
      >
        {dark ? "☀" : "☾"}
      </button>
    );
  const current = GUILDS.find((g) => g.id === guild);
  return (
    <div className="theme-pick" ref={boxRef}>
      <button
        type="button"
        className="icon-btn"
        onClick={() => setOpen((v) => !v)}
        aria-label={tr("Scegli il tema", "Choose theme")}
        aria-expanded={open}
        title={current ? current.name : tr("Tema", "Theme")}
      >
        {current ? (
          <span className="theme-dot" style={{ background: `linear-gradient(135deg, ${current.colors[0]} 50%, ${current.colors[1]} 50%)` }} />
        ) : dark ? (
          "☀"
        ) : (
          "☾"
        )}
      </button>
      {open && (
        <div className="theme-menu" role="menu">
          <button type="button" role="menuitem" className={!guild && !dark ? "on" : ""} onClick={() => pickMode("light")}>
            <span className="theme-dot theme-dot--light" /> {tr("Menga chiaro", "Menga light")}
          </button>
          <button type="button" role="menuitem" className={!guild && dark ? "on" : ""} onClick={() => pickMode("dark")}>
            <span className="theme-dot theme-dot--dark" /> {tr("Menga scuro", "Menga dark")}
          </button>
          <div className="theme-menu-lbl">{tr("Gilde · solo admin", "Guilds · admins only")}</div>
          {GUILDS.map((g) => (
            <button key={g.id} type="button" role="menuitem" className={guild === g.id ? "on" : ""} onClick={() => pickGuild(g.id)}>
              <span className="theme-dot" style={{ background: `linear-gradient(135deg, ${g.colors[0]} 50%, ${g.colors[1]} 50%)` }} />
              <span className="theme-menu-txt">
                <b>{g.name}</b>
                <small>{g.subtitle}</small>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function AccountButton() {
  const auth = useAuth();
  const fr = useFriends();
  const reports = useOpenReports(auth.status === "in" ? auth.user?.id ?? null : null).count ?? 0;
  if (auth.status === "disabled") return null;
  const label =
    (auth.status === "in"
      ? `Profilo: ${auth.user?.email ?? ""}${auth.syncError ? " (sincronizzazione non riuscita)" : ""}`
      : "Accedi") + (reports > 0 ? ` · ${reports} segnalazioni da vedere` : "");
  const initial = (auth.user?.email?.[0] ?? "").toUpperCase();
  return (
    <Link to="/account" className="icon-btn account-btn friends-btn" aria-label={label} title={label}>
      {auth.status === "in" && fr.me?.avatar && !auth.syncError ? (
        <UserAvatar name={initial} avatar={fr.me.avatar} className="account-initial" />
      ) : auth.status === "in" ? (
        <span className={`account-initial${auth.syncError ? " warn" : ""}`}>{initial || "✓"}</span>
      ) : (
        <IconUser />
      )}
      {reports > 0 && <span className="friends-badge">{reports > 99 ? "99+" : reports}</span>}
    </Link>
  );
}

function IconUser() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4 4-6 8-6s8 2 8 6" />
    </svg>
  );
}

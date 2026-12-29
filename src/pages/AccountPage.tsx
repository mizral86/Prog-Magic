// Pagina "Account": accesso, registrazione e stato della sincronizzazione.

import { ArtTag } from "../components/ArtCredit";
import { FormEvent, useEffect, useState } from "react";
import { useAuth } from "../auth";
import { googleEnabled } from "../cloud";
import { Link } from "react-router-dom";
import { shownName } from "../friends";
import { useFriends } from "../friendsContext";
import AvatarPicker from "../components/AvatarPicker";
import UserAvatar from "../components/UserAvatar";
import ReportsAdmin from "../components/ReportsAdmin";
import ModeratorGate from "../components/ModeratorGate";
import FanNotice from "../components/FanNotice";
import UsageAdmin from "../components/UsageAdmin";
import FeedbackAdmin from "../components/FeedbackAdmin";
import { FeedbackPanel } from "../components/Feedback";
import { setUsageEnabled, usageEnabled } from "../usage";
import { getLang, legalPage, locale, setLang } from "../i18n";

type Mode = "login" | "signup" | "reset";

export default function AccountPage() {
  const auth = useAuth();

  if (auth.status === "disabled") {
    return (
      <div className="page">
        <h1 className="page-title">Account</h1>
        <div className="panel account-panel">
          <p>
            L'accesso con profilo non è ancora attivo su questa installazione: manca il
            collegamento al progetto Supabase.
          </p>
          <p className="muted small">
            Finché non è attivo, collezione e mazzi restano salvati solo su questo dispositivo.
          </p>
        </div>
        <LanguagePicker />
        <FeedbackPanel />
        <FanNotice />
      </div>
    );
  }

  if (auth.status === "loading") {
    return (
      <div className="page">
        <h1 className="page-title">Account</h1>
        <p className="muted">Caricamento…</p>
      </div>
    );
  }

  return (
    <div className="page">
      <h1 className="page-title">Account</h1>
      {auth.status === "in" ? <Profile /> : <SignInForm />}
      <LanguagePicker />
      <FeedbackPanel />
      <UsageOptOut />
      <FanNotice />
    </div>
  );
}

function Profile() {
  const auth = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newPw, setNewPw] = useState("");
  const [pwMsg, setPwMsg] = useState<string | null>(null);
  const fr = useFriends();
  const [picking, setPicking] = useState(false);
  const user = auth.user!;
  const name = fr.me
    ? shownName(fr.me)
    : (user.user_metadata?.full_name as string | undefined) ??
      (user.user_metadata?.name as string | undefined) ??
      user.email ??
      "Profilo";

  return (
    <>
      <div className="panel account-panel">
        <div className="account-head">
          {fr.status === "ready" ? (
            <button
              type="button"
              className="avatar-edit"
              onClick={() => setPicking(true)}
              title="Cambia immagine profilo"
              aria-label="Cambia immagine profilo"
            >
              <UserAvatar name={name} avatar={fr.me?.avatar} className="account-avatar" />
              <span className="avatar-edit-badge" aria-hidden>✎</span>
            </button>
          ) : (
            <UserAvatar name={name} className="account-avatar" />
          )}
          <div>
            <div className="account-name">{name}</div>
            {user.email && user.email !== name && <div className="muted small">{user.email}</div>}
            {fr.status === "ready" && (
              <button type="button" className="link-btn small" onClick={() => setPicking(true)}>
                {fr.me?.avatar ? "Cambia immagine profilo" : "Scegli un planeswalker come immagine"}
              </button>
            )}
            {fr.status === "ready" && <ArtTag src={fr.me?.avatar} className="art-tag--inline" />}
            {fr.status === "needProfile" && (
              <Link to="/amici" className="small">
                Scegli un nome utente in Amici per avere un'immagine profilo
              </Link>
            )}
          </div>
        </div>
        {picking && fr.me && (
          <AvatarPicker current={fr.me.avatar} onPick={fr.saveAvatar} onClose={() => setPicking(false)} />
        )}

        <div className="account-sync">
          {auth.syncing ? (
            <span>Sincronizzazione in corso…</span>
          ) : auth.syncError ? (
            <span className="account-error">Sincronizzazione non riuscita: {auth.syncError}</span>
          ) : auth.syncedAt ? (
            <span>
              ✓ Collezione, mazzi, wishlist e impostazioni salvati sul profilo
              <span className="muted small"> · {formatWhen(auth.syncedAt)}</span>
            </span>
          ) : (
            <span>In attesa della prima sincronizzazione…</span>
          )}
        </div>

        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="ghost" disabled={auth.syncing} onClick={() => void auth.syncNow()}>
            Sincronizza ora
          </button>
          <button
            type="button"
            className="ghost"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await auth.signOut();
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e));
                setBusy(false);
              }
            }}
          >
            Esci
          </button>
        </div>
        {error && <p className="account-error">{error}</p>}
        <p className="muted small">
          Uscendo, i dati del profilo vengono tolti da questo dispositivo e restano salvati
          sull'account: li ritrovi accedendo di nuovo, anche da un altro telefono o computer.
        </p>
      </div>

      <ModeratorGate uid={user.id}>
        <ReportsAdmin uid={user.id} />
        <FeedbackAdmin uid={user.id} />
        <UsageAdmin uid={user.id} />
      </ModeratorGate>

      <form
        className="panel account-panel account-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setPwMsg(null);
          try {
            await auth.updatePassword(newPw);
            setNewPw("");
            setPwMsg("Password aggiornata.");
          } catch (err) {
            setPwMsg(err instanceof Error ? err.message : String(err));
          }
        }}
      >
        <h2>Cambia password</h2>
        <label className="field account-field">
          Nuova password
          <input
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
            value={newPw}
            onChange={(e) => setNewPw(e.target.value)}
          />
          <span className="muted small">Almeno 8 caratteri.</span>
        </label>
        <button type="submit" className="ghost" style={{ justifySelf: "start" }}>
          Salva password
        </button>
        {pwMsg && <p className="muted small">{pwMsg}</p>}
      </form>

      <DeleteAccount />

    </>
  );
}

const CONFIRM_WORD = "ELIMINA";

function DeleteAccount() {
  const auth = useAuth();
  const [open, setOpen] = useState(false);
  const [keep, setKeep] = useState(false);
  const [word, setWord] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <div className="panel account-panel account-delete">
        <h2>Elimina account</h2>
        <p className="muted small">
          Cancella per sempre il profilo e tutti i dati salvati sul server.
        </p>
        <button type="button" className="ghost danger" style={{ justifySelf: "start" }} onClick={() => setOpen(true)}>
          Elimina il mio account…
        </button>
      </div>
    );
  }

  return (
    <form
      className="panel account-panel account-form account-delete"
      onSubmit={async (e) => {
        e.preventDefault();
        if (word.trim().toUpperCase() !== CONFIRM_WORD) return;
        setBusy(true);
        setError(null);
        try {
          await auth.deleteAccount(keep);
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
          setBusy(false);
        }
      }}
    >
      <h2>Elimina account</h2>
      <p className="small">Vengono cancellati subito e per sempre, senza possibilità di recupero:</p>
      <ul className="small">
        <li>accesso con email o Google</li>
        <li>collezione, mazzi, raccoglitori, wishlist e impostazioni salvati sul profilo</li>
        <li>nome utente, immagine profilo, amici, richieste e messaggi della chat</li>
        <li>la tua presenza nei gruppi (i gruppi che hai creato passano al membro più vecchio)</li>
      </ul>
      <p className="muted small">
        Le partite già registrate nei gruppi restano, con il tuo nome ma senza collegamento al
        profilo. Le segnalazioni inviate restano per la sicurezza degli altri utenti.
      </p>
      <label className="check">
        <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
        <span>
          Tieni una copia di collezione e mazzi su questo dispositivo (senza account, solo qui)
        </span>
      </label>
      <label className="field account-field">
        Per confermare scrivi {CONFIRM_WORD}
        <input
          value={word}
          onChange={(e) => setWord(e.target.value)}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      {error && <p className="account-error">{error}</p>}
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <button
          type="submit"
          className="primary danger"
          disabled={busy || word.trim().toUpperCase() !== CONFIRM_WORD}
        >
          {busy ? "Elimino…" : "Elimina definitivamente"}
        </button>
        <button
          type="button"
          className="ghost"
          disabled={busy}
          onClick={() => {
            setOpen(false);
            setWord("");
            setError(null);
          }}
        >
          Annulla
        </button>
      </div>
    </form>
  );
}

function SignInForm() {
  const auth = useAuth();
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  // Il pulsante Google compare solo se Google è attivo nel progetto Supabase.
  const [google, setGoogle] = useState(false);
  useEffect(() => {
    let alive = true;
    void googleEnabled().then((on) => alive && setGoogle(on));
    return () => {
      alive = false;
    };
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      if (mode === "login") await auth.signIn(email, password);
      else if (mode === "signup") {
        const r = await auth.signUp(email, password);
        if (r === "confirm")
          setInfo(
            `Ti ho mandato un'email a ${email}: apri il link di conferma e poi accedi.`,
          );
      } else {
        await auth.resetPassword(email);
        setInfo("Se l'indirizzo è registrato, riceverai un'email con il link per entrare e cambiare password.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel account-panel">
      <img
        className="account-cover only-light"
        loading="lazy"
        src={`${import.meta.env.BASE_URL}menga-cover.webp`}
        alt="Menga Deck"
      />
      <img
        className="account-cover only-dark"
        loading="lazy"
        src={`${import.meta.env.BASE_URL}mmg-cover.webp`}
        alt="Menga Deck"
      />
      <p className="muted">
        Accedi per salvare collezione, mazzi, wishlist e impostazioni sul tuo profilo e
        ritrovarli su ogni dispositivo.
      </p>

      <div className="view-toggle account-tabs" role="tablist">
        <button type="button" aria-pressed={mode === "login"} onClick={() => setMode("login")}>
          Accedi
        </button>
        <button type="button" aria-pressed={mode === "signup"} onClick={() => setMode("signup")}>
          Crea account
        </button>
      </div>

      <form onSubmit={submit} className="account-form">
        <label className="field account-field">
          Email
          <input
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        {mode !== "reset" && (
          <label className="field account-field">
            Password
            <input
              type="password"
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              minLength={mode === "signup" ? 8 : 6}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {mode === "signup" && <span className="muted small">Almeno 8 caratteri.</span>}
          </label>
        )}
        <button type="submit" className="primary" disabled={busy}>
          {mode === "login" ? "Accedi" : mode === "signup" ? "Crea account" : "Mandami il link"}
        </button>
      </form>

      {mode === "login" && (
        <button type="button" className="link-btn" onClick={() => setMode("reset")}>
          Password dimenticata?
        </button>
      )}
      {mode === "reset" && (
        <button type="button" className="link-btn" onClick={() => setMode("login")}>
          ← Torna all'accesso
        </button>
      )}

      {google && (
        <>
          <div className="account-or">
            <span>oppure</span>
          </div>
          <button
            type="button"
            className="ghost account-google"
            disabled={busy}
            onClick={async () => {
              setError(null);
              try {
                await auth.signInWithGoogle();
              } catch (err) {
                setError(err instanceof Error ? err.message : String(err));
              }
            }}
          >
            <span aria-hidden className="g-mark">G</span> Continua con Google
          </button>
        </>
      )}

      {info && <p className="account-info">{info}</p>}
      {error && <p className="account-error">{error}</p>}
    </div>
  );
}

function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** Interruttore per non inviare le statistiche di utilizzo da questo dispositivo. */
/** Lingua dell'interfaccia: i nomi delle lingue restano scritti nella loro lingua. */
function LanguagePicker() {
  const lang = getLang();
  return (
    <div className="panel account-panel lang-panel">
      <div className="lang-row">
        {/* Si legge in entrambe le lingue, così si ritrova anche senza capire l'altra. */}
        <span className="lang-title" translate="no">
          🌐 {lang === "en" ? "Language" : "Lingua"}{" "}
          <span className="muted small">· {lang === "en" ? "Lingua" : "Language"}</span>
        </span>
        <div className="segmented" role="group" aria-label="Lingua dell'app">
          <button type="button" className={lang === "it" ? "on" : ""} translate="no" onClick={() => setLang("it")}>
            Italiano
          </button>
          <button type="button" className={lang === "en" ? "on" : ""} translate="no" onClick={() => setLang("en")}>
            English
          </button>
        </div>
      </div>
      <p className="muted small lang-note">
        Cambia la lingua dei testi dell'app. Le carte restano nella lingua della loro stampa.
      </p>
    </div>
  );
}

function UsageOptOut() {
  const [on, setOn] = useState(usageEnabled);
  return (
    <div className="panel account-panel">
      <label className="usage-optout">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            setUsageEnabled(e.target.checked);
            setOn(e.target.checked);
          }}
        />
        <span>
          Aiuta a migliorare l'app con statistiche di utilizzo
          <span className="muted small" style={{ display: "block" }}>
            Solo quanto tempo l'app resta aperta e in quali sezioni, per capire quanto viene usata. Niente
            pubblicità né servizi esterni. <a href={legalPage("privacy", { it: "statistiche", en: "statistics" })}>Dettagli</a>
          </span>
        </span>
      </label>
    </div>
  );
}

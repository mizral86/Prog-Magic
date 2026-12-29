// Verifica in due passaggi per i moderatori (codice a 6 cifre, TOTP di Supabase).
//
// Mostra la richiesta del codice, o l'attivazione se non c'è ancora, e apre i
// pannelli solo quando il server li concede (is_app_admin, vedi
// supabase/moderator-2fa.sql). Per chi non è moderatore non mostra nulla.

import { FormEvent, ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../cloud";
import { adminChanged, adminUnlocked, isAdmin } from "../moderation";

type Step = "loading" | "hidden" | "off" | "code" | "on" | "error";

interface Enrolling {
  factorId: string;
  secret: string;
  uri: string;
  qr: string;
}

function readable(e: unknown): string {
  const err = e as { code?: string; message?: string };
  const m = (err?.message ?? String(e)).toLowerCase();
  if (err?.code === "mfa_verification_failed" || m.includes("invalid totp"))
    return "Codice sbagliato o scaduto: riprova con quello nuovo.";
  if (err?.code === "mfa_totp_enroll_not_enabled" || err?.code === "mfa_totp_verify_not_enabled")
    return "La verifica in due passaggi è spenta nelle impostazioni di Supabase.";
  if (m.includes("rate limit")) return "Troppi tentativi: riprova tra qualche minuto.";
  if (m.includes("failed to fetch") || m.includes("network")) return "Connessione assente: riprova.";
  return err?.message ?? String(e);
}

export default function ModeratorGate({ uid, children }: { uid: string; children: ReactNode }) {
  const [step, setStep] = useState<Step>("loading");
  const [unlocked, setUnlocked] = useState(false);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [enrolling, setEnrolling] = useState<Enrolling | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    const sb = supabase();
    if (!sb || !(await isAdmin(uid))) {
      if (alive.current) setStep("hidden");
      return;
    }
    const [open, factors, level] = await Promise.all([
      adminUnlocked(),
      sb.auth.mfa.listFactors(),
      sb.auth.mfa.getAuthenticatorAssuranceLevel(),
    ]);
    if (!alive.current) return;
    setUnlocked(open);
    if (factors.error || level.error) return setStep("error");
    const mine = factors.data.totp[0];
    setFactorId(mine?.id ?? null);
    setStep(!mine ? "off" : level.data.currentLevel === "aal2" ? "on" : "code");
  }, [uid]);

  useEffect(() => {
    alive.current = true;
    refresh().catch(() => alive.current && setStep("error"));
    return () => {
      alive.current = false;
    };
  }, [refresh]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      if (alive.current) setError(readable(e));
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  const start = () =>
    run(async () => {
      const mfa = supabase()!.auth.mfa;
      // Toglie i tentativi lasciati a metà: bloccherebbero quello nuovo.
      const list = await mfa.listFactors();
      if (list.error) throw list.error;
      for (const f of list.data.all) {
        if (f.status === "verified") continue;
        const { error } = await mfa.unenroll({ factorId: f.id });
        if (error) throw error;
      }
      const { data, error } = await mfa.enroll({ factorType: "totp", friendlyName: "Menga Deck", issuer: "Menga Deck" });
      if (error) throw error;
      const { default: qrcode } = await import("qrcode-generator");
      const qr = qrcode(0, "M");
      qr.addData(data.totp.uri);
      qr.make();
      if (!alive.current) return;
      setCode("");
      setEnrolling({
        factorId: data.id,
        secret: data.totp.secret,
        uri: data.totp.uri,
        qr: qr.createDataURL(5, 10),
      });
    });

  const verify = (e: FormEvent) => {
    e.preventDefault();
    const id = enrolling?.factorId ?? factorId;
    if (!id) return;
    void run(async () => {
      const { error } = await supabase()!.auth.mfa.challengeAndVerify({ factorId: id, code });
      if (error) {
        if (alive.current) setCode("");
        throw error;
      }
      if (alive.current) {
        setEnrolling(null);
        setCode("");
      }
      await refresh();
      adminChanged();
    });
  };

  if (step === "loading" || step === "hidden") return null;

  const codeField = (
    <>
      <label className="field account-field">
        Codice a 6 cifre
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          required
        />
      </label>
      <button type="submit" className="primary" style={{ justifySelf: "start" }} disabled={busy || code.length !== 6}>
        {busy ? "Controllo…" : "Conferma codice"}
      </button>
    </>
  );

  return (
    <>
      <form className="panel account-panel account-form" onSubmit={verify}>
        <h2>Verifica in due passaggi</h2>
        {step === "on" && <p className="small">✓ Verifica in due passaggi attiva su questo dispositivo.</p>}
        {step === "error" && (
          <p className="account-error">
            Non riesco a controllare la verifica in due passaggi: riprova quando sei connesso.
          </p>
        )}
        {step === "code" && (
          <>
            <p className="muted small">
              Inserisci il codice della tua app di autenticazione per aprire i pannelli da moderatore.
            </p>
            {codeField}
          </>
        )}
        {step === "off" && !enrolling && (
          <>
            <p className="muted small">
              Protegge i pannelli da moderatore: oltre alla password serve un codice a 6 cifre dal tuo telefono.
            </p>
            <button type="button" className="primary" style={{ justifySelf: "start" }} disabled={busy} onClick={() => void start()}>
              {busy ? "Preparo il codice…" : "Attiva"}
            </button>
          </>
        )}
        {step === "off" && enrolling && (
          <>
            <p className="small">Serve un'app di autenticazione, per esempio Google Authenticator.</p>
            <a className="small" href={enrolling.uri}>
              Apri nell'app di autenticazione
            </a>
            <p className="muted small">
              Se sei su un altro dispositivo inquadra il QR. In alternativa copia la chiave e aggiungila a mano.
            </p>
            <img className="mfa-qr" src={enrolling.qr} alt="QR" data-no-shot />
            <code className="mfa-secret" data-no-shot>
              {enrolling.secret}
            </code>
            <button
              type="button"
              className="ghost"
              style={{ justifySelf: "start" }}
              onClick={() =>
                void navigator.clipboard?.writeText(enrolling.secret).then(
                  () => setCopied(true),
                  () => undefined,
                )
              }
            >
              {copied ? "Chiave copiata" : "Copia chiave"}
            </button>
            <p className="muted small">
              Conserva la chiave in un posto sicuro: serve per riavere i codici se perdi il telefono. Non mandarla a nessuno.
            </p>
            {codeField}
          </>
        )}
        {error && <p className="account-error">{error}</p>}
      </form>
      {unlocked && children}
    </>
  );
}

// Supabase Edge Function "translate-rulings": regole e casistiche di una carta
// tradotte in italiano con Google Cloud Translation (API ufficiale).
//
// - La chiave Google resta qui sul server (segreto GOOGLE_TRANSLATE_KEY), mai nell'app.
// - Ogni carta si traduce UNA volta sola per tutti: il risultato va nella tabella
//   rulings_it (vedi supabase/rulings.sql) e chi la apre dopo lo legge da lì.
// - Le regole le scarica la funzione stessa da Scryfall: l'app manda solo l'id
//   della carta, quindi nessuno può usare la funzione come traduttore gratis.
// - Tetto mensile di caratteri (MONTH_CAP) per restare nella quota gratuita:
//   superato, la funzione risponde "quota" e l'app mostra le regole in inglese.
// - I nomi delle carte non si traducono: diventano segnaposto ZQX0, ZQX1… e l'app
//   li rimette con il nome italiano (stessa logica di protectedNames in src/rulings.ts).
//
// Va pubblicata con "Verify JWT" spento: l'app usa la chiave publishable, che non è un JWT.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const MONTH_CAP = Number(Deno.env.get("TRANSLATE_MONTH_CAP") ?? "450000");
const SCRYFALL = "https://api.scryfall.com";
const UA = { "User-Agent": "MengaDeck/1.0", Accept: "application/json" };

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

/** Nomi inglesi da proteggere, nello stesso ordine di protectedNames() nell'app. */
function nameKeys(name: string): string[] {
  const out: string[] = [];
  const add = (s: string) => {
    s = s.trim();
    if (s.length >= 3 && !out.includes(s)) out.push(s);
  };
  add(name);
  const faces = name.split("//");
  if (faces.length > 1) faces.forEach(add);
  for (const f of faces) {
    const short = f.split(",")[0];
    if (short !== f) add(short);
  }
  return out.sort((a, b) => b.length - a.length);
}

function mask(text: string, names: string[]): string {
  let t = text;
  names.forEach((n, i) => {
    const re = new RegExp(`(?<![A-Za-z])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z])`, "g");
    t = t.replace(re, `ZQX${i}`);
  });
  return t;
}

interface Ruling {
  date: string;
  source: string;
  en: string;
  it?: string;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);

  let id = "";
  try {
    id = String((await req.json())?.id ?? "");
  } catch {
    /* corpo non valido */
  }
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "id" }, 400);

  const key = Deno.env.get("GOOGLE_TRANSLATE_KEY");
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  // La carta: serve oracle_id (le regole sono le stesse per tutte le stampe) e il nome.
  const cardRes = await fetch(`${SCRYFALL}/cards/${id}`, { headers: UA });
  if (cardRes.status === 404) return json({ error: "card" }, 404);
  if (!cardRes.ok) return json({ error: "scryfall" }, 502);
  const card = await cardRes.json();
  const oracle: string = card.oracle_id ?? card.card_faces?.[0]?.oracle_id ?? id;

  const { data: hit } = await db.from("rulings_it").select("rulings").eq("oracle_id", oracle).maybeSingle();
  if (hit) return json({ rulings: hit.rulings, cached: true });

  const rulRes = await fetch(`${SCRYFALL}/cards/${id}/rulings`, { headers: UA });
  if (!rulRes.ok) return json({ error: "scryfall" }, 502);
  const rulings: Ruling[] = ((await rulRes.json()).data ?? [])
    .filter((r: { comment?: string }) => r.comment)
    .map((r: { published_at?: string; source?: string; comment: string }) => ({
      date: r.published_at ?? "",
      source: r.source ?? "",
      en: r.comment.trim(),
    }))
    .sort((a: Ruling, b: Ruling) => a.date.localeCompare(b.date));

  if (rulings.length === 0) {
    await db.from("rulings_it").upsert({ oracle_id: oracle, rulings: [] });
    return json({ rulings: [] });
  }
  if (!key) return json({ rulings, reason: "no-key" });

  const names = nameKeys(String(card.name ?? ""));
  const texts = rulings.map((r) => mask(r.en, names));
  const chars = texts.reduce((n, t) => n + t.length, 0);

  // Tetto mensile: si conta prima di chiamare Google.
  const month = new Date().toISOString().slice(0, 7);
  const { data: allowed, error: quotaErr } = await db.rpc("translate_take_chars", { p_month: month, p_chars: chars, p_cap: MONTH_CAP });
  if (quotaErr || !allowed) return json({ rulings, reason: "quota" });

  const out: string[] = [];
  // Google accetta fino a 128 testi per richiesta.
  for (let i = 0; i < texts.length; i += 100) {
    const res = await fetch(`https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q: texts.slice(i, i + 100), source: "en", target: "it", format: "text" }),
    });
    if (!res.ok) return json({ rulings, reason: "google", status: res.status });
    const tr = await res.json();
    for (const t of tr.data?.translations ?? []) out.push(String(t.translatedText ?? ""));
  }
  if (out.length !== rulings.length) return json({ rulings, reason: "google" });

  const result = rulings.map((r, i) => ({ ...r, it: out[i] }));
  await db.from("rulings_it").upsert({ oracle_id: oracle, rulings: result });
  return json({ rulings: result });
});

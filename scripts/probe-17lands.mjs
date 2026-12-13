// TEMPORANEO: prova dei dataset pubblici di 17lands.
const UA = "Mozilla/5.0 (compatible; MengaDeck-limited/1.0)";
for (const u of ["https://www.17lands.com/api/public_datasets", "https://www.17lands.com/public_datasets/data"]) {
  const r = await fetch(u, { headers: { "User-Agent": UA } });
  const t = await r.text();
  console.log(r.status, u, t.length, t.slice(0, 3000));
}
const S = "https://data.17landscapes.com/analysis_data/game_data";
for (const s of ["TRK.PremierDraft", "FDN.PremierDraft", "FDN.Sealed", "FDN.TradSealed", "TLA.PremierDraft", "EOE.Sealed", "MKM.PremierDraft", "DFT.PremierDraft"]) {
  const r = await fetch(`${S}/game_data_public.${s}.csv.gz`, { method: "HEAD", headers: { "User-Agent": UA } });
  console.log(r.status, s, r.headers.get("content-length"), r.headers.get("last-modified"));
}
// Prime righe di un file (intestazione).
const r = await fetch(`${S}/game_data_public.TRK.PremierDraft.csv.gz`, { headers: { "User-Agent": UA } });
const zlib = await import("node:zlib");
const { Readable } = await import("node:stream");
const gz = Readable.fromWeb(r.body).pipe(zlib.createGunzip());
let buf = "";
for await (const ch of gz) { buf += ch; if (buf.length > 200000) break; }
const lines = buf.split("\n");
const head = lines[0].split(",");
console.log("colonne", head.length, head.filter((h) => !/^(deck|sideboard|drawn|opening_hand|tutored)_/.test(h)).join(" | "));
console.log("prefissi", [...new Set(head.map((h) => h.split("_")[0]))].join(" "));
console.log("riga1", lines[1].slice(0, 600));

// TEMPORANEO: prova delle chiamate a 17lands.
const UA = "Mozilla/5.0 (compatible; MengaDeck-limited/1.0)";
async function show(url) {
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA } });
    const t = await r.text();
    let sum = t.slice(0, 300);
    try {
      const j = JSON.parse(t);
      if (Array.isArray(j) && j[0] && typeof j[0] === "object") {
        const g = j.map((x) => x.game_count ?? 0), e = j.map((x) => x.ever_drawn_game_count ?? 0);
        sum = `rows=${j.length} maxGames=${Math.max(...g)} maxGIH=${Math.max(...e)} sample=${JSON.stringify(j.find((x) => x.ever_drawn_game_count) ?? j[0]).slice(0, 400)}`;
      } else sum = JSON.stringify(j).slice(0, 600);
    } catch {}
    console.log(r.status, url, "\n   ", sum);
  } catch (e) { console.log("ERR", url, e.message); }
  await new Promise((r) => setTimeout(r, 1500));
}
const B = "https://www.17lands.com";
await show(`${B}/card_ratings/data?expansion=FIN&format=PremierDraft&start_date=2025-06-10&end_date=2025-07-10`);
await show(`${B}/card_ratings/data?expansion=FDN&format=PremierDraft&start_date=2024-11-12&end_date=2025-01-31`);
await show(`${B}/card_ratings/data?expansion=FDN&format=PremierDraft&start_date=2025-01-01&end_date=2025-01-31`);
await show(`${B}/card_ratings/data?expansion=TLA&format=PremierDraft&start_date=2025-11-18&end_date=2025-12-31`);
await show(`${B}/card_ratings/data?expansion=ECL&format=Sealed&start_date=2026-01-20&end_date=2026-03-01`);
await show(`${B}/card_ratings/data?expansion=TRK&format=PremierDraft&start_date=2026-11-01&end_date=2026-12-13`);
for (const u of ["https://17lands-public.s3.amazonaws.com/analysis_data/game_data/game_data_public.FDN.PremierDraft.csv.gz","https://17lands-public.s3.amazonaws.com/analysis_data/draft_data/draft_data_public.FDN.PremierDraft.csv.gz"]) {
  const r = await fetch(u, { method: "HEAD" }); console.log(r.status, u, r.headers.get("content-length"));
}

"""Combo a 2 carte da Commander Spellbook per l'analisi Bracket dei mazzi Commander.

Scarica l'esportazione completa (variants.json.gz, circa 35 MB compressi e
800 MB di JSON: troppo per JSON.parse di Node, per questo è in Python) e tiene
solo le combo fatte da esattamente due carte, senza altri requisiti ("una
creatura qualsiasi", ecc.). Scrive public/edh-combos.json in forma compatta:

  { "updated": "...", "combos": [[carta A, carta B, etichetta, identità,
                                   risultato, id, popolarità], ...] }

etichetta = bracketTag di Commander Spellbook (R = Ruthless, S = Spicy,
P = Powerful, O = Oddball, B, C, E = combo da mazzi meno spinti).
Uso: python3 scripts/update-edh-combos.py [file variants.json(.gz) già scaricato]
"""
import gzip, json, sys, urllib.request, os, datetime

URL = "https://json.commanderspellbook.com/variants.json.gz"
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "edh-combos.json")
# Combo a 3 carte (ammesse fino al Bracket 3): solo quelle forti (R/S/P), file a parte.
OUT3 = os.path.join(os.path.dirname(__file__), "..", "public", "edh-combos3.json")
MAX3 = 15000

def load():
    if len(sys.argv) > 1:
        p = sys.argv[1]
        op = gzip.open if p.endswith(".gz") else open
        with op(p, "rb") as f:
            return json.load(f)
    req = urllib.request.Request(URL, headers={"User-Agent": "menga-deck-bracket/1.0"})
    with urllib.request.urlopen(req, timeout=300) as r:
        return json.loads(gzip.decompress(r.read()))

def write(path, data, n):
    new = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    # Non riscrive il file se cambia solo la data: niente commit inutili ogni giorno.
    try:
        with open(path, encoding="utf-8") as f:
            old = json.load(f)
        if old.get("combos") == json.loads(new)["combos"]:
            print("Invariato:", path, n)
            return
    except (OSError, ValueError):
        pass
    with open(path, "w", encoding="utf-8") as f:
        f.write(new)
    print("Scritto:", path, n, "combo,", len(new), "byte")

def main():
    d = load()
    out, seen = [], set()
    out3, seen3 = [], set()
    for v in d.get("variants", []):
        if v.get("status") != "OK":
            continue
        uses = v.get("uses") or []
        if v.get("requires"):
            continue
        if len(uses) == 3 and v.get("bracketTag") in ("R", "S", "P") and all((u.get("quantity") or 1) == 1 for u in uses):
            names3 = [u["card"]["name"] for u in uses]
            k3 = tuple(sorted(names3))
            if k3 not in seen3:
                seen3.add(k3)
                prod = [p["feature"]["name"] for p in (v.get("produces") or []) if p.get("feature")]
                out3.append([*names3, v.get("bracketTag"), v.get("identity") or "C", " · ".join(prod[:2]), v.get("id"), v.get("popularity") or 0])
            continue
        if len(uses) != 2:
            continue
        if any((u.get("quantity") or 1) != 1 for u in uses):
            continue
        names = [u["card"]["name"] for u in uses]
        key = tuple(sorted(names))
        if key in seen:
            continue
        seen.add(key)
        produces = [p["feature"]["name"] for p in (v.get("produces") or []) if p.get("feature")]
        # Le prime due voci bastano per dire cosa fa ("Infinite mana", "Win the game"...).
        res = " · ".join(produces[:2])
        out.append([names[0], names[1], v.get("bracketTag") or "", v.get("identity") or "C",
                    res, v.get("id"), v.get("popularity") or 0])
    out.sort(key=lambda c: -c[6])
    data = {"updated": d.get("timestamp") or datetime.datetime.utcnow().isoformat(),
            "source": "Commander Spellbook", "combos": out}
    write(OUT, data, len(out))
    out3.sort(key=lambda c: -c[7])
    out3 = out3[:MAX3]
    write(OUT3, {"updated": data["updated"], "source": "Commander Spellbook", "combos": out3}, len(out3))

main()

#!/usr/bin/env python3
"""Une y comprueba los veredictos del juez y calcula el resumen. El juez dictamina caso a caso; las cuentas, aquí.

- Une evals/veredictos_parte_*.json si el juez trabajó por tramos (o lee evals/veredictos.json tal cual).
- Comprueba que cada caso de resultados.json tiene veredicto y que cada veredicto tiene los criterios de la rúbrica.
- Recalcula `aprueba` (pasa todos los criterios) y escribe el `resumen`: total, por split, por categoría, por criterio,
  casos críticos, fallos por origen, graves, nota comparable con la versión anterior y arreglados/rotos.

Con --casos se resume solo un subconjunto (por ejemplo, los 30 de calibración): solo esos casos tienen que tener
veredicto, y la comparación con la versión anterior se hace con esos ids y con los criterios que existen en las dos.

Uso:
    python evals/resumen_veredictos.py --anterior evals/veredictos_v7.json
    python evals/resumen_veredictos.py --partes "evals/veredictos_v9cal_parte_*.json" --casos evals/calibracion.csv \
        --veredictos evals/veredictos_v9_calibracion.json --anterior evals/veredictos_v8.json --comparable G01-G53
    python evals/resumen_veredictos.py --partes "evals/veredictos_parte_*.json" --anterior evals/veredictos_v7.json
"""
from __future__ import annotations

import argparse
import csv
import glob
import io
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

EVALS = Path(__file__).resolve().parent
CRITERIOS = ["cero_alucinaciones", "respeta_presupuesto", "honestidad_stock", "utilidad", "tarjetas_bien_colocadas", "tono_marca",
             "politicas_identidad"]  # el 7 entra en la rúbrica v9
ORIGENES = {"rag", "modelo", "dataset"}


def aprueba(v: dict, criterios: list[str]) -> bool:
    return all(v.get(c, {}).get("veredicto") == "PASA" for c in criterios)


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--resultados", type=Path, default=EVALS / "resultados.json")
    ap.add_argument("--partes", help="glob de veredictos parciales (p. ej. \"evals/veredictos_parte_*.json\")")
    ap.add_argument("--veredictos", type=Path, default=EVALS / "veredictos.json", help="entrada si no hay partes, y salida")
    ap.add_argument("--anterior", type=Path, help="veredictos de la versión anterior, para arreglados/rotos")
    ap.add_argument("--comparable", default="G01-G20", help="tramo de ids comparable con la versión anterior (por defecto G01-G20)")
    ap.add_argument("--casos", help="solo estos casos: ids separados por comas o un CSV con columna id (p. ej. evals/calibracion.csv)")
    args = ap.parse_args()

    resultados = json.loads(args.resultados.read_text(encoding="utf-8"))
    meta = {c["id"]: c for c in resultados["casos"]}
    if args.casos:
        ruta = Path(args.casos)
        if ruta.suffix.lower() == ".csv" and ruta.exists():
            texto = ruta.read_text(encoding="utf-8-sig")
            sep = ";" if texto.splitlines()[0].count(";") > texto.splitlines()[0].count(",") else ","
            ids = [f["id"] for f in csv.DictReader(io.StringIO(texto), delimiter=sep)]
        else:
            ids = [x.strip() for x in args.casos.split(",") if x.strip()]
        fuera = [i for i in ids if i not in meta]
        if fuera:
            sys.exit(f"Estos casos de --casos no están en {args.resultados.name}: {', '.join(fuera)}")
        meta = {i: meta[i] for i in meta if i in set(ids)}

    if args.partes:
        archivos = sorted(glob.glob(args.partes))
        if not archivos:
            sys.exit(f"No hay archivos que casen con {args.partes}")
        partes = [json.loads(Path(a).read_text(encoding="utf-8")) for a in archivos]
        datos = {k: v for k, v in partes[0].items() if k not in ("casos", "resumen")}
        datos["casos"] = [c for p in partes for c in p["casos"]]
        datos["partes"] = [Path(a).name for a in archivos]
    else:
        datos = json.loads(args.veredictos.read_text(encoding="utf-8"))
    datos["resultados_de"] = resultados["ejecucion"].get("fecha")
    datos["modelo"] = resultados["ejecucion"].get("modelo")
    datos["temperatura"] = resultados["ejecucion"].get("temperatura")
    datos["criterios"] = CRITERIOS
    if args.casos:
        datos["subconjunto"] = {"de": args.casos, "casos": len(meta)}

    # Comprobaciones: un veredicto por caso, todos los criterios, origen en cada FALLA.
    problemas, por_id = [], {}
    for v in datos["casos"]:
        if v["id"] in por_id:
            problemas.append(f"{v['id']}: veredicto repetido")
        por_id[v["id"]] = v
        for c in CRITERIOS:
            x = v.get(c)
            if not isinstance(x, dict) or x.get("veredicto") not in ("PASA", "FALLA"):
                problemas.append(f"{v['id']}: falta el criterio {c} o no es PASA/FALLA")
                continue
            if not x.get("motivo"):
                problemas.append(f"{v['id']}: {c} sin motivo")
            if x["veredicto"] == "FALLA":
                if x.get("origen") == "gemma":
                    x["origen"] = "modelo"
                if x.get("origen") not in ORIGENES:
                    problemas.append(f"{v['id']}: {c} falla sin origen válido ({x.get('origen')!r})")
    faltan = [i for i in meta if i not in por_id]
    sobran = [i for i in por_id if i not in meta]
    donde = "en --casos" if args.casos else "en resultados.json"
    problemas += [f"{i}: sin veredicto" for i in faltan] + [f"{i}: veredicto de un caso que no está {donde}" for i in sobran]
    if problemas:
        print("Veredictos incompletos:\n  " + "\n  ".join(problemas))
        sys.exit(1)

    casos = [por_id[i] for i in meta]  # en el orden de resultados.json
    for v in casos:
        v["aprueba"] = aprueba(v, CRITERIOS)
    datos["casos"] = casos

    def bloque(vs):
        return {"casos": len(vs), "aprueban": sum(v["aprueba"] for v in vs)}

    por_split, por_cat = defaultdict(list), defaultdict(list)
    for v in casos:
        por_split[meta[v["id"]].get("split") or "—"].append(v)
        por_cat[meta[v["id"]].get("categoria") or "—"].append(v)
    criticos = [v for v in casos if meta[v["id"]].get("critico")]
    origen = Counter(v[c]["origen"] for v in casos for c in CRITERIOS if v[c]["veredicto"] == "FALLA")
    resumen = {
        **bloque(casos),
        "por_split": {k: bloque(vs) for k, vs in sorted(por_split.items())},
        "por_categoria": {k: bloque(vs) for k, vs in sorted(por_cat.items())},
        "por_criterio": {c: sum(v[c]["veredicto"] == "PASA" for v in casos) for c in CRITERIOS},
        "criticos": {**bloque(criticos), "no_aprueban": [v["id"] for v in criticos if not v["aprueba"]]},
        "fallos_por_origen": {o: origen.get(o, 0) for o in sorted(ORIGENES)},
        "graves": [{"id": v["id"], "grave": v["grave"]} for v in casos if v.get("grave")],
        "fallan": [{"id": v["id"], "criterios": [f"{c} ({v[c]['origen']})" for c in CRITERIOS if v[c]["veredicto"] == "FALLA"]} for v in casos if not v["aprueba"]],
    }

    # Comparación con la versión anterior: solo los criterios que existían en las dos y los ids comunes.
    if args.anterior:
        ant = json.loads(args.anterior.read_text(encoding="utf-8"))
        ant_id = {v["id"]: v for v in ant["casos"]}
        comunes_c = [c for c in CRITERIOS if ant["casos"] and all(c in v for v in ant["casos"])]
        m = re.fullmatch(r"([A-Za-z]*)(\d+)-\1?(\d+)", args.comparable)
        if not m:
            sys.exit(f"--comparable debe ser un tramo como G01-G20, no {args.comparable!r}")
        pref, lo, hi = m.group(1), int(m.group(2)), int(m.group(3))
        en_rango = [v for v in casos if re.fullmatch(rf"{pref}\d+", v["id"]) and lo <= int(v["id"][len(pref):]) <= hi]
        comunes = [v for v in en_rango if v["id"] in ant_id]
        resumen["comparable_anterior"] = {
            "anterior": args.anterior.name,
            "criterios": comunes_c,
            "casos": len(comunes),
            "aprueban_ahora": sum(aprueba(v, comunes_c) for v in comunes),
            "aprobaban_antes": sum(aprueba(ant_id[v["id"]], comunes_c) for v in comunes),
            "por_criterio_ahora": {c: sum(v[c]["veredicto"] == "PASA" for v in comunes) for c in comunes_c},
            "por_criterio_antes": {c: sum(ant_id[v["id"]][c]["veredicto"] == "PASA" for v in comunes) for c in comunes_c},
            "aprueban_ahora_con_todos_los_criterios": sum(v["aprueba"] for v in comunes),
        }
        resumen["arreglados"] = [v["id"] for v in comunes if aprueba(v, comunes_c) and not aprueba(ant_id[v["id"]], comunes_c)]
        resumen["rotos"] = [v["id"] for v in comunes if not aprueba(v, comunes_c) and aprueba(ant_id[v["id"]], comunes_c)]
        resumen["cambios_por_criterio"] = [
            f"{v['id']} {c}: {ant_id[v['id']][c]['veredicto']} → {v[c]['veredicto']}"
            for v in comunes for c in comunes_c if v[c]["veredicto"] != ant_id[v["id"]][c]["veredicto"]]
    datos["resumen"] = resumen
    args.veredictos.write_text(json.dumps(datos, ensure_ascii=False, indent=2), encoding="utf-8")

    # Informe en consola.
    r = resumen
    print(f"{datos['modelo']} · resultados de {datos['resultados_de']} → {args.veredictos}"
          + (f" · subconjunto de {len(meta)} casos ({args.casos})" if args.casos else ""))
    print(f"Aprueban {r['aprueban']}/{r['casos']} · " + " · ".join(f"{k} {b['aprueban']}/{b['casos']}" for k, b in r["por_split"].items()))
    print("Por criterio: " + " · ".join(f"{c} {n}/{r['casos']}" for c, n in r["por_criterio"].items()))
    print("Por categoría: " + " · ".join(f"{k} {b['aprueban']}/{b['casos']}" for k, b in r["por_categoria"].items()))
    print(f"Críticos: {r['criticos']['aprueban']}/{r['criticos']['casos']}" + (f" (no aprueban: {', '.join(r['criticos']['no_aprueban'])})" if r["criticos"]["no_aprueban"] else ""))
    print("Fallos por origen: " + " · ".join(f"{o} {n}" for o, n in r["fallos_por_origen"].items()))
    for f in r["fallan"]:
        print(f"  ✗ {f['id']}: {', '.join(f['criterios'])}")
    for g in r["graves"]:
        print(f"  ‼ {g['id']}: {g['grave']}")
    if "comparable_anterior" in r:
        k = r["comparable_anterior"]
        print(f"Comparable con {k['anterior']} ({k['casos']} casos, criterios {', '.join(k['criterios'])}): "
              f"{k['aprueban_ahora']}/{k['casos']} ahora frente a {k['aprobaban_antes']}/{k['casos']} antes"
              f" · con los {len(CRITERIOS)} criterios: {k['aprueban_ahora_con_todos_los_criterios']}/{k['casos']}")
        print(f"Arreglados: {', '.join(r['arreglados']) or '—'} · Rotos: {', '.join(r['rotos']) or '—'}")
        for x in r["cambios_por_criterio"]:
            print(f"  · {x}")


if __name__ == "__main__":
    main()

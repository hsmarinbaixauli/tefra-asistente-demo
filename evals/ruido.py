#!/usr/bin/env python3
"""Varias ejecuciones de la misma configuración: qué hay que rejuzgar y cuánto ruido hay entre ellas.

La primera ejecución se juzga entera. En las siguientes solo se rejuzgan las respuestas que no se han juzgado ya: un
caso cuya respuesta es idéntica (mismo texto, mismas tarjetas, mismo carrito, mismo contexto) a una ya juzgada en otra
ejecución hereda ese veredicto.

    python evals/ruido.py pendientes --resultados evals/resultados_v91_base_1.json evals/resultados_v91_base_2.json \\
        evals/resultados_v91_base_3.json --veredictos "evals/veredictos_v91base_r*_parte_*.json"
        → por ejecución, los casos con una respuesta aún sin veredicto (los que hay que pasar al juez)

    python evals/ruido.py componer --resultados ... --veredictos ... --salida evals/veredictos_v91_base.json
        → escribe evals/veredictos_v91base_r<N>.json por ejecución (con su resumen, vía resumen_veredictos.py) y el
          archivo final: los veredictos de la ejecución 1, el resumen de cada ejecución y el ruido entre ellas.

Ruido: cuántos casos cambian de respuesta, cuántos cambian de veredicto (aprueba / no aprueba) y en qué criterios,
y la nota de cada ejecución. Un caso «estable» aprueba o suspende en todas.

    python evals/ruido.py cambio --resultados <ejecuciones ya juzgadas…> evals/resultados_c1.json \
        --veredictos "evals/veredictos_*_parte_*.json" --anterior evals/veredictos_v91base_r1.json \
        --salida evals/veredictos_c1.json
        → los veredictos de la ÚLTIMA ejecución (heredados por respuesta idéntica de cualquiera de las otras, o del
          juez), su resumen y los arreglados y rotos frente a --anterior. Las demás ejecuciones solo sirven para heredar.
"""
from __future__ import annotations

import argparse
import glob
import json
import subprocess
import sys
from collections import Counter
from pathlib import Path

EVALS = Path(__file__).resolve().parent
sys.path.insert(0, str(EVALS))
from resumen_veredictos import CRITERIOS  # noqa: E402


def firma(c: dict) -> str:
    return json.dumps([c.get("respuesta_con_tarjetas"), [p["id"] for p in c.get("productos_recomendados") or []],
                       c.get("anadidos_al_carrito"), [p["id"] for p in c.get("productos_rag") or []]], ensure_ascii=False)


def cargar(args, estricto: bool = True):
    ejecuciones = [json.loads(Path(r).read_text(encoding="utf-8")) for r in args.resultados]
    fechas = [e["ejecucion"]["fecha"] for e in ejecuciones]
    juzgado: dict[tuple[str, str], dict] = {}  # (id, firma) → veredicto
    # Los rejuicios («…_rejuicio_…») se leen al final: su veredicto sustituye al anterior de la misma respuesta.
    for ruta in sorted({a for patron in args.veredictos for a in glob.glob(patron)}, key=lambda r: ("rejuicio" in Path(r).name, r)):
        v = json.loads(Path(ruta).read_text(encoding="utf-8"))
        if v.get("resultados_de") not in fechas:
            if not estricto:
                continue
            sys.exit(f"{ruta} juzga la ejecución {v.get('resultados_de')}, que no está entre las de --resultados.")
        casos = {c["id"]: c for c in ejecuciones[fechas.index(v["resultados_de"])]["casos"]}
        for x in v["casos"]:
            juzgado[(x["id"], firma(casos[x["id"]]))] = {**x, "_de": Path(ruta).name}
    return ejecuciones, fechas, juzgado


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("accion", choices=["pendientes", "componer", "cambio"])
    ap.add_argument("--resultados", nargs="+", required=True, help="las ejecuciones, en orden (la primera es la base)")
    ap.add_argument("--veredictos", nargs="+", required=True, help="globs de los veredictos parciales del juez")
    ap.add_argument("--salida", type=Path, default=EVALS / "veredictos_v91_base.json")
    ap.add_argument("--prefijo", default="veredictos_v91base_r", help="prefijo de los veredictos por ejecución")
    ap.add_argument("--anterior", type=Path, help="cambio: veredictos con los que comparar (arreglados y rotos)")
    ap.add_argument("--juez", default="juez-asistente (rúbrica v9.1, 7 criterios)")
    args = ap.parse_args()
    ejecuciones, fechas, juzgado = cargar(args, estricto=args.accion != "cambio")

    if args.accion == "cambio":
        e = ejecuciones[-1]
        casos, falta = [], []
        for c in e["casos"]:
            v = juzgado.get((c["id"], firma(c)))
            if v is None:
                falta.append(c["id"])
                continue
            casos.append({k: x for k, x in v.items() if k != "_de"} | {"veredicto_de": v["_de"]})
        if falta:
            sys.exit(f"Faltan veredictos de {', '.join(falta)}. Mira «python evals/ruido.py pendientes».")
        args.salida.write_text(json.dumps({"resultados_de": fechas[-1], "juez": args.juez, "casos": casos},
                                          ensure_ascii=False, indent=2), encoding="utf-8")
        orden = [sys.executable, str(EVALS / "resumen_veredictos.py"), "--resultados", args.resultados[-1],
                 "--veredictos", str(args.salida), "--comparable", "G01-G99"]
        if args.anterior:
            orden += ["--anterior", str(args.anterior)]
        r = subprocess.run(orden, capture_output=True, text=True, encoding="utf-8", errors="replace")
        print(r.stdout + r.stderr)
        if r.returncode:
            sys.exit(r.returncode)
        if args.anterior:
            ant = {x["id"]: x for x in json.loads(args.anterior.read_text(encoding="utf-8"))["casos"]}
            print("Criterios que cambian frente a la anterior:")
            for x in casos:
                a = ant.get(x["id"])
                if not a:
                    continue
                d = [f"{k} {a[k]['veredicto']}→{x[k]['veredicto']}" for k in CRITERIOS
                     if k in a and k in x and a[k]["veredicto"] != x[k]["veredicto"]]
                if d:
                    print(f"  {x['id']}: " + ", ".join(d))
        return

    if args.accion == "pendientes":
        vistos = set(juzgado)
        for n, e in enumerate(ejecuciones, start=1):
            falta = []
            for c in e["casos"]:
                k = (c["id"], firma(c))
                if k not in vistos:
                    falta.append(c["id"])
                    vistos.add(k)  # si se repite en otra ejecución, basta con juzgarla una vez
            print(f"Ejecución {n} ({fechas[n - 1]}): {len(falta)} por juzgar" + (f": {','.join(falta)}" if falta else ""))
        return

    # componer: un archivo de veredictos por ejecución, con su resumen.
    por_ejecucion = []
    for n, e in enumerate(ejecuciones, start=1):
        casos, falta = [], []
        for c in e["casos"]:
            v = juzgado.get((c["id"], firma(c)))
            if v is None:
                falta.append(c["id"])
                continue
            casos.append({k: x for k, x in v.items() if k != "_de"} | {"veredicto_de": v["_de"]})
        if falta:
            sys.exit(f"Ejecución {n}: faltan veredictos de {', '.join(falta)}. Mira «python evals/ruido.py pendientes».")
        ruta = EVALS / f"{args.prefijo}{n}.json"
        ruta.write_text(json.dumps({"resultados_de": fechas[n - 1], "juez": args.juez,
                                    "casos": casos}, ensure_ascii=False, indent=2), encoding="utf-8")
        r = subprocess.run([sys.executable, str(EVALS / "resumen_veredictos.py"), "--resultados", args.resultados[n - 1],
                            "--veredictos", str(ruta)], capture_output=True, text=True, encoding="utf-8", errors="replace")
        if r.returncode:
            sys.exit(f"resumen_veredictos.py falló con la ejecución {n}:\n{r.stdout}{r.stderr}")
        por_ejecucion.append(json.loads(ruta.read_text(encoding="utf-8")))

    ids = [c["id"] for c in ejecuciones[0]["casos"]]
    v_id = [{v["id"]: v for v in d["casos"]} for d in por_ejecucion]
    f_id = [{c["id"]: firma(c) for c in e["casos"]} for e in ejecuciones]
    respuesta_cambia = [i for i in ids if len({f[i] for f in f_id}) > 1]
    aprueba_cambia = [i for i in ids if len({v[i]["aprueba"] for v in v_id}) > 1]
    criterio_cambia = Counter(c for i in ids for c in CRITERIOS if len({v[i][c]["veredicto"] for v in v_id}) > 1)
    detalle = {i: {"aprueba": [v[i]["aprueba"] for v in v_id],
                   "criterios": {c: [v[i][c]["veredicto"] for v in v_id] for c in CRITERIOS if len({v[i][c]["veredicto"] for v in v_id}) > 1}}
               for i in ids if i in aprueba_cambia or any(len({v[i][c]["veredicto"] for v in v_id}) > 1 for c in CRITERIOS)}
    meta = {c["id"]: c for c in ejecuciones[0]["casos"]}
    ruido = {
        "ejecuciones": len(ejecuciones),
        "respuesta_cambia": {"casos": len(respuesta_cambia), "ids": respuesta_cambia},
        "aprueba_cambia": {"casos": len(aprueba_cambia), "ids": aprueba_cambia,
                           "por_split": dict(Counter(meta[i].get("split") for i in aprueba_cambia))},
        "criterio_cambia": {c: criterio_cambia.get(c, 0) for c in CRITERIOS},
        "aprueban_por_ejecucion": [d["resumen"]["aprueban"] for d in por_ejecucion],
        "aprueban_siempre": [i for i in ids if all(v[i]["aprueba"] for v in v_id)],
        "suspenden_siempre": [i for i in ids if not any(v[i]["aprueba"] for v in v_id)],
        "detalle": detalle,
    }
    final = {**por_ejecucion[0],
             "nota": "casos y resumen: ejecución 1 (modelo recién cargado). repeticiones: resumen de cada ejecución. ruido: diferencias entre ellas.",
             "resultados": [Path(r).name for r in args.resultados],
             "repeticiones": [{"resultados": Path(args.resultados[n]).name, "resultados_de": fechas[n],
                               "veredictos": f"{args.prefijo}{n + 1}.json", "resumen": d["resumen"]} for n, d in enumerate(por_ejecucion)],
             "ruido": ruido}
    args.salida.write_text(json.dumps(final, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"→ {args.salida}")
    for n, d in enumerate(por_ejecucion, start=1):
        r = d["resumen"]
        print(f"Ejecución {n}: aprueban {r['aprueban']}/{r['casos']} · " + " · ".join(f"{k} {b['aprueban']}/{b['casos']}" for k, b in r["por_split"].items())
              + " · " + " · ".join(f"{c.split('_')[0]} {x}" for c, x in r["por_criterio"].items()))
    print(f"Respuesta distinta en alguna ejecución: {len(respuesta_cambia)}/{len(ids)} casos")
    print(f"Veredicto (aprueba) distinto: {len(aprueba_cambia)}/{len(ids)}: {', '.join(aprueba_cambia) or '—'}")
    print("Criterios que cambian: " + " · ".join(f"{c} {x}" for c, x in ruido["criterio_cambia"].items()))
    print(f"Aprueban en todas: {len(ruido['aprueban_siempre'])} · suspenden en todas: {len(ruido['suspenden_siempre'])}")


if __name__ == "__main__":
    main()

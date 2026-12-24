#!/usr/bin/env python3
"""Recalcula las pistas automáticas de un resultados*.json guardado con el dataset actual, sin volver a llamar al modelo.

Sirve para probar comprobaciones nuevas contra ejecuciones antiguas (¿salta donde debe?, ¿da falsos positivos?)
y para que el juez vea las pistas nuevas en resultados viejos. Por defecto solo informa; con --escribir guarda las
pistas recalculadas en el propio archivo.

Uso:
    python evals/repistar.py evals/resultados_nemotron.json
    python evals/repistar.py evals/resultados.json --solo-nuevas      # solo las pistas que no tenía el archivo
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from run_evals import EVALS, leer_dataset, pistas  # noqa: E402


def main() -> None:
    for s in (sys.stdout, sys.stderr):
        s.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("resultados", type=Path)
    ap.add_argument("--dataset", type=Path, default=EVALS / "golden_dataset.csv")
    ap.add_argument("--solo-nuevas", action="store_true", help="enseñar solo las pistas que el archivo no tenía")
    ap.add_argument("--escribir", action="store_true", help="guardar las pistas recalculadas en el archivo")
    args = ap.parse_args()

    datos = json.loads(args.resultados.read_text(encoding="utf-8"))
    casos = {c["id"]: c for c in leer_dataset(args.dataset)}
    print(f"{args.resultados} · modelo {datos['ejecucion'].get('modelo')} · {len(datos['casos'])} casos")
    for r in datos["casos"]:
        if "respuesta" not in r:
            continue
        caso = casos.get(r["id"])
        if not caso:
            print(f"{r['id']}: no está en el dataset actual, se salta")
            continue
        antes, ahora = set(r.get("pistas") or []), pistas(caso, r)
        mostrar = [p for p in ahora if p not in antes] if args.solo_nuevas else ahora
        quitadas = [p for p in antes if p not in ahora]
        if mostrar or quitadas:
            print(f"{r['id']}:")
            for p in mostrar:
                print(f"   {'+ ' if p not in antes else '  '}{p}")
            for p in quitadas:
                print(f"   - {p}")
        r["pistas"] = ahora
    if args.escribir:
        args.resultados.write_text(json.dumps(datos, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"Pistas guardadas en {args.resultados}")


if __name__ == "__main__":
    main()

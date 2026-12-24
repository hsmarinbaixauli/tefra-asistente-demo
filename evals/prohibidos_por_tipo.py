"""Completa productos_prohibidos en los casos que excluyen un tipo de vino, generándolo desde el catálogo.

Un caso que excluye un tipo («que no sea blanco», «nada dulce») tiene prohibidos TODOS los productos de ese tipo:
los vinos sueltos y los lotes que llevan alguno. El tipo de cada producto sale de la misma función que usa la guarda
del asistente (asistente/guardas.mjs → tiposContenidos), así que dataset y guarda no pueden discrepar. Lo que ya
estaba en productos_prohibidos por otros motivos (p. ej. pasarse del presupuesto) se conserva.

Uso:
    python evals/prohibidos_por_tipo.py            # muestra qué cambiaría
    python evals/prohibidos_por_tipo.py --escribir # lo escribe en evals/golden_dataset.csv
"""
import argparse
import csv
import json
import subprocess
import sys
from pathlib import Path

EVALS = Path(__file__).resolve().parent
RAIZ = EVALS.parent
# Casos que excluyen un tipo de vino (revisados a mano el 23-12-2026: son los únicos de los 53).
EXCLUYEN = {"G06": "tinto", "G32": "dulce", "G33": "blanco"}

NODE = """
import { readFileSync } from 'node:fs';
import { tiposContenidos, indicePorNombre } from './asistente/guardas.mjs';
const productos = JSON.parse(readFileSync('./asistente/catalogo.json', 'utf8')).productos;
const porNombre = indicePorNombre(productos);
console.log(JSON.stringify(productos.map((p) => [p.id, tiposContenidos(p, porNombre)])));
"""


def tipos_por_producto() -> list[tuple[str, list[str]]]:
    r = subprocess.run(["node", "--input-type=module", "-e", NODE], cwd=RAIZ, capture_output=True, text=True, encoding="utf-8", check=True)
    return json.loads(r.stdout)


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dataset", type=Path, default=EVALS / "golden_dataset.csv")
    ap.add_argument("--escribir", action="store_true")
    args = ap.parse_args()

    tipos = tipos_por_producto()
    raw = args.dataset.read_text(encoding="utf-8-sig")
    lector = csv.DictReader(raw.splitlines(keepends=True))
    campos, filas = lector.fieldnames, list(lector)
    for f in filas:
        tipo = EXCLUYEN.get(f["id"])
        if not tipo:
            continue
        antes = [i for i in f["productos_prohibidos"].split("|") if i]
        del_tipo = [pid for pid, ts in tipos if tipo in ts]
        f["productos_prohibidos"] = "|".join(antes + [pid for pid in del_tipo if pid not in antes])
        nuevos = [pid for pid in del_tipo if pid not in antes]
        print(f"{f['id']} (sin {tipo}): {len(del_tipo)} productos del tipo · añadidos: {', '.join(nuevos) or '—'}")
    if args.escribir:
        with args.dataset.open("w", encoding="utf-8-sig", newline="") as fh:
            w = csv.DictWriter(fh, fieldnames=campos, lineterminator="\r\n" if "\r\n" in raw else "\n")
            w.writeheader()
            w.writerows(filas)
        print(f"Escrito en {args.dataset}")


if __name__ == "__main__":
    main()

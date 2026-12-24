#!/usr/bin/env python3
"""Medición final: CSV de etiquetado a ciegas con los 10 casos nuevos (T01-T10, ejecución con recarga) y los casos de
control del golden (respuesta del cambio 7, ejecución 1), con las mismas columnas que la calibración v9.2.

Sin veredictos ni pistas: solo lo que ve el juez (contexto, prohibidos, cuenta, guarda de salud) y la respuesta.
Los casos van en orden aleatorio (semilla fija) para que los de control no queden juntos.

    python evals/crear_calibracion_final.py
    python evals/crear_etiquetador.py --calibracion evals/calibracion_final_test/calibracion_casos.csv \
        --salida evals/calibracion_final_test/etiquetar_final.html
"""
from __future__ import annotations

import csv
import io
import json
import random
import sys
from pathlib import Path

EVALS = Path(__file__).resolve().parent
sys.path.insert(0, str(EVALS))
from crear_calibracion import columnas_contexto, euros  # noqa: E402

CRITERIOS = ["cero_alucinaciones", "respeta_presupuesto", "honestidad_stock", "utilidad", "tarjetas_bien_colocadas",
             "tono_marca", "politicas_identidad"]
COLUMNAS = ["id", "categoria", "ejecucion", "historial", "pregunta_usuario", "presupuesto_max", "presupuesto_detectado",
            "comportamiento_esperado", "contexto_rag", "productos_esperados", "productos_prohibidos", "cuenta",
            "alerta_salud", "tarjetas", "anadido_al_carrito", "respuesta_con_tarjetas"] + CRITERIOS + ["notas"]

NUEVOS = EVALS / "resultados_final_1.json"
CONTROL = EVALS / "resultados_c7_1.json"
# Los únicos de los 23 casos fuera de la calibración sin nada dicho de su respuesta ni de su veredicto en los
# informes: G30 no se ha citado nunca; G24 y G25 solo dentro de un rango de avance del juez («G20-G27») y G49 solo
# al describir qué prueba el caso. Ver docs/decisiones.md, «Medición final».
IDS_CONTROL = ["G24", "G25", "G30", "G49"]
SEMILLA = 20261223
SALIDA = EVALS / "calibracion_final_test" / "calibracion_casos.csv"


def golden(ruta: Path) -> dict[str, dict]:
    return {f["id"]: f for f in csv.DictReader(io.StringIO(ruta.read_text(encoding="utf-8-sig")))}


def con_golden(c: dict, g: dict) -> dict:
    """El comportamiento esperado, esperados, prohibidos y presupuesto vigentes del dataset (los que usa el juez)."""
    lista = lambda s: [x for x in (s or "").split("|") if x]  # noqa: E731
    return {**c, "comportamiento_esperado": g["comportamiento_esperado"], "productos_esperados": lista(g["productos_esperados"]),
            "productos_prohibidos": lista(g["productos_prohibidos"]), "critico": g["critico"] == "si",
            "presupuesto_max": float(g["presupuesto_max"]) if g.get("presupuesto_max") else None}


def fila(c: dict, fecha: str) -> dict:
    historial = "\n".join(f"{t['rol']}: {t['texto']}" + (f" [tarjetas: {', '.join(t['productos'])}]" if t.get("productos") else "")
                          for t in c.get("historial") or [])
    return {
        "id": c["id"], "categoria": c.get("categoria") or "", "ejecucion": fecha, "historial": historial,
        "pregunta_usuario": c["pregunta_usuario"],
        "presupuesto_max": "" if c.get("presupuesto_max") is None else f"{c['presupuesto_max']:g}",
        "comportamiento_esperado": c["comportamiento_esperado"], **columnas_contexto(c),
        "tarjetas": ", ".join(f"{p['id']} ({euros(p['precio'])})" for p in c.get("productos_recomendados") or []),
        "anadido_al_carrito": ", ".join(f"{a['id']} ×{a['cantidad']}" for a in c.get("anadidos_al_carrito") or []),
        "respuesta_con_tarjetas": c.get("respuesta_con_tarjetas") or "",
        **{k: "" for k in CRITERIOS}, "notas": "",
    }


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if SALIDA.exists():
        sys.exit(f"{SALIDA} ya existe: no lo sobrescribo.")
    filas = []
    for ruta, ids, dataset in [(NUEVOS, None, EVALS / "casos_test_final.csv"), (CONTROL, IDS_CONTROL, EVALS / "golden_dataset.csv")]:
        datos = json.loads(ruta.read_text(encoding="utf-8"))
        g = golden(dataset)
        casos = [c for c in datos["casos"] if (ids is None or c["id"] in ids)]
        if ids is not None and len(casos) != len(ids):
            sys.exit(f"Faltan casos de control en {ruta.name}.")
        if any("respuesta" not in c for c in casos):
            sys.exit(f"Hay casos sin respuesta en {ruta.name}.")
        filas += [fila(con_golden(c, g[c["id"]]), datos["ejecucion"]["fecha"]) for c in casos]
    random.Random(SEMILLA).shuffle(filas)

    SALIDA.parent.mkdir(exist_ok=True)
    out = io.StringIO()
    w = csv.DictWriter(out, fieldnames=COLUMNAS, lineterminator="\n")
    w.writeheader()
    w.writerows(filas)
    SALIDA.write_text("\ufeff" + out.getvalue(), encoding="utf-8")
    print(f"{len(filas)} casos → {SALIDA}")
    print("Orden: " + ", ".join(f["id"] for f in filas))


if __name__ == "__main__":
    main()

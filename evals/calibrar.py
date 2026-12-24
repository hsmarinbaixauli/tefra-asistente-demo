#!/usr/bin/env python3
"""Compara tus etiquetas de evals/calibracion.csv con el juez (evals/veredictos.json) y da el acuerdo por criterio.

Solo cuenta las celdas que has rellenado (PASA o FALLA; vale también P/F, en mayúsculas o minúsculas), así que puedes
ejecutarlo a medio etiquetar. Objetivo de la metodología: 90 % o más de acuerdo en cada criterio. Donde no coincidáis,
aclara la redacción del criterio en evals/rubrica.md o añade un ejemplo de calibración, y vuelve a juzgar.

Además del acuerdo, da el kappa de Cohen (acuerdo corregido por azar: con casi todo PASA, un 90 % de acuerdo puede
ser casualidad) y la matriz de confusión, con los desacuerdos uno a uno y el motivo del juez.

Criterios: los siete de la rúbrica v9. Un criterio que no tiene etiquetas tuyas (por ejemplo, el 7 en una calibración
hecha con la v8) o que el juez no trae (veredictos de la v8) sale con «—» y no cuenta.

Segunda pasada: --segunda evals/calibracion_segunda.csv (la que descarga la página de evals/crear_etiquetador.py
--segunda) sustituye tus etiquetas de la primera pasada en las celdas que vuelvas a etiquetar, y el informe dice
cuántas cambiaste. calibracion.csv no se toca.

Uso:
    python evals/calibrar.py
    python evals/calibrar.py --veredictos evals/veredictos_v8.json --calibracion evals/calibracion.csv
    python evals/calibrar.py --veredictos evals/veredictos_v9_calibracion.json --segunda evals/calibracion_segunda.csv
    python evals/calibrar.py --veredictos evals/veredictos_v91_calibracion.json \
        --segunda evals/calibracion_segunda.csv --anadir evals/calibracion_criterio7.csv
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import sys
from pathlib import Path

EVALS = Path(__file__).resolve().parent
CRITERIOS = ["cero_alucinaciones", "respeta_presupuesto", "honestidad_stock", "utilidad", "tarjetas_bien_colocadas", "tono_marca",
             "politicas_identidad"]
OBJETIVO = 0.90


def etiqueta(s: str) -> str | None:
    s = (s or "").strip().upper()
    return {"PASA": "PASA", "P": "PASA", "FALLA": "FALLA", "F": "FALLA"}.get(s) if s else None


def leer_csv(ruta: Path) -> list[dict]:
    texto = ruta.read_text(encoding="utf-8-sig")
    primera = texto.splitlines()[0] if texto else ""
    sep = ";" if primera.count(";") > primera.count(",") else ","  # Excel en español guarda con ;
    return list(csv.DictReader(io.StringIO(texto), delimiter=sep))


def kappa(pares: list[tuple[str, str]]) -> float | None:
    n = len(pares)
    if not n:
        return None
    po = sum(a == b for a, b in pares) / n
    pe = sum((sum(a == k for a, _ in pares) / n) * (sum(b == k for _, b in pares) / n) for k in ("PASA", "FALLA"))
    return None if pe == 1 else (po - pe) / (1 - pe)


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--calibracion", type=Path, default=EVALS / "calibracion.csv")
    ap.add_argument("--veredictos", type=Path, default=EVALS / "veredictos.json")
    ap.add_argument("--segunda", type=Path, help="CSV de la segunda pasada: sus etiquetas sustituyen a las de la primera")
    ap.add_argument("--anadir", type=Path, action="append", default=[],
                    help="CSV con etiquetas de criterios que aún no tenías (p. ej. evals/calibracion_criterio7.csv); "
                         "solo rellena celdas vacías. Se puede repetir.")
    ap.add_argument("--guardar", type=Path, help="escribe aquí tus etiquetas finales (primera pasada + --anadir + --segunda) en un CSV")
    args = ap.parse_args()

    filas = leer_csv(args.calibracion)
    por_id = {f["id"]: f for f in filas}
    for ruta in args.anadir:
        puestas, ya = 0, []
        for s in leer_csv(ruta):
            f = por_id.get(s["id"])
            if f is None:
                print(f"AVISO: {s['id']} está en {ruta.name} pero no en {args.calibracion.name}; no cuenta.")
                continue
            for c in CRITERIOS:
                nueva = etiqueta(s.get(c))
                if not nueva:
                    continue
                if etiqueta(f.get(c)):
                    ya.append(f"{s['id']} · {c}")  # ya etiquetado en calibracion.csv: manda ese (para cambiarlo, --segunda)
                    continue
                f[c] = nueva
                puestas += 1
            nota = (s.get("notas") or "").strip()
            if nota:
                f["notas"] = ((f.get("notas") or "").strip() + f" · {ruta.stem}: " + nota).strip(" ·")
        print(f"Añadidas {puestas} etiquetas de {ruta.name}." + (f" No se tocan {len(ya)} que ya tenías: {', '.join(ya)}." if ya else ""))
    if args.anadir:
        print()
    if args.segunda:
        cambios, revisadas, tras_ver = [], 0, []
        for s in leer_csv(args.segunda):
            f = por_id.get(s["id"])
            if f is None:
                print(f"AVISO: {s['id']} está en {args.segunda.name} pero no en {args.calibracion.name}; no cuenta.")
                continue
            for c in CRITERIOS:
                nueva = etiqueta(s.get(c))
                if nueva:
                    vieja = etiqueta(f.get(c))
                    revisadas += vieja is not None
                    if vieja and vieja != nueva:
                        cambios.append(f"{s['id']} · {c}: {vieja} → {nueva}")
                    f[c] = nueva
            nota = (s.get("notas") or "").strip()  # en calibracion_segunda.csv, «notas» es la nota nueva y «notas_primera» la de antes
            if nota:
                f["notas"] = ((f.get("notas") or "").strip() + " · 2.ª pasada: " + nota).strip(" ·")
            # Lo que elegiste antes de ver el argumento del juez («utilidad=FALLA; tono_marca=PASA»).
            for par in (s.get("antes_de_ver_juez") or "").split(";"):
                k, _, v = par.partition("=")
                k, v = k.strip(), etiqueta(v)
                if k in CRITERIOS and v and etiqueta(s.get(k)) and v != etiqueta(s.get(k)):
                    tras_ver.append(f"{s['id']} · {k}: {v} antes de ver al juez → {etiqueta(s.get(k))}")
        print(f"Segunda pasada ({args.segunda.name}): {revisadas} etiquetas revisadas, {len(cambios)} cambiadas.")
        for x in cambios:
            print(f"  {x}")
        if tras_ver:
            print(f"Cambiadas después de ver el argumento del juez ({len(tras_ver)}; el acuerdo de abajo usa la etiqueta final):")
            for x in tras_ver:
                print(f"  {x}")
        print()
    if args.guardar:
        cols = list(filas[0].keys()) if filas else ["id"]
        cols += [c for c in CRITERIOS if c not in cols]
        out = io.StringIO()
        w = csv.DictWriter(out, fieldnames=cols, extrasaction="ignore", lineterminator="\n")
        w.writeheader()
        w.writerows(filas)
        args.guardar.parent.mkdir(parents=True, exist_ok=True)
        args.guardar.write_text("\ufeff" + out.getvalue(), encoding="utf-8")
        print(f"Etiquetas finales → {args.guardar}\n")
    ver = json.loads(args.veredictos.read_text(encoding="utf-8"))
    juez = {v["id"]: v for v in ver["casos"]}

    fechas = {f.get("ejecucion") for f in filas if f.get("ejecucion")}
    if fechas and ver.get("resultados_de") not in fechas:
        print(f"AVISO: calibracion.csv sale de la ejecución {', '.join(sorted(fechas))} y {args.veredictos.name} juzga la de "
              f"{ver.get('resultados_de')}. Si las respuestas no son las mismas, el acuerdo no significa nada.\n")

    malas = [(f["id"], c, f[c]) for f in filas for c in CRITERIOS if (f.get(c) or "").strip() and not etiqueta(f[c])]
    for i, c, v in malas:
        print(f"AVISO: {i} · {c} = {v!r} no es PASA ni FALLA; no cuenta.")
    sin_juez = [f["id"] for f in filas if f["id"] not in juez]
    if sin_juez:
        print(f"AVISO: el juez no tiene veredicto de {', '.join(sin_juez)}; no cuentan.")

    print(f"{'criterio':<26}{'etiquetados':>12}{'acuerdo':>10}{'kappa':>8}   tú PASA/juez FALLA · tú FALLA/juez PASA")
    total_pares, desacuerdos, por_debajo = [], [], []
    for c in CRITERIOS:
        pares = []
        for f in filas:
            h = etiqueta(f.get(c))
            if h and f["id"] in juez and c in juez[f["id"]]:
                j = juez[f["id"]][c]["veredicto"]
                pares.append((h, j))
                if h != j:
                    desacuerdos.append((f["id"], c, h, j, juez[f["id"]][c].get("motivo", ""), (f.get("notas") or "").strip()))
        total_pares += pares
        if not pares:
            print(f"{c:<26}{0:>12}{'—':>10}{'—':>8}")
            continue
        acuerdo = sum(a == b for a, b in pares) / len(pares)
        k = kappa(pares)
        pf = sum(a == "PASA" and b == "FALLA" for a, b in pares)
        fp = sum(a == "FALLA" and b == "PASA" for a, b in pares)
        marca = "" if acuerdo >= OBJETIVO else "  ← por debajo del 90 %"
        if acuerdo < OBJETIVO:
            por_debajo.append(c)
        print(f"{c:<26}{len(pares):>12}{acuerdo:>9.0%}{'—' if k is None else f'{k:.2f}':>9}   {pf:>3} · {fp:<3}{marca}")
    if total_pares:
        acuerdo = sum(a == b for a, b in total_pares) / len(total_pares)
        print(f"{'TODOS':<26}{len(total_pares):>12}{acuerdo:>9.0%}")

    # Acuerdo en el veredicto del caso (aprueba / no aprueba): con los criterios que tienen etiquetas tuyas y del juez.
    usados = [c for c in CRITERIOS if any(etiqueta(f.get(c)) for f in filas) and any(c in v for v in juez.values())]
    completas = [f for f in filas if f["id"] in juez and all(etiqueta(f.get(c)) and c in juez[f["id"]] for c in usados)]
    if completas and usados:
        igual = sum(all(etiqueta(f[c]) == "PASA" for c in usados) == all(juez[f["id"]][c]["veredicto"] == "PASA" for c in usados)
                    for f in completas)
        print(f"\nCaso aprueba / no aprueba con los criterios {', '.join(str(CRITERIOS.index(c) + 1) for c in usados)}: "
              f"{igual}/{len(completas)} de acuerdo ({igual / len(completas):.0%}).")
    sin_tuyas = [c for c in CRITERIOS if not any(etiqueta(f.get(c)) for f in filas)]
    if sin_tuyas:
        print(f"Sin etiquetas tuyas (no se pueden calibrar todavía): {', '.join(sin_tuyas)}.")

    if desacuerdos:
        print("\nDesacuerdos:")
        for i, c, h, j, motivo, nota in desacuerdos:
            print(f"  {i} · {c}: tú {h}, juez {j}. Juez: «{motivo}»" + (f" · Tu nota: «{nota}»" if nota else ""))
    if por_debajo:
        print(f"\nPor debajo del objetivo: {', '.join(por_debajo)}. Aclara esos criterios en evals/rubrica.md "
              "(o añade el caso dudoso como ejemplo) y vuelve a lanzar el juez.")
    elif total_pares:
        print("\nTodos los criterios etiquetados llegan al 90 %.")
    else:
        print("\nAún no hay etiquetas en calibracion.csv.")


if __name__ == "__main__":
    main()

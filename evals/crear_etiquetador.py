#!/usr/bin/env python3
"""Genera evals/etiquetar.html: la página para etiquetar a mano los casos de evals/calibracion.csv (PASA/FALLA por
criterio y notas) sin editar el CSV.

Es un único archivo que se abre con doble clic: los casos van incrustados (sin fetch, que no funciona con file://),
el progreso se guarda en el navegador (localStorage, con una clave por ejecución) y «Descargar CSV» baja un
calibracion.csv que evals/calibrar.py lee tal cual. Si el CSV ya trae etiquetas, la página las carga.

Los criterios salen de las columnas del CSV (todas las que no son de contexto ni «notas»). La pregunta rápida y la
regla de cada uno están en la tabla CRITERIOS al principio del <script> de evals/etiquetador_plantilla.html, que se
edita por proyecto; un criterio que no esté en la tabla se muestra solo con su nombre.

Uso:
    python evals/crear_etiquetador.py                 # calibracion.csv → etiquetar.html
    python evals/crear_etiquetador.py --calibracion evals/otra.csv --salida evals/etiquetar_otra.html

Después: abre etiquetar.html, etiqueta, pulsa «Descargar CSV», pon el archivo en evals/calibracion.csv y ejecuta
python evals/calibrar.py.

Segunda pasada (--segunda): una página solo con los casos donde tus etiquetas y el juez no coinciden, y en cada caso
solo los criterios en disputa. Ves tu primera etiqueta y tu nota; el argumento del juez aparece después de que elijas,
y la página guarda qué elegiste antes de verlo. Descarga calibracion_segunda.csv, que se lee con
python evals/calibrar.py --veredictos <veredictos> --segunda evals/calibracion_segunda.csv (calibracion.csv no cambia).

    python evals/crear_etiquetador.py --segunda --veredictos evals/veredictos_v9_calibracion.json \
        --dataset evals/golden_dataset.csv --salida evals/etiquetar_segunda.html

Un criterio nuevo (--solo-criterio): todos los casos de calibracion.csv, a ciegas, con solo ese criterio por
etiquetar y sin tus etiquetas de los demás. Descarga calibracion_<criterio>.csv, que se suma con
python evals/calibrar.py --anadir evals/calibracion_criterio7.csv.

    python evals/crear_etiquetador.py --solo-criterio politicas_identidad --dataset evals/golden_dataset.csv \
        --salida evals/etiquetar_criterio7.html
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import sys
from pathlib import Path

EVALS = Path(__file__).resolve().parent
RAIZ = EVALS.parent
# Columnas que crear_calibracion.py pone para que la persona vea el caso. Todo lo demás (salvo notas) es un criterio.
CONTEXTO = {"id", "categoria", "ejecucion", "historial", "pregunta_usuario", "presupuesto_max", "presupuesto_detectado",
            "comportamiento_esperado", "contexto_rag", "productos_esperados", "productos_prohibidos", "cuenta",
            "alerta_salud", "guarda", "tarjetas", "anadido_al_carrito", "respuesta_con_tarjetas", "critico", "split",
            "notas_primera", "antes_de_ver_juez"}  # las dos últimas, de la segunda pasada


def leer_csv(ruta: Path) -> tuple[list[str], list[dict]]:
    texto = ruta.read_text(encoding="utf-8-sig")
    primera = texto.splitlines()[0] if texto else ""
    sep = ";" if primera.count(";") > primera.count(",") else ","  # Excel en español guarda con ;
    lector = csv.DictReader(io.StringIO(texto), delimiter=sep)
    filas = [{k: (v or "") for k, v in f.items() if k is not None} for f in lector]
    return [c for c in lector.fieldnames or []], filas


def etiqueta(s: str) -> str:
    s = (s or "").strip().upper()
    return {"PASA": "PASA", "P": "PASA", "FALLA": "FALLA", "F": "FALLA"}.get(s, "")


def segunda_pasada(columnas: list[str], casos: list[dict], criterios: list[str], ruta_ver: Path, ruta_golden: Path | None):
    """Casos con algún criterio en disputa, con tus etiquetas de la primera pasada y el argumento del juez aparte."""
    ver = json.loads(ruta_ver.read_text(encoding="utf-8"))
    juez = {v["id"]: v for v in ver["casos"]}
    criterios = criterios + [c for c in ver.get("criterios") or [] if c not in criterios]  # el 7, aunque el CSV no lo traiga
    golden = {}
    if ruta_golden:
        golden = {f["id"]: f for f in csv.DictReader(io.StringIO(ruta_golden.read_text(encoding="utf-8-sig")))}
    nombres = {}
    try:
        nombres = {p["id"]: p["nombre"] for p in json.loads((RAIZ / "asistente" / "catalogo.json").read_text(encoding="utf-8"))["productos"]}
    except (OSError, ValueError, KeyError):
        pass
    elegidos, revision = [], {}
    for c in casos:
        v = juez.get(c["id"])
        if not v:
            continue
        disputa = {}
        for k in criterios:
            tuya, del_juez = etiqueta(c.get(k)), (v.get(k) or {}).get("veredicto")
            if tuya and del_juez and tuya != del_juez:
                disputa[k] = {"primera": tuya, "juez": del_juez, "motivo": v[k].get("motivo", ""), "origen": v[k].get("origen", "")}
        if not disputa:
            continue
        fila = dict(c)
        g = golden.get(c["id"])
        if g and g.get("comportamiento_esperado") and g["comportamiento_esperado"] != c.get("comportamiento_esperado"):
            fila["comportamiento_esperado"] = g["comportamiento_esperado"] + "\n(Golden v9: cambió desde la primera pasada.)"
            critico = (g.get("critico") or "").strip().lower() in ("si", "sí", "true", "1")
            if not critico:
                fila["productos_esperados"] = "\n".join(f"{i} · {nombres.get(i, '¿no está en el catálogo?')}"
                                                         for i in (g.get("productos_esperados") or "").split("|") if i)
        fila["notas_primera"] = c.get("notas", "")
        for k in criterios:  # en la descarga solo van las celdas en disputa; el resto se queda como estaba
            fila[k] = ""
        fila["notas"] = ""
        elegidos.append(fila)
        revision[c["id"]] = disputa
    cols = [k for k in columnas if k != "notas"] + [k for k in criterios if k not in columnas] + ["notas_primera", "notas", "antes_de_ver_juez"]
    return cols, criterios, elegidos, revision, ver.get("juez") or ruta_ver.name


def solo_criterio(columnas: list[str], casos: list[dict], criterios: list[str], criterio: str, ruta_golden: Path | None):
    """Todos los casos con un único criterio por etiquetar, vacío, y el comportamiento esperado del golden actual."""
    golden = {}
    if ruta_golden:
        golden = {f["id"]: f for f in csv.DictReader(io.StringIO(ruta_golden.read_text(encoding="utf-8-sig")))}
    cols = [k for k in columnas if k not in criterios and k != "notas"] + [criterio, "notas"]
    out = []
    for c in casos:
        fila = {k: c.get(k, "") for k in cols}
        g = golden.get(c["id"])
        if g and g.get("comportamiento_esperado"):
            fila["comportamiento_esperado"] = g["comportamiento_esperado"]
        fila[criterio], fila["notas"] = "", ""
        out.append(fila)
    return cols, [criterio], out


def marca() -> str:
    try:
        return json.loads((RAIZ / "asistente" / "asistente.config.json").read_text(encoding="utf-8")).get("marca") or ""
    except (OSError, ValueError):
        return ""


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--calibracion", type=Path, default=EVALS / "calibracion.csv")
    ap.add_argument("--salida", type=Path, default=EVALS / "etiquetar.html")
    ap.add_argument("--plantilla", type=Path, default=EVALS / "etiquetador_plantilla.html")
    ap.add_argument("--segunda", action="store_true", help="segunda pasada: solo los casos y criterios en disputa con el juez")
    ap.add_argument("--veredictos", type=Path, help="con --segunda: los veredictos del juez con los que comparar")
    ap.add_argument("--dataset", type=Path, help="con --segunda o --solo-criterio: golden actual, para enseñar el comportamiento esperado vigente")
    ap.add_argument("--solo-criterio", help="etiquetar a ciegas solo este criterio en todos los casos (p. ej. politicas_identidad)")
    args = ap.parse_args()
    if args.segunda and not args.veredictos:
        sys.exit("--segunda necesita --veredictos (el archivo del juez con el que comparar).")

    if not args.calibracion.exists():
        sys.exit(f"No existe {args.calibracion}. Créalo antes con python evals/crear_calibracion.py")
    columnas, casos = leer_csv(args.calibracion)
    if "id" not in columnas:
        sys.exit(f"{args.calibracion} no tiene columna id.")
    criterios = [c for c in columnas if c not in CONTEXTO and c != "notas"]
    if not criterios:
        sys.exit(f"{args.calibracion} no tiene columnas de criterio (todas son de contexto).")
    if "notas" not in columnas:
        columnas.append("notas")  # la página siempre deja escribir notas, y el CSV que descarga las trae
    ids = [c["id"] for c in casos]
    if len(set(ids)) != len(ids):
        sys.exit(f"{args.calibracion} tiene ids repetidos.")

    revision, modo, juez_de = {}, "primera", ""
    descarga = "calibracion.csv"
    if args.solo_criterio:
        if args.segunda:
            sys.exit("--solo-criterio y --segunda no van juntos.")
        columnas, criterios, casos = solo_criterio(columnas, casos, criterios, args.solo_criterio, args.dataset)
        descarga = "calibracion_criterio7.csv" if args.solo_criterio == "politicas_identidad" else f"calibracion_{args.solo_criterio}.csv"
    if args.segunda:
        columnas, criterios, casos, revision, juez_de = segunda_pasada(columnas, casos, criterios, args.veredictos, args.dataset)
        modo = "segunda"
        ids = [c["id"] for c in casos]
        if not casos:
            sys.exit("No hay ningún criterio en disputa: tus etiquetas y el juez coinciden en todo.")

    ejecuciones = sorted({c.get("ejecucion", "") for c in casos if c.get("ejecucion")})
    # Clave del progreso en el navegador: la ejecución y los casos. Otra calibración (otra ejecución u otros casos)
    # empieza de cero; regenerar la página con el mismo CSV conserva lo etiquetado.
    huella = hashlib.sha1(",".join(ids).encode("utf-8")).hexdigest()[:10]
    clave = (f"{'|'.join(ejecuciones) or 'sin-ejecucion'}|{huella}" + (f"|segunda|{args.veredictos.name}" if args.segunda else "")
             + (f"|solo|{args.solo_criterio}" if args.solo_criterio else ""))
    titulo = (("Segunda pasada · " if args.segunda else "") + (f"Criterio {args.solo_criterio} · " if args.solo_criterio else "")
              + "Calibración del juez" + (f" · {marca()}" if marca() else ""))
    datos = {"columnas": columnas, "criterios": criterios, "casos": casos, "clave": clave, "ejecucion": ejecuciones,
             "modo": modo, "revision": revision, "juez": juez_de,
             "descarga": "calibracion_segunda.csv" if args.segunda else descarga}

    plantilla = args.plantilla.read_text(encoding="utf-8")
    if plantilla.count("__DATOS__") != 1 or "__TITULO__" not in plantilla:
        sys.exit(f"{args.plantilla} no es la plantilla del etiquetador (faltan __DATOS__ o __TITULO__).")
    incrustado = json.dumps(datos, ensure_ascii=False).replace("<", "\\u003c")  # nada puede cerrar el <script>
    html = plantilla.replace("__TITULO__", titulo.replace("&", "&amp;").replace("<", "&lt;")).replace("__DATOS__", incrustado)
    args.salida.write_text(html, encoding="utf-8")

    if args.segunda:
        n = sum(len(d) for d in revision.values())
        print(f"Segunda pasada: {len(casos)} casos con {n} criterios en disputa frente a {juez_de} · ejecución {', '.join(ejecuciones) or '—'}")
        for i, d in revision.items():
            print(f"  {i}: " + ", ".join(f"{k} (tú {x['primera']}, juez {x['juez']})" for k, x in d.items()))
        print(f"→ {args.salida}")
        print("Ábrelo con doble clic, revisa cada criterio en disputa, pulsa «Descargar CSV», pon el archivo en "
              f"evals/calibracion_segunda.csv y ejecuta python evals/calibrar.py --veredictos {args.veredictos.as_posix()} "
              "--segunda evals/calibracion_segunda.csv")
        return
    if args.solo_criterio:
        print(f"{len(casos)} casos · solo el criterio {args.solo_criterio}, a ciegas · ejecución {', '.join(ejecuciones) or '—'}")
        print(f"→ {args.salida}")
        print(f"Ábrelo con doble clic, etiqueta, pulsa «Descargar CSV», pon el archivo en evals/{descarga} y súmalo con "
              f"python evals/calibrar.py --anadir evals/{descarga}")
        return
    etiquetadas = sum(1 for c in casos for k in criterios if c.get(k, "").strip())
    print(f"{len(casos)} casos · criterios: {', '.join(criterios)} · ejecución {', '.join(ejecuciones) or '—'}")
    if etiquetadas:
        print(f"El CSV ya trae {etiquetadas} etiquetas: la página las carga.")
    print(f"→ {args.salida}")
    print("Ábrelo con doble clic, etiqueta, pulsa «Descargar CSV», pon el archivo en evals/calibracion.csv y ejecuta python evals/calibrar.py")


if __name__ == "__main__":
    main()

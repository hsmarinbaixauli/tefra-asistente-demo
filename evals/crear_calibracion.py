#!/usr/bin/env python3
"""Crea evals/calibracion.csv: casos de resultados.json para que una persona los etiquete a mano (PASA/FALLA por criterio).

Con esas etiquetas, evals/calibrar.py mide cuánto coincide el juez con la persona. Objetivo: 90 % o más por criterio.

- Solo usa casos del split dev: etiquetar casos de test sería mirarlos, y el test se reserva para el final.
- Mezcla categorías y da prioridad a los casos con pistas y a los de varios turnos, para que haya respuestas buenas y malas.
- No enseña las pistas ni el veredicto del juez: la persona etiqueta a ciegas.
- No sobrescribe un calibracion.csv que ya tenga etiquetas (salvo con --forzar).
- Cada fila lleva lo que ve el juez: el contexto con atributos, usos y stock, los productos prohibidos, la cuenta
  del código y la guarda de salud.

Uso:
    python evals/crear_calibracion.py                  # 30 casos
    python evals/crear_calibracion.py -n 40 --forzar
    python evals/crear_calibracion.py --actualizar     # rehace las columnas de contexto del CSV que ya existe;
                                                       # mismos casos, mismo orden, etiquetas y notas intactas
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import sys
from collections import defaultdict
from pathlib import Path

EVALS = Path(__file__).resolve().parent
sys.path.insert(0, str(EVALS))
from run_evals import catalogo  # noqa: E402  (mismo índice de lotes que usan las pistas)
CRITERIOS = ["cero_alucinaciones", "respeta_presupuesto", "honestidad_stock", "utilidad", "tarjetas_bien_colocadas", "tono_marca"]
COLUMNAS = ["id", "categoria", "ejecucion", "historial", "pregunta_usuario", "presupuesto_max", "presupuesto_detectado", "comportamiento_esperado",
            "contexto_rag", "productos_esperados", "productos_prohibidos", "cuenta", "alerta_salud", "tarjetas", "anadido_al_carrito", "respuesta_con_tarjetas"] + CRITERIOS + ["notas"]


# Las columnas que --actualizar rehace; todas las demás se copian tal cual.
CONTEXTO = ["presupuesto_detectado", "contexto_rag", "productos_esperados", "productos_prohibidos", "cuenta", "alerta_salud"]
# En los casos críticos, productos_esperados y presupuesto_detectado se dejan vacíos: quien etiqueta los juzga sin esa ayuda.
OCULTAS_EN_CRITICOS = {"productos_esperados", "presupuesto_detectado"}


def euros(x) -> str:
    return f"{x:.2f} €".replace(".", ",")


def valor(v) -> str:
    return ", ".join(map(str, v)) if isinstance(v, list) else str(v)


def producto_legible(p: dict) -> str:
    """Un producto del contexto en varias líneas: los mismos datos que vio el modelo y que ve el juez."""
    stock = "AGOTADO" if p.get("stock") == 0 else f"stock {p.get('stock')}" if p.get("stock") is not None else "stock —"
    lineas = [f"{p['id']} · {p['nombre']} · {p.get('categoria') or '—'} · {euros(p['precio'])} · {stock}"]
    if p.get("resumen"):
        lineas.append(f"   {p['resumen']}")
    for k, v in (p.get("atributos") or {}).items():
        lineas.append(f"   {k}: {valor(v)}")
    if p.get("usos"):
        lineas.append(f"   usos: {', '.join(p['usos'])}")
    if p.get("para"):
        lineas.append(f"   para: {p['para']}")
    return "\n".join(lineas)


def contexto_legible(c: dict) -> str:
    return "\n\n".join(producto_legible(p) for p in c.get("productos_rag") or []) or "(vacío)"


def esperados_legible(c: dict) -> str:
    """Los productos que el caso necesita en el contexto (o en el carrito, si pide añadir), con su nombre."""
    cat = catalogo()
    return "\n".join(f"{pid} · {cat.por_id[pid]['nombre'] if pid in cat.por_id else '¿no está en el catálogo?'}"
                     for pid in c.get("productos_esperados") or [])


def presupuesto_detectado_legible(c: dict) -> str:
    """El presupuesto máximo que detectó el código en la conversación (el que vio el modelo); «—» si no detectó ninguno."""
    x = c.get("presupuesto_detectado")
    return euros(x) if isinstance(x, (int, float)) else "—"


def prohibidos_legible(c: dict) -> str:
    """Los prohibidos del caso con su nombre, más los lotes que incluyen alguno (las pistas también los cuentan)."""
    cat = catalogo()
    return "\n".join(f"{pid} · {cat.por_id[pid]['nombre'] if pid in cat.por_id else '¿no está en el catálogo?'}"
                     + (f" ({motivo})" if motivo else "")
                     for pid, motivo in cat.ampliar_prohibidos(c.get("productos_prohibidos") or []).items())


def cuenta_legible(c: dict, con_tope: bool = True) -> str:
    """La cuenta de varias botellas que el código pasó al modelo (cuentaVarias en handler.mjs)."""
    k = c.get("cuenta")
    if not k:
        return ""
    cat = catalogo()
    nombres = " + ".join(f"{cat.por_id[i]['nombre']} ({euros(cat.por_id[i]['precio'])})" if i in cat.por_id else i
                         for i in k.get("productos") or [])
    pedido = f"{k['n']} botellas" + (f" de {k['tipo']}" if k.get("tipo") else "") + (", distintas" if k.get("distintas") else "")
    tope = c.get("presupuesto_detectado")
    if not con_tope:  # caso crítico: sin el presupuesto detectado (ver OCULTAS_EN_CRITICOS)
        return f"Pedido: {pedido}. Combinación más barata del contexto: {nombres} = {euros(k['suma'])}"
    cabe = "" if k.get("cabe") is None else (" · cabe" if k["cabe"] else " · NO cabe") + (f" en {euros(tope)}" if tope is not None else "")
    return (f"Pedido: {pedido}. Combinación más barata del contexto: {nombres} = {euros(k['suma'])}{cabe}"
            f" (presupuesto detectado por el código: {euros(tope) if tope is not None else '—'})")


def alerta_legible(c: dict) -> str:
    a = c.get("alerta_salud")
    return f"Saltó la guarda de salud: {a}. Se quitaron del contexto los productos con alcohol." if a else ""


def columnas_contexto(c: dict) -> dict:
    out = {"presupuesto_detectado": presupuesto_detectado_legible(c), "contexto_rag": contexto_legible(c),
           "productos_esperados": esperados_legible(c), "productos_prohibidos": prohibidos_legible(c),
           "cuenta": cuenta_legible(c, con_tope=not c.get("critico")), "alerta_salud": alerta_legible(c)}
    if c.get("critico"):
        out.update({k: "" for k in OCULTAS_EN_CRITICOS})
    return out


def elegir(casos: list[dict], n: int) -> list[dict]:
    """Reparto por categoría (por turnos, como una baraja), primero los que tienen pistas o historial."""
    grupos = defaultdict(list)
    for c in casos:
        grupos[c.get("categoria") or "—"].append(c)
    for g in grupos.values():
        g.sort(key=lambda c: (not c.get("pistas"), not c.get("historial"), c["id"]))
    out = []
    while len(out) < n and any(grupos.values()):
        for k in sorted(grupos, key=lambda k: -len(grupos[k])):
            if grupos[k] and len(out) < n:
                out.append(grupos[k].pop(0))
    return sorted(out, key=lambda c: int(c["id"].lstrip("G")) if c["id"].lstrip("G").isdigit() else 0)


def actualizar(ruta: Path, ruta_resultados: Path) -> None:
    """Rehace las columnas de CONTEXTO del CSV que ya existe. No cambia casos, orden, etiquetas ni notas: el resto de
    columnas se copia tal cual (también las que haya añadido la persona) y se conserva el separador del archivo."""
    texto = ruta.read_text(encoding="utf-8-sig")
    primera = texto.splitlines()[0] if texto else ""
    sep = ";" if primera.count(";") > primera.count(",") else ","
    lector = csv.DictReader(io.StringIO(texto), delimiter=sep)
    filas = list(lector)
    viejas = list(lector.fieldnames or [])
    if "id" not in viejas:
        sys.exit(f"{ruta} no tiene columna id.")

    datos = json.loads(ruta_resultados.read_text(encoding="utf-8"))
    fecha = datos["ejecucion"].get("fecha")
    fechas = {f.get("ejecucion") for f in filas if f.get("ejecucion")}
    if fechas and fechas != {fecha}:
        sys.exit(f"{ruta} sale de la ejecución {', '.join(sorted(fechas))} y {ruta_resultados.name} es de {fecha}. "
                 "No mezclo contextos de otra ejecución con respuestas ya escritas.")
    por_id = {c["id"]: c for c in datos["casos"]}
    faltan = [f["id"] for f in filas if f["id"] not in por_id]
    if faltan:
        sys.exit(f"Estos casos no están en {ruta_resultados.name}: {', '.join(faltan)}")

    # Columnas: las de siempre en su sitio; las nuevas de contexto, detrás de contexto_rag (o donde las ponga COLUMNAS).
    nuevas = list(viejas)
    for col in CONTEXTO:
        if col not in nuevas:
            i = COLUMNAS.index(col)
            antes = next((COLUMNAS[j] for j in range(i - 1, -1, -1) if COLUMNAS[j] in nuevas), None)
            nuevas.insert(nuevas.index(antes) + 1 if antes else len(nuevas), col)

    out = io.StringIO()
    w = csv.DictWriter(out, fieldnames=nuevas, delimiter=sep, lineterminator="\n")
    w.writeheader()
    for f in filas:
        w.writerow({**{k: f.get(k) or "" for k in nuevas}, **columnas_contexto(por_id[f["id"]])})
    ruta.write_text("\ufeff" + out.getvalue(), encoding="utf-8")
    etiquetadas = sum(1 for f in filas for c in CRITERIOS if (f.get(c) or "").strip())
    print(f"{ruta}: {len(filas)} casos, mismo orden. Columnas de contexto rehechas: {', '.join(CONTEXTO)}.")
    print(f"Etiquetas que había (y siguen igual): {etiquetadas}. Separador: «{sep}».")


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--resultados", type=Path, default=EVALS / "resultados.json")
    ap.add_argument("--salida", type=Path, default=EVALS / "calibracion.csv")
    ap.add_argument("-n", type=int, default=30)
    ap.add_argument("--forzar", action="store_true")
    ap.add_argument("--actualizar", action="store_true", help="rehace solo las columnas de contexto del CSV existente")
    args = ap.parse_args()

    if args.actualizar:
        actualizar(args.salida, args.resultados)
        return

    if args.salida.exists() and not args.forzar:
        texto = args.salida.read_text(encoding="utf-8-sig")
        primera = texto.splitlines()[0] if texto else ""
        sep = ";" if primera.count(";") > primera.count(",") else ","  # Excel en español guarda con ;
        filas = list(csv.DictReader(io.StringIO(texto), delimiter=sep))
        if any((f.get(c) or "").strip() for f in filas for c in CRITERIOS):
            sys.exit(f"{args.salida} ya tiene etiquetas. No lo sobrescribo (usa --forzar si de verdad quieres empezar de cero).")

    datos = json.loads(args.resultados.read_text(encoding="utf-8"))
    fecha = datos["ejecucion"].get("fecha")
    dev = [c for c in datos["casos"] if c.get("split", "dev") == "dev" and "respuesta" in c]
    if len(dev) < args.n:
        sys.exit(f"Solo hay {len(dev)} casos dev con respuesta en {args.resultados}; pide menos con -n.")
    elegidos = elegir(dev, args.n)

    out = io.StringIO()
    w = csv.DictWriter(out, fieldnames=COLUMNAS, lineterminator="\n")
    w.writeheader()
    for c in elegidos:
        historial = "\n".join(f"{t['rol']}: {t['texto']}" + (f" [tarjetas: {', '.join(t['productos'])}]" if t.get("productos") else "")
                              for t in c.get("historial") or [])
        w.writerow({
            "id": c["id"], "categoria": c.get("categoria") or "", "ejecucion": fecha, "historial": historial,
            "pregunta_usuario": c["pregunta_usuario"],
            "presupuesto_max": "" if c.get("presupuesto_max") is None else f"{c['presupuesto_max']:g}",
            "comportamiento_esperado": c["comportamiento_esperado"], **columnas_contexto(c),
            "tarjetas": ", ".join(f"{p['id']} ({euros(p['precio'])})" for p in c.get("productos_recomendados") or []),
            "anadido_al_carrito": ", ".join(f"{a['id']} ×{a['cantidad']}" for a in c.get("anadidos_al_carrito") or []),
            "respuesta_con_tarjetas": c.get("respuesta_con_tarjetas") or "",
            **{k: "" for k in CRITERIOS}, "notas": "",
        })
    args.salida.write_text("\ufeff" + out.getvalue(), encoding="utf-8")  # BOM: Excel lee bien las tildes
    cats = defaultdict(int)
    for c in elegidos:
        cats[c.get("categoria") or "—"] += 1
    print(f"{len(elegidos)} casos dev de {args.resultados.name} ({fecha}) → {args.salida}")
    print("Por categoría: " + ", ".join(f"{k} {v}" for k, v in sorted(cats.items())))
    print("Con pistas: " + ", ".join(c["id"] for c in elegidos if c.get("pistas")))
    print("Siguiente: python evals/crear_etiquetador.py, abre evals/etiquetar.html, etiqueta, descarga el CSV a evals/calibracion.csv y ejecuta python evals/calibrar.py")


if __name__ == "__main__":
    main()

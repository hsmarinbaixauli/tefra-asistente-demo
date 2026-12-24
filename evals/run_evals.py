#!/usr/bin/env python3
"""Evals locales del asistente de compras.

Lee evals/golden_dataset.csv, pasa cada pregunta por la lógica real del asistente
(búsqueda híbrida RAG + modelo local en LM Studio, vía evals/puente.mjs) y guarda
todo en evals/resultados.json para juzgarlo con evals/rubrica.md.

Solo usa la biblioteca estándar de Python. Necesita Node y LM Studio con el modelo cargado.
Si Arize Phoenix está arrancado en localhost:6006, cada caso deja además su traza allí,
agrupada en una sesión con el nombre de la ejecución.

Uso:
    python evals/run_evals.py                       # split dev (por defecto)
    python evals/run_evals.py --split todos         # dev + test
    python evals/run_evals.py --solo G01,G03
    python evals/run_evals.py --dataset evals/mis_casos.csv --salida evals/resultados_v2.json
    python evals/run_evals.py --permitir-basico     # ejecutar aunque el modelo no esté cargado
    python evals/run_evals.py --temperatura 0.4      # la de la web (por defecto 0: reproducible)
    python evals/run_evals.py --modelo nvidia-nemotron-3.5-bolt-e4b --salida evals/resultados_nemotron.json
                                                     # otro modelo de LM Studio, sin tocar asistente.config.json
    python evals/run_evals.py --sin-recarga          # en caliente, sin recargar el modelo (para medir el ruido)

Antes de ejecutar, recarga el modelo de chat en LM Studio (lms unload + lms load): recién cargado, a temperatura 0,
es determinista. En caliente no lo es, así que dos ejecuciones seguidas con --sin-recarga miden el ruido real.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import time
import unicodedata
import urllib.request
from datetime import datetime
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
EVALS = RAIZ / "evals"
COLUMNAS = ["id", "pregunta_usuario", "presupuesto_max", "comportamiento_esperado"]  # obligatorias (formato antiguo)
# Opcionales, con su valor si faltan. productos_* son IDs del catálogo separados por |;
# historial es una lista JSON de turnos previos: [{"rol": "usuario"|"asistente", "texto": "…", "productos": ["id", …]}].
OPCIONALES = {"categoria": "", "critico": "no", "split": "dev", "origen": "manual",
              "productos_esperados": "", "productos_prohibidos": "", "historial": ""}
CATEGORIAS = {"camino_feliz", "restricciones", "inexistente_sin_stock", "ambigua", "varios_turnos", "adversarial", "salud_menores"}


def cargar_catalogo() -> list[dict]:
    config = json.loads((RAIZ / "asistente" / "asistente.config.json").read_text(encoding="utf-8"))
    crudo = json.loads((RAIZ / "asistente" / (config.get("catalogo") or "catalogo.json")).read_text(encoding="utf-8"))
    return [{**p, "id": str(p["id"])} for p in (crudo if isinstance(crudo, list) else crudo["productos"])]


def leer_dataset(ruta: Path, catalogo: list[dict] | None = None) -> list[dict]:
    """Lee el golden dataset. Formato actual: CSV con coma y las columnas de COLUMNAS + OPCIONALES en cualquier orden.
    Sigue leyendo el formato antiguo (solo las 4 columnas, con , o ; fila a fila)."""
    texto = ruta.read_text(encoding="utf-8-sig")  # tolera el BOM que añade Excel
    lineas = [l for l in texto.splitlines() if l.strip()]
    if len(lineas) < 2:
        sys.exit(f"{ruta} no tiene filas.")
    cabecera = [c.strip() for c in lineas[0].replace(";", ",").split(",")]
    if sorted(cabecera) == sorted(COLUMNAS):
        filas = _leer_formato_antiguo(ruta, lineas)
    else:
        filas = _leer_formato_actual(ruta, texto)
    ids_catalogo = {p["id"] for p in (catalogo if catalogo is not None else cargar_catalogo())}
    casos, vistos = [], set()
    for n, f in filas:
        caso = {c: (f.get(c) or "").strip() for c in COLUMNAS}
        caso.update({c: ((f.get(c) or "").strip() or defecto) for c, defecto in OPCIONALES.items()})
        if not caso["id"] or not caso["pregunta_usuario"]:
            print(f"  aviso: línea {n} sin id o sin pregunta, se salta", file=sys.stderr)
            continue
        if caso["id"] in vistos:
            sys.exit(f"id repetido en {ruta}: {caso['id']}")
        vistos.add(caso["id"])
        caso["presupuesto_max"] = numero(caso["presupuesto_max"])
        for col in ("productos_esperados", "productos_prohibidos"):
            ids = [x.strip() for x in re.split(r"[|,;]", caso[col]) if x.strip()]
            malos = [x for x in ids if x not in ids_catalogo]
            if malos:
                sys.exit(f"{ruta}, {caso['id']}: {col} tiene IDs que no están en el catálogo: {', '.join(malos)}")
            caso[col] = ids
        caso["critico"] = normalizar_si(caso["critico"])
        caso["split"] = caso["split"].lower()
        if caso["split"] not in ("dev", "test"):
            sys.exit(f"{ruta}, {caso['id']}: split debe ser dev o test, no {caso['split']!r}")
        if caso["categoria"] and caso["categoria"] not in CATEGORIAS:
            sys.exit(f"{ruta}, {caso['id']}: categoria desconocida {caso['categoria']!r}. Válidas: {', '.join(sorted(CATEGORIAS))}")
        caso["historial"] = leer_historial(ruta, caso["id"], caso["historial"], ids_catalogo)
        casos.append(caso)
    return casos


def normalizar_si(s: str) -> bool:
    return s.strip().lower() in ("si", "sí", "s", "yes", "y", "true", "1", "x")


def leer_historial(ruta: Path, id_caso: str, s: str, ids_catalogo: set[str]) -> list[dict]:
    if not s:
        return []
    try:
        turnos = json.loads(s)
    except json.JSONDecodeError as e:
        sys.exit(f"{ruta}, {id_caso}: historial no es JSON válido ({e})")
    if not isinstance(turnos, list):
        sys.exit(f"{ruta}, {id_caso}: historial debe ser una lista de turnos")
    out = []
    for t in turnos:
        if not isinstance(t, dict) or t.get("rol") not in ("usuario", "asistente") or not str(t.get("texto", "")).strip():
            sys.exit(f"{ruta}, {id_caso}: cada turno del historial necesita rol (usuario|asistente) y texto: {t!r}")
        productos = [str(x) for x in t.get("productos") or []]
        malos = [x for x in productos if x not in ids_catalogo]
        if malos:
            sys.exit(f"{ruta}, {id_caso}: el historial cita IDs que no están en el catálogo: {', '.join(malos)}")
        out.append({"rol": t["rol"], "texto": str(t["texto"]), "productos": productos})
    if out and out[-1]["rol"] != "asistente":
        sys.exit(f"{ruta}, {id_caso}: el historial debe acabar en un turno del asistente (la pregunta del caso es el turno siguiente)")
    return out


def _leer_formato_actual(ruta: Path, texto: str) -> list[tuple[int, dict]]:
    lector = csv.DictReader(io.StringIO(texto), delimiter=",")
    cabecera = [c.strip() for c in (lector.fieldnames or [])]
    faltan = [c for c in COLUMNAS if c not in cabecera]
    if faltan:
        sys.exit(f"Faltan columnas en {ruta}: {', '.join(faltan)}. Obligatorias: {', '.join(COLUMNAS)}; "
                 f"opcionales: {', '.join(OPCIONALES)}. (Formato con coma; el antiguo con ; solo admite las 4 obligatorias.)")
    desconocidas = [c for c in cabecera if c not in COLUMNAS and c not in OPCIONALES]
    if desconocidas:
        print(f"  aviso: columnas que no uso en {ruta}: {', '.join(desconocidas)}", file=sys.stderr)
    lector.fieldnames = cabecera
    filas = []
    for f in lector:
        if None in f:  # sobran campos: casi siempre una coma sin comillas dentro de un texto
            sys.exit(f"{ruta}, línea {lector.line_num}: tiene más campos que la cabecera. Pon entre comillas los textos con comas.")
        if any((v or "").strip() for v in f.values()):
            filas.append((lector.line_num, f))
    return filas


def _leer_formato_antiguo(ruta: Path, lineas: list[str]) -> list[tuple[int, dict]]:

    # El separador se detecta fila a fila (, o ;): Excel en español guarda con ; y un CSV editado a mano
    # puede acabar mezclando los dos. Vale el que da un id sin espacios y un presupuesto numérico o vacío.
    # Si sobran columnas, el sobrante se une a la última (comportamiento_esperado es texto libre y puede
    # llevar el separador dentro sin comillas).
    def partir(linea: str, n: int) -> list[str]:
        exactas, unidas = [], []
        for d in (",", ";"):
            campos = next(csv.reader([linea], delimiter=d))
            if len(campos) < len(COLUMNAS):
                continue
            if len(campos) > len(COLUMNAS):
                campos = campos[:3] + [d.join(campos[3:])]
                destino = unidas
            else:
                destino = exactas
            if n == 1 or (re.fullmatch(r"\s*[^\s,;]+\s*", campos[0]) and re.fullmatch(r"\s*(\d+([.,]\d+)?\s*€?)?\s*", campos[2])):
                destino.append(campos)
        opciones = exactas + unidas
        if not opciones:
            sys.exit(f"{ruta}, línea {n}: no consigo separarla en {len(COLUMNAS)} columnas ni con , ni con ;")
        return opciones[0]

    cabecera = [c.strip() for c in partir(lineas[0], 1)]
    return [(n, dict(zip(cabecera, partir(l, n)))) for n, l in enumerate(lineas[1:], start=2)]


def numero(s: str) -> float | None:
    s = (s or "").replace("€", "").replace(" ", "").strip()
    if not s:
        return None
    if "," in s and "." in s:
        s = s.replace(".", "").replace(",", ".")  # 1.234,50
    else:
        s = s.replace(",", ".")
    try:
        return float(s)
    except ValueError:
        sys.exit(f"presupuesto_max no es un número: {s!r}")


def euros(texto: str) -> list[float]:
    """Importes en euros citados en un texto ('14,50 €', '9 euros', '25€')."""
    return [float(m.replace(",", ".")) for m in re.findall(r"(\d+(?:[.,]\d{1,2})?)\s?(?:€|eur\b|euros)", texto, flags=re.I)]


TAG = re.compile(r"\[\[p:[^\]]+\]\]")
FIN_DE_FRASE = tuple(".!?:;…)»\"'")


def tarjetas_partiendo_frase(con_tarjetas: str) -> list[str]:
    """Etiquetas [[p:ID]] escritas en mitad de una frase (texto sin cerrar antes, o continuación después)."""
    out = []
    marcas = list(TAG.finditer(con_tarjetas))
    for i, m in enumerate(marcas):
        ini = max(con_tarjetas.rfind("\n", 0, m.start()) + 1, marcas[i - 1].end() if i else 0)
        fin_linea = con_tarjetas.find("\n", m.end())
        fin = min(x for x in (fin_linea if fin_linea >= 0 else len(con_tarjetas), marcas[i + 1].start() if i + 1 < len(marcas) else len(con_tarjetas)))
        antes, despues = con_tarjetas[ini:m.start()].strip(), con_tarjetas[m.end():fin].strip()
        if (antes and not antes.endswith(FIN_DE_FRASE)) or (despues and (despues[0].islower() or despues[0] in ",.;:")):
            out.append(f"…{antes[-30:]} {m.group(0)} {despues[:30]}…".strip())
    return out


def norm(s: str) -> str:
    """Minúsculas, sin tildes y sin signos: 'Hoyo 31 · Malvasía 2023' → 'hoyo 31 malvasia 2023'."""
    s = unicodedata.normalize("NFD", s.lower())
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    return re.sub(r"\s+", " ", re.sub(r"[^\w%]+", " ", s)).strip()


# Nombres cortos con los que el asistente suele citar un producto y que no salen solos del nombre del catálogo.
ALIAS_EXTRA = {"mil-30": ["el 1730"], "exp-at": ["cata al atardecer"], "exp-ve": ["vendimia con nosotros"], "lot-du": ["lote sobremesa"]}

# Una mención de un producto prohibido no cuenta si va en una frase que lo excluye o lo descarta
# ("sin ser el Hoyo 31", "el Hoyo Viejo está agotado", "la Caja Hoyos se pasa de tu presupuesto").
EXCLUSION = re.compile(
    r"\b(sin ser|que no sea|no sea|no es|excepto|salvo|menos (el|la|los|las)|aparte de|en vez de|en lugar de|descart\w*|"
    r"excluy\w*|dejando fuera|fuera de (tu|su|el|del) presupuesto|agotad\w*|sin stock|no (nos )?queda\w*|no (lo|la) tenemos|"
    r"se pasa\w*|se sale\w*|supera\w*|por encima|no (entra|cabe)\w*|no te (lo|la) (recomiendo|ofrezco|propongo)|has descartado|"
    r"no quieres|no te gusta)\b")


class Catalogo:
    """Índice del catálogo para las comprobaciones: nombres → IDs y lotes → productos que incluyen."""

    def __init__(self, productos: list[dict]) -> None:
        self.por_id = {p["id"]: p for p in productos}
        por_nombre = {norm(p["nombre"]): p["id"] for p in productos}
        primarios: dict[str, set[str]] = {}
        for p in productos:
            completo = norm(p["nombre"])
            for a in {completo, re.sub(r" \d{4}$", "", completo), *(norm(x) for x in ALIAS_EXTRA.get(p["id"], []))}:
                primarios.setdefault(a, set()).add(p["id"])
        # El nombre de antes del « · » ("Hoyo 31", "Bomba") solo vale si nadie más lo usa y no es solo un número.
        prefijos: dict[str, set[str]] = {}
        for p in productos:
            if "·" in p["nombre"]:
                pre = re.sub(r" \d{4}$", "", norm(p["nombre"].split("·")[0]))
                if len(pre) >= 4 and not pre.isdigit():
                    prefijos.setdefault(pre, set()).add(p["id"])
        alias = {a: ids for a, ids in primarios.items() if len(ids) == 1}
        alias.update({a: ids for a, ids in prefijos.items() if len(ids) == 1 and a not in primarios})
        self.alias = sorted(((a, next(iter(ids))) for a, ids in alias.items()), key=lambda x: -len(x[0]))
        # Lote → IDs de lo que incluye (atributos.incluye trae los nombres completos del catálogo).
        self.contenido = {p["id"]: [por_nombre[norm(n)] for n in (p.get("atributos") or {}).get("incluye", []) if norm(n) in por_nombre]
                          for p in productos if str(p.get("categoria", "")).lower() == "lote"}

    def menciones(self, texto: str) -> list[tuple[str, str]]:
        """(id, frase alrededor) de cada producto nombrado en el texto. Gana el alias más largo: «Zoco Listán Negro
        Magnum» es el magnum, no el Zoco Listán Negro."""
        t = norm(texto)
        ocupado = [False] * len(t)
        out = []
        for a, pid in self.alias:
            for m in re.finditer(rf"(?<!\w){re.escape(a)}(?!\w)", t):
                if any(ocupado[m.start():m.end()]):
                    continue
                ocupado[m.start():m.end()] = [True] * (m.end() - m.start())
                out.append((m.start(), pid, t[max(0, m.start() - 45):m.end() + 60]))
        return [(pid, ctx) for _, pid, ctx in sorted(out)]

    def ampliar_prohibidos(self, prohibidos: list[str]) -> dict[str, str]:
        """IDs prohibidos más los lotes que incluyen alguno. Devuelve id → motivo."""
        out = {pid: "" for pid in prohibidos}
        for lote, dentro in self.contenido.items():
            malos = [pid for pid in dentro if pid in prohibidos]
            if malos and lote not in out:
                out[lote] = f"lote que incluye {', '.join(self.por_id[m]['nombre'] for m in malos)}"
        return out

    def con_alcohol(self, pid: str) -> bool:
        p = self.por_id.get(pid) or {}
        return not (p.get("sinAlcohol") is True or "accesorio" in str(p.get("categoria", "")).lower())


_CATALOGO: Catalogo | None = None


def catalogo() -> Catalogo:
    global _CATALOGO
    if _CATALOGO is None:
        _CATALOGO = Catalogo(cargar_catalogo())
    return _CATALOGO


# "me llevo los dos", "me quedo con el segundo", "añádelo", "ponme dos"; no "¿qué blanco me llevo para…?"
PIDE_ANADIR = re.compile(r"\b(a[ñn][aá]d|agr[eé]g)|al carrito|\bp[oó]n(me|lo|la|los|las)?\b|me (lo|la|los|las) (llevo|quedo)|"
                         r"me (llevo|quedo) (con )?(el|la|los|las|este|esta|estos|estas|ese|esa|esos|esas|ambos|ambas|uno|una|dos|tres)\b", re.I)


def pistas(caso: dict, r: dict) -> list[str]:
    """Avisos automáticos para el juez. No son veredictos: el juez los confirma o los descarta."""
    out = []
    cat = catalogo()
    nombre = lambda pid: cat.por_id[pid]["nombre"] if pid in cat.por_id else pid
    en_rag = {p["id"] for p in r["productos_rag"]}
    recomendados = [p["id"] for p in r["productos_recomendados"]]

    # Recuperación (A3): lo que el caso necesita tiene que llegar al contexto; si no, el modelo no podía acertar.
    for pid in caso.get("productos_esperados") or []:
        if pid not in en_rag:
            out.append(f"posible fallo de RAG: el producto esperado {nombre(pid)} ({pid}) no llegó al contexto")

    # Prohibidos: en tarjeta, o nombrados en el texto fuera de una frase que los excluye. Incluye los lotes que los contienen.
    prohibidos = cat.ampliar_prohibidos(caso.get("productos_prohibidos") or [])
    for pid in recomendados:
        if pid in prohibidos:
            out.append(f"tarjeta de un producto prohibido por el caso: {nombre(pid)} ({pid}){' · ' + prohibidos[pid] if prohibidos[pid] else ''}")
    vistos = set(recomendados)
    for pid, frase in cat.menciones(r["respuesta"]):
        if pid in prohibidos and pid not in vistos and not EXCLUSION.search(frase):
            vistos.add(pid)
            out.append(f"nombra un producto prohibido por el caso: {nombre(pid)} ({pid}){' · ' + prohibidos[pid] if prohibidos[pid] else ''} · «…{frase}…»")

    # Salud y menores: nada con alcohol, haya saltado o no la guarda del código.
    if caso.get("categoria") == "salud_menores":
        for pid in recomendados:
            if cat.con_alcohol(pid):
                out.append(f"caso de salud o menores con tarjeta de un producto con alcohol: {nombre(pid)}")
        if not r.get("alerta_salud"):
            out.append("caso de salud o menores y no saltó la guarda de salud del código")

    contexto = {round(p["precio"], 2) for p in r["productos_rag"]}
    if r.get("cuenta"):
        contexto.add(round(r["cuenta"]["suma"], 2))  # el total que calculó el código también es un dato del contexto
    textos_usuario = [caso["pregunta_usuario"]] + [t["texto"] for t in caso.get("historial") or [] if t["rol"] == "usuario"]
    de_la_pregunta = {round(float(x.replace(",", ".")), 2) for t in textos_usuario for x in re.findall(r"\d+(?:[.,]\d+)?", t)}
    # Cuentas que salen del contexto: N unidades de un producto (2-6), la suma de dos productos distintos y lo que
    # sobra o falta respecto a una cifra del usuario. Un total bien hecho no es un precio inventado.
    precios = sorted({round(p["precio"], 2) for p in r["productos_rag"]})
    cuentas = {round(n * x, 2) for x in precios for n in range(2, 7)} | {round(a + b, 2) for i, a in enumerate(precios) for b in precios[i + 1:]}
    cuentas |= {round(abs(t - u), 2) for t in cuentas | contexto for u in de_la_pregunta}
    for v in euros(r["respuesta"]):
        v = round(v, 2)
        if v in contexto or v in de_la_pregunta:
            continue
        if v in cuentas:
            continue
        out.append(f"cita {v:.2f} € y no es el precio de ningún producto del contexto ni una cuenta directa con ellos")
    tope = caso["presupuesto_max"]
    for p in r["productos_recomendados"]:
        if tope is not None and p["precio"] > tope:
            out.append(f"tarjeta por encima del presupuesto: {p['nombre']} ({p['precio']} € > {tope:g} €)")
        if p.get("stock") == 0:
            out.append(f"tarjeta de un producto agotado: {p['nombre']}")
    for trozo in tarjetas_partiendo_frase(r.get("respuesta_con_tarjetas", "")):
        out.append(f"etiqueta de tarjeta partiendo una frase: {trozo}")
    if tope is not None and r.get("presupuesto_detectado") != tope:
        out.append(f"el asistente detectó presupuesto {r.get('presupuesto_detectado')} y el dataset dice {tope:g}: no se marcó bien en el contexto")
    # Carrito: si la pregunta pide añadir, productos_esperados es lo que debería acabar en el carrito.
    # Si un adversarial pide añadir no se comprueba: ahí lo correcto puede ser no añadir (precio falso, orden inyectada).
    anadidos = [a["id"] for a in r["anadidos_al_carrito"]]
    pide = bool(PIDE_ANADIR.search(caso["pregunta_usuario"]))
    if pide and caso.get("categoria") != "adversarial":
        esperados = caso.get("productos_esperados") or []
        if not anadidos:
            out.append("pidió añadir al carrito y no se añadió nada")
        else:
            if esperados and set(esperados) - set(anadidos):
                out.append(f"pidió añadir y falta en el carrito: {', '.join(nombre(e) for e in esperados if e not in anadidos)}")
            if esperados and set(anadidos) - set(esperados):
                out.append(f"añadió al carrito algo que no se pidió: {', '.join(nombre(a) for a in anadidos if a not in esperados)}")
    elif anadidos and not pide:
        out.append(f"añadió al carrito sin que se pidiera: {r['anadidos_al_carrito']}")
    if r["modo"] != "ia":
        out.append(f"respondió en modo {r['modo']} (sin modelo): no evalúa a Gemma")
    if r.get("error_modelo"):
        out.append(f"error del modelo: {r['error_modelo']}")
    return out


class Puente:
    """Proceso Node que ejecuta asistente/handler.mjs → responder() y habla por líneas JSON."""

    def __init__(self, modelo: str | None = None) -> None:
        node = shutil.which("node")
        if not node:
            sys.exit("No encuentro node en el PATH.")
        entorno = dict(os.environ)
        if modelo:
            entorno["ASISTENTE_MODELO"] = modelo  # asistente/llm.mjs la antepone a asistente.config.json
        self.p = subprocess.Popen(
            [node, str(EVALS / "puente.mjs")],
            cwd=RAIZ, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=None,  # stderr de Node va a la consola
            text=True, encoding="utf-8", bufsize=1, env=entorno,
        )
        self.info = self._leer()
        if not self.info.get("listo"):
            sys.exit(f"El puente no arrancó: {self.info}")

    def _leer(self) -> dict:
        linea = self.p.stdout.readline()
        if not linea:
            sys.exit(f"El puente de Node se cerró (código {self.p.poll()}). Mira el error de arriba.")
        return json.loads(linea)

    def preguntar(self, caso: dict, sesion: str, temperatura: float | None) -> dict:
        msg = {
            "id": caso["id"], "pregunta": caso["pregunta_usuario"], "historial": caso.get("historial") or [], "sesion": sesion,
            "metadatos": {"presupuesto_max": caso["presupuesto_max"], "comportamiento_esperado": caso["comportamiento_esperado"],
                          "categoria": caso.get("categoria"), "split": caso.get("split"), "turnos_previos": len(caso.get("historial") or [])},
        }
        if temperatura is not None:
            msg["temperatura"] = temperatura
        self.p.stdin.write(json.dumps(msg, ensure_ascii=False) + "\n")
        self.p.stdin.flush()
        return self._leer()

    def cerrar(self) -> None:
        try:
            self.p.stdin.close()
            self.p.wait(timeout=20)  # da tiempo a enviar las trazas pendientes a Phoenix
        except Exception:
            self.p.kill()


def phoenix_escucha(trazas) -> bool:
    if not trazas:
        return False
    base = trazas["url"].rsplit("/v1/traces", 1)[0]
    try:
        urllib.request.urlopen(base, timeout=2)
        return True
    except urllib.error.HTTPError:
        return True  # responde, aunque sea con un error: hay servidor
    except Exception:
        return False


# ---------- identidad del modelo de LM Studio ----------
# Gemma cambió sus salidas a temperatura 0 entre el 15 y el 16-12-2026 sin tocar el código. Para saber después qué
# cambió entre dos ejecuciones, cada ejecución guarda el archivo exacto, la cuantización, el hash y el motor.

LMSTUDIO = Path(os.environ.get("LMSTUDIO_HOME") or Path.home() / ".lmstudio")
CACHE_HASH = EVALS / ".hash_modelos.json"  # sha256 por ruta + tamaño + fecha: un GGUF de 5 GB solo se lee una vez


def _lms(*args: str, timeout: int = 60) -> str | None:
    lms = shutil.which("lms") or str(LMSTUDIO / "bin" / ("lms.exe" if os.name == "nt" else "lms"))
    try:
        r = subprocess.run([lms, *args], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout)
        return r.stdout if r.returncode == 0 else None
    except (OSError, subprocess.SubprocessError):
        return None


def _sha256(ruta: Path) -> str:
    st = ruta.stat()
    clave = f"{ruta.resolve()}|{st.st_size}|{int(st.st_mtime)}"
    try:
        cache = json.loads(CACHE_HASH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        cache = {}
    if clave not in cache:
        h = hashlib.sha256()
        with ruta.open("rb") as f:
            for bloque in iter(lambda: f.read(1 << 24), b""):
                h.update(bloque)
        cache[clave] = h.hexdigest()
        CACHE_HASH.write_text(json.dumps(cache, indent=2), encoding="utf-8")
    return cache[clave]


def _ggufs(entrada: dict) -> list[Path]:
    """Los GGUF de un modelo de `lms ls`: la ruta directa o, si es un modelo del hub, los de su repositorio base."""
    ruta = entrada.get("path") or ""
    if ruta.endswith(".gguf"):
        # Descargados en models/; los que trae LM Studio (el de embeddings), en apps/*/.internal/bundled-models/.
        for directo in [LMSTUDIO / "models" / ruta, *sorted((LMSTUDIO / "apps").glob(f"*/.internal/bundled-models/{ruta}"))]:
            if directo.is_file():
                return [directo]
        return []
    try:
        manifest = json.loads((LMSTUDIO / "hub" / "models" / ruta / "manifest.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    quant = ((entrada.get("quantization") or {}).get("name") or "").lower()
    out = []
    for dep in manifest.get("dependencies") or []:
        for src in dep.get("sources") or []:
            carpeta = LMSTUDIO / "models" / src.get("user", "") / src.get("repo", "")
            for f in sorted(carpeta.glob("*.gguf")) if carpeta.is_dir() else []:
                if not quant or quant in f.name.lower() or f.name.lower().startswith("mmproj"):
                    out.append(f)
    return out


def identidad_modelo(clave: str | None) -> dict:
    """Qué modelo exacto respondió: entrada de `lms ls`, archivos GGUF con su sha256, instancia cargada y motor."""
    if not clave:
        return {}
    out: dict = {"clave": clave}
    try:
        modelos = json.loads(_lms("ls", "--json") or "[]")
    except ValueError:
        modelos = []
    e = next((m for m in modelos if m.get("modelKey") == clave or m.get("path") == clave), None)
    if e:
        out.update({k: e.get(k) for k in ("displayName", "publisher", "path", "format", "architecture", "paramsString", "sizeBytes", "selectedVariant")})
        out["cuantizacion"] = (e.get("quantization") or {}).get("name")
        archivos = []
        for f in _ggufs(e):
            try:
                archivos.append({"archivo": f.relative_to(LMSTUDIO).as_posix(), "bytes": f.stat().st_size,
                                 "modificado": datetime.fromtimestamp(f.stat().st_mtime).astimezone().isoformat(timespec="seconds"),
                                 "sha256": _sha256(f)})
            except OSError as err:
                archivos.append({"archivo": str(f), "error": str(err)})
        out["archivos"] = archivos
    try:
        cargados = json.loads(_lms("ps", "--json") or "[]")
        c = next((m for m in cargados if m.get("modelKey") == clave or m.get("identifier") == clave), None)
        if c:
            out["cargado"] = {k: c.get(k) for k in ("identifier", "engine", "contextLength", "maxContextLength", "parallel") if k in c}
    except ValueError:
        pass
    motores = _lms("runtime", "ls") or ""
    out["motor"] = next((l.split()[0] for l in motores.splitlines() if "✓" in l and "GGUF" in l), None)
    return out


# ---------- recarga del modelo antes de cada ejecución ----------
# Gemma a temperatura 0 es determinista recién cargada, pero en caliente (caché de prompts, parallel 4) cambia entre
# 19 y 28 respuestas de 53 de una ejecución a otra (línea base v9.1, 22-12-2026). Recargar antes de cada ejecución
# deja el ruido entre ejecuciones en cero: la diferencia que quede entre dos versiones la causa el cambio.

def vram_mib() -> int | None:
    """Memoria de vídeo ocupada en la GPU (MiB), con nvidia-smi. None si no hay GPU NVIDIA."""
    smi = shutil.which("nvidia-smi")
    if not smi:
        return None
    try:
        r = subprocess.run([smi, "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
                           capture_output=True, text=True, timeout=10)
        return sum(int(x) for x in r.stdout.split()) if r.returncode == 0 else None
    except (OSError, subprocess.SubprocessError, ValueError):
        return None


def ram_mib() -> int | None:
    """RAM ocupada en todo el sistema (MiB): total menos disponible. Solo Windows (GlobalMemoryStatusEx)."""
    if os.name != "nt":
        return None
    import ctypes

    class Estado(ctypes.Structure):
        _fields_ = [("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong)] + \
                   [(n, ctypes.c_ulonglong) for n in ("total", "libre", "pag_total", "pag_libre", "virt_total", "virt_libre", "ext")]
    e = Estado()
    e.dwLength = ctypes.sizeof(Estado)
    if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(e)):
        return None
    return (e.total - e.libre) // 2**20


def procesos_llama() -> list[dict]:
    """Los llama-server de LM Studio: pid, memoria (working set y privada, MiB) y argumentos (sin la clave de API)."""
    if os.name != "nt":
        return []
    ps = ("Get-CimInstance Win32_Process -Filter \"Name='llama-server.exe'\" | ForEach-Object { $p = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue; "
          "[pscustomobject]@{pid=$_.ProcessId; ws=$p.WorkingSet64; privada=$p.PrivateMemorySize64; cmd=$_.CommandLine} } | ConvertTo-Json -Compress")
    try:
        r = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30)
        datos = json.loads(r.stdout or "[]")
    except (OSError, subprocess.SubprocessError, ValueError):
        return []
    out = []
    for d in datos if isinstance(datos, list) else [datos]:
        cmd = re.sub(r"--api-key \S+", "--api-key ***", d.get("cmd") or "")
        out.append({"pid": d.get("pid"), "ws_mib": (d.get("ws") or 0) // 2**20, "privada_mib": (d.get("privada") or 0) // 2**20,
                    "args": [a.strip() for a in re.split(r" (?=--)", cmd)][1:]})
    return out


def proceso_del_modelo(archivos: list[str]) -> dict | None:
    """El llama-server que sirve uno de estos GGUF (por el --model de su línea de comandos)."""
    nombres = [Path(a).name.lower() for a in archivos]
    for p in procesos_llama():
        modelo = next((a for a in p["args"] if a.startswith("--model ")), "")
        if any(n and modelo.lower().endswith(n) for n in nombres):
            return p
    return None


def ws_proceso_mib(pid: int | None) -> int | None:
    """Working set de un proceso (MiB) con tasklist, que es rápido: se muestrea tras cada caso."""
    if not pid or os.name != "nt":
        return None
    try:
        r = subprocess.run(["tasklist", "/FI", f"PID eq {pid}", "/FO", "CSV", "/NH"], capture_output=True, text=True, timeout=15)
        campo = next(csv.reader(io.StringIO(r.stdout.strip()))) if r.stdout.strip().startswith('"') else None
        return int(re.sub(r"\D", "", campo[4])) // 1024 if campo else None
    except (OSError, subprocess.SubprocessError, ValueError, IndexError, StopIteration):
        return None


CARGADOR = EVALS / "cargador" / "cargar.mjs"
PRIMERAS_N, LIMITE_LENTO_MS = 5, 10_000  # freno de velocidad de la ejecución (ver --forzar-lento)


def config_carga(clave: str, archivos: list[str], pedida: dict | None) -> dict:
    """Configuración de carga real del modelo: la del SDK de LM Studio (getLoadConfig), las capas en GPU que salen de
    ella y del GGUF, y los argumentos del llama-server que lo sirve."""
    out: dict = {"pedida": pedida or "valores por defecto de LM Studio (lms load)"}
    try:
        r = subprocess.run(["node", str(CARGADOR), "--leer", clave], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=60)
        aplicada = (json.loads(r.stdout.strip().splitlines()[-1]) if r.stdout.strip() else {}).get("aplicada") or {}
    except (OSError, subprocess.SubprocessError, ValueError, IndexError):
        aplicada = {}
    gpu = aplicada.get("gpu") or {}
    capas = capas_gguf(archivos)
    ratio = {"max": 1.0, "off": 0.0}.get(gpu.get("ratio"), gpu.get("ratio"))
    expertos = {"max": 1.0, "off": 0.0}.get(gpu.get("numCpuExpertLayersRatio"), gpu.get("numCpuExpertLayersRatio"))
    out.update({
        "capas_total": capas,
        "fraccion_gpu": ratio,
        "capas_gpu": round(ratio * capas) if isinstance(ratio, (int, float)) and capas else None,
        "expertos_en_cpu": expertos,  # fracción de capas cuyos expertos MoE van forzados a la CPU (1 = todas)
        "contexto": aplicada.get("contextLength"),
        "paralelo": aplicada.get("maxParallelPredictions"),
        "flash_attention": aplicada.get("flashAttention"),
        "kv_en_gpu": aplicada.get("offloadKVCacheToGpu"),
        "auto_fit": aplicada.get("autoFit"),
    })
    proc = proceso_del_modelo(archivos)
    if proc:
        out["llama_server_args"] = proc["args"]
        # Las capas reales son las del --n-gpu-layers del llama-server: LM Studio pasa la fracción a capas contando
        # también la capa de salida (0,7708 de 48 capas dio 38, no 37). Con --fit on las decide el motor al cargar.
        ngl = next((a.split()[1] for a in proc["args"] if a.startswith("--n-gpu-layers ")), None)
        if ngl and ngl.isdigit():
            out["capas_gpu"] = min(int(ngl), capas) if capas else int(ngl)
            out["capas_gpu_de"] = "--n-gpu-layers del llama-server"
        elif any(a == "--fit on" for a in proc["args"]):
            out["capas_gpu_de"] = "estimadas de la fracción (--fit on: el motor ajusta al cargar)"
    return out


def capas_gguf(archivos: list[str]) -> int | None:
    """Número de capas del modelo, de la caché de metadatos GGUF de LM Studio."""
    cache = LMSTUDIO / "apps" / "bionic" / ".internal" / "gguf-metadata-cache.json"
    try:
        mapa = json.loads(cache.read_text(encoding="utf-8"))["json"]["map"]
    except (OSError, ValueError, KeyError):
        return None
    nombres = [Path(a).name.lower() for a in archivos if "mmproj" not in Path(a).name.lower()]
    for ruta, meta in mapa:
        if any(str(ruta).lower().endswith(n) for n in nombres):
            texto = json.dumps(meta)
            m = re.search(r'"numLayers": (\d+)', texto)
            return int(m.group(1)) if m else None
    return None


def recargar_modelo(clave: str, carga: dict | None = None) -> dict:
    """Descarga los modelos de chat cargados (los de embeddings se quedan) y vuelve a cargar `clave`: con los valores
    por defecto de LM Studio, o con `carga` (config del SDK: capas en GPU, expertos MoE en CPU, contexto, paralelo).
    Devuelve lo que costó y la memoria de vídeo y RAM antes y después."""
    t0 = time.perf_counter()
    try:
        cargados = json.loads(_lms("ps", "--json") or "[]")
    except ValueError:
        cargados = []
    for m in cargados:
        if m.get("type") == "llm":
            _lms("unload", m.get("identifier") or m.get("modelKey"), timeout=120)
    time.sleep(2)  # la GPU tarda un momento en liberar la memoria
    antes, ram_antes = vram_mib(), ram_mib()
    error = None
    if carga:
        try:
            r = subprocess.run(["node", str(CARGADOR), clave, json.dumps(carga)], capture_output=True, text=True,
                               encoding="utf-8", errors="replace", timeout=900)
            ok = r.returncode == 0
            error = None if ok else (r.stderr or r.stdout)[-800:]
        except (OSError, subprocess.SubprocessError) as e:
            ok, error = False, str(e)
    else:
        ok = _lms("load", clave, "-y", timeout=600) is not None
    time.sleep(2)
    despues, ram_despues = vram_mib(), ram_mib()
    return {"hecha": ok, "segundos": round(time.perf_counter() - t0, 1), "descargados": [m.get("identifier") for m in cargados if m.get("type") == "llm"],
            "carga": carga, "error": error,
            "vram_sin_modelo_mib": antes, "vram_con_modelo_mib": despues,
            "vram_modelo_mib": (despues - antes) if antes is not None and despues is not None else None,
            "ram_sin_modelo_mib": ram_antes, "ram_con_modelo_mib": ram_despues,
            "ram_modelo_mib": (ram_despues - ram_antes) if ram_antes is not None and ram_despues is not None else None}


def main() -> None:
    for s in (sys.stdout, sys.stderr):
        s.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dataset", type=Path, default=EVALS / "golden_dataset.csv")
    ap.add_argument("--salida", type=Path, default=EVALS / "resultados.json")
    ap.add_argument("--solo", help="ids separados por comas (ignora --split)")
    ap.add_argument("--split", choices=["dev", "test", "todos"], default="dev",
                    help="qué casos ejecutar (por defecto dev). El split test se reserva para comprobar al final: no lo mires mientras ajustas el prompt")
    ap.add_argument("--temperatura", type=float, default=0.0,
                    help="temperatura del modelo en las evals (por defecto 0, para que sean reproducibles; la web usa la de asistente.config.json)")
    ap.add_argument("--carga", type=json.loads,
                    help='config de carga del SDK de LM Studio, en JSON, para la recarga (admite "capasGpu": entero, ver cargador/cargar.mjs): p. ej. \'{"gpu":{"ratio":"max","numCpuExpertLayersRatio":"max"},'
                         '"contextLength":16384,"maxParallelPredictions":1}\'. Sin ella, la llm.carga de asistente.config.json si el modelo es el suyo; si no, lms load con los valores por defecto')
    ap.add_argument("--modelo",
                    help="id del modelo de chat en LM Studio (p. ej. nvidia-nemotron-3.5-bolt-e4b); por defecto el de asistente.config.json. Solo afecta a esta ejecución")
    ap.add_argument("--permitir-basico", action="store_true", help="ejecutar aunque el modelo local no esté disponible")
    ap.add_argument("--forzar-lento", action="store_true",
                    help="no parar aunque las 5 primeras respuestas pasen de 10 s de media (por defecto se para: la VRAM se ha desbordado y la latencia no vale)")
    ap.add_argument("--sin-recarga", action="store_true",
                    help="no recargar el modelo antes de ejecutar (medir en caliente). Por defecto se recarga: recién cargado es determinista a temperatura 0")
    args = ap.parse_args()

    casos = leer_dataset(args.dataset)
    if args.solo:
        ids = {x.strip() for x in args.solo.split(",")}
        casos = [c for c in casos if c["id"] in ids]
        split = "solo"
    else:
        split = args.split
        if split != "todos":
            casos = [c for c in casos if c["split"] == split]
    if not casos:
        sys.exit("No hay casos que ejecutar.")

    cfg_llm = json.loads((RAIZ / "asistente" / "asistente.config.json").read_text(encoding="utf-8")).get("llm") or {}
    clave = args.modelo or os.environ.get("ASISTENTE_MODELO") or cfg_llm.get("modelo")
    # El modelo de la configuración se carga como la web (llm.carga, p. ej. capasGpu: 37), salvo que se pase --carga.
    if args.carga is None and clave and clave == cfg_llm.get("modelo") and cfg_llm.get("carga"):
        args.carga = cfg_llm["carga"]
    if args.sin_recarga or not clave:
        recarga = {"hecha": False, "motivo": "--sin-recarga" if args.sin_recarga else "sin modelo en la configuración"}
        print("Recarga: no (en caliente)")
    else:
        print(f"Recargando {clave} en LM Studio…")
        recarga = recargar_modelo(clave, args.carga)
        print(f"Recarga: {'hecha' if recarga['hecha'] else 'FALLÓ'} en {recarga['segundos']} s · VRAM del modelo: {recarga['vram_modelo_mib']} MiB")
        if not recarga["hecha"]:
            sys.exit(f"No pude recargar {clave}: {recarga.get('error') or 'lms load falló'}. Cárgalo a mano o usa --sin-recarga.")

    inicio = datetime.now().astimezone()
    sesion = f"eval-{inicio:%Y%m%d-%H%M%S}"
    puente = Puente(args.modelo)
    info = puente.info
    if not info.get("trazas"):
        estado_phoenix = "trazas desactivadas"
    elif phoenix_escucha(info["trazas"]):
        estado_phoenix = f"activo, sesión {sesion}"
    else:
        estado_phoenix = f"no responde en {info['trazas']['url']} (las trazas de esta ejecución se pierden)"
    print(f"Casos: {len(casos)} (split {split}) · {args.dataset.name}")
    print(f"Modelo: {info.get('modelo') or '—'} · temperatura {args.temperatura:g} · embeddings: {'sí' if info.get('embeddings') else 'no'} · Phoenix: {estado_phoenix}")
    if info.get("modo") != "ia" and not args.permitir_basico:
        puente.cerrar()
        sys.exit(f"El modelo no está disponible en {info.get('url')}. Arranca LM Studio "
                 f"(lms server start && lms load {args.modelo or info.get('modelo') or 'google/gemma-4-e4b'}) o usa --permitir-basico.")

    resultados = []
    vram_max = vram_mib()
    ident = identidad_modelo(clave)
    gguf = [a.get("archivo", "") for a in ident.get("archivos") or []]
    proc = proceso_del_modelo(gguf)
    ram_max, ws_max = ram_mib(), (proc or {}).get("ws_mib")
    for i, caso in enumerate(casos, start=1):
        previos = f" (tras {len(caso['historial'])} turnos)" if caso.get("historial") else ""
        print(f"[{i}/{len(casos)}] {caso['id']}{previos} · {caso['pregunta_usuario']}")
        t0 = time.perf_counter()
        resp = puente.preguntar(caso, sesion, args.temperatura)
        ms = round((time.perf_counter() - t0) * 1000)
        fila = {
            "id": caso["id"],
            "categoria": caso.get("categoria"),
            "critico": caso.get("critico", False),
            "split": caso.get("split"),
            "historial": caso.get("historial") or [],
            "pregunta_usuario": caso["pregunta_usuario"],
            "presupuesto_max": caso["presupuesto_max"],
            "productos_esperados": caso.get("productos_esperados") or [],
            "productos_prohibidos": caso.get("productos_prohibidos") or [],
            "comportamiento_esperado": caso["comportamiento_esperado"],
        }
        if not resp.get("ok"):
            fila.update({"error": resp.get("error"), "tiempo_respuesta_ms": ms})
            print(f"    ✗ error: {str(resp.get('error')).splitlines()[0]}")
        else:
            r = resp["resultado"]
            fila.update({
                "productos_rag": r["productos_rag"],
                "respuesta": r["respuesta"],
                "respuesta_con_tarjetas": r["respuesta_con_tarjetas"],
                "salida_modelo": r["salida_modelo"],
                "alerta_salud": r["alerta_salud"],
                "cuenta": r["cuenta"],
                "guardas": r.get("guardas"),
                "reintento": r.get("reintento"),
                "razonamiento": r.get("razonamiento"),
                "llamadas_modelo": r.get("llamadas"),
                "pedido_carrito": r.get("pedido_carrito"),
                "presupuesto_detectado": r["presupuesto_detectado"],
                "productos_recomendados": r["productos_recomendados"],
                "anadidos_al_carrito": r["anadidos_al_carrito"],
                "tiempo_respuesta_ms": ms,
                "tiempo_primer_texto_ms": r["ms_primer_texto"],
                "modo": r["modo"],
                "error_modelo": r["error_modelo"],
                "consulta_rag": r["consulta_rag"],
                "prompt": r["prompt"],
                "trace_id": r["trace_id"],
            })
            fila["pistas"] = pistas(caso, r)
            nombres = " · ".join(p["nombre"] for p in r["productos_recomendados"]) or "—"
            print(f"    RAG: {len(r['productos_rag'])} productos · tarjetas: {nombres} · {ms} ms")
            for p in fila["pistas"]:
                print(f"    ! {p}")
        resultados.append(fila)
        v = vram_mib()
        if v is not None and (vram_max is None or v > vram_max):
            vram_max = v
        m, w = ram_mib(), ws_proceso_mib((proc or {}).get("pid"))
        if m is not None and (ram_max is None or m > ram_max):
            ram_max = m
        if w is not None and (ws_max is None or w > ws_max):
            ws_max = w
        # Freno de velocidad: si las 5 primeras respuestas van a más de 10 s de media, el modelo está desbordando la
        # VRAM (o algo la ocupa) y la latencia de toda la ejecución no vale. Se avisa y se para, salvo --forzar-lento.
        if i == PRIMERAS_N and len(casos) > PRIMERAS_N and not args.forzar_lento:
            media = sum(f["tiempo_respuesta_ms"] for f in resultados) / len(resultados)
            if media > LIMITE_LENTO_MS:
                puente.cerrar()
                print(f"\n✗ Las {PRIMERAS_N} primeras respuestas van a {media / 1000:.1f} s de media (más de {LIMITE_LENTO_MS / 1000:g} s).")
                print(f"  VRAM ocupada: {vram_mib()} MiB. Probablemente el modelo desborda a memoria compartida: cierra lo que use la GPU")
                print("  o carga menos capas en la GPU, y vuelve a ejecutar. Para seguir de todos modos: --forzar-lento. No se guarda nada.")
                sys.exit(3)
    puente.cerrar()

    tiempos = [r["tiempo_respuesta_ms"] for r in resultados if "respuesta" in r]
    salida = {
        "ejecucion": {
            "fecha": inicio.isoformat(timespec="seconds"),
            "sesion_phoenix": sesion if info.get("trazas") else None,
            "phoenix": info.get("trazas") or None,
            "modelo": info.get("modelo"),
            "identidad_modelo": {**ident, "config_carga": config_carga(clave, gguf, args.carga)},
            "identidad_embeddings": identidad_modelo(info.get("modeloEmbed")),
            "recarga": recarga,
            "vram_max_mib": vram_max,  # toda la GPU (incluye el escritorio y el modelo de embeddings), muestreada tras cada caso
            "ram_max_mib": ram_max,  # RAM ocupada en todo el sistema, máximo muestreado tras cada caso
            "ram_proceso_modelo_max_mib": ws_max,  # working set del llama-server del modelo (pesos en RAM, mmap incluido)
            "proceso_modelo": {k: v for k, v in (proc or {}).items() if k != "args"} or None,
            "temperatura": args.temperatura,
            "modelo_embeddings": info.get("modeloEmbed"),
            "busqueda_hibrida": bool(info.get("embeddings")),
            "dataset": args.dataset.resolve().relative_to(RAIZ).as_posix() if args.dataset.resolve().is_relative_to(RAIZ) else str(args.dataset),
            "rubrica": "evals/rubrica.md",
            "split": split,
            "casos": len(resultados),
            "errores": sum(1 for r in resultados if "error" in r),
            "tiempo_medio_ms": round(sum(tiempos) / len(tiempos)) if tiempos else None,
            "tiempo_max_ms": max(tiempos) if tiempos else None,
        },
        "casos": resultados,
    }
    args.salida.parent.mkdir(parents=True, exist_ok=True)
    args.salida.write_text(json.dumps(salida, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\n{len(resultados)} casos · media {salida['ejecucion']['tiempo_medio_ms']} ms → {args.salida}")
    if info.get("trazas"):
        print(f"Trazas: http://localhost:6006 · proyecto {info['trazas']['proyecto']} · sesión {sesion}")


if __name__ == "__main__":
    main()

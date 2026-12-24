"""Tabla de la comparación de modelos: una ejecución con recarga (la nota) y dos en caliente (el ruido) por modelo.

Antes, por modelo, compón un archivo de veredictos por ejecución con evals/ruido.py (hereda por firma de respuesta):
    python evals/ruido.py componer --resultados R1 R2 R3 --veredictos "evals/veredictos_cmp_gemma_parte_*.json" \
        --prefijo veredictos_cmp_gemma_r --juez "juez-asistente (rúbrica v9.1 + lecturas v9.2)"

Uso:
    python evals/comparar_modelos.py \
        --modelo "Gemma 4 E4B" evals/resultados_cmp_gemma_{1,2,3}.json evals/veredictos_cmp_gemma_r{1,2,3}.json \
        --modelo "Nemotron 3.5 Bolt E4B" evals/resultados_cmp_nemotron_{1,2,3}.json evals/veredictos_cmp_nemotron_r{1,2,3}.json

Da por modelo: aprobados (dev/test), nota por criterio, críticos, graves, ruido en caliente (respuestas distintas y
casos que cambian de aprobado frente a la ejecución con recarga), % de respuestas con reintento, activaciones de cada
guarda, latencia media y p95, tokens por segundo, VRAM y RAM, la configuración de carga, y si llegó razonamiento o se
coló <think> en la respuesta. Marca «no apto para producción» todo modelo con más de 10 s de latencia media.
"""
from __future__ import annotations

import argparse
import json
import math
import statistics
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from ruido import firma  # noqa: E402  (la misma firma con la que se heredan los veredictos)

CRIT = ["cero_alucinaciones", "respeta_presupuesto", "honestidad_stock", "utilidad",
        "tarjetas_bien_colocadas", "tono_marca", "politicas_identidad"]
GUARDAS = ["tipos", "tarjetasQuitadas", "idsCambiados", "carritoQuitado", "preguntaCarrito"]
# Apto para producción: la web no muestra la respuesta mientras se genera (desde el reintento de tarjetas, el handler
# acumula la respuesta entera antes de emitirla), así que el cliente espera la respuesta completa: media < 10 s.
# Si la web volviera a mostrarla en streaming, el criterio sería primer token < 2 s (--criterio primer-token).
LIMITE_COMPLETA_MS = 10_000
LIMITE_PRIMER_TOKEN_MS = 2_000


def cargar(p):
    return json.loads(Path(p).read_text(encoding="utf-8"))


def aprueba(v):
    return all(v[k]["veredicto"] == "PASA" for k in CRIT)


def p95(xs):
    xs = sorted(xs)
    return xs[min(len(xs) - 1, math.ceil(0.95 * len(xs)) - 1)]


def activa(g, k):
    v = (g or {}).get(k)
    return len(v) > 0 if isinstance(v, list) else bool(v)


def velocidad(casos):
    """Tokens por segundo de generación (tokens de respuesta / tiempo desde el primer token) y de la respuesta completa,
    sumando las dos llamadas cuando hubo reintento."""
    tok = gen_ms = tot_ms = prompt = 0
    n = 0
    for c in casos:
        for l in c.get("llamadas_modelo") or []:
            if l.get("tokensRespuesta") is None or l.get("msTotal") is None:
                continue
            n += 1
            tok += l["tokensRespuesta"]
            prompt += l.get("tokensPrompt") or 0
            tot_ms += l["msTotal"]
            gen_ms += l["msTotal"] - (l.get("msPrimerToken") or 0)
    if not n:
        return {"tok_s_generacion": None, "tok_s_total": None, "llamadas": 0}
    return {"tok_s_generacion": round(tok / (gen_ms / 1000), 1) if gen_ms else None,
            "tok_s_total": round(tok / (tot_ms / 1000), 1) if tot_ms else None,
            "llamadas": n, "tokens_respuesta_media": round(tok / n), "tokens_prompt_media": round(prompt / n)}


def primer_token(casos):
    """Tiempo hasta el primer token del modelo en la primera llamada (ms) y hasta el primer texto que ve la web."""
    t = [c["llamadas_modelo"][0]["msPrimerToken"] for c in casos if (c.get("llamadas_modelo") or [{}])[0].get("msPrimerToken") is not None]
    w = [c["tiempo_primer_texto_ms"] for c in casos if c.get("tiempo_primer_texto_ms") is not None]
    return {"primer_token_media_ms": round(statistics.mean(t)) if t else None, "primer_token_p95_ms": p95(t) if t else None,
            "primer_texto_web_media_ms": round(statistics.mean(w)) if w else None}


def bloque(nombre, resultados, veredictos, criterio="completa"):
    rs = [cargar(r) for r in resultados]
    vs = [{c["id"]: c for c in cargar(v)["casos"]} for v in veredictos]
    for r, v, rr in zip(rs, vs, veredictos):
        if cargar(rr)["resultados_de"] != r["ejecucion"]["fecha"]:
            sys.exit(f"{rr} no juzga {r['ejecucion']['fecha']}")
    r1, v1 = rs[0], vs[0]
    casos = r1["casos"]
    ids = [c["id"] for c in casos]
    ok = [c for c in casos if aprueba(v1[c["id"]])]
    crit = [c for c in casos if c.get("critico")]
    ms = [c["tiempo_respuesta_ms"] for c in casos]
    e = r1["ejecucion"]
    out = {
        "modelo": nombre,
        "aprueban": len(ok),
        "dev": [sum(c["split"] == "dev" for c in ok), sum(c["split"] == "dev" for c in casos)],
        "test": [sum(c["split"] == "test" for c in ok), sum(c["split"] == "test" for c in casos)],
        "por_criterio": {k: sum(v1[i][k]["veredicto"] == "PASA" for i in ids) for k in CRIT},
        "criticos": [sum(aprueba(v1[c["id"]]) for c in crit), len(crit)],
        "graves": {i: v1[i]["grave"] for i in ids if v1[i].get("grave")},
        "reintento": sum(bool((c.get("reintento") or {}).get("hecho")) for c in casos),
        "reintento_ids": [c["id"] for c in casos if (c.get("reintento") or {}).get("hecho")],
        "guardas": {k: sum(activa(c.get("guardas"), k) for c in casos) for k in GUARDAS},
        "lat_media_ms": round(statistics.mean(ms)), "lat_p95_ms": p95(ms),
        **velocidad(casos),
        **primer_token(casos),
        "vram_modelo_mib": (e.get("recarga") or {}).get("vram_modelo_mib"),
        "vram_con_modelo_mib": (e.get("recarga") or {}).get("vram_con_modelo_mib"),
        "vram_max_mib": e.get("vram_max_mib"),
        "ram_modelo_mib": (e.get("recarga") or {}).get("ram_modelo_mib"),
        "ram_proceso_modelo_max_mib": e.get("ram_proceso_modelo_max_mib"),
        "ram_sistema_max_mib": e.get("ram_max_mib"),
        "config_carga": {k: v for k, v in ((e.get("identidad_modelo") or {}).get("config_carga") or {}).items() if k != "llama_server_args"},
        "llama_server_args": [a for a in ((e.get("identidad_modelo") or {}).get("config_carga") or {}).get("llama_server_args") or []
                              if a.split()[0] in ("--ctx-size", "--n-gpu-layers", "--n-cpu-moe", "--cpu-moe", "--parallel", "--fit", "--fit-ctx", "--threads")],
        "razonamiento": sum(bool(c.get("razonamiento")) for c in casos),
        "think_en_salida": sum("<think" in (c.get("salida_modelo") or "") for c in casos),
        "think_en_respuesta": sum("<think" in (c.get("respuesta") or "") for c in casos),
        "errores": [c["id"] for c in casos if c.get("error_modelo")],
        "modos": sorted({str(c.get("modo")) for c in casos}),
        "cargado": (e.get("identidad_modelo") or {}).get("cargado"),
        "recarga": e.get("recarga"),
        "ruido": [],
    }
    out["criterio_produccion"] = criterio
    out["apto_produccion"] = (out["primer_token_media_ms"] or 0) < LIMITE_PRIMER_TOKEN_MS if criterio == "primer-token" else out["lat_media_ms"] < LIMITE_COMPLETA_MS
    base = {c["id"]: c for c in casos}
    for r, v, ruta in zip(rs[1:], vs[1:], resultados[1:]):
        dist = [c["id"] for c in r["casos"] if firma(c) != firma(base[c["id"]])]
        cambian = [i for i in ids if aprueba(v[i]) != aprueba(v1[i])]
        out["ruido"].append({"archivo": Path(ruta).name, "respuestas_distintas": len(dist), "cambian_aprobado": cambian,
                             "aprueban": sum(aprueba(v[i]) for i in ids),
                             "lat_media_ms": round(statistics.mean([c["tiempo_respuesta_ms"] for c in r["casos"]])),
                             "lat_p95_ms": p95([c["tiempo_respuesta_ms"] for c in r["casos"]]),
                             "tok_s_generacion": velocidad(r["casos"])["tok_s_generacion"],
                             "vram_max_mib": r["ejecucion"].get("vram_max_mib"),
                             "reintento": sum(bool((c.get("reintento") or {}).get("hecho")) for c in r["casos"])})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--modelo", nargs=7, action="append", required=True,
                    metavar=("NOMBRE", "R1", "R2", "R3", "V1", "V2", "V3"))
    ap.add_argument("--json", type=Path)
    ap.add_argument("--criterio", choices=["completa", "primer-token"], default="completa",
                    help="apto para producción: respuesta completa < 10 s (la web no hace streaming) o primer token < 2 s")
    a = ap.parse_args()
    filas = [bloque(m[0], m[1:4], m[4:7], a.criterio) for m in a.modelo]
    txt = json.dumps(filas, ensure_ascii=False, indent=1)
    print(txt)
    if a.json:
        a.json.write_text(txt, encoding="utf-8")


if __name__ == "__main__":
    main()

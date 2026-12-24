// Observabilidad local: envía trazas OpenTelemetry con atributos OpenInference a Arize Phoenix (localhost:6006).
// Es opcional y no puede romper el asistente: si faltan los paquetes de @opentelemetry o se desactiva,
// todas las funciones son no-ops; si Phoenix no está arrancado, los envíos fallan en silencio.
//
// Configuración (asistente.config.json → "trazas", o variables de entorno):
//   activo     ASISTENTE_TRAZAS=0|1                por defecto activo
//   endpoint   PHOENIX_COLLECTOR_ENDPOINT          por defecto http://localhost:6006 (se le añade /v1/traces)
//   proyecto   PHOENIX_PROJECT_NAME                proyecto en Phoenix; por defecto "asistente-compras"
//
// Tramos que se generan por cada pregunta:
//   asistente.chat  (CHAIN)      pregunta → respuesta final, modo, productos recomendados
//     buscar        (RETRIEVER)  consulta → productos recuperados con puntuación, precio y stock
//       embeber     (EMBEDDING)  vector de la consulta (si hay índice de embeddings)
//     llm           (LLM)        mensajes exactos enviados al modelo (prompt) → texto generado

let api = null, tracer = null, proveedor = null, iniciando = null;

export function iniciarTrazas(cfg = {}) {
  iniciando ??= (async () => {
    const env = process.env.ASISTENTE_TRAZAS;
    const activo = env != null ? !/^(0|false|no|off)$/i.test(env) : cfg.activo !== false;
    if (!activo) return false;
    try {
      const [otel, { TracerProvider, BatchSpanProcessor }, { AsyncLocalStorageContextManager }, { OTLPTraceExporter }, { resourceFromAttributes }] = await Promise.all([
        import('@opentelemetry/api'),
        import('@opentelemetry/sdk-trace'),
        import('@opentelemetry/context-async-hooks'),
        import('@opentelemetry/exporter-trace-otlp-proto'),
        import('@opentelemetry/resources'),
      ]);
      const base = (process.env.PHOENIX_COLLECTOR_ENDPOINT || cfg.endpoint || 'http://localhost:6006').replace(/\/$/, '');
      const url = /\/v1\/traces$/.test(base) ? base : `${base}/v1/traces`;
      const proyecto = process.env.PHOENIX_PROJECT_NAME || cfg.proyecto || 'asistente-compras';
      proveedor = new TracerProvider({
        resource: resourceFromAttributes({ 'service.name': 'asistente-compras', 'openinference.project.name': proyecto }),
        spanProcessors: [new BatchSpanProcessor({ exporter: new OTLPTraceExporter({ url }), scheduledDelayMillis: 1000 })],
      });
      otel.context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
      tracer = proveedor.getTracer('asistente-compras');
      api = otel;
      return { url, proyecto };
    } catch (e) {
      console.warn(`[asistente] trazas desactivadas: ${e.message}`);
      return false;
    }
  })();
  return iniciando;
}

export const trazasActivas = () => Boolean(tracer);

// Convierte objetos y listas a lo que admite un atributo OTel (string, número, booleano o lista de strings).
function limpiar(attrs) {
  const out = {};
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null) continue;
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') out[k] = v;
    else if (Array.isArray(v) && v.every((x) => typeof x === 'string')) out[k] = v;
    else out[k] = JSON.stringify(v);
  }
  return out;
}

function envolver(span) {
  return {
    set(attrs) { span?.setAttributes(limpiar(attrs)); },
    error(e) {
      if (!span) return;
      span.recordException(e);
      span.setStatus({ code: api.SpanStatusCode.ERROR, message: String(e?.message || e) });
    },
    fin() { span?.end(); },
    traceId: span ? span.spanContext().traceId : null,
  };
}

const NULO = envolver(null);

// Ejecuta fn(tramo) dentro de un tramo activo: los tramos que se abran dentro cuelgan de él.
export async function tramo(nombre, tipo, fn, attrs = {}) {
  if (!tracer) return fn(NULO);
  return tracer.startActiveSpan(nombre, { attributes: limpiar({ 'openinference.span.kind': tipo, ...attrs }) }, async (span) => {
    const t = envolver(span);
    try {
      return await fn(t);
    } catch (e) {
      t.error(e);
      throw e;
    } finally {
      span.end();
    }
  });
}

// Tramo manual (para generadores en streaming): hijo del tramo activo; hay que llamar a fin().
export function abrirTramo(nombre, tipo, attrs = {}) {
  if (!tracer) return NULO;
  return envolver(tracer.startSpan(nombre, { attributes: limpiar({ 'openinference.span.kind': tipo, ...attrs }) }, api.context.active()));
}

// Atributos OpenInference de una lista de mensajes de chat (prefijo llm.input_messages o llm.output_messages).
export function atributosMensajes(prefijo, mensajes) {
  const out = {};
  mensajes.forEach((m, i) => {
    out[`${prefijo}.${i}.message.role`] = m.role;
    out[`${prefijo}.${i}.message.content`] = m.content;
  });
  return out;
}

// Envía lo pendiente. Llamarlo antes de salir en scripts de corta vida (evals, pruebas).
export async function cerrarTrazas() {
  if (iniciando) await iniciando;
  if (proveedor) { try { await proveedor.forceFlush(); await proveedor.shutdown(); } catch { /* Phoenix apagado */ } }
}

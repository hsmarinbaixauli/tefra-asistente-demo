#!/usr/bin/env node
// Puente entre evals/run_evals.py y la lógica real del asistente (asistente/handler.mjs → responder()):
// misma búsqueda híbrida (RAG), mismo prompt y mismo modelo que la web, pero sin HTTP.
//
// Protocolo por líneas JSON:
//   stdout, al arrancar:  {"listo":true,"modelo":…,"modeloEmbed":…,"embeddings":bool,"modo":"ia"|"basico","trazas":…}
//   stdin, por caso:      {"id":"…","pregunta":"…","historial":[{"rol":"usuario"|"asistente","texto":"…","productos":["id"]}],
//                          "sesion":"…","metadatos":{…},"temperatura":0}
//   El historial son los turnos anteriores a la pregunta, tal como los manda la web a /chat (los productos de un turno
//   del asistente son las tarjetas que mostró, en orden: de ahí salen "el primero", "el segundo"…).
//   stdout, por caso:     {"id":"…","ok":true,"resultado":{…}}  o  {"id":"…","ok":false,"error":"…"}
// Al cerrarse stdin envía las trazas pendientes a Phoenix y sale.
import { createInterface } from 'node:readline';
import { crearAsistente } from '../asistente/handler.mjs';
import { cerrarTrazas, iniciarTrazas } from '../asistente/trazas.mjs';

const salida = process.stdout;
console.log = (...a) => console.error(...a); // stdout queda reservado para el protocolo
const escribir = (o) => salida.write(JSON.stringify(o) + '\n');

const app = await crearAsistente();
const e = await app.llm.estado(true);
const trazas = await iniciarTrazas(app.config.trazas);
escribir({ listo: true, modelo: e.modelo, modeloEmbed: e.modeloEmbed, url: e.url, embeddings: app.buscador.conEmbeddings, modo: e.disponible ? 'ia' : 'basico', trazas });

// Lo mismo que ve el modelo de cada candidato (lineaCandidato en handler.mjs: los 5 primeros atributos, usos y para quién),
// para que el juez pueda comprobar cualquier dato que cite la respuesta.
const ficha = (p) => ({
  id: p.id, nombre: p.nombre, categoria: p.categoria || null, precio: p.precio, stock: p.stock ?? null, resumen: p.resumen || '',
  atributos: Object.fromEntries(Object.entries(p.atributos || {}).slice(0, 5)), usos: p.usos || [], para: p.paraQuien || null,
});
const porId = new Map(app.productos.map((p) => [p.id, p]));
// Mismo saneado que /chat en handler.mjs: rol válido, texto recortado y solo IDs del catálogo.
const turno = (m) => ({
  rol: m?.rol === 'asistente' ? 'asistente' : 'usuario',
  texto: String(m?.texto || '').slice(0, 2000),
  productos: (Array.isArray(m?.productos) ? m.productos : []).map(String).filter((id) => porId.has(id)).slice(0, 6),
});

// Los casos se atienden de uno en uno, en orden: los tiempos no se pisan.
let cola = Promise.resolve();
const lineas = createInterface({ input: process.stdin, crlfDelay: Infinity });
lineas.on('line', (linea) => {
  if (!linea.trim()) return;
  cola = cola.then(async () => {
    let caso;
    try {
      caso = JSON.parse(linea);
      const r = await app.responder({
        mensajes: [...(Array.isArray(caso.historial) ? caso.historial : []).map(turno), { rol: 'usuario', texto: String(caso.pregunta || ''), productos: [] }]
          .filter((m) => m.texto || m.productos.length).slice(-12),
        carrito: [],
        traza: { sesion: caso.sesion, metadatos: { eval_id: caso.id, ...(caso.metadatos || {}) } },
        temperatura: typeof caso.temperatura === 'number' ? caso.temperatura : undefined,
      });
      escribir({
        id: caso.id, ok: true,
        resultado: {
          consulta_rag: r.consulta,
          productos_rag: r.candidatos.map(ficha),
          productos_recomendados: r.productos.map((id) => ficha(porId.get(id))),
          anadidos_al_carrito: r.anadidos,
          prompt: r.prompt,
          presupuesto_detectado: r.presupuestoMax,
          alerta_salud: r.alertaSalud,
          guardas: r.guardas,
          reintento: r.reintento,
          razonamiento: r.razonamiento,
          llamadas: r.llamadas,
          pedido_carrito: r.pedido,
          cuenta: r.cuenta && { n: r.cuenta.n, tipo: r.cuenta.tipo, distintas: r.cuenta.distintas, productos: r.cuenta.elegidos.map((p) => p.id), suma: r.cuenta.suma, cabe: r.cuenta.cabe },
          salida_modelo: r.salidaModelo, // texto crudo del modelo, antes de que el lector recoloque las tarjetas
          respuesta_con_tarjetas: r.conTarjetas.trim(), // las etiquetas [[p:ID]] donde las escribió el modelo
          respuesta: r.texto.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(), // sin los huecos que dejan las etiquetas [[p:…]]
          modo: r.modo,
          error_modelo: r.error,
          ms_total: r.ms,
          ms_primer_texto: r.msPrimerTexto,
          trace_id: r.traceId,
        },
      });
    } catch (err) {
      escribir({ id: caso?.id ?? null, ok: false, error: String(err?.stack || err) });
    }
  });
});
lineas.on('close', async () => {
  await cola;
  await cerrarTrazas();
  process.exit(0);
});

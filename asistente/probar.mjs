#!/usr/bin/env node
// Banco de pruebas del asistente: lanza conversaciones reales contra el modelo local y comprueba
// que no inventa productos ni precios, que respeta el máximo de recomendaciones, que añade al carrito
// cuando se le pide y cuánto tarda. Las conversaciones salen de "pruebas" en asistente.config.json.
//   node asistente/probar.mjs            (sale con código 1 si algo falla)
import http from 'node:http';
import { crearAsistente } from './handler.mjs';
import { unidadesPedidas } from './guardas.mjs';

const app = await crearAsistente();
const { config, productos } = app;
const precios = new Set(productos.map((p) => Number(p.precio).toFixed(2)));
const max = config.maxRecomendaciones || 3;
const pruebas = config.pruebas || [
  { nombre: 'necesidad abierta', turnos: ['Quiero empezar y no sé por dónde'] },
  { nombre: 'presupuesto', turnos: ['Algo por menos de 50 €'] },
  { nombre: 'añadir al carrito', turnos: ['Recomiéndame tu producto más popular', 'Vale, añade el primero al carrito'], esperaAnadir: true },
];

const servidor = http.createServer(async (req, res) => { if (!(await app.manejar(req, res))) res.writeHead(404).end(); });
await new Promise((ok) => servidor.listen(0, ok));
const base = `http://localhost:${servidor.address().port}/api/asistente`;
const estado = await (await fetch(`${base}/config`)).json();
console.log(`Modo: ${estado.modo}${estado.modo === 'ia' ? ` · modelo ${(await app.llm.estado()).modelo}` : ''} · embeddings: ${app.buscador.conEmbeddings ? 'sí' : 'no'}\n`);

let fallos = 0;
for (const prueba of pruebas) {
  const mensajes = [];
  let carrito = [], anadidos = 0;
  console.log(`── ${prueba.nombre}`);
  for (const turno of prueba.turnos) {
    mensajes.push({ rol: 'usuario', texto: turno });
    const t0 = Date.now();
    let primero = null, texto = '', ids = [], modo = '';
    const r = await fetch(`${base}/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mensajes, carrito }) });
    const dec = new TextDecoder(); let buf = '';
    for await (const trozo of r.body) {
      buf += dec.decode(trozo, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const ev = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
        if (ev.t === 'texto') { primero ??= Date.now() - t0; texto += ev.d; }
        if (ev.t === 'producto') ids.push(ev.id);
        if (ev.t === 'anadir') { anadidos++; const l = carrito.find((x) => x.id === ev.id); if (l) l.cantidad += ev.cantidad; else carrito.push({ id: ev.id, cantidad: ev.cantidad }); }
        if (ev.t === 'fin') modo = ev.modo;
      }
    }
    mensajes.push({ rol: 'asistente', texto, productos: ids });
    const problemas = [];
    if (!texto.trim() && !ids.length) problemas.push('respuesta vacía');
    if (ids.length > max) problemas.push(`${ids.length} recomendaciones (máximo ${max})`);
    for (const id of ids) if (!productos.some((p) => p.id === id)) problemas.push(`producto inexistente ${id}`);
    const delUsuario = new Set(mensajes.filter((m) => m.rol === 'usuario').flatMap((m) => (m.texto.match(/\d+(?:[.,]\d+)?/g) || []).map((n) => Number(n.replace(',', '.')).toFixed(2))));
    // Totales: si la conversación habla de N unidades o personas, N × un precio del catálogo también es válido
    // (la misma detección que las líneas de totales de guardas.mjs).
    const n = unidadesPedidas(mensajes.filter((m) => m.rol === 'usuario').map((m) => m.texto))?.n;
    const totales = new Set(n > 1 ? productos.map((p) => (n * Number(p.precio)).toFixed(2)) : []);
    for (const m of texto.matchAll(/(\d+(?:[.,]\d{1,2})?)\s?(?:€|eur|euros)/gi)) {
      const v = Number(m[1].replace(',', '.')).toFixed(2);
      if (!precios.has(v) && !delUsuario.has(v) && !totales.has(v)) problemas.push(`precio que no está en el catálogo: ${m[0]}`);
    }
    if (/\[\[|\]\]|<think>/i.test(texto)) problemas.push('etiquetas sin procesar en el texto');
    console.log(`> ${turno}\n  ${texto.trim().replace(/\s*\n\s*/g, ' / ')}\n  productos: ${ids.map((id) => productos.find((p) => p.id === id)?.nombre).join(' · ') || '—'}  [${modo}, primer texto ${primero ?? '—'} ms, total ${Date.now() - t0} ms]`);
    if (problemas.length) { fallos += problemas.length; console.log(`  ✗ ${problemas.join('; ')}`); }
  }
  if (prueba.esperaAnadir && !anadidos) { fallos++; console.log('  ✗ se pidió añadir al carrito y no añadió nada'); }
  if (prueba.esperaAnadir && anadidos) console.log(`  carrito: ${carrito.map((l) => `${l.cantidad} × ${l.id}`).join(', ')}`);
  console.log();
}
servidor.close();
console.log(fallos ? `${fallos} problema(s).` : 'Todo correcto.');
process.exit(fallos ? 1 : 0);

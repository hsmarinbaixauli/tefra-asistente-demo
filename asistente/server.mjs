#!/usr/bin/env node
// Servidor independiente: la web construida (dist/) + la API del asistente, en un solo proceso.
// Útil para enseñar la demo desde la versión de producción sin Vite.
//   npm run build && node asistente/server.mjs [--puerto 8787] [--estatico dist]
import http from 'node:http';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { brotliCompressSync, gzipSync, constants } from 'node:zlib';
import { join, extname, resolve, sep } from 'node:path';
import { crearAsistente } from './handler.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const puerto = Number(arg('puerto', 8787));
const raiz = resolve(arg('estatico', 'dist'));
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.mp4': 'video/mp4', '.webm': 'video/webm', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };

// El texto se envía comprimido (se comprime una vez y se guarda en memoria). Los ficheros con hash en el nombre
// no cambian nunca; el resto se revalida con su fecha.
const TEXTO = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt']);
const comprimidos = new Map();
function comprimir(fichero, marca, acepta) {
  const tipo = /\bbr\b/.test(acepta) ? 'br' : /\bgzip\b/.test(acepta) ? 'gzip' : null;
  if (!tipo) return null;
  const clave = `${tipo}:${fichero}:${marca}`;
  if (!comprimidos.has(clave)) {
    const crudo = readFileSync(fichero);
    comprimidos.set(clave, tipo === 'br' ? brotliCompressSync(crudo, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }) : gzipSync(crudo));
  }
  return { tipo, cuerpo: comprimidos.get(clave) };
}
const estado = (f) => statSync(f, { throwIfNoEntry: false });

const app = await crearAsistente();
http.createServer(async (req, res) => {
  if (await app.manejar(req, res)) return;
  let ruta;
  try { ruta = decodeURIComponent(new URL(req.url, 'http://local').pathname); } catch { res.writeHead(400).end(); return; }
  let fichero = resolve(join(raiz, ruta));
  if (!fichero.startsWith(raiz + sep) && fichero !== raiz) { res.writeHead(403).end(); return; }
  let info = ruta.includes('\0') ? undefined : estado(fichero);
  if (info?.isDirectory()) { fichero = join(fichero, 'index.html'); info = estado(fichero); }
  if (!info) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('No encontrado'); return; }
  const ext = extname(fichero).toLowerCase(), marca = `${info.size.toString(36)}-${Math.round(info.mtimeMs).toString(36)}`;
  const cabeceras = {
    'content-type': TIPOS[ext] || 'application/octet-stream', etag: `W/"${marca}"`, vary: 'accept-encoding',
    'cache-control': /-[\w-]{8}\.(js|css|woff2)$/.test(fichero) ? 'public, max-age=31536000, immutable' : 'no-cache',
  };
  if (req.headers['if-none-match'] === cabeceras.etag) { res.writeHead(304, cabeceras).end(); return; }
  const c = TEXTO.has(ext) ? comprimir(fichero, marca, req.headers['accept-encoding'] || '') : null;
  if (c) { res.writeHead(200, { ...cabeceras, 'content-encoding': c.tipo, 'content-length': c.cuerpo.length }).end(req.method === 'HEAD' ? undefined : c.cuerpo); return; }
  res.writeHead(200, { ...cabeceras, 'content-length': info.size });
  if (req.method === 'HEAD') { res.end(); return; }
  createReadStream(fichero).on('error', () => res.destroy()).pipe(res);
}).listen(puerto, async () => {
  const e = await app.llm.estado(true);
  console.log(`Demo en http://localhost:${puerto} (sirviendo ${raiz})`);
  console.log(e.disponible ? `Asistente: ${e.modelo}${app.buscador.conEmbeddings ? ' + embeddings' : ''}` : `Asistente en modo básico: no hay modelo en ${e.url}`);
});

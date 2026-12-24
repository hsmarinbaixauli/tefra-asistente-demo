#!/usr/bin/env node
// Servidor independiente: la web construida (dist/) + la API del asistente, en un solo proceso.
// Útil para enseñar la demo desde la versión de producción sin Vite.
//   npm run build && node asistente/server.mjs [--puerto 8787] [--estatico dist]
import http from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { join, extname, resolve, sep } from 'node:path';
import { crearAsistente } from './handler.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const puerto = Number(arg('puerto', 8787));
const raiz = resolve(arg('estatico', 'dist'));
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.mp4': 'video/mp4', '.webm': 'video/webm', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };

const app = await crearAsistente();
http.createServer(async (req, res) => {
  if (await app.manejar(req, res)) return;
  let ruta = decodeURIComponent(new URL(req.url, 'http://local').pathname);
  let fichero = resolve(join(raiz, ruta));
  if (!fichero.startsWith(raiz + sep) && fichero !== raiz) { res.writeHead(403).end(); return; }
  if (existsSync(fichero) && statSync(fichero).isDirectory()) fichero = join(fichero, 'index.html');
  if (!existsSync(fichero)) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('No encontrado'); return; }
  res.writeHead(200, { 'content-type': TIPOS[extname(fichero).toLowerCase()] || 'application/octet-stream' });
  createReadStream(fichero).pipe(res);
}).listen(puerto, async () => {
  const e = await app.llm.estado(true);
  console.log(`Demo en http://localhost:${puerto} (sirviendo ${raiz})`);
  console.log(e.disponible ? `Asistente: ${e.modelo}${app.buscador.conEmbeddings ? ' + embeddings' : ''}` : `Asistente en modo básico: no hay modelo en ${e.url}`);
});

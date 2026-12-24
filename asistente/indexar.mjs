#!/usr/bin/env node
// Calcula los embeddings del catálogo con el modelo local y los guarda en asistente/catalogo.emb.json.
// Vuelve a ejecutarlo cada vez que cambie el catálogo (el asistente avisa si el índice está desfasado).
//   node asistente/indexar.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crearLLM } from './llm.mjs';
import { textoProducto, hashCatalogo, prefijos } from './buscar.mjs';

const dir = dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(readFileSync(join(dir, 'asistente.config.json'), 'utf8'));
const crudo = JSON.parse(readFileSync(join(dir, config.catalogo || 'catalogo.json'), 'utf8'));
const productos = (Array.isArray(crudo) ? crudo : crudo.productos).map((p) => ({ ...p, id: String(p.id) }));
const llm = crearLLM(config.llm);
const e = await llm.estado(true);
if (!e.modeloEmbed) {
  console.error(`No hay modelo de embeddings en ${e.url}.\nEn LM Studio: lms server start && lms load text-embedding-nomic-embed-text-v1.5\nSin índice el asistente funciona igual, solo con búsqueda por palabras.`);
  process.exit(2);
}
const pre = prefijos(e.modeloEmbed).doc;
const vectores = {};
for (let i = 0; i < productos.length; i += 16) {
  const lote = productos.slice(i, i + 16);
  const v = await llm.embeber(lote.map((p) => pre + textoProducto(p)));
  lote.forEach((p, j) => { vectores[p.id] = v[j].map((x) => Math.round(x * 1e5) / 1e5); });
  process.stdout.write(`\r${Math.min(i + 16, productos.length)}/${productos.length}`);
}
writeFileSync(join(dir, 'catalogo.emb.json'), JSON.stringify({ modelo: e.modeloEmbed, hash: hashCatalogo(productos), dim: Object.values(vectores)[0]?.length, vectores }));
console.log(`\nÍndice guardado: ${productos.length} productos con ${e.modeloEmbed}.`);

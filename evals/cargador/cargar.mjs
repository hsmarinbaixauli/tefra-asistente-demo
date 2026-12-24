// Carga un modelo de chat en LM Studio con una configuración explícita y devuelve, en JSON por stdout, lo que el
// servidor aplicó de verdad (getLoadConfig). Lo usa evals/run_evals.py --carga para los modelos que no caben enteros
// en la GPU: `lms load` no deja forzar los expertos MoE a la CPU (gpu.numCpuExpertLayersRatio), el SDK sí.
//
// Uso:
//   node evals/cargador/cargar.mjs <clave> '<json de LLMLoadModelConfig>'   carga y devuelve la config aplicada
//     p. ej. '{"gpu":{"ratio":"max","numCpuExpertLayersRatio":"max"},"contextLength":16384,"maxParallelPredictions":1}'
//   node evals/cargador/cargar.mjs --leer <clave>                           solo lee la config del modelo ya cargado
//   node evals/cargador/cargar.mjs --config asistente/asistente.config.json  carga llm.modelo con llm.carga (npm run modelo)
//
// Capas en la GPU como número entero: «capasGpu»: 37 en la config. LM Studio solo acepta una fracción (gpu.ratio) y la
// pasa a capas contando también la de salida (0,7708 de 48 capas dio 38). El cargador calcula la fracción, carga,
// lee el --n-gpu-layers real del llama-server y, si no coincide, corrige y vuelve a cargar (hasta 3 veces). Si no lo
// consigue, sale con error: nunca se queda con otra cifra de capas sin decirlo.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { LMStudioClient } from '@lmstudio/sdk';

// La API del SDK escucha en un puerto interno que cambia en cada arranque de LM Studio (no en el 1234 del servidor HTTP).
function urlSdk() {
  if (process.env.LMSTUDIO_WS) return process.env.LMSTUDIO_WS;
  try {
    const { host = '127.0.0.1', port } = JSON.parse(readFileSync(join(homedir(), '.lmstudio', 'apps', 'bionic', '.internal', 'http-server.json'), 'utf8'));
    if (port) return `ws://${host}:${port}`;
  } catch { /* sin archivo: el SDK busca solo */ }
  return undefined;
}

// Capas del GGUF (caché de metadatos de LM Studio), por ruta exacta o, antes de cargar, por el nombre del modelo.
function capasGguf({ ruta, clave }) {
  try {
    const mapa = JSON.parse(readFileSync(join(homedir(), '.lmstudio', 'apps', 'bionic', '.internal', 'gguf-metadata-cache.json'), 'utf8')).json.map;
    const norm = (x) => String(x).replaceAll('\\', '/').toLowerCase();
    const nombre = clave && norm(clave.split('/').at(-1));
    const hit = mapa.find(([r]) => !norm(r).includes('mmproj') && (ruta ? norm(r) === norm(ruta) : norm(r).split('/').some((seg) => seg.startsWith(nombre))));
    const n = hit && JSON.stringify(hit[1]).match(/"numLayers":\s*(\d+)/);
    return n ? Number(n[1]) : null;
  } catch { return null; }
}

// El llama-server que sirve un modelo cargado: su --model y su --n-gpu-layers (de la línea de comandos del proceso).
function llamaServers() {
  if (process.platform !== 'win32') return [];
  const ps = "Get-CimInstance Win32_Process -Filter \"Name='llama-server.exe'\" | ForEach-Object { $_.CommandLine } | ConvertTo-Json -Compress";
  try {
    const out = execFileSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8' }).trim();
    const cmds = out ? [JSON.parse(out)].flat() : [];
    return cmds.map((c) => ({ modelo: c.match(/--model\s+("[^"]+"|\S+)/)?.[1]?.replaceAll('"', ''), capas: Number(c.match(/--n-gpu-layers\s+(-?\d+)/)?.[1]) }));
  } catch { return []; }
}

const args = process.argv.slice(2);
const leer = args[0] === '--leer';
let [clave, json = '{}'] = leer ? args.slice(1) : args;
if (args[0] === '--config') {
  const cfg = JSON.parse(readFileSync(args[1], 'utf8')).llm || {};
  clave = cfg.modelo;
  json = JSON.stringify(cfg.carga || {});
  if (!clave) { console.error(`${args[1]} no tiene llm.modelo`); process.exit(2); }
}
if (!clave) {
  console.error("Uso: node cargar.mjs <clave> '<config json>'  |  node cargar.mjs --leer <clave>");
  process.exit(2);
}
const cliente = new LMStudioClient(urlSdk() ? { baseUrl: urlSdk() } : {});
const t0 = Date.now();
let modelo;
if (leer) {
  const cargados = await cliente.llm.listLoaded();
  modelo = cargados.find((m) => m.identifier === clave || m.modelKey === clave);
  if (!modelo) {
    console.log(JSON.stringify({ clave, error: 'no está cargado' }));
    process.exit(0);
  }
} else {
  const { capasGpu, ...config } = JSON.parse(json);
  const descargar = async () => { for (const m of await cliente.llm.listLoaded()) if (m.identifier === clave || m.modelKey === clave) await m.unload(); };
  await descargar();
  let intentos = [], total = capasGguf({ clave });
  if (capasGpu == null) {
    modelo = await cliente.llm.load(clave, { identifier: clave, config, verbose: false });
  } else {
    if (!Number.isInteger(capasGpu) || capasGpu < 0) { console.error(`capasGpu tiene que ser un entero ≥ 0 (es ${capasGpu})`); process.exit(2); }
    const antes = new Set(llamaServers().map((s) => s.modelo));
    let ratio = total ? capasGpu / (total + 1) : 0.5;
    for (let i = 0; i < 3; i++) {
      if (i) await descargar();
      modelo = await cliente.llm.load(clave, { identifier: clave, config: { ...config, gpu: { ...(config.gpu || {}), ratio } }, verbose: false });
      const srv = llamaServers().find((s) => !antes.has(s.modelo)) || llamaServers().find((s) => capasGguf({ ruta: s.modelo }) != null && s.modelo?.toLowerCase().includes(clave.split('/').at(-1).toLowerCase()));
      if (srv?.modelo) total = capasGguf({ ruta: srv.modelo }) ?? total;
      intentos.push({ ratio: Math.round(ratio * 1e6) / 1e6, capasReales: srv?.capas ?? null });
      if (srv?.capas === capasGpu) break;
      if (!total || srv?.capas == null || Number.isNaN(srv.capas)) break;
      ratio = Math.min(1, Math.max(0, ratio + (capasGpu - srv.capas) / (total + 1)));
    }
    const ultimo = intentos.at(-1);
    if (ultimo?.capasReales !== capasGpu) {
      console.error(JSON.stringify({ clave, error: `pedidas ${capasGpu} capas en GPU y el llama-server tiene ${ultimo?.capasReales}`, intentos }));
      process.exit(1);
    }
  }
  var extra = { capasTotal: total, ...(capasGpu != null ? { capasGpu, intentos } : {}) };
}
const { promptTemplate, ...aplicada } = await modelo.getLoadConfig(); // la plantilla de chat ocupa decenas de KB y no es config de carga
console.log(JSON.stringify({ clave, ...(leer ? {} : { pedida: JSON.parse(json), segundos: (Date.now() - t0) / 1000, ...extra }), aplicada }));
process.exit(0);

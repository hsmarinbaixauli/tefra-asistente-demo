import { defineConfig, type Plugin } from 'vite';
import { readFileSync } from 'node:fs';
// @ts-ignore: plugin en JS sin tipos
import asistente from './asistente/vite-plugin.mjs';

type Producto = {
  id: string; nombre: string; categoria: string; precio: number; stock?: number; resumen?: string; imagen?: string;
  linea?: string; atributos?: Record<string, unknown>;
};

const FILTRO: Record<string, string> = {
  'Vino blanco': 'blancos', 'Vino tinto': 'tintos', 'Vino rosado': 'rosados', 'Vino naranja': 'rosados',
  'Vino dulce': 'dulces', Espumoso: 'dulces', Magnum: 'regalo', Lote: 'regalo', Accesorio: 'regalo', 'Suscripción': 'regalo',
  Experiencia: 'experiencias',
};
const eur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
// En tarjetas estrechas, el punto medio no empieza renglón y los adverbios largos pueden partirse («natural-mente»).
const nombre = (p: Producto) => esc(p.nombre).replaceAll(' · ', '\u00a0· ').replace(/(\p{L}{5,})mente\b/gu, '$1\u00admente');
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

function estilo(p: Producto) {
  const a = p.atributos || {};
  const partes = [a.estilo, a.volumen].filter(Boolean) as string[];
  if (p.categoria === 'Experiencia') return [a.duracion, a.precioPor ? `precio por ${a.precioPor}` : ''].filter(Boolean).join(' · ');
  if (p.categoria === 'Lote') return `${a.botellas} botellas · ahorras ${a.ahorro}`;
  if (p.categoria === 'Suscripción') return `${a.botellas} botellas cada trimestre · envío ${a.envio}`;
  if (!partes.length && a.material) return String(a.material);
  return partes.join(' · ');
}

function tarjeta(p: Producto) {
  const agotado = p.stock === 0;
  const pocas = !agotado && p.stock != null && p.stock <= 15;
  return `<li class="vino" data-filtro="${FILTRO[p.categoria] || 'regalo'}" data-id="${p.id}">
  <button class="vino-abrir${p.categoria === 'Experiencia' ? ' es-foto' : ''}" type="button" data-ficha="${p.id}" aria-label="Ver la ficha de ${esc(p.nombre)}">
    <img src="${esc(p.imagen)}" alt="" width="480" height="510" loading="lazy" decoding="async">
  </button>
  <div class="vino-texto">
    <h3 class="vino-nombre">${nombre(p)}</h3>
    <p class="vino-estilo">${esc(estilo(p))}</p>
    <p class="vino-resumen">${esc(p.resumen)}</p>
  </div>
  <div class="vino-pie">
    <p class="vino-precio">${eur.format(p.precio)}${agotado ? ' <span class="vino-aviso">Agotado</span>' : pocas ? ' <span class="vino-aviso">Últimas unidades</span>' : ''}</p>
    <button class="btn btn-anadir" type="button" data-anadir="${p.id}"${agotado ? ' disabled' : ''} aria-label="${agotado ? `${esc(p.nombre)}: agotado` : `Añadir ${esc(p.nombre)} al carrito`}">${agotado ? 'Agotado' : 'Añadir'}</button>
  </div>
</li>`;
}

// Los más pedidos (demo): el orden, el color de cada vino y su botella generada en Gemini.
const TOP = [
  { id: 'zoc-mv', palabra: 'Malvasía', img: 'malvasia', fondo: '#C5E04E', tinta: '#0E0D0C', tono: 'claro', etiqueta: 'El más pedido' },
  { id: 'zoc-ln', palabra: 'Listán', img: 'listan', fondo: '#B02E1F', tinta: '#E8E5E0', tono: 'oscuro', etiqueta: 'El tinto de la casa' },
  { id: 'roc-mv', palabra: 'Rocío', img: 'rocio', fondo: '#BCD8FF', tinta: '#0B1622', tono: 'claro', etiqueta: 'Para la sobremesa' },
];

function topVino(p: Producto, t: (typeof TOP)[number]) {
  const set = (ext: string) => [700, 1095].map((w) => `/assets/top/${t.img}-${w}.${ext} ${w}w`).join(', ');
  const sizes = '(min-width: 900px) 60vw, 92vw';
  return `<li class="top-vino" data-top-vino data-palabra="${t.palabra}" data-fondo="${t.fondo}" data-tinta="${t.tinta}" data-tono="${t.tono}" style="--fondo:${t.fondo};--tinta:${t.tinta};--letras:${t.palabra.length}">
  <div class="top-visual" aria-hidden="true">
    <p class="top-palabra">${t.palabra}</p>
    <picture class="top-botella"><source type="image/avif" srcset="${set('avif')}" sizes="${sizes}"><img src="/assets/top/${t.img}-700.webp" srcset="${set('webp')}" sizes="${sizes}" width="1095" height="315" alt="" loading="lazy" decoding="async"></picture>
  </div>
  <div class="top-ficha">
    <h3 class="top-nombre">${nombre(p)}</h3>
    <p class="top-desc"><strong>${t.etiqueta}.</strong> ${esc(p.resumen)}</p>
    <div class="top-compra">
      <p class="top-precio">${eur.format(p.precio)}</p>
      <button class="btn top-anadir" type="button" data-anadir="${p.id}" aria-label="Añadir ${esc(p.nombre)} al carrito">Añadir</button>
      <button class="top-ver" type="button" data-ficha="${p.id}">Ver ficha</button>
    </div>
  </div>
</li>`;
}
const topPestana = (t: (typeof TOP)[number], i: number) =>
  `<li><button type="button" class="top-pestana" data-top-ir="${i}">${t.palabra}</button></li>`;

// <tefra-foto nombre anchos="800,1400" movil="nombre-m:600,1000" w h alt sizes [prioridad]> → <picture> AVIF + WebP
function foto(attrs: string) {
  const a = (k: string) => attrs.match(new RegExp(`\\b${k}="([^"]*)"`))?.[1];
  const nombre = a('nombre')!, anchos = a('anchos')!.split(','), sizes = a('sizes') || '100vw';
  const prioridad = /\bprioridad\b/.test(attrs);
  const set = (n: string, ws: string[], ext: string) => ws.map((w) => `/assets/fotos/${n}-${w}.${ext} ${w}w`).join(', ');
  const movil = a('movil');
  let fuentesMovil = '';
  if (movil) {
    const [mn, mw] = movil.split(':');
    const ws = mw.split(',');
    fuentesMovil = `<source media="(max-width: 699px)" type="image/avif" srcset="${set(mn, ws, 'avif')}" sizes="100vw" width="800" height="1000">` +
      `<source media="(max-width: 699px)" type="image/webp" srcset="${set(mn, ws, 'webp')}" sizes="100vw" width="800" height="1000">`;
  }
  const medio = anchos[Math.min(1, anchos.length - 1)];
  return `<picture>${fuentesMovil}<source type="image/avif" srcset="${set(nombre, anchos, 'avif')}" sizes="${sizes}">` +
    `<img src="/assets/fotos/${nombre}-${medio}.webp" srcset="${set(nombre, anchos, 'webp')}" sizes="${sizes}" width="${a('w')}" height="${a('h')}" alt="${a('alt') || ''}"` +
    `${prioridad ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async"></picture>`;
}

function tienda(): Plugin {
  return {
    name: 'tefra-tienda',
    transformIndexHtml(html) {
      const { productos } = JSON.parse(readFileSync('asistente/catalogo.json', 'utf8')) as { productos: Producto[] };
      const celdas = productos.map(tarjeta);
      const asistenteCelda = `<li class="vino vino-asistente" data-filtro="todos">
  <h3 class="vino-asistente-titular">¿No sabes cuál?</h3>
  <p>Cuéntale al asistente para qué es el vino y qué te suele gustar. Te propone dos o tres y los añade al carrito.</p>
  <ul class="vino-asistente-preguntas">
    <li><button class="enlace-pregunta" type="button" data-abrir-asistente="Un regalo para alguien que sabe de vino, unos 40 €">Un regalo de unos 40 €</button></li>
    <li><button class="enlace-pregunta" type="button" data-abrir-asistente="¿Qué blanco me llevo para una mariscada?">Blanco para marisco</button></li>
    <li><button class="enlace-pregunta" type="button" data-abrir-asistente="No sé nada de vino, ¿por dónde empiezo?">No sé por dónde empezar</button></li>
  </ul>
</li>`;
      celdas.splice(5, 0, asistenteCelda);
      return html
        .replace('<!--TIENDA-->', celdas.join('\n'))
        .replace('<!--TOP-->', TOP.map((t) => topVino(productos.find((p) => p.id === t.id)!, t)).join('\n'))
        .replace('<!--TOP-PESTANAS-->', TOP.map(topPestana).join('\n'))
        .replaceAll('<!--NUM-->', String(productos.length))
        .replace(/<tefra-foto([^>]*)><\/tefra-foto>/g, (_, attrs: string) => foto(attrs));
    },
  };
}

// Las dos fuentes del primer pantallazo se piden desde el HTML, sin esperar a que el CSS las descubra.
function fuentesPrimero(): Plugin {
  return {
    name: 'tefra-fuentes',
    transformIndexHtml: {
      order: 'post',
      handler(_html, { bundle }) {
        const fuentes = Object.keys(bundle ?? {}).filter((f) => /(anybody|archivo)-latin-.*\.woff2$/.test(f));
        return fuentes.map((f) => ({ tag: 'link', attrs: { rel: 'preload', as: 'font', type: 'font/woff2', href: `/${f}`, crossorigin: '' }, injectTo: 'head' as const }));
      },
    },
  };
}

export default defineConfig({
  plugins: [tienda(), fuentesPrimero(), asistente()],
  server: { port: 4000, strictPort: true },
  preview: { port: 4001, strictPort: true },
  build: { target: 'es2022', assetsInlineLimit: 0, rolldownOptions: { checks: { pluginTimings: false } } },
});

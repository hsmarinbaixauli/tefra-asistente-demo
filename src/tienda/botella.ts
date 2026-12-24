// Ilustraciones de producto dibujadas en SVG (no hay fotos de producto: la marca es de demostración).
// Una botella por línea con su etiqueta propia; los lotes, experiencias y accesorios tienen su objeto.
export type ProductoVisual = { id: string; nombre: string; categoria: string; linea?: string; atributos?: Record<string, unknown> };

const VIDRIO = {
  claro: { cristal: '#c9cfc4', vino: '#d9c27a', brillo: '#ffffff' },
  rosado: { cristal: '#d6cbc4', vino: '#e2a08f', brillo: '#ffffff' },
  naranja: { cristal: '#cfc6b8', vino: '#c98a3c', brillo: '#ffffff' },
  dulce: { cristal: '#cdbf9e', vino: '#b9862f', brillo: '#ffffff' },
  verde: { cristal: '#1f2a1f', vino: '#1a1f19', brillo: '#6f826a' },
};

function vidrio(p: ProductoVisual) {
  const c = p.categoria.toLowerCase();
  if (c.includes('tinto') || p.id.includes('-ln') || p.id === 'bom-ti') return VIDRIO.verde;
  if (c.includes('rosado')) return VIDRIO.rosado;
  if (c.includes('naranja')) return VIDRIO.naranja;
  if (c.includes('dulce')) return VIDRIO.dulce;
  return VIDRIO.claro;
}

// Etiqueta de cada línea: la marca es siempre la misma; el motivo cambia.
function etiqueta(p: ProductoVisual, x: number, y: number, w: number, h: number) {
  const l = (p.linea || '').toLowerCase();
  const corto = p.nombre.split(/ · | 20\d\d/)[0].replace(/^(Zoco|Picón|Hoyo|Rocío) ?/, '').trim();
  const t = (s: string, yy: number, size: number, extra = '') => `<text x="${x + w / 2}" y="${yy}" text-anchor="middle" font-size="${size}" ${extra}>${s}</text>`;
  const marca = `<text x="${x + w / 2}" y="${y + 21}" text-anchor="middle" font-size="14" textLength="${w - 16}" lengthAdjust="spacingAndGlyphs" class="b-marca">TEFRA</text>`;
  const media = (cx: number, cy: number, r: number, color: string, sw = 5) =>
    `<path d="M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round"/>`;
  let fondo = '#e9e4dc', tinta = '#0e0d0c', motivo = '';
  if (l === 'picón') { fondo = '#0e0d0c'; tinta = '#e9e4dc'; motivo = Array.from({ length: 40 }, (_, i) => { const a = Math.sin(i * 12.9898) * 43758.5453, b = Math.sin(i * 78.233) * 12345.678; return `<circle cx="${x + 8 + (a - Math.floor(a)) * (w - 16)}" cy="${y + 34 + (b - Math.floor(b)) * (h - 60)}" r="${0.9 + (i % 3) * 0.7}" fill="#e9e4dc" opacity=".6"/>`; }).join(''); }
  else if (l === 'zoco') { motivo = media(x + w / 2, y + h * 0.62, w * 0.28, '#b4532a', 6) + `<circle cx="${x + w / 2}" cy="${y + h * 0.6}" r="3" fill="#7d9a2c"/>`; }
  else if (l === 'hoyo') { const num = (p.nombre.match(/Hoyo (\d+)/) || [, 'V'])[1]; motivo = `<text x="${x + w / 2}" y="${y + h * 0.72}" text-anchor="middle" font-size="${num!.length > 1 ? 46 : 52}" class="b-num">${num}</text>`; }
  else if (l === 'rocío') { fondo = '#14202c'; tinta = '#e9e4dc'; motivo = Array.from({ length: 9 }, (_, i) => `<circle cx="${x + 18 + (i % 3) * ((w - 36) / 2)}" cy="${y + 44 + Math.floor(i / 3) * 16}" r="2.4" fill="#bcd8ff"/>`).join(''); }
  else if (l === 'lapilli') { fondo = '#c98a3c'; motivo = Array.from({ length: 26 }, (_, i) => { const a = Math.sin(i * 12.9898) * 43758.5453, b = Math.sin(i * 78.233) * 12345.678; return `<circle cx="${x + 10 + (a - Math.floor(a)) * (w - 20)}" cy="${y + 36 + (b - Math.floor(b)) * (h - 62)}" r="${1.6 + (i % 4)}" fill="#0e0d0c"/>`; }).join(''); }
  else if (l === 'bomba') { fondo = '#b4532a'; tinta = '#0e0d0c'; motivo = `<circle cx="${x + w / 2}" cy="${y + h * 0.58}" r="${w * 0.2}" fill="#0e0d0c"/>`; }
  else if (l === 'alisio') { motivo = [0, 1, 2].map((i) => `<path d="M ${x + 14} ${y + 46 + i * 12} q ${w / 4} -8 ${w / 2 - 14} 0 t ${w / 2 - 14} 0" fill="none" stroke="#0e0d0c" stroke-width="2.2"/>`).join(''); }
  else if (l === '1730') { fondo = '#0e0d0c'; tinta = '#e9e4dc'; motivo = `<text x="${x + w / 2}" y="${y + h * 0.7}" text-anchor="middle" font-size="30" class="b-anio" fill="#b4532a">1730</text>`; }
  const nombre = t(esc(corto), y + h - 12, 9.5, `class="b-nombre"${corto.length > 13 ? ` textLength="${w - 12}" lengthAdjust="spacingAndGlyphs"` : ''}`);
  return `<g fill="${tinta}"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fondo}"/>${motivo}${marca}${nombre}</g>`;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

function botellaBordelesa(p: ProductoVisual, cx: number, base: number, escala = 1) {
  const v = vidrio(p);
  const w = 66 * escala, h = 250 * escala, cuello = 20 * escala, hombro = 70 * escala;
  const x0 = cx - w / 2, top = base - h;
  const cuerpo = `M ${cx - cuello / 2} ${top} L ${cx + cuello / 2} ${top} L ${cx + cuello / 2} ${top + 64 * escala} C ${cx + cuello / 2} ${top + hombro} ${x0 + w} ${top + hombro} ${x0 + w} ${top + hombro + 26 * escala} L ${x0 + w} ${base - 6 * escala} Q ${x0 + w} ${base} ${x0 + w - 6 * escala} ${base} L ${x0 + 6 * escala} ${base} Q ${x0} ${base} ${x0} ${base - 6 * escala} L ${x0} ${top + hombro + 26 * escala} C ${x0} ${top + hombro} ${cx - cuello / 2} ${top + hombro} ${cx - cuello / 2} ${top + 64 * escala} Z`;
  const nivel = top + hombro + 30 * escala;
  return `
  <defs><clipPath id="cl-${p.id}-${cx | 0}"><path d="${cuerpo}"/></clipPath></defs>
  <path d="${cuerpo}" fill="${v.cristal}"/>
  <rect x="${x0}" y="${nivel}" width="${w}" height="${base - nivel}" fill="${v.vino}" clip-path="url(#cl-${p.id}-${cx | 0})" opacity=".92"/>
  <rect x="${cx - cuello / 2 - 1}" y="${top - 2}" width="${cuello + 2}" height="${40 * escala}" fill="#0e0d0c"/>
  <rect x="${x0 + w * 0.16}" y="${top + hombro + 20 * escala}" width="${4 * escala}" height="${h * 0.5}" fill="${v.brillo}" opacity=".35"/>
  ${etiqueta(p, x0 + 5 * escala, base - 118 * escala, w - 10 * escala, 96 * escala)}`;
}

function botellaDulce(p: ProductoVisual, cx: number, base: number) {
  const v = vidrio(p);
  const w = 46, h = 250, top = base - h;
  const cuerpo = `M ${cx - 8} ${top} L ${cx + 8} ${top} L ${cx + 8} ${top + 80} C ${cx + 8} ${top + 100} ${cx + w / 2} ${top + 100} ${cx + w / 2} ${top + 120} L ${cx + w / 2} ${base - 4} L ${cx - w / 2} ${base - 4} L ${cx - w / 2} ${top + 120} C ${cx - w / 2} ${top + 100} ${cx - 8} ${top + 100} ${cx - 8} ${top + 80} Z`;
  return `<path d="${cuerpo}" fill="${v.cristal}"/><path d="${cuerpo}" fill="${v.vino}" opacity=".85" transform="translate(0 0)"/>
  <rect x="${cx - 9}" y="${top - 2}" width="18" height="36" fill="#0e0d0c"/>
  ${etiqueta(p, cx - w / 2 + 3, base - 104, w - 6, 84)}`;
}

function botellaEspumoso(p: ProductoVisual, cx: number, base: number) {
  const w = 72, h = 250, top = base - h;
  const cuerpo = `M ${cx - 11} ${top} L ${cx + 11} ${top} L ${cx + 11} ${top + 60} C ${cx + 11} ${top + 110} ${cx + w / 2} ${top + 100} ${cx + w / 2} ${top + 140} L ${cx + w / 2} ${base - 6} Q ${cx + w / 2} ${base} ${cx + w / 2 - 6} ${base} L ${cx - w / 2 + 6} ${base} Q ${cx - w / 2} ${base} ${cx - w / 2} ${base - 6} L ${cx - w / 2} ${top + 140} C ${cx - w / 2} ${top + 100} ${cx - 11} ${top + 110} ${cx - 11} ${top + 60} Z`;
  return `<path d="${cuerpo}" fill="#2a3326"/><path d="M ${cx - 13} ${top - 4} L ${cx + 13} ${top - 4} L ${cx + 15} ${top + 70} L ${cx - 15} ${top + 70} Z" fill="#e9e4dc"/>
  ${etiqueta(p, cx - w / 2 + 6, base - 112, w - 12, 90)}`;
}

function caja(p: ProductoVisual, botellas: ProductoVisual[]) {
  const madera = /madera|hoyos/i.test(p.nombre + (p.atributos ? JSON.stringify(p.atributos) : ''));
  const xs = botellas.length === 2 ? [125, 195] : [95, 160, 225];
  const b = botellas.map((q, i) => (q.categoria === 'Vino dulce' ? botellaDulce(q, xs[i], 300) : q.categoria === 'Espumoso' ? botellaEspumoso(q, xs[i], 300) : botellaBordelesa(q, xs[i], 300, 0.92))).join('');
  return `${b}<rect x="50" y="250" width="220" height="70" fill="${madera ? '#6b4a32' : '#0e0d0c'}"/>
  <text x="160" y="292" text-anchor="middle" font-size="16" class="b-marca" fill="${madera ? '#e9e4dc' : '#e9e4dc'}">TEFRA</text>`;
}

/** Devuelve el SVG del producto (viewBox 320 × 340). */
export function svgProducto(p: ProductoVisual, todos: ProductoVisual[]): string {
  const c = p.categoria;
  let dentro = '';
  if (c === 'Lote') {
    const nombres = (p.atributos?.incluye as string[]) || [];
    const bs = nombres.map((n) => todos.find((q) => q.nombre === n)).filter(Boolean) as ProductoVisual[];
    dentro = caja(p, bs.length ? bs : [p, p, p]);
  } else if (c === 'Magnum') {
    dentro = botellaBordelesa({ ...p, linea: 'Zoco' }, 160, 336, 1.3);
  } else if (c === 'Vino dulce') dentro = `<g transform="translate(160 330) scale(1.22) translate(-160 -330)">${botellaDulce(p, 160, 330)}</g>`;
  else if (c === 'Espumoso') dentro = `<g transform="translate(160 330) scale(1.22) translate(-160 -330)">${botellaEspumoso(p, 160, 330)}</g>`;
  else if (c === 'Experiencia') dentro = experiencia(p);
  else if (c === 'Accesorio') dentro = p.id === 'acc-co' ? copas() : estuche();
  else if (c === 'Suscripción') dentro = club();
  else dentro = botellaBordelesa(p, 160, 330, 1.22);
  return `<svg class="botella" viewBox="0 0 320 340" role="img" aria-label="${esc(p.nombre)}" xmlns="http://www.w3.org/2000/svg">${dentro}</svg>`;
}

function experiencia(p: ProductoVisual) {
  // El hoyo visto desde arriba, con la hora del día de la experiencia en el color.
  const atardecer = /atardecer/i.test(p.nombre), vendimia = /vendimia/i.test(p.nombre);
  const anillo = atardecer ? '#b4532a' : vendimia ? '#7d9a2c' : '#e9e4dc';
  const sol = atardecer ? `<circle cx="250" cy="70" r="26" fill="#b4532a"/>` : vendimia ? `<circle cx="250" cy="70" r="20" fill="#e9e4dc"/>` : '';
  const rings = [118, 92, 66, 40].map((r, i) => `<ellipse cx="160" cy="190" rx="${r}" ry="${r * 0.86}" fill="none" stroke="${anillo}" stroke-width="${i === 0 ? 3 : 1.6}" stroke-dasharray="${i ? '2 5' : ''}" opacity="${1 - i * 0.18}"/>`).join('');
  const zoco = `<path d="M 30 192 A 130 112 0 0 1 290 192" fill="none" stroke="#6d6a64" stroke-width="14" stroke-linecap="round" stroke-dasharray="10 4"/>`;
  return `${sol}${zoco}${rings}<circle cx="160" cy="190" r="10" fill="#7d9a2c"/>`;
}
function copas() {
  const copa = (x: number) => `<path d="M ${x - 34} 80 Q ${x - 40} 170 ${x} 180 Q ${x + 40} 170 ${x + 34} 80 Z" fill="none" stroke="#e9e4dc" stroke-width="3"/><path d="M ${x - 34} 140 Q ${x} 158 ${x + 34} 140 Q ${x + 30} 172 ${x} 178 Q ${x - 30} 172 ${x - 34} 140 Z" fill="#d9c27a" opacity=".85"/><line x1="${x}" y1="180" x2="${x}" y2="290" stroke="#e9e4dc" stroke-width="3"/><line x1="${x - 34}" y1="292" x2="${x + 34}" y2="292" stroke="#e9e4dc" stroke-width="3"/>`;
  return copa(115) + copa(205);
}
function estuche() {
  return `<rect x="110" y="40" width="100" height="270" fill="#6b4a32"/><rect x="110" y="40" width="100" height="40" fill="#5a3d29"/><text x="160" y="190" text-anchor="middle" font-size="16" class="b-marca" fill="#e9e4dc" transform="rotate(-90 160 190)">TEFRA</text>`;
}
function club() {
  const tapa = (x: number) => `<rect x="${x - 10}" y="70" width="20" height="60" fill="#0e0d0c"/><path d="M ${x - 10} 128 L ${x - 28} 170 L ${x + 28} 170 L ${x + 10} 128 Z" fill="#c9cfc4"/>`;
  return `${tapa(110)}${tapa(160)}${tapa(210)}<rect x="60" y="165" width="200" height="140" fill="#0e0d0c" stroke="#e9e4dc" stroke-width="2"/><text x="160" y="232" text-anchor="middle" font-size="18" class="b-marca" fill="#e9e4dc">CLUB</text><text x="160" y="258" text-anchor="middle" font-size="11" class="b-nombre" fill="#e9e4dc">CENIZA</text>`;
}

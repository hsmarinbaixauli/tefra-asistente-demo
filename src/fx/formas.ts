// Formas objetivo de la ceniza. Cada forma es un conjunto de N puntos (x, y en unidades de mundo:
// la altura de la pantalla mide 2, x va de -aspect a +aspect) y un tinte por punto:
// 0 = ceniza, 1 = piedra (zoco), 2 = cepa (verde), 3 = rocío.
export type Forma = Float32Array; // N * 3 (x, y, tinte)

const rnd = mulberry(7301736);
function mulberry(a: number) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = () => (rnd() + rnd() + rnd() - 1.5) / 1.5;

/** Muestrea N puntos de un texto pintado en un canvas (la marca). */
export function formaTexto(n: number, texto: string, fuente: string, aspect: number, alto = 0.62, dx = 0, dy = 0.12): Forma {
  const W = 1400, H = 420;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  let size = 360; g.font = `900 extra-expanded ${size}px ${fuente}`;
  const ancho = g.measureText(texto).width; if (ancho > W * 0.96) { size *= (W * 0.96) / ancho; g.font = `900 extra-expanded ${size}px ${fuente}`; }
  g.fillText(texto, W / 2, H / 2);
  const d = g.getImageData(0, 0, W, H).data;
  const llenos: number[] = [];
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (d[(y * W + x) * 4 + 3] > 128) llenos.push(x, y);
  const out = new Float32Array(n * 3);
  // La marca cabe en el ancho disponible: en móvil se reduce.
  const escala = Math.min(alto / (H / W * 2) , (aspect * 1.7) / 2) ;
  for (let i = 0; i < n; i++) {
    const k = (Math.floor(rnd() * (llenos.length / 2))) * 2;
    const px = (llenos[k] + rnd() * 2) / W - 0.5, py = (llenos[k + 1] + rnd() * 2) / H - 0.5;
    out[i * 3] = px * 2 * escala + dx;
    out[i * 3 + 1] = -py * 2 * escala * (H / W) + dy;
    out[i * 3 + 2] = rnd() < 0.08 ? 1 : 0;
  }
  return out;
}

/** Ceniza suspendida por toda la pantalla (la erupción). */
export function formaNube(n: number, aspect: number): Forma {
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    out[i * 3] = (rnd() * 2 - 1) * aspect * 1.15;
    out[i * 3 + 1] = -1.15 + Math.pow(rnd(), 1.5) * 2.3; // más densa abajo: se ha asentado
    out[i * 3 + 2] = rnd() < 0.12 ? 1 : 0;
  }
  return out;
}

/** El hoyo visto desde arriba: anillos de ceniza más densos en el borde y la cepa en el centro. */
export function formaHoyo(n: number, r = 0.62, cx = 0, cy = 0): Forma {
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = rnd();
    let rr: number, tinte = 0;
    if (u < 0.07) { rr = Math.abs(gauss()) * 0.06 * r / 0.62; tinte = 2; } // cepa
    else if (u < 0.55) { rr = r * (0.94 + gauss() * 0.05); } // borde del cráter
    else { const ring = Math.floor(rnd() * 4) + 1; rr = r * (ring / 5) + gauss() * 0.012; } // curvas de nivel
    const a = rnd() * Math.PI * 2;
    out[i * 3] = cx + Math.cos(a) * rr;
    out[i * 3 + 1] = cy + Math.sin(a) * rr * 0.92;
    out[i * 3 + 2] = tinte;
  }
  return out;
}

/** El zoco: media luna de piedra que abraza el hoyo por el lado del alisio (noreste). */
export function formaZoco(n: number, r = 0.62, cx = 0, cy = 0): Forma {
  const out = new Float32Array(n * 3);
  const inicio = Math.PI * -0.05, arco = Math.PI * 1.1; // de este a oeste por el norte
  for (let i = 0; i < n; i++) {
    const u = rnd();
    let x: number, y: number, tinte = 0;
    if (u < 0.5) { // muro: banda gruesa de piedras
      const a = inicio + rnd() * arco;
      const rr = r * 1.12 + Math.abs(gauss()) * 0.09;
      x = Math.cos(a) * rr; y = Math.sin(a) * rr; tinte = 1;
    } else if (u < 0.56) { const rr = Math.abs(gauss()) * 0.07; const a = rnd() * 6.283; x = Math.cos(a) * rr; y = Math.sin(a) * rr; tinte = 2; }
    else { const a = rnd() * 6.283; const rr = r * (0.3 + rnd() * 0.65); x = Math.cos(a) * rr; y = Math.sin(a) * rr * 0.92; }
    out[i * 3] = cx + x; out[i * 3 + 1] = cy + y; out[i * 3 + 2] = tinte;
  }
  return out;
}

/** El campo: cientos de medias lunas al tresbolillo, como La Geria vista desde arriba.
 *  Devuelve también el centro de cada hoyo, para que la noche pueda dejar el rocío dentro. */
export function formaCampo(n: number, aspect: number, xMin = -Infinity, yMax = Infinity, paso = 0.26): Forma & { centros?: Float32Array } {
  const out = new Float32Array(n * 3) as Forma & { centros?: Float32Array };
  const centros = new Float32Array(n * 2);
  const filas = Math.ceil(2.4 / paso), cols = Math.ceil((aspect * 2.4) / paso);
  const celdas: [number, number][] = [];
  for (let f = 0; f < filas; f++) for (let c = 0; c < cols; c++) {
    const x = (c - cols / 2) * paso + (f % 2 ? paso / 2 : 0) + gauss() * 0.02, y = (f - filas / 2) * paso * 0.82 + gauss() * 0.015;
    if (x > xMin && y < yMax) celdas.push([x, y]);
  }
  for (let i = 0; i < n; i++) {
    const [cx, cy] = celdas[i % celdas.length];
    centros[i * 2] = cx; centros[i * 2 + 1] = cy;
    const r = 0.075 + ((i * 7919) % 13) / 13 * 0.02;
    const u = rnd();
    if (u < 0.78) {
      const a = Math.PI * -0.05 + rnd() * Math.PI * 1.1;
      out[i * 3] = cx + Math.cos(a) * r * (1 + gauss() * 0.06);
      out[i * 3 + 1] = cy + Math.sin(a) * r * (1 + gauss() * 0.06);
      out[i * 3 + 2] = 1;
    } else {
      out[i * 3] = cx + gauss() * 0.015; out[i * 3 + 1] = cy + gauss() * 0.015 - 0.01;
      out[i * 3 + 2] = 2;
    }
  }
  out.centros = centros;
  return out;
}

/** Zona por la que sopla el alisio (la misma que ocupa el campo). */
export type Zona = { x0: number; x1: number; y0: number; y1: number };

/** El alisio: las piedras de los zocos se quedan donde estaban y el resto del campo se vuelve aire húmedo,
 *  en corrientes horizontales que el shader hace correr de derecha a izquierda (viene del noreste). */
export function formaViento(campo: Forma, z: Zona): Forma {
  const n = campo.length / 3, out = new Float32Array(n * 3);
  const corrientes = 11;
  for (let i = 0; i < n; i++) {
    if (campo[i * 3 + 2] === 1 && rnd() < 0.8) { out.set(campo.subarray(i * 3, i * 3 + 3), i * 3); continue; }
    const k = Math.floor(rnd() * corrientes);
    const yBase = z.y0 + (k + 0.5) / corrientes * (z.y1 - z.y0);
    out[i * 3] = z.x0 + rnd() * (z.x1 - z.x0);
    out[i * 3 + 1] = yBase + gauss() * 0.035;
    out[i * 3 + 2] = 3;
  }
  return out;
}

/** El rocío: la humedad cae dentro de cada hoyo y se queda en el picón, alrededor de la cepa. */
export function formaGotas(campo: Forma & { centros?: Float32Array }, viento: Forma): Forma {
  const n = campo.length / 3, out = new Float32Array(n * 3), c = campo.centros!;
  for (let i = 0; i < n; i++) {
    if (viento[i * 3 + 2] !== 3) { out.set(viento.subarray(i * 3, i * 3 + 3), i * 3); continue; }
    // en el centro del hoyo: el shader reparte cada gota por el cuenco y la hace caer hacia la cepa
    const verde = rnd() < 0.18;
    out[i * 3] = c[i * 2] + (verde ? gauss() * 0.012 : 0);
    out[i * 3 + 1] = c[i * 2 + 1] + (verde ? gauss() * 0.012 : 0) - 0.006;
    out[i * 3 + 2] = verde ? 2 : 3;
  }
  return out;
}

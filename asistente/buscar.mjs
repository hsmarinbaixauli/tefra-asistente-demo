// Búsqueda híbrida sobre el catálogo: BM25 (palabras) + embeddings (significado), con el presupuesto
// como filtro blando. Es el "RAG": el modelo solo ve los candidatos que devuelve esta búsqueda.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { tramo } from './trazas.mjs';

// Documentos recuperados en formato OpenInference (los ve Phoenix en la pestaña del tramo RETRIEVER).
function atributosDocumentos(top) {
  const out = {};
  top.forEach(({ p, puntos, lexico, semantico }, i) => {
    const d = `retrieval.documents.${i}.document`;
    out[`${d}.id`] = p.id;
    out[`${d}.score`] = Number(puntos.toFixed(4));
    out[`${d}.content`] = `${p.nombre} | ${p.categoria || ''} | ${p.precio} €${p.stock === 0 ? ' | AGOTADO' : ''}${p.resumen ? ` | ${p.resumen}` : ''}`;
    out[`${d}.metadata`] = JSON.stringify({ precio: p.precio, stock: p.stock ?? null, categoria: p.categoria, bm25: Number(lexico.toFixed(4)), coseno: semantico == null ? null : Number(semantico.toFixed(4)) });
  });
  return out;
}

const VACIAS = new Set(('a al algo algun alguna algunas alguno algunos ante antes asi como con contra cual cuando de del desde donde dos el ella ellas ellos en entre era es esa ese eso esta este esto estos estas fue ha hay la las le les lo los mas me mi mis mucho muy nada ni no nos o os otra otro para pero poco por porque que quien se ser si sin sobre son su sus tambien tan te tengo tiene todo tu tus un una uno unos unas y ya yo ' +
  'quiero quisiera busco buscando necesito cosa favor hola gracias puedes podrias recomiendas recomiendame recomendar ayudame dame algun ' +
  'the and for with an of to in is i my me want need looking').split(/\s+/));

export const normalizar = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const raiz = (t) => (t.length > 4 && t.endsWith('s') ? t.slice(0, -1) : t);
export const tokens = (s) => normalizar(s).split(' ').filter((t) => t.length > 1 && !VACIAS.has(t)).map(raiz);

// Texto de cada producto, con más peso en lo que mejor lo identifica.
export function textoProducto(p) {
  const atributos = Object.entries(p.atributos || {}).map(([k, v]) => `${k} ${Array.isArray(v) ? v.join(' ') : v}`).join('. ');
  return [p.nombre, p.nombre, p.nombre, p.categoria, p.categoria, (p.etiquetas || []).join(' '), (p.usos || []).join('. '), p.paraQuien, p.resumen, p.descripcion, atributos]
    .filter(Boolean).join('. ');
}

export const hashCatalogo = (productos) => createHash('sha1').update(JSON.stringify(productos.map((p) => [p.id, textoProducto(p)]))).digest('hex');

export function rangoPrecio(consulta) {
  const n = normalizar(consulta).replace(/(\d) (\d{3})\b/g, '$1$2');
  const num = (m) => (m ? parseFloat(m[1].replace(',', '.')) : null);
  return {
    max: num(n.match(/(?:menos de|hasta|por debajo de|maximo|max|no mas de|como mucho|como maximo|presupuesto de|presupuesto|sin pasar(?:me|nos|te|se)? de|sin pasar(?:me|nos|te|se)? (?:los|las)|sin superar(?: los| las)?|(?:me |nos |te |se )?pas(?:o|amos|aria|ariamos|e|a) de|que no (?:pase|supere|cueste mas)(?: de| los| las)?|no (?:superior|mayor) a|tope(?: de)?|limite(?: de)?|under|below|less than|up to)\s*(\d+(?:[.,]\d+)?)/)),
    // (?<!no ) evita que "no más de 30" se lea también como mínimo de 30.
    min: num(n.match(/(?:(?<!no )mas de|desde|minimo|por encima de|over|more than)\s*(\d+(?:[.,]\d+)?)/)),
  };
}

// Preguntas cuyo sentido no está en ninguna palabra de las fichas: «¿cuál es vuestro mejor vino?» tiene que encontrar
// «nuestro gran vino» (el 1730) y el emblemático (G41). Se añaden las palabras que sí usan las fichas.
const EXPANSIONES = [
  [/\b(vuestro|tu|su|el) mejor\b|\bmejor vino\b|\bvino estrella\b|\bmas especial\b|\bjoya de la casa\b/, 'gran vino emblematico'],
];
export function expandir(consulta) {
  const n = normalizar(consulta);
  const extra = EXPANSIONES.filter(([re]) => re.test(n)).map(([, e]) => e);
  return extra.length ? `${consulta} ${extra.join(' ')}` : consulta;
}

const coseno = (a, b) => { let p = 0, na = 0, nb = 0; for (let i = 0; i < a.length; i++) { p += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; } return p / (Math.sqrt(na * nb) || 1); };
export const prefijos = (modelo) => (/nomic/i.test(modelo || '') ? { doc: 'search_document: ', consulta: 'search_query: ' } : { doc: '', consulta: '' });

export async function crearBuscador({ productos, dir, llm }) {
  const docs = productos.map((p) => tokens(textoProducto(p)));
  const df = new Map();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) || 0) + 1);
  const N = docs.length, media = docs.reduce((s, d) => s + d.length, 0) / (N || 1);
  const tf = docs.map((d) => { const m = new Map(); for (const t of d) m.set(t, (m.get(t) || 0) + 1); return m; });

  let indice = null;
  const fichero = join(dir, 'catalogo.emb.json');
  if (existsSync(fichero)) {
    const d = JSON.parse(readFileSync(fichero, 'utf8'));
    if (d.hash === hashCatalogo(productos)) indice = d;
    else console.warn('[asistente] El índice de embeddings es de otra versión del catálogo: ejecuta node asistente/indexar.mjs');
  }

  function bm25(q) {
    const k1 = 1.2, b = 0.75;
    return docs.map((d, i) => {
      let s = 0;
      for (const t of q) {
        const f = tf[i].get(t); if (!f) continue;
        const n = df.get(t), idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
        s += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * d.length / media));
      }
      return s;
    });
  }

  function buscar(consulta, { k = 8, signal } = {}) {
    consulta = expandir(consulta);
    return tramo('buscar', 'RETRIEVER', async (t) => {
      const q = tokens(consulta);
      const lexico = bm25(q);
      let semantico = null;
      if (indice && llm) {
        try {
          const [v] = await llm.embeber([prefijos(indice.modelo).consulta + consulta], { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(4000)]) : AbortSignal.timeout(4000), modeloForzado: indice.modelo });
          semantico = productos.map((p) => (indice.vectores[p.id] ? coseno(v, indice.vectores[p.id]) : 0));
        } catch { /* sin embeddings: solo palabras */ }
      }
      const escala = (arr) => { const max = Math.max(...arr), min = Math.min(...arr); return arr.map((x) => (max > min ? (x - min) / (max - min) : 0)); };
      const l = escala(lexico), s = semantico ? escala(semantico) : null;
      const { max, min } = rangoPrecio(consulta);
      const puntuados = productos.map((p, i) => {
        let puntos = s ? 0.4 * l[i] + 0.6 * s[i] : l[i];
        if (max != null && p.precio > max) puntos *= p.precio > max * 1.15 ? 0.15 : 0.6;
        if (min != null && p.precio < min) puntos *= 0.5;
        if (p.stock === 0) puntos *= 0.4;
        return { p, puntos, lexico: lexico[i], semantico: semantico?.[i] ?? null };
      });
      const hayPista = q.length > 0 || s;
      const top = puntuados.filter((x) => hayPista && (x.puntos > 0.05 || x.lexico > 0)).sort((a, b) => b.puntos - a.puntos).slice(0, k);
      t.set({ ...atributosDocumentos(top), metadata: { k, hibrida: Boolean(s), presupuesto_max: max, presupuesto_min: min, tokens: q } });
      return top.map((x) => x.p);
    }, { 'input.value': consulta, 'input.mime_type': 'text/plain' });
  }

  return { buscar, conEmbeddings: Boolean(indice) };
}

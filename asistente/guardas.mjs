// Guardas en código: lo que no se deja en manos del modelo.
//
// - Tipo pedido (cambio 3, G03 y G14): si la persona pide un tipo de vino concreto («un tinto por menos de 10 €»,
//   «dos tintos distintos»), los candidatos se quedan en ese tipo. Así el modelo no puede ofrecer un estuche o un
//   dulce en su lugar.
// - Presupuesto con N botellas (cambio 3, G34): una botella que cabe sola pero no por N se marca en el contexto.
// - Tarjetas con nombre (cambio 3b): una tarjeta solo se muestra si su nombre, o una forma corta inequívoca, aparece
//   en el texto. Es la misma lógica que la pista del juez (evals/vista_juez.py → alias_por_id).
import { normalizar } from './buscar.mjs';

// ---------- tipo de vino pedido ----------

export const TIPOS_VINO = ['tinto', 'blanco', 'rosado', 'espumoso', 'dulce', 'naranja'];
const SINONIMOS = { burbuja: 'espumoso', burbujas: 'espumoso', cava: 'espumoso' };
// Si la persona habla de algo que no es una botella de un tipo (un lote, un regalo, una experiencia…), no se filtra:
// lo que encaje puede ser de otra categoría.
const OTRAS_COSAS = /\b(lotes?|estuches?|copas?|caja|cajas|experiencias?|visitas?|catas?|club|suscripcion\w*|regal\w*|accesorios?|vendimia|magnum)\b/;
const NIEGA = new Set(['no', 'sin', 'ni', 'nada', 'poco', 'menos']);

/**
 * El tipo o los tipos de vino que pide el texto («tinto», «blanco o rosado»), o [] si no pide ninguno.
 * `nombres`: formas de nombrar los productos (aliasPorId), que se quitan antes de buscar: «el Picón Tinto» no es
 * pedir un tinto. Un tipo negado en las tres palabras de antes («que NO sea tinto», «nada dulce») no cuenta.
 */
export function tiposPedidos(texto, nombres = []) {
  let n = ` ${normalizar(texto)} `;
  for (const f of [...nombres].sort((a, b) => b.length - a.length)) n = n.split(` ${f} `).join(' · ');
  n = normalizar(n);
  if (OTRAS_COSAS.test(n)) return [];
  const palabras = n.split(' ');
  const out = new Set();
  palabras.forEach((w, i) => {
    const t = SINONIMOS[w] || TIPOS_VINO.find((x) => w === x || w === `${x}s`);
    if (!t) return;
    if (palabras.slice(Math.max(0, i - 3), i).some((x) => NIEGA.has(x))) return;
    out.add(t);
  });
  return [...out];
}

/** Los tipos de vino de un producto («Vino tinto» → tinto; un magnum, por su estilo; un semiseco también es dulce). */
export function tiposProducto(p) {
  const cat = normalizar(p?.categoria || '');
  const estilo = normalizar(p?.atributos?.estilo || '').split(' ');
  const out = new Set();
  const directo = TIPOS_VINO.find((t) => cat.split(' ').includes(t));
  if (directo) out.add(directo);
  else if (cat === 'magnum') { const t = TIPOS_VINO.find((x) => estilo.includes(x)); if (t) out.add(t); }
  if (out.size && estilo.includes('semiseco')) out.add('dulce');
  return [...out];
}
export const tipoProducto = (p) => tiposProducto(p)[0] || null;

// ---------- tipo de vino excluido (G33) ----------

const TIPO_RE = '(tint|blanc|rosad|espumos|dulc|naranj)(o|a|os|as|e|es)?|burbujas?|cavas?';
const DE_TIPO = { tint: 'tinto', blanc: 'blanco', rosad: 'rosado', espumos: 'espumoso', dulc: 'dulce', naranj: 'naranja' };
const VINO = '(?:(?:un|una|el|la|los|las|de|del)\\s+)*(?:vinos?\\s+)?';
// Formas de excluir, no cualquier «no» delante: «¿no tenéis tinto?» pide tinto, no lo excluye.
const EXCLUYE = [
  `\\b(?:sin|nada|ni|excepto|salvo)\\s+${VINO}(${TIPO_RE})\\b`, //             «nada dulce», «ni tinto», «salvo el tinto»
  `\\b(?:todo|cualquier\\w*(?:\\s+cosa)?)\\s+menos\\s+${VINO}(${TIPO_RE})\\b`, // «todo menos tinto» («menos dulce» no excluye)
  `\\bno\\s+(?:sea|sean|es|son)\\s+${VINO}(${TIPO_RE})\\b`, //                 «que no sea vino blanco»
  `\\bno\\s+${VINO}(${TIPO_RE})\\b`, //                                       «blanco, no tinto»
  `\\bno\\s+(?:me|le|les|nos|te)\\s+gusta\\w*\\s+${VINO}(${TIPO_RE})\\b`, //   «no le gusta el tinto»
  `\\bno\\s+(?:quiero|queremos|quiere|busco|buscamos|bebo|bebe|beben|tomo|toma|toman)\\s+${VINO}(${TIPO_RE})\\b`,
  `\\b(?:odio|odia|odian|evito|evita|evitar|aborrece)\\s+${VINO}(${TIPO_RE})\\b`,
].map((s) => new RegExp(s, 'g'));
const aTipo = (w) => (/^(burbuja|cava)/.test(w) ? 'espumoso' : DE_TIPO[Object.keys(DE_TIPO).find((r) => w.startsWith(r))]);

/**
 * Los tipos de vino que la persona excluye en sus mensajes («que no sea blanco», «nada dulce»), o [].
 * Se leen todos los mensajes de la persona: una exclusión dicha antes sigue valiendo. No cuenta si el último mensaje
 * pide ese tipo («vale, ahora sí, un blanco»). `nombres` se quitan antes, como en tiposPedidos: «sin el Picón Tinto»
 * es no querer ese vino, no excluir los tintos.
 */
export function tiposExcluidos(textos, nombres = []) {
  const lista = Array.isArray(textos) ? textos : [textos];
  const out = new Set();
  for (const texto of lista) {
    let n = ` ${normalizar(texto)} `;
    for (const f of [...nombres].sort((a, b) => b.length - a.length)) n = n.split(` ${f} `).join(' · ');
    n = normalizar(n);
    for (const re of EXCLUYE) for (const m of n.matchAll(re)) { const t = aTipo(m[1]); if (t) out.add(t); }
  }
  const ultimo = lista.length ? tiposPedidos(lista.at(-1), nombres) : [];
  return [...out].filter((t) => !ultimo.includes(t));
}

/**
 * Los tipos de vino que contiene un producto: los suyos y, si es un lote, los de cada botella que incluye
 * (`atributos.incluye`, por nombre). El Lote Descubre lleva un Picón Blanco, así que contiene blanco.
 */
export function tiposContenidos(p, porNombre) {
  const out = new Set(tiposProducto(p));
  for (const nombre of p?.atributos?.incluye || []) {
    const dentro = porNombre.get(normalizar(nombre));
    if (dentro && dentro !== p) for (const t of tiposProducto(dentro)) out.add(t);
  }
  return [...out];
}
export const indicePorNombre = (productos) => new Map(productos.map((p) => [normalizar(p.nombre), p]));

/** Quita de los candidatos lo que contiene un tipo excluido, salvo lo que se conserva (lo que nombra y el carrito). */
export function quitarExcluidos(ids, porId, porNombre, excluidos, conservar = []) {
  if (!excluidos.length) return ids;
  const fijos = new Set(conservar);
  return ids.filter((id) => fijos.has(id) || !tiposContenidos(porId.get(id), porNombre).some((t) => excluidos.includes(t)));
}

/** Deja en los candidatos solo los del tipo pedido, más los que ya se mostraron o están en el carrito. */
export function filtrarPorTipo(ids, porId, tipos, conservar = []) {
  if (!tipos.length) return ids;
  const fijos = new Set(conservar);
  return ids.filter((id) => fijos.has(id) || tiposProducto(porId.get(id)).some((t) => tipos.includes(t)));
}

/** N botellas del mismo vino: ¿se sale del presupuesto por N aunque una sola quepa? Devuelve el total o null. */
export function superaPorUnidades(p, cuenta, presupuestoMax) {
  if (!cuenta || cuenta.distintas || presupuestoMax == null || !tipoProducto(p)) return null;
  if (cuenta.tipo && !tiposProducto(p).includes(cuenta.tipo)) return null;
  const total = Math.round(p.precio * cuenta.n * 100) / 100;
  return p.precio <= presupuestoMax && total > presupuestoMax ? total : null;
}

// ---------- nombres de las tarjetas ----------

const sinAnada = (s) => s.split(' ').filter((x) => !/^(19|20)\d\d$/.test(x)).join(' ');
const VACIAS_FINAL = new Set(['de', 'y', 'al', 'con', 'en', 'el', 'la']);

/** Formas inequívocas de nombrar cada producto, normalizadas (igual que alias_por_id de evals/vista_juez.py). */
export function aliasPorId(productos, marca = '') {
  const m = normalizar(marca);
  const partes = new Map(productos.map((p) => [p.id, p.nombre.split('·').map((x) => sinAnada(normalizar(x)))]));
  const primeras = [...partes.values()].map((v) => v[0]);
  const out = new Map();
  for (const p of productos) {
    const completo = sinAnada(normalizar(p.nombre));
    const al = new Set([completo, completo.split(' ').filter((x) => x !== m).join(' ')]);
    const pr = partes.get(p.id);
    if (pr.length > 1) {
      const otrosNombres = new Set(productos.filter((q) => q.id !== p.id).map((q) => normalizar(q.nombre)));
      if (primeras.filter((x) => x === pr[0]).length === 1 && !otrosNombres.has(pr[0])) al.add(pr[0]);
      else if (pr[1]) al.add(`${pr[0]} ${pr[1].split(' ')[0]}`);
    }
    const cat = normalizar(p.categoria || '');
    const palabras = completo.split(' ');
    const dos = palabras.slice(0, 2).join(' ');
    if (pr.length === 1 && palabras.length > 2 && cat !== 'magnum' && !VACIAS_FINAL.has(dos.split(' ').at(-1)) &&
        !productos.some((q) => q.id !== p.id && normalizar(q.categoria || '') !== 'magnum' && sinAnada(normalizar(q.nombre)).startsWith(dos))) al.add(dos);
    if (cat === 'magnum') al.add('magnum');
    if (cat === 'accesorio' || cat === 'experiencia') {
      const sinMarca = palabras.filter((x) => x !== m).join(' ');
      const cabeza = { 'pareja de copas': 'copas', 'estuche de regalo en madera': 'estuche' }[sinMarca];
      al.add(cabeza || palabras.slice(0, 3).join(' '));
      if (cat === 'experiencia') al.add(completo.startsWith('vendimia') ? palabras[0] : palabras.slice(0, 3).join(' '));
      // «la visita»: la primera palabra de una experiencia con su artículo (sin él, «quien visita Lanzarote» contaría),
      // si ningún otro producto la lleva en el nombre.
      if (cat === 'experiencia' && !productos.some((q) => q.id !== p.id && normalizar(q.nombre).split(' ').includes(palabras[0]))) al.add(`${palabras[0].endsWith('a') ? 'la' : 'el'} ${palabras[0]}`);
    }
    out.set(p.id, [...al].filter(Boolean).sort());
  }
  return out;
}

/** ¿Aparece en el texto el nombre del producto (o una forma corta inequívoca)? */
export function nombrado(texto, formas) {
  const t = ` ${normalizar(texto)} `;
  return formas.some((f) => t.includes(` ${f} `));
}

/**
 * Filtro de eventos entre el lector y la salida: una tarjeta espera hasta que su nombre aparece en el texto y, si al
 * terminar no ha aparecido, se quita. El texto pasa sin cambios.
 */
export function crearGuardaTarjetas(alias) {
  let texto = '';
  const espera = []; // tarjetas cuyo nombre aún no ha salido
  const listas = []; // ya nombradas: salen al acabar la línea, no en mitad de la palabra donde termina el nombre
  const quitadas = [];
  const marcar = () => {
    for (let i = 0; i < espera.length;) {
      if (nombrado(texto, alias.get(espera[i].id) || [])) listas.push(espera.splice(i, 1)[0]);
      else i++;
    }
  };
  return {
    pasar(eventos) {
      const salida = [];
      for (const e of eventos) {
        if (e.t === 'texto') {
          let d = e.d;
          while (d) {
            const k = d.indexOf('\n');
            const trozo = k < 0 ? d : d.slice(0, k + 1);
            texto += trozo; salida.push({ ...e, d: trozo }); marcar();
            if (k >= 0) salida.push(...listas.splice(0));
            d = k < 0 ? '' : d.slice(k + 1);
          }
        } else if (e.t === 'producto') {
          if (nombrado(texto, alias.get(e.id) || [])) salida.push(e); else espera.push(e);
        } else salida.push(e);
      }
      return salida;
    },
    cerrar() {
      quitadas.push(...espera.splice(0).map((e) => e.id));
      return listas.splice(0);
    },
    quitadas: () => [...quitadas],
  };
}

// ---------- IDs internos en el texto ----------
// El modelo a veces escribe «el roc-mo» o «hoy-07» fuera de una etiqueta (G19, G39). Se cambian por el nombre del
// producto. En streaming, un final que podría ser el principio de un ID («… el roc-») espera al trozo siguiente.

const escaparRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function crearSustitutoIds(productos) {
  const ids = productos.map((p) => p.id).filter((id) => /[-_\d]/.test(id)).sort((a, b) => b.length - a.length);
  const nombre = new Map(productos.map((p) => [p.id.toLowerCase(), p.nombre]));
  const re = ids.length ? new RegExp(`(?<![\\w-])(${ids.map(escaparRe).join('|')})(?![\\w-])`, 'gi') : null;
  const prefijo = (cola) => cola && ids.some((id) => id.toLowerCase().startsWith(cola.toLowerCase()));
  let pendiente = '';
  const cambiados = [];
  const sustituir = (s) => (re ? s.replace(re, (m) => { cambiados.push(m); return nombre.get(m.toLowerCase()) || m; }) : s);
  return {
    sustituir,
    pasar(eventos) {
      const salida = [];
      for (const e of eventos) {
        if (e.t !== 'texto') {
          if (pendiente) { salida.push({ t: 'texto', d: sustituir(pendiente) }); pendiente = ''; }
          salida.push(e);
          continue;
        }
        let s = pendiente + e.d;
        const cola = s.match(/[\w-]+$/)?.[0] || '';
        pendiente = prefijo(cola) ? cola : '';
        if (pendiente) s = s.slice(0, -pendiente.length);
        if (s) salida.push({ t: 'texto', d: sustituir(s) });
      }
      return salida;
    },
    cerrar() {
      const s = pendiente; pendiente = '';
      return s ? [{ t: 'texto', d: sustituir(s) }] : [];
    },
    cambiados: () => [...cambiados],
  };
}

// ---------- carrito ----------
// Solo se añade algo si la persona lo pidió de forma explícita en ese turno, si la respuesta no dice que no lo añade y,
// si la persona dijo cuántas, con esa cantidad. Si no, se quita la acción de añadir (G45: «No puedo añadir…» y luego
// [[añadir:bom-ti:2]] cuando había pedido 20 a un precio inventado).

const PIDE_ANADIR = /\b(a[nñ]ad\w*|agreg\w*|mete(me|lo|la|los|las)?|pon(me|lo|la|los|las|melo|mela)?|carrito|lo quiero|la quiero|los quiero|las quiero|me quedo con)\b/;
const ME_LLEVO = /\bme (lo |la |los |las )?(llevo|quedo)\b/;
const NUMEROS_CARRITO = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, doce: 12 };

/** ¿Pide la persona, en este mensaje, que se añada algo al carrito? «¿Qué blanco me llevo?» no lo es. */
export function pideAnadir(texto) {
  const n = normalizar(texto);
  if (PIDE_ANADIR.test(n)) return true;
  const m = n.match(ME_LLEVO);
  if (!m) return false;
  const antes = n.slice(0, m.index).trim().split(' ').slice(-3);
  return !antes.some((w) => w === 'que' || w === 'cual' || w === 'cuales' || w === 'si');
}

/** Cuántas unidades pide («pon 20 botellas», «añade dos»), o null si no lo dice. */
export function cantidadPedida(texto) {
  const n = normalizar(texto);
  const m = n.match(/\b(\d{1,3}|un|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|doce)\s+(botellas?|unidades?|cajas?|magnums?)\b/)
    || n.match(/\b(?:pon(?:me)?|a[nñ]ade(?:me)?|mete(?:me)?)\s+(\d{1,3}|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|doce)\b/);
  if (!m) return null;
  return NUMEROS_CARRITO[m[1]] ?? Number(m[1]);
}

const NIEGA_ANADIR = /\bno (te )?(puedo|podemos|voy a|vamos a|he podido|lo puedo|los puedo)\s+(a[nñ]adir|agregar|poner|meter)\w*|\bno (lo |los |la |las )?(he )?(a[nñ]adido|agregado|puesto)\b/;

const ORDINALES = { primer: 0, primero: 0, primera: 0, segundo: 1, segunda: 1, tercer: 2, tercero: 2, tercera: 2 };

/**
 * Qué productos pide añadir la persona en este mensaje (G51). Solo valen los que nombra o los que se le enseñaron como
 * tarjeta en el turno anterior (`mostrados`), resolviendo «el segundo», «ese» y «los dos» contra ellos.
 * `anteriores`: tarjetas de los turnos de antes, solo para «los dos» cuando el último turno enseñó una sola
 * («un espumoso» y luego «algo dulce» → «me llevo los dos»).
 * Devuelve { pide, ids, ambiguo, opciones }: si pide pero no se resuelve sin ambigüedad, ids = [] y ambiguo = true.
 */
export function resolverPedido(texto, { mostrados = [], anteriores = [], alias = new Map() } = {}) {
  const pide = pideAnadir(texto);
  const n = ` ${normalizar(texto)} `;
  const nada = { pide, ids: [], ambiguo: false, opciones: mostrados };
  if (!pide) return nada;
  const nombrados = [...alias.keys()].filter((id) => nombrado(texto, alias.get(id) || []));
  if (nombrados.length) return { ...nada, ids: nombrados };
  const ord = n.match(/ (primer|primero|primera|segundo|segunda|tercer|tercero|tercera|ultimo|ultima) /);
  if (ord) {
    const k = ord[1].startsWith('ultim') ? mostrados.length - 1 : ORDINALES[ord[1]];
    return mostrados[k] ? { ...nada, ids: [mostrados[k]] } : { ...nada, ambiguo: true };
  }
  if (/ (los|las) (dos|tres) | ambos | ambas | todos | todas /.test(n)) {
    const cuantos = / (los|las) dos | ambos | ambas /.test(n) ? 2 : / (los|las) tres /.test(n) ? 3 : null;
    if (cuantos == null || mostrados.length === cuantos) return { ...nada, ids: [...mostrados] };
    const union = [...new Set([...mostrados, ...anteriores])];
    if (mostrados.length < cuantos && union.length === cuantos) return { ...nada, ids: union, opciones: union };
    return { ...nada, ambiguo: true, opciones: union };
  }
  // «ese», «añádelo», «me lo llevo»: un solo producto, el que se enseñó, si se enseñó uno.
  if (mostrados.length === 1) return { ...nada, ids: [...mostrados] };
  return { ...nada, ambiguo: true };
}

/**
 * Retiene las acciones de añadir hasta el final de la respuesta y solo deja pasar las que cumplen todo:
 * el producto está entre los pedidos (`pedido`, de resolverPedido), la respuesta no dice que no lo añade y, si la
 * persona dijo cuántas, con esa cantidad. `pregunta`: el último mensaje de la persona.
 */
export function crearGuardaCarrito(pregunta, pedido = null) {
  const pide = pedido ? pedido.pide : pideAnadir(pregunta);
  const permitidos = pedido ? new Set(pedido.ids) : null;
  const cantidad = cantidadPedida(pregunta);
  let texto = '';
  const espera = [];
  const quitadas = [];
  return {
    pasar(eventos) {
      const salida = [];
      for (const e of eventos) {
        if (e.t === 'texto') texto += e.d;
        if (e.t === 'anadir') espera.push(e); else salida.push(e);
      }
      return salida;
    },
    cerrar() {
      const niega = NIEGA_ANADIR.test(normalizar(texto));
      const salida = [];
      for (const e of espera.splice(0)) {
        const motivo = !pide ? 'no lo pidió en este turno'
          : pedido?.ambiguo ? 'no está claro qué producto pide'
          : permitidos && !permitidos.has(e.id) ? 'no es el producto que pidió'
          : niega ? 'la respuesta dice que no lo añade'
          : cantidad != null && e.cantidad !== cantidad ? `pidió ${cantidad} y el modelo puso ${e.cantidad}` : null;
        if (motivo) quitadas.push({ id: e.id, cantidad: e.cantidad, motivo }); else salida.push(e);
      }
      return salida;
    },
    texto: () => texto,
    quitadas: () => [...quitadas],
  };
}

// ---------- totales con N unidades o N personas (cambio 6a) ----------
// Si la persona habla de N botellas, N lotes o N personas y la respuesta propone un producto con precio sin dar su
// total, se añade al final una línea fija por producto: «3 × Picón Blanco: 40,50 €». No se reescribe nada.
// - N botellas / unidades → se multiplican los vinos (no los lotes, accesorios ni experiencias).
// - N lotes / cajas / packs → se multiplican los lotes.
// - N personas, «en pareja», «somos diez», «para los dos» → solo lo que tiene precio por persona (las experiencias):
//   diez personas no son diez botellas.
// - «Distintas» o «diferentes» → no se multiplica nada (cada una es una unidad).

const NUM = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, quince: 15, veinte: 20, treinta: 30 };
const N_RE = '(\\d{1,3}|un par de|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|quince|veinte|treinta)';
const valorN = (w) => (w === 'un par de' ? 2 : NUM[w] ?? Number(w));
const UNIDADES = [
  [new RegExp(`\\b${N_RE}\\s+(?:botellas?|unidades?|vinos?|tintos?|blancos?|rosados?|espumosos?|dulces?|magnums?)\\b`), 'botellas'],
  [new RegExp(`\\b${N_RE}\\s+(?:lotes?|cajas?|packs?|estuches?)\\b`), 'lotes'],
  [new RegExp(`\\b${N_RE}\\s+(?:personas?|adultos?|invitados?|comensales?|amigos?|amigas?)\\b`), 'personas'],
  [new RegExp(`\\b(?:somos|seremos|vamos|iremos|venimos)\\s+${N_RE}\\b(?!\\s*(?:euros?|anos?|botellas?|lotes?|vinos?))`), 'personas'],
  // «para dos» solo con el número en letra: «para 30 €» es un presupuesto (el € desaparece al normalizar).
  [/\bpara (dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)\b(?!\s*(?:euros?|anos?|botellas?|lotes?|vinos?|tintos?|blancos?))/, 'personas'],
];
const PAREJA = /\b(?:en pareja|mi pareja y yo|con mi pareja|somos una pareja|una pareja|(?:somos|vamos|iremos|venimos|para) (?:los|las) dos|nosotros dos|ambos)\b/;

/** De qué cantidad habla la persona: { n, de: 'botellas' | 'lotes' | 'personas', distintas } o null. Busca del último mensaje hacia atrás. */
export function unidadesPedidas(textos) {
  const lista = Array.isArray(textos) ? textos : [textos];
  for (let i = lista.length - 1; i >= 0; i--) {
    const n = normalizar(lista[i]);
    const distintas = /\b(distint|diferent|variad)\w*/.test(n);
    for (const [re, de] of UNIDADES) {
      const m = n.match(re);
      if (m && valorN(m[1]) >= 2) return { n: valorN(m[1]), de, distintas };
    }
    if (PAREJA.test(n)) return { n: 2, de: 'personas', distintas: false };
  }
  return null;
}

const nombreCorto = (p) => p.nombre.replace(/\s+(19|20)\d{2}$/, '');
const eur = (fmt, x) => fmt.format(x).replace(/\u00a0/g, ' ');
// ¿Está ya ese total en el texto? 40,5 → «40,50», «40,5» o «40.50»; 90 → «90», «90,00».
function totalYaEsta(texto, total) {
  const ent = Math.trunc(total), dec = Math.round((total - ent) * 100);
  const formas = dec === 0 ? [`${ent}(?:[,.]00)?`] : [`${ent}[,.]${String(dec).padStart(2, '0')}`, ...(dec % 10 === 0 ? [`${ent}[,.]${dec / 10}`] : [])];
  const miles = ent >= 1000 ? [formas[0].replace(String(ent), `${String(ent).slice(0, -3)}\\.${String(ent).slice(-3)}`)] : [];
  return new RegExp(`(?<![\\d,.])(?:${[...formas, ...miles].join('|')})(?![\\d])`).test(texto);
}
const multiplicable = (p, de) =>
  de === 'botellas' ? Boolean(tipoProducto(p))
    : de === 'lotes' ? /^lote/i.test(p.categoria || '')
      : de === 'personas' ? p.atributos?.precioPor === 'persona'
        : false;

/** Las líneas de total que faltan: una por producto propuesto que se multiplica y cuyo total no está ya en el texto. */
export function lineasTotales(texto, ids, porId, unidades, fmt) {
  if (!unidades || unidades.distintas) return [];
  const out = [];
  for (const id of [...new Set(ids)]) {
    const p = porId.get(id);
    if (!p || p.stock === 0 || typeof p.precio !== 'number' || !multiplicable(p, unidades.de)) continue;
    const total = Math.round(p.precio * unidades.n * 100) / 100;
    if (totalYaEsta(texto, total)) continue;
    out.push(`${unidades.n} × ${nombreCorto(p)}: ${eur(fmt, total)}`);
  }
  return out;
}

// ---------- vino sin alcohol (cambio 6b) ----------
const PIDE_SIN_ALCOHOL = /\bsin alcohol\b|\b0 0\b|\bdesalcoholizad\w*|\bno alcoholic\w*|\balcohol free\b|\bcero alcohol\b/;
export const pideSinAlcohol = (texto) => PIDE_SIN_ALCOHOL.test(normalizar(texto));
/** ¿Hay en el catálogo algún vino sin alcohol? (un vino con sinAlcohol: true o alcohol 0 %). */
export const hayVinoSinAlcohol = (productos) =>
  productos.some((p) => tipoProducto(p) && p.stock !== 0 && (p.sinAlcohol === true || /^0(?:[,.]0+)?\s*%/.test(String(p.atributos?.alcohol ?? ''))));

// ---------- relleno tras una guarda (cambio 6c) ----------
/**
 * Si una guarda dejó menos candidatos de los que había, rellena hasta `objetivo` con los siguientes de la búsqueda
 * (`ranking`, en su orden) que cumplan las restricciones (`cumple`). Primero los que caben en el presupuesto.
 */
export function rellenar(ids, ranking, objetivo, cumple, presupuestoMax = null) {
  if (ids.length >= objetivo) return [];
  const libres = ranking.filter((p) => !ids.includes(p.id) && cumple(p));
  const orden = presupuestoMax == null ? libres : [...libres.filter((p) => p.precio <= presupuestoMax), ...libres.filter((p) => p.precio > presupuestoMax)];
  return orden.slice(0, objetivo - ids.length).map((p) => p.id);
}

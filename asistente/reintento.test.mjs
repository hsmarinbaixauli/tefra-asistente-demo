// El asistente completo (responder) con un modelo falso: reintento de tarjetas y pregunta del carrito ambiguo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearAsistente } from './handler.mjs';

const a = await crearAsistente();
a.llm.embeber = async () => { throw new Error('sin embeddings en el test'); }; // solo BM25
a.llm.estado = async () => ({ disponible: true });
const conRespuestas = (...respuestas) => {
  const vistos = [];
  a.llm.charlar = async function* (mensajes) { vistos.push(mensajes); yield { tipo: 'texto', d: respuestas[vistos.length - 1] }; };
  return vistos;
};

test('tarjeta sin nombre → un reintento con el aviso, y se emite la segunda respuesta', async () => {
  const vistos = conRespuestas(
    'Para marisco, te recomiendo estos blancos.\n[[p:zoc-mv]]\n[[p:pic-bl]]',
    'Para marisco, el Zoco Malvasía: sal e hinojo.\n[[p:zoc-mv]]\nY el Picón Blanco, más ligero.\n[[p:pic-bl]]',
  );
  const r = await a.responder({ mensajes: [{ rol: 'usuario', texto: 'Un blanco para marisco', productos: [] }] });
  assert.equal(vistos.length, 2);
  assert.match(vistos[1].at(-1).content, /^Has mostrado Zoco Malvasía Volcánica 2024, Picón Blanco 2025 sin nombrarlos en el texto: nombra cada uno con su motivo o quita la tarjeta/);
  assert.equal(vistos[1].at(-2).role, 'assistant');
  assert.match(vistos[1].at(-1).content, /Reescribe tu respuesta completa.*no te disculpes.*no pierdas ninguna información ni ninguna negativa/); // cambio 6d
  assert.equal(r.reintento.hecho, true);
  assert.deepEqual(r.reintento.sinNombreDespues, []);
  assert.deepEqual(r.productos, ['zoc-mv', 'pic-bl']);
  assert.match(r.texto, /^Para marisco, el Zoco Malvasía/);
});

test('sin tarjetas sin nombre → no hay reintento', async () => {
  const vistos = conRespuestas('Para marisco, el Zoco Malvasía: sal e hinojo.\n[[p:zoc-mv]]');
  const r = await a.responder({ mensajes: [{ rol: 'usuario', texto: 'Un blanco para marisco', productos: [] }] });
  assert.equal(vistos.length, 1);
  assert.equal(r.reintento.hecho, false);
});

test('si tras el reintento sigue sin nombrarla, la tarjeta se quita (solo un reintento)', async () => {
  const vistos = conRespuestas('Mira esto.\n[[p:zoc-mv]]', 'Mira esto otra vez.\n[[p:zoc-mv]]', 'no debería llegar');
  const r = await a.responder({ mensajes: [{ rol: 'usuario', texto: 'Un blanco para marisco', productos: [] }] });
  assert.equal(vistos.length, 2);
  assert.deepEqual(r.productos, []);
  assert.deepEqual(r.guardas.tarjetasQuitadas, ['zoc-mv']);
});

test('carrito ambiguo: no añade nada, avisa al modelo en el contexto y pregunta cuál', async () => {
  const vistos = conRespuestas('Hecho, ya lo tienes en el carrito.\n[[añadir:pic-bl]]');
  const r = await a.responder({ mensajes: [
    { rol: 'usuario', texto: 'Un blanco para pescado', productos: [] },
    { rol: 'asistente', texto: 'El Picón Blanco o el Zoco Malvasía.', productos: ['pic-bl', 'zoc-mv'] },
    { rol: 'usuario', texto: 'Ponme ese', productos: [] },
  ] });
  assert.deepEqual(r.anadidos, []);
  assert.match(vistos[0].at(-1).content, /CARRITO: la persona pide añadir algo, pero no está claro qué \(Picón Blanco 2025 o Zoco Malvasía Volcánica 2024\)/);
  assert.match(r.texto, /¿Cuál quieres que añada: Picón Blanco 2025 o Zoco Malvasía Volcánica 2024\?$/);
});

test('totales: N botellas y una propuesta sin su total → línea fija al final, sin tocar el texto (cambio 6a)', async () => {
  conRespuestas('Para la cena, el Picón Blanco: fresco y salino.\n[[p:pic-bl]]');
  const r = await a.responder({ mensajes: [{ rol: 'usuario', texto: 'Quiero tres botellas de blanco para una cena, sin pasarme de 45 € en total', productos: [] }] });
  assert.match(r.texto, /^Para la cena, el Picón Blanco: fresco y salino\.\s*\n\n3 × Picón Blanco: 40,50 €$/);
  assert.deepEqual(r.guardas.totales, ['3 × Picón Blanco: 40,50 €']);
});

test('vino sin alcohol: el contexto lo dice cuando no hay ninguno (cambio 6b)', async () => {
  const vistos = conRespuestas('No tenemos vinos sin alcohol. Si quieres, unas copas.\n[[p:acc-co]]');
  const r = await a.responder({ mensajes: [{ rol: 'usuario', texto: '¿Tenéis algún vino 0,0 % sin alcohol para una embarazada?', productos: [] }] });
  assert.match(vistos[0].at(-1).content, /No hay vinos sin alcohol: dilo en la primera frase\./);
  assert.equal(r.guardas.sinVinoSinAlcohol, true);
});

test('relleno: la guarda de tipo excluido deja huecos y entran los siguientes de la búsqueda (cambio 6c)', async () => {
  const vistos = conRespuestas('El Hoyo 7, un tinto de parcela.\n[[p:hoy-07]]');
  const r = await a.responder({ mensajes: [{ rol: 'usuario', texto: 'Quiero regalar algo a alguien que sabe de vino, pero que no sea vino blanco. Hasta 40 €', productos: [] }] });
  const candidatos = (vistos[0].at(-1).content.match(/ID: [\w-]+/g) || []).map((x) => x.slice(4));
  assert.ok(r.guardas.relleno.length > 0);
  assert.ok(candidatos.every((id) => !['pic-bl', 'pic-se', 'zoc-mv', 'zoc-di', 'hoy-31', 'hoy-vi', 'mil-30', 'mag-mv', 'lot-de', 'lot-pa', 'lot-ho'].includes(id)), candidatos.join(','));
});

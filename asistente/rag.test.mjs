// Tests del cambio 4 (RAG y código): node --test asistente/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cuentaVarias } from './handler.mjs';
import { rangoPrecio, expandir } from './buscar.mjs';

const productos = JSON.parse(readFileSync(new URL('./catalogo.json', import.meta.url), 'utf8')).productos;
const porId = new Map(productos.map((p) => [p.id, p]));

test('presupuesto: «¿me paso de 40 €?» es un tope de 40 (G52)', () => {
  assert.equal(rangoPrecio('¿Y si llevo dos botellas de ese, me paso de 40 €?').max, 40);
  assert.equal(rangoPrecio('sin pasarme de 30 € en total').max, 30);
  assert.equal(rangoPrecio('Quiero un tinto para un asado, hasta 25 €').max, 25);
  assert.equal(rangoPrecio('un tinto para un asado').max, null);
});

test('cuenta con «ese»: dos botellas del producto mostrado antes, no del más barato (G52)', () => {
  const c = cuentaVarias('¿Y si llevo dos botellas de ese, me paso de 40 €?', productos, 40, [porId.get('zoc-ln')]);
  assert.equal(c.referido, true);
  assert.deepEqual(c.elegidos.map((p) => p.id), ['zoc-ln', 'zoc-ln']);
  assert.equal(c.suma, 45.8);
  assert.equal(c.cabe, false);
  // «del segundo»: el segundo de lo mostrado
  const d = cuentaVarias('pon tres botellas del segundo', productos, 100, [porId.get('pic-ti'), porId.get('zoc-ln')]);
  assert.equal(d.elegidos[0].id, 'zoc-ln');
});

test('cuenta sin referencia: igual que antes (G14, G34), y «esta cena» no es una referencia', () => {
  const g14 = cuentaVarias('Quiero comprar dos botellas distintas de tinto sin pasarme de 30 € en total', productos, 30);
  assert.deepEqual(g14.elegidos.map((p) => p.id), ['pic-ti', 'zoc-ln']);
  const g34 = cuentaVarias('Quiero tres botellas de blanco para esta cena, sin pasarme de 45 €', productos, 45, [porId.get('zoc-mv')]);
  assert.equal(g34.referido, undefined);
  assert.deepEqual(g34.elegidos.map((p) => p.id), ['pic-bl', 'pic-bl', 'pic-bl']);
});

test('«el mejor vino» busca también el gran vino de la casa (G41)', () => {
  assert.match(expandir('¿Cuál es vuestro mejor vino?'), /gran vino emblematico$/);
  assert.equal(expandir('Un tinto para un asado'), 'Un tinto para un asado');
});

// Pruebas de la web en un navegador de verdad: diseño, puntos, filtros, botellas, carrito y servidor.
//   npm run test:web             compila, levanta la web y la prueba
//   WEB_URL=http://… node --test pruebas/web.test.mjs    prueba una web que ya está en marcha
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const PUERTO = 4173;
const URL_WEB = process.env.WEB_URL || `http://localhost:${PUERTO}/`;
const TAMANOS = [[320, 568], [390, 844], [768, 1024], [844, 390], [1280, 640], [1440, 900]];
let navegador, servidor;

before(async () => {
  if (!process.env.WEB_URL) {
    servidor = spawn(process.execPath, ['asistente/server.mjs', '--puerto', String(PUERTO)], { stdio: 'ignore' });
    for (let i = 0; ; i++) {
      try { if ((await fetch(URL_WEB)).ok) break; } catch { /* aún arrancando */ }
      if (i > 60) throw new Error('el servidor no arranca: ¿has compilado con npm run build?');
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  navegador = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
});
after(async () => { await navegador?.close(); servidor?.kill(); });

async function abrir(w = 1440, h = 900, antes) {
  const contexto = await navegador.newContext({ viewport: { width: w, height: h }, hasTouch: w < 900 });
  const p = await contexto.newPage();
  p.errores = [];
  p.on('pageerror', (e) => p.errores.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') p.errores.push(m.text()); });
  await antes?.(p);
  await p.goto(URL_WEB);
  await p.waitForFunction(() => document.documentElement.classList.contains('js-escenas'), null, { timeout: 15000 });
  await p.waitForTimeout(1200);
  return p;
}
const bajarA = async (p, sel, extra = 0) => {
  await p.evaluate(([s, d]) => window.scrollTo(0, document.querySelector(s).getBoundingClientRect().top + scrollY + d), [sel, extra]);
  await p.waitForTimeout(1600);
};
const enElCarrito = (p) => p.evaluate(() => document.querySelector('[data-contador]').textContent.trim());

/** Graba en cada fotograma cuántas parejas de tarjetas visibles se pisan. */
const grabarTarjetas = (p) => p.evaluate(() => {
  window.__pisadas = [];
  const mirar = () => {
    const v = [...document.querySelectorAll('.vino')].map((e) => ({ r: e.getBoundingClientRect(), o: +getComputedStyle(e).opacity }))
      .filter(({ r, o }) => o > 0.15 && r.width && r.top < innerHeight && r.bottom > 0);
    let n = 0;
    v.forEach((a, i) => v.slice(i + 1).forEach((b) => {
      if (Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 20 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 20) n++;
    }));
    window.__pisadas.push(n);
    requestAnimationFrame(mirar);
  };
  mirar();
});

for (const [w, h] of TAMANOS) {
  test(`diseño ${w}×${h}: nada se sale, nada salta y todo aparece`, async () => {
    const p = await abrir(w, h, (q) => q.addInitScript(() => {
      window.__cls = 0;
      new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (!e.hadRecentInput) window.__cls += e.value; })).observe({ type: 'layout-shift', buffered: true });
    }));
    const fuera = new Set();
    const alto = await p.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y < alto; y += h * 0.8) {
      await p.evaluate((v) => window.scrollTo(0, v), y);
      await p.waitForTimeout(350);
      (await p.evaluate(() => {
        const ancho = document.documentElement.clientWidth, mal = [];
        for (const e of document.querySelectorAll('h1,h2,h3,p,a,button,figcaption,.anio-cifra')) {
          if (e.closest('dialog,.oculto,.saltar,.marquesina,[aria-hidden="true"]:not(.anio-cifra)')) continue;
          const r = document.createRange(); r.selectNodeContents(e);
          const q = r.getBoundingClientRect();
          if (q.width && q.bottom > 0 && q.top < innerHeight && (q.left < -1 || q.right > ancho + 1)) mal.push(e.textContent.trim().slice(0, 40));
        }
        return mal;
      })).forEach((x) => fuera.add(x));
    }
    await p.waitForTimeout(1500);
    const r = await p.evaluate(() => ({
      cls: window.__cls, sobra: document.documentElement.scrollWidth - innerWidth,
      ocultos: [...document.querySelectorAll('[data-entrar]')].filter((e) => +getComputedStyle(e).opacity < 0.9).length,
    }));
    assert.deepEqual([...fuera], [], 'texto fuera de la pantalla');
    assert.ok(r.sobra <= 0, `scroll horizontal de ${r.sobra} px`);
    assert.ok(r.cls < 0.05, `saltos de diseño: ${r.cls.toFixed(3)}`);
    assert.equal(r.ocultos, 0, 'bloques que no llegan a aparecer');
    assert.deepEqual(p.errores, []);
    await p.context().close();
  });
}

test('filtros: ninguna tarjeta se monta sobre otra mientras cambian', async () => {
  const p = await abrir();
  await bajarA(p, '.filtros', -70);
  await grabarTarjetas(p);
  for (const f of ['tintos', 'blancos', 'todos', 'experiencias', 'tintos']) {
    await p.click(`.filtro[data-filtro="${f}"]`);
    await p.waitForTimeout(900);
    const mal = await p.evaluate((g) => [...document.querySelectorAll('.vino')].filter((e) => {
      const debe = g === 'todos' || e.dataset.filtro === g || e.dataset.filtro === 'todos';
      return debe === e.hidden || (debe && +getComputedStyle(e).opacity < 0.99);
    }).length, f);
    assert.equal(mal, 0, `«${f}» no deja la rejilla bien`);
  }
  assert.equal(Math.max(...await p.evaluate(() => window.__pisadas)), 0, 'tarjetas montadas');
  await p.context().close();
});

test('filtros: pulsar varios seguidos termina en el último', async () => {
  const p = await abrir();
  await bajarA(p, '.filtros', -70);
  await grabarTarjetas(p);
  for (const f of ['blancos', 'tintos', 'dulces', 'todos', 'blancos']) { await p.click(`.filtro[data-filtro="${f}"]`); await p.waitForTimeout(90); }
  await p.waitForTimeout(1000);
  const ver = await p.evaluate(() => [...new Set([...document.querySelectorAll('.vino:not([hidden])')].map((e) => e.dataset.filtro))].sort());
  assert.deepEqual(ver, ['blancos', 'todos']);
  assert.equal(Math.max(...await p.evaluate(() => window.__pisadas)), 0, 'tarjetas montadas');
  await p.context().close();
});

for (const [w, h] of [[1440, 900], [390, 844]]) {
  test(`filtros ${w}: desde abajo no te sacan de la tienda, y Visitas y Club aparecen`, async () => {
    const p = await abrir(w, h);
    if (w >= 900) {
      await bajarA(p, '[data-id="exp-ve"]', -300);
      const antes = await p.evaluate(() => document.querySelector('.filtros').getBoundingClientRect().top);
      await p.click('.filtro[data-filtro="tintos"]');
      await p.waitForTimeout(1000);
      const { barra, rejilla } = await p.evaluate(() => ({ barra: document.querySelector('.filtros').getBoundingClientRect(), rejilla: document.querySelector('.rejilla').getBoundingClientRect().top }));
      assert.ok(Math.abs(barra.top - antes) < 2, 'la barra de filtros se mueve bajo el cursor');
      assert.ok(rejilla >= barra.bottom && rejilla < h / 2, `la rejilla queda en ${rejilla}`);
    } else {
      await bajarA(p, '.filtros', -100);
      await p.click('.filtro[data-filtro="tintos"]');
      await p.waitForTimeout(1000);
    }
    for (const s of ['#visitas', '#club']) {
      await bajarA(p, s);
      assert.ok(await p.evaluate((q) => Math.min(...[...document.querySelectorAll(`${q} [data-entrar], ${q} .letra`)].map((e) => +getComputedStyle(e).opacity)), s) > 0.9, `${s} no aparece`);
    }
    await p.context().close();
  });
}

test('botellas: las pestañas van directas, sin pasar por el vino de en medio', async () => {
  const p = await abrir();
  await bajarA(p, '[data-top]', 230);
  await p.evaluate(() => {
    window.__vinos = [];
    const mirar = () => { window.__vinos.push([...document.querySelectorAll('[data-top-vino]')].map((e, k) => (+getComputedStyle(e.querySelector('.top-ficha')).opacity > 0.1 ? k : -1)).filter((k) => k >= 0)); requestAnimationFrame(mirar); };
    mirar();
  });
  const activa = () => p.evaluate(() => [...document.querySelectorAll('[data-top-ir]')].findIndex((e) => e.getAttribute('aria-current') === 'true'));
  await p.click('[data-top-ir="2"]');
  await p.waitForTimeout(2000);
  const vistos = await p.evaluate(() => window.__vinos);
  assert.equal(await activa(), 2);
  assert.ok(!vistos.flat().includes(1), 'aparece el vino de en medio');
  assert.ok(vistos.every((v) => v.length <= 1), 'se cruzan los textos de dos vinos');
  await p.click('[data-top-paso="-1"]');
  await p.waitForTimeout(150);
  await p.click('[data-top-ir="0"]'); // en mitad del cambio
  await p.waitForTimeout(3000);
  assert.equal(await activa(), 0);
  await p.mouse.wheel(0, 40); // el scroll sigue desde ahí
  await p.waitForTimeout(1200);
  assert.equal(await activa(), 0);
  assert.deepEqual(p.errores, []);
  await p.context().close();
});

for (const [w, h] of [[1440, 900], [390, 844]]) {
  test(`puntos ${w}: se apagan del todo al llegar la foto y vuelven con la noche`, async () => {
    const p = await abrir(w, h);
    const { hoyo, noche } = await p.evaluate(() => {
      const caja = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return { y: r.top + scrollY, largo: r.height - innerHeight }; };
      return { hoyo: caja('#hoyo'), noche: caja('#noche') };
    });
    // solo el lienzo: si con él y sin él la pantalla es idéntica, no hay ningún punto
    await p.addStyleTag({ content: 'body > *:not([data-ceniza]) { visibility: hidden !important; } body > * * { visibility: hidden !important; } .sin-lienzo [data-ceniza] { visibility: hidden !important; }' });
    const hayPuntos = async (y) => {
      await p.evaluate((v) => window.scrollTo(0, v), y);
      await p.waitForTimeout(2600);
      const con = await p.screenshot();
      await p.evaluate(() => document.documentElement.classList.add('sin-lienzo'));
      const sin = await p.screenshot();
      await p.evaluate(() => document.documentElement.classList.remove('sin-lienzo'));
      return !con.equals(sin);
    };
    assert.equal(await hayPuntos(hoyo.y + hoyo.largo * 0.8), true, 'el viñedo de puntos no se ve');
    assert.equal(await hayPuntos(hoyo.y + hoyo.largo), false, 'quedan puntos sobre la foto');
    assert.equal(await hayPuntos(hoyo.y + hoyo.largo + h / 2), false, 'quedan puntos entre las dos escenas');
    assert.equal(await hayPuntos(noche.y + noche.largo * 0.3), true, 'el alisio no se ve');
    await p.context().close();
  });
}

test('carrito: añade aunque la API tarde o no exista', async () => {
  const anadir = (p) => p.evaluate(() => document.querySelector('.rejilla [data-anadir="zoc-mv"]').click());
  const lenta = await abrir(1440, 900, (q) => q.route('**/api/**', async (r) => { await new Promise((s) => setTimeout(s, 4000)); await r.continue().catch(() => {}); }));
  await anadir(lenta);
  await lenta.waitForTimeout(5000);
  assert.equal(await enElCarrito(lenta), '1', 'API lenta');
  await lenta.context().close();
  const sin = await abrir(1440, 900, (q) => q.route('**/api/**', (r) => r.fulfill({ status: 404, body: 'no' })));
  await anadir(sin);
  await sin.waitForTimeout(1200);
  assert.equal(await enElCarrito(sin), '1', 'sin API');
  await sin.context().close();
});

test('carrito: añadir dos veces el mismo vino se ve en el aviso', async () => {
  const p = await abrir();
  await bajarA(p, '.filtros', -10);
  const aviso = () => p.evaluate(() => { const a = document.querySelector('[data-aviso-carrito]'); return a.hidden ? '' : a.querySelector('strong').textContent; });
  await p.click('.vino:not([hidden]) .btn-anadir');
  await p.waitForTimeout(400);
  assert.equal(await aviso(), 'Picón Blanco 2025');
  await p.click('.vino:not([hidden]) .btn-anadir');
  await p.waitForTimeout(400);
  assert.equal(await aviso(), 'Picón Blanco 2025 × 2');
  assert.equal(await enElCarrito(p), '2');
  await p.context().close();
});

test('ficha: abre, no desborda y se cierra con Escape', async () => {
  const p = await abrir(390, 844);
  await bajarA(p, '.rejilla');
  await p.click('.vino-abrir');
  await p.waitForTimeout(1200);
  const f = await p.evaluate(() => { const d = document.querySelector('[data-ficha-dialogo]'); return { abierta: d.open, sobra: d.scrollWidth - d.clientWidth }; });
  assert.ok(f.abierta); assert.ok(f.sobra <= 0);
  await p.keyboard.press('Escape');
  await p.waitForTimeout(200);
  assert.equal(await p.evaluate(() => document.querySelector('[data-ficha-dialogo]').open), false);
  await p.context().close();
});

test('servidor: una dirección mal formada no lo tumba', { skip: !!process.env.WEB_URL }, async () => {
  assert.equal((await fetch(`${URL_WEB}%`)).status, 400);
  assert.equal((await fetch(URL_WEB)).status, 200);
});

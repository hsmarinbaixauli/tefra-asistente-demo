// Arranque: Lenis + ScrollTrigger + matchMedia. Cada beat vive en src/sections y devuelve su limpieza.
import '@fontsource-variable/anybody/wdth.css';
import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/climate-crisis/index.css';
import './styles/main.css';
import './asistente/asistente.js';

import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import { Flip } from 'gsap/Flip';
import Lenis from 'lenis';

import { Ceniza } from './fx/ceniza';
import { initEncender } from './fx/encender';
import { initEntradas } from './fx/entrar';
import { initGancho, initPlaceholders } from './sections/gancho';
import { initAnio } from './sections/anio';
import { initHoyo } from './sections/hoyo';
import { initNoche } from './sections/noche';
import { initUvas } from './sections/uvas';
import { initTop } from './sections/top';
import { initTienda } from './sections/tienda';
import { initVivo } from './sections/visitas';
import { initPie } from './sections/pie';
import { initCabecera } from './ui/cabecera';
import { initCarrito } from './ui/carrito';
import type { Ctx } from './ctx';
import { beats } from './scroll-map';

gsap.registerPlugin(ScrollTrigger, SplitText, Flip);

const raiz = document.documentElement;
const ctx: Ctx = { ceniza: null, cenizaVisible: false, lenis: null, movil: false, progreso: { gancho: () => 0, hoyo: () => 0, noche: () => 0 } };

// ---------- Director de la ceniza ----------
// Un único sitio decide forma, intensidad y noche a partir del progreso de las tres escenas,
// para que ninguna animación pise a otra al recargar a mitad de página.
const tramo = (p: number, [a, b]: readonly [number, number]) => gsap.utils.clamp(0, 1, (p - a) / (b - a));
function dirigirCeniza() {
  const c = ctx.ceniza;
  if (!c || !ctx.cenizaVisible) return;
  const h = beats.hoyo, n = beats.noche;
  const pg = ctx.progreso.gancho(), ph = ctx.progreso.hoyo(), pn = ctx.progreso.noche();
  if (pn > 0) {
    c.morph = 4 + tramo(pn, n.viento) + tramo(pn, n.rocio);
    c.alpha = gsap.utils.interpolate(h.alfaFinal, 1, tramo(pn, n.vuelve)) * (1 - tramo(pn, n.apaga));
    c.noche = tramo(pn, n.anochece);
  } else if (ph > 0) {
    c.morph = 1 + tramo(ph, h.cavar) + tramo(ph, h.proteger) + tramo(ph, h.repetir);
    c.alpha = gsap.utils.interpolate(1, h.alfaFinal, tramo(ph, h.foto));
    c.noche = 0;
  } else {
    c.morph = gsap.utils.interpolate(beats.gancho.morph[0], beats.gancho.morph[1], tramo(pg, beats.gancho.erupcion));
    c.alpha = 1; c.noche = 0;
  }
}
gsap.ticker.add(dirigirCeniza);

// ---------- Scroll suave (solo con movimiento) ----------
const reducido = matchMedia('(prefers-reduced-motion: reduce)');
function arrancarLenis() {
  if (ctx.lenis || reducido.matches) return;
  const lenis = new Lenis({ autoRaf: false, lerp: beats.lenis.lerp, anchors: { offset: beats.lenis.offset } });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
  ctx.lenis = lenis;
}
arrancarLenis();

// ---------- La ceniza (WebGL2) ----------
function crearCeniza() {
  if (ctx.ceniza) return ctx.ceniza;
  const lienzo = document.querySelector<HTMLCanvasElement>('[data-ceniza]');
  if (!lienzo) return null;
  try {
    ctx.ceniza = new Ceniza(lienzo, {
      n: innerWidth < 900 ? 5200 : 12000,
      fuente: '"Anybody Variable", "Archivo Variable", sans-serif',
      colores: { ash: '#E6DFD4', stone: '#B4532A', vine: '#C5E04E', dew: '#BCD8FF', brasa: '#FF7B2E' },
    });
    document.fonts.ready.then(() => ctx.ceniza?.rehacer());
  } catch (e) {
    if (import.meta.env.DEV) console.warn('[ceniza] sin WebGL2: se queda la marca en texto', e);
    ctx.ceniza = null;
  }
  return ctx.ceniza;
}

// Si el navegador retira el WebGL y no lo devuelve, vuelven las fotos de respaldo (hoyo y noche).
let cenizaPerdida = false;
addEventListener('ceniza:perdida', () => { cenizaPerdida = true; raiz.classList.remove('js-ceniza'); raiz.classList.add('sin-ceniza'); ScrollTrigger.refresh(); });
addEventListener('ceniza:vuelta', () => { if (!cenizaPerdida) return; cenizaPerdida = false; raiz.classList.remove('sin-ceniza'); if (raiz.classList.contains('js-escenas')) raiz.classList.add('js-ceniza'); });

// ---------- Siempre (con o sin movimiento) ----------
initCabecera();
initCarrito(ctx);
initTienda(ctx);
initVivo();
initPie();

// ---------- Coreografía por breakpoint ----------
const mm = gsap.matchMedia();
const cond = {
  escritorio: '(min-width: 900px) and (prefers-reduced-motion: no-preference)',
  movil: '(max-width: 899px) and (prefers-reduced-motion: no-preference)',
  reducido: '(prefers-reduced-motion: reduce)',
};

document.fonts.ready.then(() => {
  raiz.classList.add('fuentes');
  mm.add(cond, (c) => {
    const { reducido: quieto, movil } = c.conditions as Record<keyof typeof cond, boolean>;
    if (quieto) {
      raiz.classList.remove('js-ceniza', 'js-escenas');
      ctx.ceniza?.pause();
      ctx.lenis?.destroy(); ctx.lenis = null;
      irAlAncla();
      return;
    }
    arrancarLenis();
    ctx.movil = movil;
    const ceniza = crearCeniza();
    if (!ceniza) raiz.classList.add('sin-ceniza');
    raiz.classList.add('js-escenas');
    if (ceniza && !cenizaPerdida) raiz.classList.add('js-ceniza');

    const limpiar = [
      initGancho(ctx),
      initPlaceholders(),
      initAnio(),
      initHoyo(ctx),
      initNoche(ctx),
      initUvas(),
      initTop(ctx),
      initEncender(),
      initEntradas(),
    ];
    // La ceniza solo se dibuja entre el gancho y el final de la noche; fuera, lienzo limpio y en pausa.
    const vigia = ceniza ? ScrollTrigger.create({
      // refreshPriority -1: se mide la última, cuando los pins del hoyo y de la noche ya han empujado la página
      // (si no, su final se calcula 2880 px antes y la ceniza se apagaba en mitad de "Repetir")
      trigger: '#inicio', start: beats.vigiaCeniza.start, endTrigger: '#noche', end: beats.vigiaCeniza.end, refreshPriority: -1,
      onToggle: (s) => { ctx.cenizaVisible = s.isActive; if (s.isActive) ceniza.play(); else ceniza.pause(); },
    }) : null;
    ScrollTrigger.sort();
    ScrollTrigger.refresh();
    if (vigia) { ctx.cenizaVisible = vigia.isActive; if (vigia.isActive) ceniza!.play(); else ceniza!.pause(); }
    irAlAncla();
    return () => {
      vigia?.kill();
      limpiar.forEach((f) => f?.());
      raiz.classList.remove('js-ceniza', 'js-escenas');
      ceniza?.pause();
    };
  });
});

// Enlaces profundos (#club, #visitas…): el navegador salta antes de que existan los pins,
// así que, ya medida la página, se vuelve a colocar en el ancla.
let anclaHecha = false;
function irAlAncla() {
  if (anclaHecha) return;
  anclaHecha = true;
  const destino = location.hash && document.querySelector(location.hash);
  // al recargar sin ancla se vuelve al mismo punto, ya con los pins medidos (la restauración del navegador no los conoce)
  const nav = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type;
  const guardado = nav === 'reload' || nav === 'back_forward' ? Number(sessionStorage.getItem('tefra:y')) : 0;
  if (!destino && !(guardado > 0)) return;
  const colocar = () => {
    const y = destino ? Math.max(0, destino.getBoundingClientRect().top + scrollY + (ctx.lenis ? beats.lenis.offset : 0)) : guardado;
    ctx.lenis?.resize();
    window.scrollTo(0, y);
    ctx.lenis?.scrollTo(y, { immediate: true, force: true });
    ScrollTrigger.update();
  };
  // dos fotogramas: el primero tras el refresh, el segundo por si Lenis recalcula su límite
  requestAnimationFrame(() => { colocar(); requestAnimationFrame(colocar); });
}
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
addEventListener('pagehide', () => sessionStorage.setItem('tefra:y', String(Math.round(scrollY))));

// Lenis se detiene mientras hay un diálogo abierto (asistente o ficha).
addEventListener('asistente:abierto', () => ctx.lenis?.stop());
addEventListener('asistente:cerrado', () => ctx.lenis?.start());

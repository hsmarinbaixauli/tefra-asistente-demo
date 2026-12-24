// B05b · Los más pedidos: escena fijada en la que el scroll pasa de un vino a otro.
// Una cortina curva barre la pantalla, las letras gigantes se licúan a su paso y la botella entra
// balanceándose. Las pestañas y las flechas solo mueven el scroll: el scroll es la única fuente de verdad.
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { $, $$, marcadores, vh, type Ctx } from '../ctx';
import { beats } from '../scroll-map';
import { Cortina } from '../fx/cortina';

const suave = gsap.parseEase('power2.inOut');

export function initTop(ctx: Ctx) {
  const sec = $('[data-top]');
  if (!sec) return;
  const b = beats.top;
  const escena = $('[data-top-escena]', sec)!;
  const lienzo = $<HTMLCanvasElement>('[data-top-lienzo]', sec)!;
  const zonaEl = $('[data-top-zona]', sec)!;
  const vinos = $$<HTMLLIElement>('[data-top-vino]', sec);
  const pestanas = $$<HTMLButtonElement>('[data-top-ir]', sec);
  const flechas = $$<HTMLButtonElement>('[data-top-paso]', sec);
  const giroSello = $<SVGElement>('[data-top-giro]', sec);
  const n = vinos.length;
  if (!n) return;

  // Si el contexto WebGL se pierde, la escena vuelve a los paneles del DOM (fundido entre vinos)
  // hasta que el navegador lo recupere.
  let glVivo = false;
  const alCambiarGl = (vivo: boolean) => {
    glVivo = vivo;
    sec.classList.toggle('top-gl', vivo);
    if (vivo) vinos.forEach((li) => { li.style.opacity = ''; });
    sucio = true;
  };
  let cortina: Cortina | null = null;
  try {
    cortina = new Cortina(lienzo, vinos.map((li) => ({
      palabra: li.dataset.palabra!, fondo: li.dataset.fondo!, tinta: li.dataset.tinta!, img: li.querySelector('img')!,
    })), b, '"Anybody Variable", "Archivo Variable", sans-serif', alCambiarGl);
    glVivo = true;
    // tres botellas de ~35 KB: se piden ya para que estén cuando llegue la escena
    vinos.forEach((li) => { const img = li.querySelector('img'); if (img) img.loading = 'eager'; });
  } catch (e) {
    if (import.meta.env.DEV) console.warn('[top] sin WebGL2: fundido entre vinos', e);
    cortina = null;
  }
  sec.classList.add('top-fijo');
  if (glVivo) sec.classList.add('top-gl');

  const estado = { p: 0 };
  const tl = gsap.timeline({
    scrollTrigger: {
      trigger: sec, start: 'top top', end: vh(ctx.movil ? b.durationVh.mobile : b.durationVh.desktop),
      pin: escena, scrub: b.scrub, markers: marcadores, invalidateOnRefresh: true,
    },
  });
  tl.to(estado, { p: 1, ease: 'none', duration: 1 });

  // de progreso a (vino que sale, vino que entra, avance del cambio)
  const tramo = (p: number) => {
    for (let k = 0; k < b.cambios.length; k++) {
      const [c0, c1] = b.cambios[k];
      if (p < c0) return { a: k, z: k, t: 0 };
      if (p <= c1) return { a: k, z: k + 1, t: (p - c0) / (c1 - c0) };
    }
    return { a: n - 1, z: n - 1, t: 0 };
  };

  // Cada pieza del DOM cambia de color cuando la cortina la cruza de verdad: la cabecera (izquierda)
  // al final, el sello y las flechas (derecha) al principio. La ficha se oculta mientras la cortina pasa.
  const estadoUi = { ficha: -2, izq: -1, der: -1, pes: -1, actual: -1 };
  const pintarUi = (a: number, z: number, te: number) => {
    const u = ctx.movil ? b.ui.movil : b.ui.escritorio;
    const ficha = te < u.fichaSale ? a : te > u.fichaEntra ? z : -1;
    const izq = te > u.izq ? z : a, der = te > u.der ? z : a, pes = te > u.pes ? z : a, actual = te > 0.5 ? z : a;
    if (ficha !== estadoUi.ficha) vinos.forEach((li, k) => li.classList.toggle('es-activo', k === ficha));
    if (izq !== estadoUi.izq) escena.style.setProperty('--tono-izq', vinos[izq].dataset.tinta!);
    if (der !== estadoUi.der) escena.style.setProperty('--tono-der', vinos[der].dataset.tinta!);
    if (pes !== estadoUi.pes) escena.style.setProperty('--tono-pes', vinos[pes].dataset.tinta!);
    if (actual !== estadoUi.actual) {
      pestanas.forEach((bt, k) => bt.setAttribute('aria-current', String(k === actual)));
      flechas.forEach((f) => f.setAttribute('aria-disabled', String(actual + Number(f.dataset.topPaso) < 0 || actual + Number(f.dataset.topPaso) > n - 1)));
    }
    Object.assign(estadoUi, { ficha, izq, der, pes, actual });
  };

  // vaivén: un muelle que empuja la velocidad del scroll y luego se calma.
  // Con la escena quieta y el muelle asentado no se redibuja.
  let giro = 0, velGiro = 0, ultimoP = -1, ultimoT = performance.now(), sucio = true;
  const tick = () => {
    const ahora = performance.now();
    const dt = Math.min(0.05, (ahora - ultimoT) / 1000) || 0.016;
    ultimoT = ahora;
    const p = estado.p;
    const vel = ultimoP < 0 ? 0 : (p - ultimoP) / dt;
    const quieto = p === ultimoP;
    ultimoP = p;
    const v = b.vaiven;
    const objetivo = gsap.utils.clamp(-v.maximo, v.maximo, -vel * v.empuje);
    velGiro += (-(giro - objetivo) * v.rigidez - velGiro * v.freno) * dt;
    giro += velGiro * dt;
    const asentado = Math.abs(giro) < 1e-4 && Math.abs(velGiro) < 1e-4;
    if (asentado) { giro = 0; velGiro = 0; }
    const { a, z, t } = tramo(p);
    const te = suave(t);
    if (cortina && glVivo) {
      if (!quieto || !asentado || sucio || t > 0) sucio = !cortina.dibujar(a, z, te, ahora / 1000, giro);
    } else {
      vinos.forEach((li, k) => { li.style.opacity = String(k === a ? 1 - te : k === z ? te : 0); });
    }
    pintarUi(a, z, te);
    if (giroSello && !quieto) giroSello.style.transform = `rotate(${p * 300}deg)`;
  };

  const medir = () => {
    if (!cortina) return;
    const r = lienzo.getBoundingClientRect(), z = zonaEl.getBoundingClientRect();
    cortina.medir({ x: z.left - r.left, y: z.top - r.top, w: z.width, h: z.height }, ctx.movil);
    sucio = true;
    tick();
  };

  let enMarcha = false;
  const vigia = ScrollTrigger.create({
    trigger: sec, start: 'top bottom', end: 'bottom top',
    onToggle: (s) => {
      if (s.isActive && !enMarcha) { sucio = true; gsap.ticker.add(tick); enMarcha = true; }
      else if (!s.isActive && enMarcha) { gsap.ticker.remove(tick); enMarcha = false; }
    },
  });
  ScrollTrigger.addEventListener('refresh', medir);
  medir();

  // pestañas, flechas y foco: llevan el scroll a la parada de cada vino
  const ir = (i: number) => {
    const st = tl.scrollTrigger!;
    const k = gsap.utils.clamp(0, n - 1, i);
    const y = st.start + (st.end - st.start) * b.paradas[k];
    if (ctx.lenis) ctx.lenis.scrollTo(y, { duration: b.saltoS });
    else window.scrollTo({ top: y, behavior: 'smooth' });
  };
  const alPulsar = (e: Event) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-top-ir],[data-top-paso]');
    if (!el || el.getAttribute('aria-disabled') === 'true') return;
    if (el.dataset.topIr) ir(Number(el.dataset.topIr));
    else ir(estadoUi.actual + Number(el.dataset.topPaso));
  };
  const alEnfocar = (e: FocusEvent) => {
    const li = (e.target as HTMLElement).closest<HTMLLIElement>('[data-top-vino]');
    const i = li ? vinos.indexOf(li) : -1;
    if (i >= 0 && i !== estadoUi.actual) ir(i);
  };
  escena.addEventListener('click', alPulsar);
  escena.addEventListener('focusin', alEnfocar);

  return () => {
    escena.removeEventListener('click', alPulsar);
    escena.removeEventListener('focusin', alEnfocar);
    ScrollTrigger.removeEventListener('refresh', medir);
    gsap.ticker.remove(tick);
    vigia.kill();
    tl.scrollTrigger?.kill();
    tl.kill();
    cortina?.destroy();
    sec.classList.remove('top-fijo', 'top-gl');
    escena.style.removeProperty('--tono-izq');
    escena.style.removeProperty('--tono-der');
    escena.style.removeProperty('--tono-pes');
    vinos.forEach((li) => { li.classList.remove('es-activo'); li.style.opacity = ''; });
    pestanas.forEach((bt) => bt.removeAttribute('aria-current'));
    flechas.forEach((f) => f.removeAttribute('aria-disabled'));
    if (giroSello) giroSello.style.transform = '';
  };
}

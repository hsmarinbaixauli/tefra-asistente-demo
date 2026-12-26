// B05b · Los más pedidos: escena fijada en la que el scroll pasa de un vino a otro.
// Una cortina curva barre la pantalla, las letras gigantes se licúan a su paso y la botella entra
// balanceándose. Las pestañas y las flechas pasan la cortina directamente de un vino a otro y dejan el scroll en su parada.
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { $, $$, fijar, saltarA, type Ctx } from '../ctx';
import { beats } from '../scroll-map';
import type { Cortina } from '../fx/cortina';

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
  // La cortina se descarga y se compila cuando la escena está a tres pantallas: no frena el arranque.
  let montada = true;
  const cerca = new IntersectionObserver(async ([e]) => {
    if (!e.isIntersecting) return;
    cerca.disconnect();
    vinos.forEach((li) => { li.querySelector('img')!.loading = 'eager'; });
    try {
      const fx = await import('../fx/cortina');
      if (!montada) return;
      cortina = new fx.Cortina(lienzo, vinos.map((li) => ({
        palabra: li.dataset.palabra!, fondo: li.dataset.fondo!, tinta: li.dataset.tinta!, img: li.querySelector('img')!,
      })), b, '"Anybody Variable", "Archivo Variable", sans-serif', alCambiarGl);
      alCambiarGl(true);
      medir();
    } catch (err) {
      if (import.meta.env.DEV) console.warn('[top] sin WebGL2: fundido entre vinos', err);
    }
  }, { rootMargin: '300% 0px' });
  sec.classList.add('top-fijo');

  const estado = { p: 0 };
  const tl = gsap.timeline({
    scrollTrigger: { ...fijar(sec, b.durationVh, ctx), scrub: b.scrub },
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
    const izq = te > u.izq ? z : a, der = te > u.der ? z : a, pes = te > u.pes ? z : a, actual = cambio?.destino ?? (te > 0.5 ? z : a);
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

  // cambio pedido con una pestaña o una flecha: mientras dura, manda sobre el scroll
  let cambio: { a: number; z: number; t: number; destino: number } | null = null;
  let pase: gsap.core.Tween | null = null;

  // vaivén: un muelle que empuja la velocidad del scroll y luego se calma.
  // Con la escena quieta y el muelle asentado no se redibuja.
  let giro = 0, velGiro = 0, ultimoP = -1, ultimoT = performance.now(), sucio = true;
  const tick = () => {
    const ahora = performance.now();
    const dt = Math.min(0.05, (ahora - ultimoT) / 1000) || 0.016;
    ultimoT = ahora;
    const p = estado.p;
    const vel = ultimoP < 0 || cambio ? 0 : (p - ultimoP) / dt;
    const quieto = p === ultimoP && !cambio;
    ultimoP = p;
    const v = b.vaiven;
    const objetivo = gsap.utils.clamp(-v.maximo, v.maximo, -vel * v.empuje);
    velGiro += (-(giro - objetivo) * v.rigidez - velGiro * v.freno) * dt;
    giro += velGiro * dt;
    const asentado = Math.abs(giro) < 1e-4 && Math.abs(velGiro) < 1e-4;
    if (asentado) { giro = 0; velGiro = 0; }
    const { a, z, t } = cambio ?? tramo(p);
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
    cortina.medir({ x: z.left - r.left, y: z.top - r.top, w: z.width, h: z.height }, ctx.movil && z.height > z.width);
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
  tick();
  cerca.observe(sec);

  // pestañas, flechas y foco: llevan el scroll a la parada de cada vino
  const ir = (i: number) => {
    const st = tl.scrollTrigger!;
    const k = gsap.utils.clamp(0, n - 1, i);
    const y = st.start + (st.end - st.start) * b.paradas[k];
    // aún entrando o saliendo de la escena: el scroll lleva hasta ella
    if (scrollY < st.start - 1 || scrollY > st.end + 1) {
      if (ctx.lenis) ctx.lenis.scrollTo(y, { duration: b.cambioS });
      else window.scrollTo({ top: y, behavior: 'smooth' });
      return;
    }
    if (pase) { siguiente = k; pase.timeScale(3); return; } // termina deprisa el cambio en curso y encadena
    const desde = estadoUi.actual;
    if (k === desde) return;
    // La escena está fijada: mover el scroll de golpe no se ve, y la cortina va directa, sin pasar por los vinos de en medio.
    cambio = { a: Math.min(desde, k), z: Math.max(desde, k), t: k > desde ? 0 : 1, destino: k };
    saltarA(ctx, y);
    st.getTween()?.progress(1);
    pase = gsap.to(cambio, {
      t: k > desde ? 1 : 0, duration: b.cambioS, ease: 'none',
      onComplete: () => {
        cambio = null; pase = null; sucio = true;
        const i = siguiente; siguiente = null;
        if (i !== null) { tick(); ir(i); }
      },
    });
  };
  let siguiente: number | null = null;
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
    montada = false;
    cerca.disconnect();
    escena.removeEventListener('click', alPulsar);
    escena.removeEventListener('focusin', alEnfocar);
    ScrollTrigger.removeEventListener('refresh', medir);
    gsap.ticker.remove(tick);
    vigia.kill();
    pase?.kill();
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

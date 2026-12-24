// B01 · Gancho: la marca está hecha de ceniza y se deshace en nube al bajar.
import gsap from 'gsap';
import { beats } from '../scroll-map';
import { $, marcadores, type Ctx } from '../ctx';

export function initGancho(ctx: Ctx) {
  const sec = $('#inicio')!;
  const q = gsap.utils.selector(sec);
  const tl = gsap.timeline({
    defaults: { ease: 'none' },
    scrollTrigger: { trigger: sec, start: beats.gancho.start, end: beats.gancho.end, scrub: true, markers: marcadores },
  });
  const g = beats.ganchoSalida;
  tl.to(q('.gancho-texto, .buscador'), { yPercent: g.yPercent, opacity: 0, duration: g.opacidadHasta }, 0)
    .fromTo(q('.gancho-fondo picture'), { scale: 1 }, { scale: g.zoom, duration: 1 }, 0);
  ctx.progreso.gancho = () => tl.progress();

  // Entrada inicial del fondo y del buscador (el titular se enciende aparte).
  const entrada = gsap.from(q('.gancho-fondo, .gancho-sub'), { opacity: 0, y: 18, duration: 1.4, ease: 'expo.out', stagger: 0.12, delay: 0.1 });
  return () => { ctx.progreso.gancho = () => 0; tl.scrollTrigger?.kill(); tl.revert(); entrada.revert(); };
}

/** El campo del buscador va proponiendo preguntas reales mientras nadie escribe. */
export function initPlaceholders() {
  const campo = $<HTMLInputElement>('[data-placeholders]');
  if (!campo) return () => {};
  const lista = (campo.dataset.placeholders || '').split('|').filter(Boolean);
  const original = campo.placeholder;
  let i = 0;
  const id = setInterval(() => {
    if (document.activeElement === campo || campo.value || document.hidden) return;
    campo.classList.add('cambiando');
    setTimeout(() => { i = (i + 1) % lista.length; campo.placeholder = lista[i]; campo.classList.remove('cambiando'); }, 360);
  }, beats.placeholders.cadaMs);
  return () => { clearInterval(id); campo.placeholder = original; campo.classList.remove('cambiando'); };
}

import type Lenis from 'lenis';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import type { Ceniza } from './fx/ceniza';

/** Estado compartido entre secciones. */
export type Ctx = {
  ceniza: Ceniza | null; cenizaVisible: boolean; lenis: Lenis | null; movil: boolean;
  /** Progreso (0-1, ya suavizado por el scrub) de cada escena que mueve la ceniza. */
  progreso: { gancho: () => number; hoyo: () => number; noche: () => number };
};

export const marcadores = import.meta.env.DEV && location.search.includes('marcadores');
/** Escena fijada: la fija el CSS (position: sticky), así que no salta al entrar ni al salir, tampoco con el dedo.
 *  Aquí solo se anota su recorrido, en % de la altura de la ventana, y se devuelve el ScrollTrigger que lo lee. */
export function fijar(sec: HTMLElement, durationVh: { desktop: number; mobile: number }, ctx: Ctx) {
  sec.style.setProperty('--recorrido', String(ctx.movil ? durationVh.mobile : durationVh.desktop));
  return { trigger: sec, start: 'top top', end: 'bottom bottom', markers: marcadores };
}
/** Cambios de scroll que hace la web, no la persona: la cabecera no se esconde ni aparece por ellos. */
export const salto = { activo: false };
export function sinSeguir(f: () => void) {
  salto.activo = true;
  try { f(); } finally { salto.activo = false; }
}
/** Lleva el scroll a `y` en el acto. */
export function saltarA(ctx: Ctx, y: number) {
  sinSeguir(() => {
    if (ctx.lenis) ctx.lenis.scrollTo(y, { immediate: true, force: true });
    else window.scrollTo({ top: y, behavior: 'instant' });
    ScrollTrigger.update();
  });
}
export const $ = <T extends Element = HTMLElement>(sel: string, raiz: ParentNode = document) => raiz.querySelector<T>(sel);
export const $$ = <T extends Element = HTMLElement>(sel: string, raiz: ParentNode = document) => [...raiz.querySelectorAll<T>(sel)];

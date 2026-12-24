import type Lenis from 'lenis';
import type { Ceniza } from './fx/ceniza';

/** Estado compartido entre secciones. */
export type Ctx = {
  ceniza: Ceniza | null; cenizaVisible: boolean; lenis: Lenis | null; movil: boolean;
  /** Progreso (0-1, ya suavizado por el scrub) de cada escena que mueve la ceniza. */
  progreso: { gancho: () => number; hoyo: () => number; noche: () => number };
};

export const marcadores = import.meta.env.DEV && location.search.includes('marcadores');
export const vh = (n: number) => () => `+=${Math.round((innerHeight * n) / 100)}`;
export const $ = <T extends Element = HTMLElement>(sel: string, raiz: ParentNode = document) => raiz.querySelector<T>(sel);
export const $$ = <T extends Element = HTMLElement>(sel: string, raiz: ParentNode = document) => [...raiz.querySelectorAll<T>(sel)];

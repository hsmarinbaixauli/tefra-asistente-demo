// Entradas discretas: los bloques suben 24 px y aparecen al entrar en pantalla. Sin JS, ya están ahí.
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { beats, curva } from '../scroll-map';
import { $$ } from '../ctx';

export function initEntradas() {
  const els = $$('[data-entrar]');
  gsap.set(els, { opacity: 0, y: beats.entrada.y });
  const lotes = ScrollTrigger.batch(els, {
    start: beats.entrada.start,
    once: true,
    onEnter: (b) => gsap.to(b, { opacity: 1, y: 0, duration: beats.entrada.duration, ease: curva, stagger: beats.entrada.stagger, overwrite: true }),
  });
  return () => { lotes.forEach((t) => t.kill()); gsap.set(els, { clearProps: 'opacity,transform' }); };
}

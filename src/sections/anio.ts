// B02 · 1730: la cifra se derrite con el scroll (eje YEAR de Climate Crisis) mientras cae la ceniza.
import gsap from 'gsap';
import { beats } from '../scroll-map';
import { $, marcadores } from '../ctx';

export function initAnio() {
  const sec = $('#historia')!;
  const cifra = $('[data-anio]', sec)!;
  const [a, b] = beats.anio.year;
  const tl = gsap.timeline({
    defaults: { ease: 'none' },
    scrollTrigger: { trigger: sec, start: beats.anio.start, end: beats.anio.end, scrub: beats.anioCifra.scrub, markers: marcadores },
  });
  tl.fromTo(cifra, { fontVariationSettings: `"YEAR" ${a}` }, { fontVariationSettings: `"YEAR" ${b}`, duration: 1 }, 0)
    .fromTo(cifra, { yPercent: beats.anioCifra.y[0] }, { yPercent: beats.anioCifra.y[1], duration: 1 }, 0);
  return () => { tl.scrollTrigger?.kill(); tl.revert(); };
}

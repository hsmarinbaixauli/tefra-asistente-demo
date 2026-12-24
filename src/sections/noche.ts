// B04 · La noche: el alisio cruza el campo de ceniza y deja el rocío dentro de cada hoyo. La planta bebe del aire.
// La ceniza (src/main.ts) lee el progreso de esta escena; aquí solo se fija y entra el remate.
import gsap from 'gsap';
import { beats } from '../scroll-map';
import { $, marcadores, vh, type Ctx } from '../ctx';

export function initNoche(ctx: Ctx) {
  const escena = $('[data-noche-escena]')!;
  const remate = $('.noche-remate', escena)!;
  const n = beats.noche;
  const dur = ctx.movil ? n.durationVh.mobile : n.durationVh.desktop;
  const largo = (r: readonly [number, number]) => r[1] - r[0];

  gsap.set(remate, { opacity: 0, y: beats.relevo.y });
  const tl = gsap.timeline({
    defaults: { ease: 'none' },
    scrollTrigger: { trigger: escena, start: 'top top', end: vh(dur), pin: true, scrub: n.scrub, invalidateOnRefresh: true, markers: marcadores },
  });
  tl.to(remate, { opacity: 1, y: 0, duration: largo(n.remate), ease: 'power2.out' }, n.remate[0])
    .to({}, { duration: 0.001 }, 1);
  ctx.progreso.noche = () => tl.progress();

  return () => { ctx.progreso.noche = () => 0; tl.scrollTrigger?.kill(); tl.revert(); gsap.set(remate, { clearProps: 'opacity,transform' }); };
}

// B04 · La noche: el alisio cruza el campo de ceniza y deja el rocío dentro de cada hoyo. La planta bebe del aire.
// La ceniza (src/main.ts) lee el progreso de esta escena; aquí solo se fija y entra el remate.
import gsap from 'gsap';
import { beats } from '../scroll-map';
import { $, fijar, type Ctx } from '../ctx';

export function initNoche(ctx: Ctx) {
  const sec = $('#noche')!;
  const remate = $('.noche-remate', sec)!;
  const n = beats.noche;

  gsap.set(remate, { opacity: 0, y: beats.relevo.y });
  const tl = gsap.timeline({ defaults: { ease: 'none' }, scrollTrigger: { ...fijar(sec, n.durationVh, ctx), scrub: n.scrub } });
  tl.to(remate, { opacity: 1, y: 0, duration: n.remate[1] - n.remate[0], ease: 'power2.out' }, n.remate[0])
    .to({}, { duration: 0.001 }, 1);
  ctx.progreso.noche = () => tl.progress();

  return () => { ctx.progreso.noche = () => 0; tl.scrollTrigger?.kill(); tl.revert(); gsap.set(remate, { clearProps: 'opacity,transform' }); };
}

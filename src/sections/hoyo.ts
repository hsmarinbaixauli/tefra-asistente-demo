// B03 · El hoyo (clímax): la nube de ceniza se ordena en un cráter, levanta su zoco, se multiplica en campo
// y al final se convierte en la foto real de La Geria. Tres verbos: cavar, proteger, repetir.
import gsap from 'gsap';
import { beats } from '../scroll-map';
import { $, $$, marcadores, vh, type Ctx } from '../ctx';

export function initHoyo(ctx: Ctx) {
  const escena = $('[data-hoyo-escena]')!;
  const foto = $('[data-hoyo-foto]', escena)!;
  const pasos = $$('[data-paso]', escena);
  const h = beats.hoyo;
  const dur = ctx.movil ? h.durationVh.mobile : h.durationVh.desktop;
  const largo = (r: readonly [number, number]) => r[1] - r[0];

  const r = beats.relevo;
  gsap.set(pasos.slice(1), { opacity: 0, y: r.y });
  const tl = gsap.timeline({
    defaults: { ease: 'none' },
    scrollTrigger: { trigger: escena, start: 'top top', end: vh(dur), pin: true, scrub: h.scrub, invalidateOnRefresh: true, markers: marcadores },
  });
  tl.fromTo(foto, { opacity: 0, scale: 1.08 }, { opacity: 1, scale: 1, duration: largo(h.foto), immediateRender: false }, h.foto[0]);
  // Los verbos se relevan: sale el anterior hacia arriba y entra el siguiente desde abajo.
  h.textos.slice(1).forEach((t, k) => {
    tl.to(pasos[k], { opacity: 0, y: -r.y, duration: r.sale, ease: 'power2.in' }, t - r.antes)
      .to(pasos[k + 1], { opacity: 1, y: 0, duration: r.entra, ease: 'power2.out' }, t + r.despues);
  });
  tl.to({}, { duration: 0.001 }, 1); // la escena dura exactamente 1
  ctx.progreso.hoyo = () => tl.progress();

  return () => { ctx.progreso.hoyo = () => 0; tl.scrollTrigger?.kill(); tl.revert(); gsap.set(pasos, { clearProps: 'opacity,transform' }); };
}

// Titulares que se encienden como brasas: cada letra pasa de ceniza fría (borrosa, apagada, óxido) a su color.
import gsap from 'gsap';
import { SplitText } from 'gsap/SplitText';
import { beats, curva } from '../scroll-map';
import { $$ } from '../ctx';

export function initEncender() {
  const splits: SplitText[] = [];
  const tweens: gsap.core.Animation[] = [];
  for (const el of $$('[data-encender]')) {
    const s = SplitText.create(el, { type: 'words,chars', charsClass: 'letra', aria: 'auto' });
    splits.push(s);
    const sobreOxido = !!el.closest('.anio');
    const esHero = el.id === 'titulo';
    const desde: gsap.TweenVars = { opacity: 0.06, filter: 'blur(10px)', yPercent: 28 };
    if (!sobreOxido) desde.color = '#B4532A';
    tweens.push(gsap.from(s.chars, {
      ...desde,
      duration: beats.encender.duration,
      ease: curva,
      stagger: beats.encender.stagger,
      delay: esHero ? 0.25 : 0,
      clearProps: 'filter,color',
      scrollTrigger: esHero ? undefined : { trigger: el, start: beats.encender.start, once: true },
    }));
  }
  return () => { tweens.forEach((t) => t.revert()); splits.forEach((s) => s.revert()); };
}

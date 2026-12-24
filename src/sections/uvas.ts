// B05 · Uvas: los nombres de las variedades pasan como una marquesina que acelera y se inclina con la velocidad del scroll.
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { beats } from '../scroll-map';
import { $ } from '../ctx';

export function initUvas() {
  const caja = $('[data-marquesina]')!;
  const pista = $('[data-marquesina-pista]', caja)!;
  const original = pista.innerHTML;
  pista.innerHTML = original + original; // dos copias: el bucle no tiene costura
  const u = beats.uvas;
  const sesgo = gsap.quickTo(pista, 'skewX', { duration: 0.5, ease: 'power3.out' });
  let x = 0, vel = 0, dir = 1, mitad = pista.scrollWidth / 2;
  const medir = () => { mitad = pista.scrollWidth / 2; };
  addEventListener('resize', medir);

  const st = ScrollTrigger.create({
    trigger: caja, start: 'top bottom', end: 'bottom top',
    onUpdate: (s) => { vel = s.getVelocity(); if (s.direction) dir = s.direction; },
  });
  const tick = (_t: number, dt: number) => {
    if (!st.isActive) return;
    const extra = gsap.utils.clamp(0, u.velocidadMax, Math.abs(vel) / 300);
    x -= (u.base + extra) * dir * (dt / 16.67);
    vel *= 0.92;
    x = gsap.utils.wrap(-mitad, 0, x);
    gsap.set(pista, { x });
    sesgo(gsap.utils.clamp(-u.skewMax, u.skewMax, -vel / 220));
  };
  gsap.ticker.add(tick);
  return () => { gsap.ticker.remove(tick); st.kill(); removeEventListener('resize', medir); pista.innerHTML = original; gsap.set(pista, { clearProps: 'transform' }); };
}

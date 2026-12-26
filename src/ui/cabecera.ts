// Cabecera: transparente sobre el gancho, se esconde al bajar y vuelve al subir o al recibir el foco.
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { $, salto } from '../ctx';

export function initCabecera() {
  const cab = $('[data-cabecera]');
  const gancho = $('#inicio');
  if (!cab || !gancho) return;
  let foco = false;
  cab.addEventListener('focusin', () => { foco = true; cab.classList.remove('oculta'); });
  cab.addEventListener('focusout', () => { foco = false; });
  let limite = 0;
  const medir = () => { limite = gancho.offsetHeight - cab.offsetHeight; cab.classList.toggle('en-hero', scrollY < limite); };
  medir();
  ScrollTrigger.addEventListener('refresh', medir);
  const pintar = (y: number, dir: number) => {
    cab.classList.toggle('en-hero', y < limite);
    if (!foco && !salto.activo) cab.classList.toggle('oculta', dir > 0 && y > innerHeight * 0.9);
  };
  ScrollTrigger.create({ start: 0, end: 'max', onUpdate: (s) => pintar(s.scroll(), s.direction) });
  pintar(scrollY, 0);
}

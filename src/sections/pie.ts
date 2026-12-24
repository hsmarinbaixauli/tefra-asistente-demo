// B08 · Pie: la marca gigante está apagada y se enciende donde pasa el cursor, como una brasa al soplarla.
import { $ } from '../ctx';

export function initPie() {
  const marca = $('[data-pie-marca]');
  if (!marca || !matchMedia('(hover: hover)').matches) return;
  marca.addEventListener('pointermove', (e) => {
    const r = marca.getBoundingClientRect();
    marca.style.setProperty('--mx', `${((e.clientX - r.left) / r.width) * 100}%`);
    marca.style.setProperty('--my', `${((e.clientY - r.top) / r.height) * 100}%`);
    marca.style.setProperty('--luz', '1');
  });
  marca.addEventListener('pointerleave', () => marca.style.setProperty('--luz', '0'));
}

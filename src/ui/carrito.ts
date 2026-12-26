// Puente entre la web y el asistente: botones "Añadir", contador de la cabecera y aviso "Añadido · Ver carrito".
import type { Ctx } from '../ctx';
import { $ } from '../ctx';
import { datos } from '../sections/tienda';

type Linea = { id: string; cantidad: number };
type Asistente = HTMLElement & {
  abrir(p?: string): Promise<void>; abrirCarrito(): Promise<void>; anadir(id: string, n?: number): void; carrito: Linea[];
  respaldo?: () => Promise<Iterable<unknown>>;
};

export const asistente = () => document.querySelector('asistente-compras') as Asistente | null;

let ultimoAnadido = '';
export function anadir(id: string) {
  const a = asistente();
  if (!a) return;
  ultimoAnadido = id;
  a.anadir(id);
}

export function initCarrito(_ctx: Ctx) {
  const contador = $('[data-contador]');
  const boton = $<HTMLButtonElement>('[data-carrito]');
  const aviso = $('[data-aviso-carrito]');
  let temporizador = 0;

  const pintar = (lineas: Linea[], latir: boolean) => {
    const n = lineas.reduce((s, l) => s + l.cantidad, 0);
    if (contador) {
      contador.textContent = String(n);
      if (latir) { contador.classList.remove('late'); void contador.offsetWidth; contador.classList.add('late'); }
    }
    boton?.setAttribute('aria-label', `Carrito, ${n} ${n === 1 ? 'artículo' : 'artículos'}`);
  };

  // Si la API no responde (por ejemplo, en un alojamiento estático), el carrito sigue con el catálogo de la web.
  const panel = asistente();
  if (panel) panel.respaldo = async () => (await datos()).values();
  pintar(panel?.carrito || [], false);

  addEventListener('asistente:carrito', async (e) => {
    const lineas = (e as CustomEvent<Linea[]>).detail || [];
    pintar(lineas, true);
    // Solo avisamos de lo que se añade desde la web (dentro del panel ya hay confirmación propia).
    if (!ultimoAnadido || !aviso) return;
    const id = ultimoAnadido; ultimoAnadido = '';
    const p = (await datos()).get(id);
    aviso.innerHTML = `<span>Añadido: <strong></strong></span> <button type="button" class="enlace" data-ver-carrito>Ver carrito</button>`;
    // Repetir el mismo vino también se nota: el aviso cuenta las unidades y vuelve a entrar.
    const cantidad = lineas.find((l) => l.id === id)?.cantidad ?? 1;
    aviso.querySelector('strong')!.textContent = (p?.nombre || 'producto') + (cantidad > 1 ? ` × ${cantidad}` : '');
    aviso.hidden = true;
    void aviso.offsetWidth;
    aviso.hidden = false;
    clearTimeout(temporizador);
    temporizador = window.setTimeout(() => { aviso.hidden = true; }, 4500);
  });

  document.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const b = t.closest<HTMLButtonElement>('[data-anadir]');
    if (b && !b.disabled) { anadir(b.dataset.anadir!); return; }
    if (t.closest('[data-ver-carrito]') || t.closest('[data-carrito]')) {
      if (aviso) aviso.hidden = true;
      asistente()?.abrirCarrito();
    }
  });
}

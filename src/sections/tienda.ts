// B06 · Tienda: filtros que reordenan la rejilla con Flip y ficha rápida que crece desde la botella.
import gsap from 'gsap';
import { Flip } from 'gsap/Flip';
import { $, $$, type Ctx } from '../ctx';
import { asistente, anadir } from '../ui/carrito';

type Producto = {
  id: string; nombre: string; categoria: string; precio: number; stock?: number; resumen?: string; descripcion?: string;
  imagen?: string; paraQuien?: string; atributos?: Record<string, unknown>;
};

const eur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const ETIQUETAS: [string, string][] = [
  ['uva', 'Uva'], ['estilo', 'Estilo'], ['añada', 'Añada'], ['crianza', 'Crianza'], ['alcohol', 'Alcohol'], ['volumen', 'Formato'],
  ['servir', 'Servir a'], ['notas', 'Recuerda a'], ['contenido', 'Contiene'], ['botellas', 'Botellas'], ['duracion', 'Duración'],
  ['incluye', 'Incluye'], ['idiomas', 'Idiomas'], ['material', 'Material'], ['envio', 'Envío'],
];

let catalogo: Promise<Map<string, Producto>> | null = null;
export function datos() {
  catalogo ??= import('../../asistente/catalogo.json').then((m) => {
    const lista = ((m.default ?? m) as unknown as { productos: Producto[] }).productos;
    return new Map(lista.map((p) => [p.id, p]));
  });
  return catalogo;
}

const pocoMovimiento = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function initTienda(ctx: Ctx) {
  // ---------- Filtros ----------
  const rejilla = $('[data-rejilla]');
  const filtros = $('[data-filtros]');
  const anuncio = $('[data-filtro-anuncio]');
  if (rejilla && filtros) {
    const celdas = $$<HTMLLIElement>('.vino', rejilla);
    filtros.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-filtro]');
      if (!b || b.getAttribute('aria-pressed') === 'true') return;
      const f = b.dataset.filtro!;
      $$('[data-filtro]', filtros).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      const estado = Flip.getState(celdas);
      let visibles = 0;
      celdas.forEach((li) => {
        const ver = f === 'todos' || li.dataset.filtro === f || li.dataset.filtro === 'todos';
        li.hidden = !ver;
        if (ver && !li.classList.contains('vino-asistente')) visibles++;
      });
      if (anuncio) anuncio.textContent = `${visibles} ${visibles === 1 ? 'producto' : 'productos'} en «${b.textContent?.trim()}»`;
      if (pocoMovimiento()) return;
      Flip.from(estado, {
        duration: 0.7, ease: 'expo.out', absolute: true, scale: true, nested: true,
        onEnter: (els) => gsap.fromTo(els, { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: 0.6, ease: 'expo.out', stagger: 0.03 }),
        onLeave: (els) => gsap.to(els, { opacity: 0, scale: 0.94, duration: 0.3, ease: 'power2.in' }),
      });
    });
  }

  // ---------- Ficha rápida ----------
  const dlg = $<HTMLDialogElement>('[data-ficha-dialogo]');
  if (!dlg) return;
  const caja = $('[data-ficha-img]', dlg)!;
  const btnAnadir = $<HTMLButtonElement>('[data-ficha-anadir]', dlg)!;
  let actual: Producto | null = null;
  let origen: HTMLElement | null = null;

  document.addEventListener('click', async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-ficha]');
    if (!b) return;
    const mapa = await datos();
    const p = mapa.get(b.dataset.ficha!);
    if (!p) return;
    actual = p; origen = b;
    const img = b.querySelector('img');
    $('[data-ficha-nombre]', dlg)!.textContent = p.nombre;
    $('[data-ficha-estilo]', dlg)!.textContent = b.closest('.vino')?.querySelector('.vino-estilo')?.textContent || p.categoria;
    $('[data-ficha-desc]', dlg)!.textContent = p.descripcion || p.resumen || '';
    const filas = ETIQUETAS.flatMap(([k, et]) => {
      const v = p.atributos?.[k];
      if (v == null || v === '') return [];
      return [`<dt>${et}</dt><dd>${Array.isArray(v) ? v.join(', ') : String(v)}</dd>`];
    });
    if (p.paraQuien) filas.push(`<dt>Para</dt><dd>${p.paraQuien}</dd>`);
    $('[data-ficha-datos]', dlg)!.innerHTML = filas.join('');
    $('[data-ficha-precio]', dlg)!.textContent = eur.format(p.precio) + (p.categoria === 'Experiencia' ? ' por persona' : '');
    const agotado = p.stock === 0;
    btnAnadir.disabled = agotado;
    btnAnadir.textContent = agotado ? 'Agotado' : p.categoria === 'Experiencia' ? 'Reservar' : 'Añadir al carrito';
    const foto = p.categoria === 'Experiencia';
    caja.classList.toggle('es-foto', foto);
    caja.innerHTML = `<img src="${p.imagen}" alt="${foto ? `${p.nombre}: paisaje volcánico de Lanzarote` : `${p.nombre}, foto de producto`}" width="480" height="510" data-flip-id="ficha">`;
    const estado = img && !pocoMovimiento() ? (img.dataset.flipId = 'ficha', Flip.getState(img)) : null;
    dlg.showModal();
    ctx.lenis?.stop();
    if (estado) {
      Flip.from(estado, { targets: caja.querySelector('img'), duration: 0.75, ease: 'expo.out', scale: true, absolute: true, zIndex: 1, onComplete: () => { delete img!.dataset.flipId; } });
      gsap.from($$('.ficha-cuerpo > *', dlg), { opacity: 0, y: 16, duration: 0.6, ease: 'expo.out', stagger: 0.04, delay: 0.1 });
    }
  });

  const cerrar = () => dlg.close();
  $('[data-ficha-cerrar]', dlg)!.addEventListener('click', cerrar);
  dlg.addEventListener('click', (e) => { if (e.target === dlg) cerrar(); });
  dlg.addEventListener('close', () => { ctx.lenis?.start(); origen?.focus(); });
  btnAnadir.addEventListener('click', () => {
    if (!actual) return;
    anadir(actual.id);
    btnAnadir.textContent = 'Añadido';
    setTimeout(cerrar, 650);
  });
  $('[data-ficha-preguntar]', dlg)!.addEventListener('click', () => {
    if (!actual) return;
    const p = actual;
    origen = null;
    cerrar();
    const pregunta = p.categoria === 'Experiencia'
      ? `Cuéntame más sobre «${p.nombre}»: ¿para quién es?`
      : `¿Con qué comida va bien el ${p.nombre}?`;
    asistente()?.abrir(pregunta);
  });
}

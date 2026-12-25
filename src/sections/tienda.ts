// B06 · Tienda: filtros que reordenan la rejilla con Flip y ficha rápida que crece desde la botella.
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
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

// Flip solo hace falta en la tienda: se descarga al acercarse a ella (o en el primer clic).
let flip: Promise<typeof import('gsap/Flip').Flip | null> | null = null;
const cargarFlip = () => (flip ??= import('gsap/Flip').then(({ Flip }) => { gsap.registerPlugin(Flip); return Flip; }).catch(() => null));

const pocoMovimiento = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function initTienda(ctx: Ctx) {
  // ---------- Filtros ----------
  const rejilla = $('[data-rejilla]');
  const filtros = $('[data-filtros]');
  const anuncio = $('[data-filtro-anuncio]');
  if (rejilla && filtros) {
    const celdas = $$<HTMLLIElement>('.vino', rejilla);
    let enCurso: gsap.core.Timeline | null = null;
    new IntersectionObserver(([e], io) => { if (e.isIntersecting) { io.disconnect(); cargarFlip(); datos(); } }, { rootMargin: '100% 0px' }).observe(rejilla);
    filtros.addEventListener('click', async (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-filtro]');
      if (!b || b.getAttribute('aria-pressed') === 'true') return;
      const f = b.dataset.filtro!;
      $$('[data-filtro]', filtros).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      const Flip = pocoMovimiento() ? null : await cargarFlip();
      if (b.getAttribute('aria-pressed') !== 'true') return; // mientras se descargaba se ha pulsado otro filtro
      // Con la barra pegada arriba, la rejilla vuelve a su principio: si no, al encoger dejaría a la persona en otra sección.
      if (getComputedStyle(filtros).position === 'sticky') {
        const cabecera = $('[data-cabecera]')!.offsetHeight, y = rejilla.getBoundingClientRect().top + scrollY - cabecera - filtros.offsetHeight - 28;
        if (scrollY > y) { if (ctx.lenis) ctx.lenis.scrollTo(y, { immediate: true, force: true }); else window.scrollTo(0, y); }
      }
      const estado = Flip?.getState(celdas);
      enCurso?.progress(1);
      gsap.killTweensOf(celdas);
      gsap.set(celdas, { clearProps: 'opacity,transform' });
      rejilla.style.minHeight = '';
      let visibles = 0;
      celdas.forEach((li) => {
        const ver = f === 'todos' || li.dataset.filtro === f || li.dataset.filtro === 'todos';
        li.hidden = !ver;
        if (ver && !li.classList.contains('vino-asistente')) visibles++;
      });
      if (anuncio) anuncio.textContent = `${visibles} ${visibles === 1 ? 'producto' : 'productos'} en «${b.textContent?.trim()}»`;
      // La página ha cambiado de alto: lo que hay debajo se vuelve a medir (si no, no llegaba a aparecer).
      ScrollTrigger.refresh();
      if (!Flip || !estado) return;
      rejilla.style.minHeight = `${rejilla.offsetHeight}px`; // Flip saca las tarjetas del flujo: la rejilla no se hunde
      enCurso = Flip.from(estado, {
        duration: 0.7, ease: 'expo.out', absolute: true, scale: true, nested: true,
        onComplete: () => { rejilla.style.minHeight = ''; },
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
    const [mapa, Flip] = await Promise.all([datos(), pocoMovimiento() ? null : cargarFlip()]);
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
    const estado = img && Flip ? (img.dataset.flipId = 'ficha', Flip.getState(img)) : null;
    dlg.showModal();
    ctx.lenis?.stop();
    if (estado && Flip) {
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

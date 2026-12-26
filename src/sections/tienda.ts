// B06 · Tienda: filtros de la rejilla y ficha rápida que crece desde la botella.
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { $, $$, saltarA, sinSeguir, type Ctx } from '../ctx';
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

// Flip solo hace falta para abrir la ficha: se descarga al acercarse a la tienda (o en el primer clic).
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
    const fotos = $$<HTMLImageElement>('img', rejilla);
    let salida: gsap.core.Tween | null = null;
    let pedido: HTMLButtonElement | null = null;
    new IntersectionObserver(([e], io) => { if (e.isIntersecting) { io.disconnect(); cargarFlip(); datos(); } }, { rootMargin: '100% 0px' }).observe(rejilla);
    // Quien se acerca a los filtros va a ver otras botellas: se piden ya, para que no aparezcan a destiempo.
    const pedirFotos = () => fotos.forEach((i) => { i.loading = 'eager'; });
    for (const ev of ['pointerover', 'focusin']) filtros.addEventListener(ev, pedirFotos, { once: true });

    // El cambio va en dos tiempos y nunca hay dos tarjetas en el mismo sitio: la rejilla se apaga,
    // se recoloca mientras no se ve y las tarjetas aparecen ya en su lugar.
    const recolocar = () => {
      salida = null;
      const b = pedido!, f = b.dataset.filtro!;
      gsap.killTweensOf(celdas);
      gsap.set(celdas, { clearProps: 'opacity,transform' });
      // Con la barra pegada arriba, la rejilla vuelve a su principio: si no, al encoger dejaría a la persona en otra sección.
      const barra = getComputedStyle(filtros);
      if (barra.position === 'sticky') {
        const y = rejilla.getBoundingClientRect().top + scrollY - filtros.getBoundingClientRect().bottom - parseFloat(barra.marginBottom);
        if (y < scrollY - 1) saltarA(ctx, y);
      }
      celdas.forEach((li) => { li.hidden = !(f === 'todos' || li.dataset.filtro === f || li.dataset.filtro === 'todos'); });
      const vistas = celdas.filter((li) => !li.hidden), total = vistas.filter((li) => !li.classList.contains('vino-asistente')).length;
      if (anuncio) anuncio.textContent = `${total} ${total === 1 ? 'producto' : 'productos'} en «${b.textContent?.trim()}»`;
      // La página ha cambiado de alto: lo que hay debajo se vuelve a medir (si no, no llegaba a aparecer).
      sinSeguir(() => ScrollTrigger.refresh());
      gsap.set(rejilla, { clearProps: 'opacity' });
      if (pocoMovimiento()) return;
      const enPantalla = vistas.filter((li) => li.getBoundingClientRect().top < innerHeight);
      gsap.fromTo(enPantalla, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.4, ease: 'power2.out', stagger: { amount: 0.12 }, clearProps: 'opacity,transform' });
    };
    filtros.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-filtro]');
      if (!b || b.getAttribute('aria-pressed') === 'true') return;
      $$('[data-filtro]', filtros).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      pedido = b;
      if (pocoMovimiento()) recolocar();
      else salida ??= gsap.to(rejilla, { opacity: 0, duration: 0.14, ease: 'power1.in', onComplete: recolocar }); // si ya se está apagando, vale el último filtro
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

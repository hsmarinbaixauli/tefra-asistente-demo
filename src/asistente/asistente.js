// <asistente-compras> — buscador conversacional con carrito para la web. Sin dependencias.
//
//   <script type="module" src="/src/asistente/asistente.js"></script>
//   <asistente-compras lanzador></asistente-compras>
//
// Se abre con: un botón propio (atributo `lanzador`), cualquier elemento con [data-abrir-asistente="pregunta opcional"],
// un formulario con [data-asistente-buscar] (su campo de texto pasa como primera pregunta) o Ctrl/Cmd + K.
// Aspecto: variables CSS --ac-* sobre el elemento (ver asistente.css). Eventos en window: "asistente:carrito".
// API JS: el.abrir(pregunta?), el.cerrar(), el.anadir(id, cantidad?), el.carrito
// el.respaldo: función opcional que devuelve los productos si la API no responde (el carrito sigue funcionando sin chat).

const HOJA = new URL('./asistente.css', import.meta.url).href;
const CLAVE = 'asistente-carrito';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const negritas = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '$1');

class AsistenteCompras extends HTMLElement {
  #api = '/api/asistente';
  #config = { marca: '', sugerencias: [], moneda: 'EUR', idioma: 'es', demo: true, modo: 'basico' };
  #catalogo = new Map();
  #mensajes = [];
  #carrito = [];
  #ctrl = null;
  #r = null;
  #fmt = null;
  #cargado = null;
  #listo = false;
  respaldo = null;

  get carrito() { return this.#carrito.map((l) => ({ ...l })); }

  connectedCallback() {
    if (this.#r) return;
    this.#api = this.getAttribute('api') || this.#api;
    try { this.#carrito = JSON.parse(localStorage.getItem(CLAVE) || '[]'); } catch { this.#carrito = []; }
    this.#r = this.attachShadow({ mode: 'open' });
    this.#r.innerHTML = this.#plantilla();
    this.#enlazar();
    this.#cargado = this.#cargar();
  }

  #plantilla() {
    return `<link rel="stylesheet" href="${HOJA}">
${this.hasAttribute('lanzador') ? `<button class="lanzador" part="lanzador" type="button" aria-haspopup="dialog"><span class="lanzador-punto" aria-hidden="true"></span><span>${esc(this.getAttribute('lanzador') || 'Te ayudo a elegir')}</span></button>` : ''}
<dialog class="panel" part="panel" aria-labelledby="ac-titulo">
  <header class="cabecera">
    <div class="marca"><p class="marca-nombre" id="ac-titulo">Asistente de compras <span class="marca-ia">IA</span></p><p class="marca-sub"></p></div>
    <button class="btn-carrito" type="button" aria-expanded="false" aria-controls="ac-carrito">Carrito <span class="contador" aria-live="polite">0</span></button>
    <button class="btn-cerrar" type="button" aria-label="Cerrar el asistente"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"/></svg></button>
  </header>
  <div class="cuerpo">
    <section class="conversacion" aria-label="Conversación">
      <div class="mensajes" role="log" aria-live="polite" aria-relevant="additions"></div>
      <div class="sugerencias" role="list"></div>
    </section>
    <aside class="carrito" id="ac-carrito" aria-label="Carrito" hidden>
      <div class="carrito-vista"></div>
    </aside>
  </div>
  <form class="composer" autocomplete="off">
    <label class="oculto" for="ac-entrada">Escribe qué buscas</label>
    <textarea id="ac-entrada" rows="1" placeholder="${esc(this.getAttribute('placeholder') || '¿Qué estás buscando?')}" maxlength="1000"></textarea>
    <button class="enviar" type="submit" aria-label="Enviar">Enviar</button>
  </form>
  <p class="aviso">Asistente con inteligencia artificial: puede equivocarse. Revisa el carrito antes de pagar.<span class="aviso-demo"></span></p>
  <p class="oculto anuncios" aria-live="assertive"></p>
</dialog>`;
  }

  #q(sel) { return this.#r.querySelector(sel); }

  #enlazar() {
    const dialogo = this.#q('dialog');
    this.#q('.lanzador')?.addEventListener('click', () => this.abrir());
    this.#q('.btn-cerrar').addEventListener('click', () => this.cerrar());
    dialogo.addEventListener('click', (e) => { if (e.target === dialogo) this.cerrar(); });
    dialogo.addEventListener('close', () => { if (dialogo.open) return; /* ya se ha vuelto a abrir */ this.#ctrl?.abort(); document.documentElement.style.removeProperty('overflow'); window.dispatchEvent(new CustomEvent('asistente:cerrado')); });
    this.#q('.btn-carrito').addEventListener('click', () => this.#alternarCarrito());
    const entrada = this.#q('textarea');
    entrada.addEventListener('input', () => { entrada.style.height = 'auto'; entrada.style.height = Math.min(entrada.scrollHeight, 160) + 'px'; });
    entrada.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); this.#q('form').requestSubmit(); } });
    this.#q('form').addEventListener('submit', (e) => { e.preventDefault(); const t = entrada.value.trim(); if (t) { entrada.value = ''; entrada.style.height = 'auto'; this.#enviar(t); } });
    this.#r.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.anadir) this.anadir(b.dataset.anadir);
      if (b.dataset.sugerencia) this.#enviar(b.dataset.sugerencia);
      if (b.dataset.mas) this.#cambiar(b.dataset.mas, 1);
      if (b.dataset.menos) this.#cambiar(b.dataset.menos, -1);
      if (b.dataset.quitar) this.#cambiar(b.dataset.quitar, -Infinity);
      if (b.dataset.deshacer) this.#cambiar(b.dataset.deshacer, -Number(b.dataset.cantidad || 1));
      if (b.dataset.accion === 'pagar') this.#pagar();
      if (b.dataset.accion === 'seguir') this.#pintarCarrito();
      if (b.dataset.accion === 'vaciar') { this.#carrito = []; this.#guardar(); }
      if (b.dataset.accion === 'reintentar') { const u = [...this.#mensajes].reverse().find((m) => m.rol === 'usuario'); if (u) { this.#mensajes = this.#mensajes.slice(0, this.#mensajes.lastIndexOf(u)); b.closest('.msg')?.remove(); this.#enviar(u.texto, true); } }
    });
    document.addEventListener('click', (e) => {
      const el = e.target.closest?.('[data-abrir-asistente]');
      if (el) { e.preventDefault(); this.abrir(el.getAttribute('data-abrir-asistente') || ''); }
    });
    document.addEventListener('submit', (e) => {
      const f = e.target.closest?.('form[data-asistente-buscar]');
      if (!f) return;
      e.preventDefault();
      const campo = f.querySelector('input[type="search"], input[type="text"], textarea');
      const t = campo?.value.trim() || '';
      if (campo) campo.value = '';
      this.abrir(t);
    });
    document.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); this.abrir(); } });
  }

  async #cargar() {
    try {
      const [config, catalogo] = await Promise.all([
        fetch(`${this.#api}/config`).then((r) => { if (!r.ok) throw new Error(); return r.json(); }),
        fetch(`${this.#api}/catalogo`).then((r) => { if (!r.ok) throw new Error(); return r.json(); }),
      ]);
      this.#config = { ...this.#config, ...config };
      for (const p of catalogo) this.#catalogo.set(String(p.id), p);
    } catch {
      this.#config.error = true;
      this.#q('textarea').disabled = this.#q('.enviar').disabled = true;
      try { for (const p of (await this.respaldo?.()) ?? []) this.#catalogo.set(String(p.id), p); } catch { /* sin catálogo no hay carrito */ }
    }
    this.#listo = true;
    this.#fmt = new Intl.NumberFormat(this.#config.idioma || 'es', { style: 'currency', currency: this.#config.moneda || 'EUR' });
    this.#q('.marca-sub').textContent = this.#config.marca || '';
    this.#q('.aviso-demo').textContent = this.#config.demo ? ' Proyecto de demostración.' : '';
    this.#pintarSugerencias();
    this.#pintarCarrito();
    if (!this.#mensajes.length) this.#bienvenida();
  }

  #bienvenida() {
    const caja = this.#q('.mensajes');
    caja.innerHTML = '';
    const p = document.createElement('div');
    p.className = 'msg msg-asistente bienvenida';
    p.innerHTML = this.#config.error
      ? '<p>El asistente no está disponible ahora mismo. Puedes seguir navegando por la tienda.</p>'
      : `<p class="aviso-ia">${esc(this.#config.avisoIA || 'Soy un asistente de inteligencia artificial, no una persona, y puedo equivocarme.')}</p>`
        + `<p class="bienvenida-titular">${esc(this.#config.bienvenida || 'Cuéntame qué buscas y te ayudo a elegir.')}</p>`;
    caja.append(p);
  }

  #pintarSugerencias() {
    const caja = this.#q('.sugerencias');
    const lista = this.#mensajes.length || this.#config.error ? [] : this.#config.sugerencias || [];
    caja.innerHTML = lista.map((s, i) => `<button type="button" role="listitem" class="sugerencia" style="--i:${i}" data-sugerencia="${esc(s)}">${esc(s)}</button>`).join('');
    caja.hidden = !lista.length;
  }

  async abrir(pregunta = '') {
    const d = this.#q('dialog');
    if (!d.open) {
      d.showModal();
      document.documentElement.style.overflow = 'hidden';
      window.dispatchEvent(new CustomEvent('asistente:abierto'));
    }
    if (matchMedia('(max-width: 720px)').matches) this.#alternarCarrito(false); // en móvil el carrito tapa la conversación
    this.#q('textarea').focus();
    await this.#cargado;
    if (pregunta) this.#enviar(pregunta);
  }

  cerrar() { this.#q('dialog').close(); }

  /** Abre el panel directamente en el carrito (botón Carrito de la cabecera de la web). */
  async abrirCarrito() { await this.abrir(); this.#alternarCarrito(true); this.#q('.btn-carrito').focus(); }

  // ---------- conversación ----------

  async #enviar(texto, reintento = false) {
    if (this.#config.error) return;
    this.#ctrl?.abort();
    const ctrl = (this.#ctrl = new AbortController());
    const mio = { rol: 'usuario', texto };
    this.#mensajes.push(mio);
    this.#pintarSugerencias();
    const caja = this.#q('.mensajes');
    // El aviso de IA se queda arriba de la conversación (aunque se abra con una pregunta ya escrita); el titular se va.
    const bienvenida = caja.querySelector('.bienvenida');
    if (bienvenida) { bienvenida.querySelector('.bienvenida-titular')?.remove(); bienvenida.classList.replace('bienvenida', 'aviso-ia-fijo'); }
    if (!reintento || !caja.lastElementChild?.classList.contains('msg-usuario')) {
      const u = document.createElement('div');
      u.className = 'msg msg-usuario';
      u.innerHTML = `<p>${esc(texto)}</p>`;
      caja.append(u);
    }
    const a = document.createElement('div');
    a.className = 'msg msg-asistente cargando';
    a.innerHTML = '<p class="escribiendo" aria-label="Escribiendo"><span></span><span></span><span></span></p>';
    caja.append(a);
    this.#bajar();

    const respuesta = { rol: 'asistente', texto: '', productos: [] };
    let parrafo = null, fila = null, crudo = '';
    const nuevoParrafo = () => { parrafo = document.createElement('p'); a.append(parrafo); crudo = ''; fila = null; };
    // Quita IDs que el modelo escriba sueltos ("(caf-03)", "ID caf-03"); solo los que tienen pinta de código, para no borrar números.
    const codigos = [...this.#catalogo.keys()].filter((id) => id.length >= 4 && /[a-z]/i.test(id) && /[\d_-]/.test(id)).map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const reIds = codigos.length ? new RegExp(`\\s*\\(?(?:ID:?\\s*)?\\b(?:${codigos.join('|')})\\b\\)?`, 'gi') : null;
    const limpiarIds = (s) => (reIds ? s.replace(reIds, '') : s);

    try {
      const r = await fetch(`${this.#api}/chat`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, signal: ctrl.signal,
        body: JSON.stringify({ mensajes: this.#mensajes.slice(-12), carrito: this.#carrito }),
      });
      if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
      const lector = r.body.getReader(), dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await lector.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const linea = buf.slice(0, i); buf = buf.slice(i + 1);
          if (!linea.trim()) continue;
          const ev = JSON.parse(linea);
          if (a.classList.contains('cargando') && ev.t !== 'pensando') { a.classList.remove('cargando'); a.innerHTML = ''; }
          if (ev.t === 'texto' && fila && !ev.d.trim()) { respuesta.texto += ev.d; continue; } // saltos entre tarjetas: misma fila
          if (ev.t === 'texto') {
            respuesta.texto += ev.d;
            if (!parrafo || fila) nuevoParrafo();
            crudo += ev.d;
            parrafo.innerHTML = negritas(limpiarIds(crudo).replace(/^\s+/, '')).replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>');
          } else if (ev.t === 'producto') {
            const p = this.#catalogo.get(ev.id); if (!p) continue;
            respuesta.productos.push(ev.id);
            if (!fila) { fila = document.createElement('div'); fila.className = 'tarjetas'; a.append(fila); }
            fila.insertAdjacentHTML('beforeend', this.#tarjeta(p, fila.children.length));
          } else if (ev.t === 'anadir') {
            this.anadir(ev.id, ev.cantidad, a);
          }
          this.#bajar();
        }
      }
      a.querySelectorAll('p').forEach((p) => { if (!p.textContent.trim() && !p.children.length) p.remove(); });
      this.#mensajes.push(respuesta);
    } catch (e) {
      if (ctrl.signal.aborted) { a.remove(); this.#mensajes = this.#mensajes.filter((m) => m !== mio); return; }
      a.classList.remove('cargando');
      a.innerHTML = '<p>No he podido responder. <button type="button" class="enlace" data-accion="reintentar">Reintentar</button></p>';
    }
  }

  #tarjeta(p, i) {
    const img = p.imagen
      ? `<img src="${esc(p.imagen)}" alt="${esc(p.nombre)}" loading="lazy" width="320" height="240">`
      : `<span class="tarjeta-sin-img" aria-hidden="true" style="--tono:${[...p.id].reduce((s, c) => s + c.charCodeAt(0), 0) % 360}">${esc((p.nombre.split(/\s+/).filter((w) => w.length > 2).slice(0, 2).map((w) => w[0]).join('') || p.nombre[0]).toUpperCase())}</span>`;
    const stock = p.stock === 0 ? '<p class="tarjeta-stock agotado">Agotado</p>' : p.stock != null && p.stock <= 5 ? '<p class="tarjeta-stock">Últimas unidades</p>' : '';
    return `<article class="tarjeta" style="--i:${i}">
  <div class="tarjeta-img">${img}</div>
  <div class="tarjeta-cuerpo">
    <h3 class="tarjeta-nombre">${esc(p.nombre)}</h3>
    ${p.resumen ? `<p class="tarjeta-resumen">${esc(p.resumen)}</p>` : ''}
    <p class="tarjeta-precio">${this.#fmt.format(p.precio)}</p>${stock}
  </div>
  <div class="tarjeta-acciones">
    <button type="button" class="btn-anadir" data-anadir="${esc(p.id)}" ${p.stock === 0 ? 'disabled' : ''} aria-label="Añadir ${esc(p.nombre)} al carrito">Añadir</button>
    ${p.url ? `<a class="enlace" href="${esc(p.url)}">Ver detalles</a>` : ''}
  </div>
</article>`;
  }

  #bajar() {
    const c = this.#q('.conversacion');
    c.scrollTo({ top: c.scrollHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  // ---------- carrito ----------

  async anadir(id, cantidad = 1, dondeConfirmar = null) {
    if (!this.#listo) await this.#cargado; // pulsado antes de que llegue el catálogo: se añade en cuanto esté
    const p = this.#catalogo.get(String(id));
    if (!p || p.stock === 0) return;
    const l = this.#carrito.find((x) => x.id === p.id);
    if (l) l.cantidad += cantidad; else this.#carrito.push({ id: p.id, cantidad });
    this.#guardar();
    this.#anunciar(`Añadido al carrito: ${p.nombre}`);
    const destino = dondeConfirmar || this.#q('.mensajes .msg-asistente:last-child');
    destino?.insertAdjacentHTML('beforeend', `<p class="confirmacion">Añadido al carrito: <strong>${esc(p.nombre)}</strong>${cantidad > 1 ? ` × ${cantidad}` : ''}. <button type="button" class="enlace" data-deshacer="${esc(p.id)}" data-cantidad="${cantidad}">Deshacer</button></p>`);
    const btn = this.#q('.btn-carrito');
    btn.classList.remove('late'); void btn.offsetWidth; btn.classList.add('late');
  }

  #cambiar(id, delta) {
    const l = this.#carrito.find((x) => x.id === id);
    if (!l) return;
    l.cantidad += delta;
    if (!(l.cantidad > 0)) this.#carrito = this.#carrito.filter((x) => x.id !== id);
    this.#guardar();
  }

  #guardar() {
    try { localStorage.setItem(CLAVE, JSON.stringify(this.#carrito)); } catch {}
    this.#pintarCarrito();
    window.dispatchEvent(new CustomEvent('asistente:carrito', { detail: this.carrito }));
  }

  #alternarCarrito(forzar) {
    const aside = this.#q('.carrito'), btn = this.#q('.btn-carrito');
    const abrir = forzar ?? aside.hidden;
    aside.hidden = !abrir;
    btn.setAttribute('aria-expanded', String(abrir));
    if (abrir) this.#pintarCarrito();
  }

  #pintarCarrito() {
    const n = this.#carrito.reduce((s, l) => s + l.cantidad, 0);
    this.#q('.contador').textContent = n;
    const vista = this.#q('.carrito-vista');
    if (!this.#fmt) return;
    const lineas = this.#carrito.map((l) => ({ ...l, p: this.#catalogo.get(l.id) })).filter((l) => l.p);
    const total = lineas.reduce((s, l) => s + l.p.precio * l.cantidad, 0);
    vista.innerHTML = `<h2 class="carrito-titulo">Tu carrito</h2>${lineas.length ? `<ul class="lineas">${lineas.map((l) => `
      <li class="linea"><div><p class="linea-nombre">${esc(l.p.nombre)}</p><p class="linea-precio">${this.#fmt.format(l.p.precio * l.cantidad)}</p></div>
        <div class="cantidad"><button type="button" data-menos="${esc(l.id)}" aria-label="Quitar una unidad de ${esc(l.p.nombre)}">−</button><span aria-label="Cantidad">${l.cantidad}</span><button type="button" data-mas="${esc(l.id)}" aria-label="Añadir una unidad de ${esc(l.p.nombre)}">+</button></div>
        <button type="button" class="enlace quitar" data-quitar="${esc(l.id)}">Quitar</button></li>`).join('')}</ul>
      <p class="total"><span>Total</span><strong>${this.#fmt.format(total)}</strong></p>
      <button type="button" class="btn-pagar" data-accion="pagar">Finalizar compra</button>` : '<p class="vacio">Aún no has añadido nada. Pídeme lo que necesites o pulsa Añadir en una tarjeta.</p>'}`;
  }

  #pagar() {
    if (this.#config.checkoutUrl) { location.href = this.#config.checkoutUrl; return; }
    const lineas = this.#carrito.map((l) => ({ ...l, p: this.#catalogo.get(l.id) })).filter((l) => l.p);
    const total = lineas.reduce((s, l) => s + l.p.precio * l.cantidad, 0);
    this.#q('.carrito-vista').innerHTML = `<h2 class="carrito-titulo">Resumen del pedido</h2>
      <ul class="lineas resumen">${lineas.map((l) => `<li class="linea"><p class="linea-nombre">${l.cantidad} × ${esc(l.p.nombre)}</p><p class="linea-precio">${this.#fmt.format(l.p.precio * l.cantidad)}</p></li>`).join('')}</ul>
      <p class="total"><span>Total</span><strong>${this.#fmt.format(total)}</strong></p>
      <p class="nota-demo">Proyecto de demostración: aquí continuaría el pago seguro de la tienda (Shopify, WooCommerce o Stripe). No se procesa ningún pago ni se guarda ningún dato.</p>
      <div class="acciones-resumen"><button type="button" class="btn-pagar secundario" data-accion="seguir">Volver al carrito</button><button type="button" class="enlace" data-accion="vaciar">Vaciar carrito</button></div>`;
  }

  #anunciar(t) { const a = this.#q('.anuncios'); a.textContent = ''; setTimeout(() => { a.textContent = t; }, 30); }
}

if (!customElements.get('asistente-compras')) customElements.define('asistente-compras', AsistenteCompras);

// La ceniza: un único sistema de partículas en WebGL2 que recorre toda la primera mitad de la web.
// Las mismas partículas son la marca, la erupción, el hoyo, el zoco, el campo, el alisio y el rocío.
// El scroll mueve `morph` (0…6) y la escena interpola entre formas con un retardo distinto por grano.
import { formaTexto, formaNube, formaHoyo, formaZoco, formaCampo, formaViento, formaGotas, type Forma, type Zona } from './formas';

const VS = /* glsl */ `#version 300 es
precision highp float;
in vec3 aS0; in vec3 aS1; in vec3 aS2; in vec3 aS3; in vec3 aS4; in vec3 aS5; in vec3 aS6;
in vec4 aSeed;
uniform float uMorph, uTime, uAspect, uPoint, uDpr, uNight, uAlpha;
uniform vec2 uPointer, uViento;
uniform vec3 uAsh, uStone, uVine, uDew, uBrasa;
out vec3 vColor; out float vAlpha; out float vHalo;

vec3 forma(int k) {
  if (k <= 0) return aS0; if (k == 1) return aS1; if (k == 2) return aS2;
  if (k == 3) return aS3; if (k == 4) return aS4; if (k == 5) return aS5; return aS6;
}
vec3 tinte(float t) {
  if (t < 0.5) return uAsh; if (t < 1.5) return uStone; if (t < 2.5) return uVine; return uDew;
}
void main() {
  float m = clamp(uMorph, 0.0, 6.0);
  int i = int(floor(min(m, 5.999)));
  float f = m - float(i);
  // Cada grano sale con su propio retardo: la forma se deshace como ceniza, no como un fundido.
  // En la noche el retardo es corto: el aire cambia de golpe y los estados limpios duran más.
  float desfase = (i >= 4) ? 0.3 : 0.6;
  float t = smoothstep(0.0, 1.0, clamp(f * (1.0 + desfase) - aSeed.x * desfase, 0.0, 1.0));
  vec3 a = forma(i), b = forma(i + 1);
  vec2 pa = a.xy, pb = b.xy;
  // El alisio: el aire húmedo corre de derecha a izquierda por encima del campo; las piedras no se mueven.
  // La corriente se calcula sobre la forma 5 y cada grano viaja directo a su sitio en ella (sin revolverse).
  float ventoso = step(2.5, aS5.z);
  float tramoV = uViento.y - uViento.x;
  float vx = uViento.x + mod(aS5.x - uViento.x - uTime * (0.08 + aSeed.w * 0.2), tramoV);
  vec2 corriente = vec2(vx, aS5.y + sin(vx * 2.2 + floor(aS5.y * 11.0) * 1.7 + uTime * 0.9) * 0.06);
  float borde = smoothstep(0.0, 0.18, vx - uViento.x) * smoothstep(0.0, 0.18, uViento.y - vx);
  if (i == 4) pb = mix(pb, corriente, ventoso);
  if (i == 5) pa = mix(pa, corriente, ventoso);
  float enViento = ((i == 4) ? t : ((i == 5) ? 1.0 - t : 0.0)) * ventoso;
  // Gota a gota: en cada hoyo el rocío viaja desde el borde hasta la cepa y se apaga al llegar (la planta bebe).
  float gotea = step(2.5, aS6.z);
  float fr = fract(uTime * (0.07 + aSeed.w * 0.09) + aSeed.x);
  float ang = aSeed.y * 6.2832 + uTime * 0.15;
  if (i == 5) pb += gotea * vec2(cos(ang), sin(ang) * 0.8) * 0.072 * (1.0 - fr);
  float enGota = ((i == 5) ? t : 0.0) * gotea;
  float bebe = smoothstep(0.0, 0.2, fr) * smoothstep(1.0, 0.8, fr);
  vec2 p = mix(pa, pb, t);
  float viaje = sin(3.14159 * t);
  // Turbulencia durante el viaje y deriva hacia abajo (la ceniza pesa).
  // En la noche el aire se desliza: casi sin remolino, para que el cambio no vuelva a parecer una nevada.
  float remolino = (i >= 4) ? 0.15 : 1.0;
  p += viaje * remolino * vec2(sin(aSeed.y * 40.0 + uTime * 0.7), cos(aSeed.z * 37.0 + uTime * 0.6)) * (0.10 + aSeed.w * 0.18);
  p.y -= viaje * remolino * 0.12 * aSeed.z;
  // Erupción: al deshacerse la marca, cada grano sube como lapilli y cae ya frío sobre el suelo.
  float erup = (i == 0) ? viaje : 0.0;
  p.y += erup * (0.22 + aSeed.z * 0.5);
  // Posada en el suelo, la ceniza apenas se mueve: no cae sin fin.
  float enNube = (i == 0) ? t : ((i == 1) ? 1.0 - t : 0.0);
  float posada = (i == 0) ? t * t : ((i == 1) ? (1.0 - t) * (1.0 - t) : 0.0);
  p += enNube * vec2(sin(uTime * 0.21 + aSeed.y * 20.0), cos(uTime * 0.17 + aSeed.x * 30.0)) * 0.012;
  // Respiración mínima en reposo.
  p += vec2(sin(uTime * 0.9 + aSeed.x * 60.0), cos(uTime * 0.8 + aSeed.y * 50.0)) * 0.0035;
  // El cursor aparta la ceniza.
  vec2 d = p - uPointer; float dist = length(d);
  p += normalize(d + 1e-5) * smoothstep(0.22, 0.0, dist) * 0.07;
  gl_Position = vec4(p.x / uAspect, p.y, 0.0, 1.0);

  float ti = t < 0.5 ? a.z : b.z;
  vec3 c = tinte(ti);
  c = mix(c, c * vec3(0.62, 0.78, 1.25), uNight * (ti < 2.5 ? 1.0 : 0.0));
  float brillo = 0.55 + aSeed.y * 0.6;
  float rocio = ti > 2.5 ? 1.0 : 0.0;
  float parpadeo = mix(1.0, 0.7 + 0.3 * sin(uTime * (1.5 + aSeed.x * 3.0) + aSeed.z * 80.0), rocio);
  brillo = mix(brillo, 1.0 + aSeed.y * 0.45, rocio);
  // Los lapilli salen al rojo y se enfrían en el aire.
  float calor = erup * smoothstep(0.3, 1.0, aSeed.w);
  c = mix(c, uBrasa, calor);
  brillo = mix(brillo, 1.35, calor);
  // posada en el suelo, la ceniza es gris y tenue: polvo, no estrellas
  c = mix(c, c * vec3(0.62, 0.58, 0.54), posada);
  vColor = c * brillo;
  vAlpha = (0.55 + 0.45 * aSeed.w) * mix(1.0, 0.55, posada) * parpadeo * uAlpha * mix(1.0, borde, enViento) * mix(1.0, bebe, enGota);
  vHalo = rocio;
  // el rocío lleva halo: el sprite crece y el núcleo sigue siendo pequeño
  float s = uPoint * (0.55 + aSeed.y * 1.1) * (ti > 1.5 && ti < 2.5 ? 1.35 : 1.0) * mix(1.0, 2.6, rocio);
  gl_PointSize = s * uDpr * mix(1.0, 1.25, viaje);
}`;

const FS = /* glsl */ `#version 300 es
precision mediump float;
in vec3 vColor; in float vAlpha; in float vHalo;
out vec4 o;
void main() {
  float r = length(gl_PointCoord - 0.5);
  float a = mix(smoothstep(0.5, 0.15, r), max(smoothstep(0.2, 0.05, r), smoothstep(0.5, 0.0, r) * 0.3), vHalo) * vAlpha;
  if (a < 0.01) discard;
  o = vec4(vColor * a, a);
}`;

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

/** Dónde está el texto de cada escena (px desde arriba y desde la izquierda, con la escena ya fijada): la ceniza lo esquiva. */
export type Medidas = { marcaY: number; marcaAlto: number; suelo: number; derecha: number };
export type OpcionesCeniza = {
  n: number; fuente: string; medir: () => Medidas;
  colores: { ash: string; stone: string; vine: string; dew: string; brasa: string };
};
const FORMAS = 7;

export class Ceniza {
  morph = 0;
  noche = 0;
  alpha = 1;
  #gl: WebGL2RenderingContext;
  #prog!: WebGLProgram;
  #vao!: WebGLVertexArrayObject;
  #bufs: WebGLBuffer[] = [];
  #u: Record<string, WebGLUniformLocation | null> = {};
  #n: number;
  #raf = 0;
  #vivo = false;
  #t0 = performance.now();
  #aspect = 1;
  #puntero = [9, 9];
  #punteroObj = [9, 9];
  #queria = false;
  #plazo = 0;

  private canvas: HTMLCanvasElement;
  private op: OpcionesCeniza;
  constructor(canvas: HTMLCanvasElement, op: OpcionesCeniza) {
    this.canvas = canvas; this.op = op;
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('Sin WebGL2');
    this.#gl = gl;
    this.#n = op.n;
    this.#compilar();
    this.#redimensionar(true);
    new ResizeObserver(() => this.#redimensionar()).observe(canvas);
    window.addEventListener('pointermove', this.#mover, { passive: true });
    document.documentElement.addEventListener('pointerleave', this.#salir);
    // Si el sistema retira el contexto (móvil en segundo plano), se rehace al volver.
    // Si no vuelve en unos segundos, se avisa (evento 'ceniza:perdida') para enseñar las fotos de respaldo.
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault(); this.#queria = this.#vivo; this.pause();
      this.#plazo = window.setTimeout(() => canvas.dispatchEvent(new CustomEvent('ceniza:perdida', { bubbles: true })), 3000);
    });
    canvas.addEventListener('webglcontextrestored', () => {
      clearTimeout(this.#plazo); this.#compilar(); this.#redimensionar(true);
      canvas.dispatchEvent(new CustomEvent('ceniza:vuelta', { bubbles: true }));
      if (this.#queria) this.play();
    });
  }

  #salir = () => { this.#punteroObj = [9, 9]; };
  #mover = (e: PointerEvent) => {
    const r = this.canvas.getBoundingClientRect();
    this.#punteroObj = [((e.clientX - r.left) / r.width * 2 - 1) * this.#aspect, -(e.clientY - r.top) / r.height * 2 + 1];
  };

  #compilar() {
    const gl = this.#gl;
    const sh = (tipo: number, src: string) => {
      const s = gl.createShader(tipo)!; gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link');
    this.#prog = p;
    for (const k of ['uMorph', 'uTime', 'uAspect', 'uPoint', 'uDpr', 'uNight', 'uAlpha', 'uPointer', 'uViento', 'uAsh', 'uStone', 'uVine', 'uDew', 'uBrasa']) this.#u[k] = gl.getUniformLocation(p, k);
    this.#vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.#vao);
    this.#bufs = [];
    for (let k = 0; k <= FORMAS; k++) {
      const b = gl.createBuffer()!; this.#bufs.push(b);
      const loc = gl.getAttribLocation(p, k < FORMAS ? `aS${k}` : 'aSeed');
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, k < FORMAS ? 3 : 4, gl.FLOAT, false, 0, 0);
    }
    const semillas = new Float32Array(this.#n * 4);
    for (let i = 0; i < semillas.length; i++) semillas[i] = Math.random();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#bufs[FORMAS]); gl.bufferData(gl.ARRAY_BUFFER, semillas, gl.STATIC_DRAW);
  }

  #formas(): Forma[] {
    const n = this.#n, a = this.#aspect, movil = a < 0.9;
    const m = this.#medidas, y = (px: number) => 1 - (2 * px) / this.#h, x = (px: number) => ((2 * px) / this.#w - 1) * a;
    // En móvil el texto ocupa la mitad de arriba: las formas viven abajo. En escritorio, a la derecha.
    const techo = Math.min(movil ? -0.02 : 1, y(m.suelo) - 0.05); // por debajo del último renglón
    const r = movil ? Math.min(0.33, (techo + 1) * 0.36) : 0.62;
    const cx = movil ? 0 : a * 0.32, cy = movil ? Math.min(-0.45, techo - r * 1.3) : 0;
    const campo = movil ? formaCampo(n, a, -Infinity, techo - 0.1, 0.2) : formaCampo(n, a, Math.max(-a * 0.18, x(m.derecha) + 0.13), Infinity, 0.26);
    // el alisio sopla por la misma zona que ocupa el campo, sin pasar por debajo del texto
    this.#zona = movil ? { x0: -a * 1.08, x1: a * 1.08, y0: -1.05, y1: techo - 0.14 } : { x0: Math.max(-a * 0.16, x(m.derecha) + 0.05), x1: a * 1.08, y0: -1.0, y1: 0.98 };
    const viento = formaViento(campo, this.#zona);
    return [
      formaTexto(n, 'TEFRA', this.op.fuente, a, Math.min(movil ? 0.42 : 0.56, (2 * m.marcaAlto) / this.#h), y(m.marcaY)),
      formaNube(n, a),
      formaHoyo(n, r, cx, cy),
      formaZoco(n, r, cx, cy),
      campo,
      viento,
      formaGotas(campo, viento),
    ];
  }

  #zona: Zona = { x0: -1, x1: 1, y0: -1, y1: 1 };
  #medidas!: Medidas;
  #ultimo = '';
  #w = 0;
  #h = 0;
  #redimensionar(forzar = false) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    if (!forzar && w === this.#w && h === this.#h) return;
    this.#w = w; this.#h = h;
    this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
    this.#gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    this.#aspect = w / h;
    // Las formas dependen de la proporción; en móvil la barra de direcciones cambia el alto sin cambiar el diseño.
    this.#medidas = this.op.medir();
    const clave = [Math.round(this.#aspect * 10), ...Object.values(this.#medidas).map((v) => Math.round(v / 8))].join();
    if (forzar || clave !== this.#ultimo) {
      this.#ultimo = clave;
      const gl = this.#gl;
      this.#formas().forEach((f, k) => { gl.bindBuffer(gl.ARRAY_BUFFER, this.#bufs[k]); gl.bufferData(gl.ARRAY_BUFFER, f, gl.STATIC_DRAW); });
    }
  }

  #dibujar() {
    const gl = this.#gl, u = this.#u;
    const t = (performance.now() - this.#t0) / 1000;
    this.#puntero[0] += (this.#punteroObj[0] - this.#puntero[0]) * 0.12;
    this.#puntero[1] += (this.#punteroObj[1] - this.#puntero[1]) * 0.12;
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    if (this.alpha <= 0) return; // apagada entre escenas: no hay nada que dibujar
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.#prog); gl.bindVertexArray(this.#vao);
    gl.uniform1f(u.uMorph, this.morph); gl.uniform1f(u.uTime, t); gl.uniform1f(u.uAspect, this.#aspect);
    gl.uniform1f(u.uPoint, this.#aspect < 0.9 ? 2.2 : 2.6); gl.uniform1f(u.uDpr, Math.min(window.devicePixelRatio || 1, 2));
    gl.uniform1f(u.uNight, this.noche); gl.uniform1f(u.uAlpha, this.alpha);
    gl.uniform2f(u.uPointer, this.#puntero[0], this.#puntero[1]);
    gl.uniform2f(u.uViento, this.#zona.x0, this.#zona.x1);
    const c = this.op.colores;
    gl.uniform3fv(u.uAsh, hex(c.ash)); gl.uniform3fv(u.uStone, hex(c.stone)); gl.uniform3fv(u.uVine, hex(c.vine)); gl.uniform3fv(u.uDew, hex(c.dew)); gl.uniform3fv(u.uBrasa, hex(c.brasa));
    gl.drawArrays(gl.POINTS, 0, this.#n);
  }

  #bucle = () => { this.#dibujar(); this.#raf = requestAnimationFrame(this.#bucle); };
  play() { if (this.#vivo) return; this.#vivo = true; this.#raf = requestAnimationFrame(this.#bucle); }
  /** Detiene el bucle y limpia el lienzo: fuera de sus escenas no debe quedar ningún fotograma congelado. */
  pause() { if (!this.#vivo) return; this.#vivo = false; cancelAnimationFrame(this.#raf); const gl = this.#gl; gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
}

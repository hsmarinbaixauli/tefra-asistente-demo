// La cortina de los más pedidos: un plano WebGL2 que compone, por vino, su color, su nombre gigante
// y su botella. Al cambiar de vino, una cortina curva barre la pantalla de derecha a izquierda;
// junto a ella las letras se licúan (desplazamiento con ruido y curvas de nivel que invierten el color)
// y las botellas entran y salen con la cortina, balanceándose con la velocidad del scroll.

export type Vino = { palabra: string; fondo: string; tinta: string; img: HTMLImageElement };
export type Zona = { x: number; y: number; w: number; h: number }; // en px CSS, relativa al lienzo
type Opciones = { arco: number; liquido: number; ancho: number; viaje: number };

const VS = /* glsl */ `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FS = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uPalA, uPalB, uBotA, uBotB;
uniform vec2 uRes;
uniform float uT, uHayB, uTiempo, uArco, uLiquido, uAncho, uVertical;
uniform vec4 uCajaA, uCajaB; // centro.xy, largo, grueso (px de dispositivo)
uniform float uGiroA, uGiroB, uListoA, uListoB;
uniform vec3 uFondoA, uFondoB, uTintaA, uTintaB;
out vec4 color;

// ruido simplex 2D (Ashima Arts, licencia MIT)
vec3 permute(vec3 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }
float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz; x12.xy -= i1;
  i = mod(i, 289.0);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m; m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

vec4 botella(sampler2D tex, vec4 caja, float giro, vec2 p, float lod) {
  vec2 d = p - caja.xy;
  float c = cos(giro), s = sin(giro);
  d = vec2(c * d.x + s * d.y, -s * d.x + c * d.y);
  vec2 q = uVertical > 0.5 ? vec2(-d.y, d.x) : d; // en móvil, la botella de pie (cuello arriba)
  vec2 uv = q / caja.zw + 0.5;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec4(0.0);
  return textureLod(tex, uv, lod);
}

// sombra de contacto: una cápsula difusa bajo la botella, sin bordes (no depende del recorte del sprite)
float sombra(vec4 caja, float giro, vec2 p) {
  vec2 d = p - caja.xy - vec2(0.0, caja.w * 0.24);
  float c = cos(giro), s = sin(giro);
  d = vec2(c * d.x + s * d.y, -s * d.x + c * d.y);
  vec2 q = uVertical > 0.5 ? vec2(-d.y, d.x) : d;
  float r = caja.w * 0.3;
  float dist = length(vec2(max(abs(q.x) - caja.z * 0.4, 0.0), q.y)) - r;
  return 1.0 - smoothstep(-r * 0.8, caja.w * 0.6, dist);
}

vec3 capa(sampler2D pal, sampler2D bot, vec4 caja, float giro, float listo, vec2 uv, vec2 p, vec2 desp) {
  vec3 c = texture(pal, uv + desp).rgb;
  if (listo > 0.5) {
    c *= 1.0 - sombra(caja, giro, p) * 0.32;
    vec4 b = botella(bot, caja, giro, p, 0.0); // premultiplicada
    c = c * (1.0 - b.a) + b.rgb;
  }
  return c;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 uv = p / uRes;
  float k = 2.0 * uv.y - 1.0;
  float s = mix(1.0 + uArco + 0.03, -0.03, uT);
  float frente = uHayB > 0.5 ? s - uArco * (1.0 - k * k) : 9.0;
  float aspecto = uRes.x / max(uRes.x, uRes.y);
  float dist = (uv.x - frente) * aspecto;
  float env = uHayB * smoothstep(0.0, 0.05, uT) * smoothstep(1.0, 0.95, uT);
  float zona = exp(-abs(dist) * uAncho) * env;

  vec2 a = uv * vec2(uRes.x / uRes.y, 1.0);
  float n1 = snoise(a * 2.4 + vec2(uTiempo * 0.22, 0.0));
  float n2 = snoise(a * 3.3 + vec2(3.7, uTiempo * 0.18));
  // las letras se estiran hacia la cortina: las que salen hacia la derecha, las que entran hacia la izquierda
  vec2 desp = vec2(n1 * 0.55 + sign(dist) * 0.85, n2 * 0.9) * uLiquido * zona;

  vec3 colA = capa(uPalA, uBotA, uCajaA, uGiroA, uListoA, uv, p, desp);
  vec3 col = colA;
  if (uHayB > 0.5) {
    vec3 colB = capa(uPalB, uBotB, uCajaB, uGiroB, uListoB, uv, p, desp);
    float px = 1.5 / uRes.x;
    float lado = smoothstep(-px, px, dist);
    col = mix(colA, colB, lado);
    // curvas de nivel del líquido, solo pegadas a la cortina: invierten fondo y tinta
    vec3 fondo = mix(uFondoA, uFondoB, lado), tinta = mix(uTintaA, uTintaB, lado);
    float iso = fract((n1 + n2) * 1.6 + dist * 16.0 - uTiempo * 0.35);
    float linea = smoothstep(0.0, 0.03, iso) * (1.0 - smoothstep(0.05, 0.08, iso));
    linea *= smoothstep(0.3, 0.85, zona);
    col = mix(col, fondo + tinta - col, linea * 0.9);
  }
  color = vec4(col, 1.0);
}`;

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

export class Cortina {
  #gl: WebGL2RenderingContext;
  #lienzo: HTMLCanvasElement;
  #vinos: Vino[];
  #op: Opciones;
  #prog!: WebGLProgram;
  #u: Record<string, WebGLUniformLocation | null> = {};
  #paletas: WebGLTexture[] = [];
  #botellas: (WebGLTexture | null)[] = [];
  #cajas: { cx: number; cy: number; largo: number }[] = [];
  #dpr = 1;
  #vertical = false;
  #zona: Zona = { x: 0, y: 0, w: 1, h: 1 };
  #perdido = false;
  #fuente: string;
  #alCambiar: (vivo: boolean) => void;
  #buf: WebGLBuffer | null = null;
  #shaders: WebGLShader[] = [];
  #medida = '';

  /** alCambiar(false) al perder el contexto WebGL y alCambiar(true) al recuperarlo. */
  constructor(lienzo: HTMLCanvasElement, vinos: Vino[], op: Opciones, fuente: string, alCambiar: (vivo: boolean) => void = () => {}) {
    const gl = lienzo.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false });
    if (!gl) throw new Error('sin WebGL2');
    this.#gl = gl; this.#lienzo = lienzo; this.#vinos = vinos; this.#op = op; this.#fuente = fuente; this.#alCambiar = alCambiar;
    this.#montar();
    lienzo.addEventListener('webglcontextlost', this.#alPerder);
    lienzo.addEventListener('webglcontextrestored', this.#alRecuperar);
  }

  #alPerder = (e: Event) => { e.preventDefault(); this.#perdido = true; this.#alCambiar(false); };
  #alRecuperar = () => {
    this.#perdido = false;
    this.#paletas = []; this.#botellas = [];
    this.#montar();
    this.#pintarPaletas();
    this.#alCambiar(true);
  };

  #montar() {
    const gl = this.#gl;
    const sh = (tipo: number, src: string) => {
      const s = gl.createShader(tipo)!;
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
      this.#shaders.push(s);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'link');
    this.#prog = prog;
    gl.useProgram(prog);
    this.#shaders = this.#shaders.slice(-2);
    const buf = gl.createBuffer();
    this.#buf = buf;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    for (const n of ['uPalA', 'uPalB', 'uBotA', 'uBotB', 'uRes', 'uT', 'uHayB', 'uTiempo', 'uArco', 'uLiquido', 'uAncho', 'uVertical',
      'uCajaA', 'uCajaB', 'uGiroA', 'uGiroB', 'uListoA', 'uListoB', 'uFondoA', 'uFondoB', 'uTintaA', 'uTintaB']) {
      this.#u[n] = gl.getUniformLocation(prog, n);
    }
    gl.uniform1i(this.#u.uPalA, 0); gl.uniform1i(this.#u.uPalB, 1);
    gl.uniform1i(this.#u.uBotA, 2); gl.uniform1i(this.#u.uBotB, 3);
    this.#botellas = this.#vinos.map(() => null);
  }

  /** Recalcula tamaño, composición (horizontal o de pie) y vuelve a pintar los nombres. */
  medir(zona: Zona, vertical: boolean) {
    const r = this.#lienzo.getBoundingClientRect();
    this.#dpr = Math.min(devicePixelRatio || 1, vertical ? 2 : 1.5);
    const w = Math.max(2, Math.round(r.width * this.#dpr)), h = Math.max(2, Math.round(r.height * this.#dpr));
    const medida = [w, h, vertical, Math.round(zona.x), Math.round(zona.y), Math.round(zona.w), Math.round(zona.h)].join();
    if (medida === this.#medida) return;
    this.#medida = medida;
    if (this.#lienzo.width !== w || this.#lienzo.height !== h) { this.#lienzo.width = w; this.#lienzo.height = h; }
    this.#zona = zona; this.#vertical = vertical;
    this.#pintarPaletas();
  }

  // Un lienzo 2D por vino: fondo + nombre gigante, que el shader deforma al paso de la cortina.
  #pintarPaletas() {
    if (this.#perdido) return;
    const gl = this.#gl, W = this.#lienzo.width, H = this.#lienzo.height, d = this.#dpr, z = this.#zona;
    const c2 = document.createElement('canvas');
    c2.width = W; c2.height = H;
    const g = c2.getContext('2d')!;
    this.#cajas = [];
    this.#vinos.forEach((v, i) => {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = v.fondo; g.fillRect(0, 0, W, H);
      const texto = v.palabra.toLocaleUpperCase('es');
      g.font = `900 ultra-condensed 100px ${this.#fuente}`;
      if ('fontStretch' in g) (g as CanvasRenderingContext2D & { fontStretch: string }).fontStretch = 'ultra-condensed';
      const m = g.measureText(texto);
      const anchoT = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
      const altoT = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
      // en horizontal llena el ancho de la zona; de pie, su alto
      const [largo, grueso] = this.#vertical ? [z.h * 0.98, z.w * 0.92] : [z.w * 0.98, z.h * 0.94];
      const esc = Math.min((largo * d) / anchoT, (grueso * d) / altoT);
      const cx = (z.x + z.w / 2) * d, cy = (z.y + z.h / 2) * d;
      g.translate(cx, cy);
      if (this.#vertical) g.rotate(-Math.PI / 2);
      g.scale(esc, esc);
      g.fillStyle = v.tinta;
      g.textBaseline = 'alphabetic'; g.textAlign = 'left';
      // la tinta del texto, centrada exactamente en el origen
      g.fillText(texto, (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
      const tex = this.#paletas[i] ?? gl.createTexture()!;
      this.#paletas[i] = tex;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c2);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      // la botella, centrada sobre el nombre: en horizontal ~60 % del ancho; de pie, casi todo el alto
      const largoB = this.#vertical ? z.h * 0.94 : Math.min(z.w * 0.6, z.h * 2.1);
      this.#cajas.push({ cx: cx / d, cy: cy / d, largo: largoB });
    });
  }

  #subirBotella(i: number) {
    const img = this.#vinos[i].img;
    if (this.#botellas[i] || !img.complete || !img.naturalWidth) return !!this.#botellas[i];
    const gl = this.#gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); // la botella se reduce en móvil
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.#botellas[i] = tex;
    return true;
  }

  /** a → b con avance t (0-1, ya suavizado); giro en radianes para el vaivén de la botella. */
  dibujar(a: number, b: number, t: number, tiempo: number, giro: number): boolean {
    if (this.#perdido || !this.#paletas.length) return false;
    const gl = this.#gl, d = this.#dpr, W = this.#lienzo.width, H = this.#lienzo.height, u = this.#u;
    const hayB = b !== a && t > 0;
    gl.viewport(0, 0, W, H);
    gl.useProgram(this.#prog);
    gl.uniform2f(u.uRes, W, H);
    gl.uniform1f(u.uT, t);
    gl.uniform1f(u.uHayB, hayB ? 1 : 0);
    gl.uniform1f(u.uTiempo, tiempo);
    gl.uniform1f(u.uArco, this.#op.arco);
    gl.uniform1f(u.uLiquido, this.#op.liquido);
    gl.uniform1f(u.uAncho, this.#op.ancho);
    gl.uniform1f(u.uVertical, this.#vertical ? 1 : 0);
    const viaje = this.#op.viaje * (W / d);
    const caja = (i: number, dx: number, loc: WebGLUniformLocation | null) => {
      const c = this.#cajas[i], img = this.#vinos[i].img;
      const prop = img.naturalWidth ? img.naturalHeight / img.naturalWidth : 0.29;
      gl.uniform4f(loc, (c.cx + dx) * d, c.cy * d, c.largo * d, c.largo * prop * d);
    };
    const bind = (unidad: number, tex: WebGLTexture | null | undefined) => { gl.activeTexture(gl.TEXTURE0 + unidad); gl.bindTexture(gl.TEXTURE_2D, tex ?? null); };
    bind(0, this.#paletas[a]);
    bind(1, this.#paletas[hayB ? b : a]);
    const listoA = this.#subirBotella(a), listoB = hayB ? this.#subirBotella(b) : false;
    bind(2, this.#botellas[a]);
    bind(3, this.#botellas[hayB ? b : a]);
    gl.uniform1f(u.uListoA, listoA ? 1 : 0);
    gl.uniform1f(u.uListoB, listoB ? 1 : 0);
    caja(a, hayB ? -t * viaje : 0, u.uCajaA);
    caja(hayB ? b : a, hayB ? (1 - t) * viaje : 0, u.uCajaB);
    gl.uniform1f(u.uGiroA, giro);
    gl.uniform1f(u.uGiroB, giro);
    const [fa, fb] = [hex(this.#vinos[a].fondo), hex(this.#vinos[hayB ? b : a].fondo)];
    const [ta, tb] = [hex(this.#vinos[a].tinta), hex(this.#vinos[hayB ? b : a].tinta)];
    gl.uniform3f(u.uFondoA, fa[0], fa[1], fa[2]); gl.uniform3f(u.uFondoB, fb[0], fb[1], fb[2]);
    gl.uniform3f(u.uTintaA, ta[0], ta[1], ta[2]); gl.uniform3f(u.uTintaB, tb[0], tb[1], tb[2]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return listoA && (!hayB || listoB); // false: falta alguna botella, hay que volver a dibujar
  }

  destroy() {
    this.#lienzo.removeEventListener('webglcontextlost', this.#alPerder);
    this.#lienzo.removeEventListener('webglcontextrestored', this.#alRecuperar);
    const gl = this.#gl;
    [...this.#paletas, ...this.#botellas].forEach((t) => t && gl.deleteTexture(t));
    this.#shaders.forEach((sh) => gl.deleteShader(sh));
    if (this.#buf) gl.deleteBuffer(this.#buf);
    gl.deleteProgram(this.#prog);
  }
}

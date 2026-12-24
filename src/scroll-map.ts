// Fuente única de duraciones y puntos de cada beat (docs/scroll-map.md).
// Las duraciones van en % de la altura de la ventana (100 = una pantalla de scroll).
// Los tramos [inicio, fin] van en progreso 0-1 de la escena fijada.
export const beats = {
  gancho: {
    // la marca estalla como una erupción (lapilli al rojo) mientras el gancho sale por arriba;
    // la ceniza ya está en el suelo antes de que llegue el hoyo, para que se esparza y se junte sin pausa
    start: 'top top', end: 'bottom top',
    morph: [0, 1] as const,
    erupcion: [0, 0.7] as const,
  },
  anio: {
    // la cifra se derrite (eje YEAR de Climate Crisis) mientras cruza la pantalla
    start: 'top 75%', end: 'bottom 35%',
    year: [1979, 2050] as const,
  },
  hoyo: {
    durationVh: { desktop: 320, mobile: 240 },
    scrub: 0.6,
    // cada forma se queda quieta un rato antes del siguiente cambio (cráter, zoco y campo se leen limpios)
    cavar: [0.0, 0.22] as const, // ceniza posada → cráter (morph 1 → 2)
    proteger: [0.3, 0.5] as const, // cráter → zoco (2 → 3)
    repetir: [0.6, 0.78] as const, // zoco → campo (3 → 4)
    foto: [0.86, 1.0] as const, // el campo de puntos se convierte en La Geria real
    textos: [0.0, 0.29, 0.59] as const, // cuándo entra cada verbo
    alfaFinal: 0.22, // la ceniza queda tenue sobre la foto
  },
  noche: {
    // sin foto: el alisio cruza el campo de ceniza y deja el rocío dentro de cada hoyo
    durationVh: { desktop: 260, mobile: 220 },
    scrub: 1,
    vuelve: [0.0, 0.14] as const, // la ceniza recupera intensidad al dejar atrás la foto de La Geria
    viento: [0.06, 0.3] as const, // campo → alisio (4 → 5): las piedras se quedan, el resto se vuelve aire
    rocio: [0.5, 0.68] as const, // alisio → rocío (5 → 6): la humedad cae dentro de cada hoyo
    anochece: [0.0, 0.45] as const, // la piedra se enfría a azul; el rocío no
    remate: [0.66, 0.76] as const, // "La planta bebe del aire."
    apaga: [0.9, 1.0] as const, // la ceniza se apaga antes de 1730
  },
  top: {
    // los tres más pedidos: cortina curva que barre de derecha a izquierda y letras que se licúan al paso
    durationVh: { desktop: 320, mobile: 280 },
    scrub: 0.8,
    cambios: [[0.2, 0.38], [0.6, 0.78]] as const, // tramos de cada cambio de vino
    paradas: [0.08, 0.49, 0.92] as const, // dónde aterrizan las pestañas y las flechas
    // avance del cambio (0-1) en que la cortina cruza cada pieza del DOM: ahí cambia su color.
    // La ficha se oculta entre fichaSale y fichaEntra, mientras la cortina pasa por encima.
    ui: {
      escritorio: { fichaSale: 0.6, fichaEntra: 0.9, izq: 0.86, der: 0.2, pes: 0.37 },
      movil: { fichaSale: 0.14, fichaEntra: 0.9, izq: 0.86, der: 0.26, pes: 0.72 },
    },
    arco: 0.2, // cuánto se adelanta el centro de la cortina (fracción del ancho)
    liquido: 0.075, // fuerza de la deformación de las letras junto a la cortina
    ancho: 9, // qué rápido se apaga la deformación al alejarse de la cortina
    viaje: 0.75, // cuánto viaja la botella al entrar y salir (fracción del ancho)
    vaiven: { rigidez: 70, freno: 7, empuje: 0.05, maximo: 0.07 }, // la botella se balancea con la velocidad del scroll
    saltoS: 1.3, // duración del salto al pulsar una pestaña
  },
  // la ceniza solo se dibuja del gancho al final del pin de la noche
  vigiaCeniza: { start: 'top bottom', end: 'bottom bottom' },
  // el HUD acompaña la historia del hoyo a las uvas
  hud: { start: 'top 40%', end: 'top 80%' },
  relevo: { sale: 0.04, entra: 0.05, antes: 0.02, despues: 0.01, y: 28 }, // cambio de verbo en el hoyo
  ganchoSalida: { yPercent: -18, opacidadHasta: 0.7, zoom: 1.12 },
  anioCifra: { scrub: 0.4, y: [-6, 8] as const },
  lenis: { lerp: 0.11, offset: -56 },
  uvas: { velocidadMax: 9, skewMax: 8, base: 0.55 },
  entrada: { start: 'top 82%', y: 24, stagger: 0.07, duration: 1 },
  encender: { start: 'top 80%', stagger: 0.028, duration: 1.1 },
  placeholders: { cadaMs: 3200 },
} as const;

export const curva = 'expo.out';

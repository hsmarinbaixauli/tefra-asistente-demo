// B07 · Estado en vivo: la hora real en Lanzarote y cuándo sale la próxima visita (martes a sábado, 11:00 y 17:00).
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { $ } from '../ctx';
import { beats } from '../scroll-map';

const ZONA = 'Atlantic/Canary';
const SALIDAS = [11 * 60, 17 * 60];
const DURA = 90;
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const hayVisita = (d: number) => d >= 2 && d <= 6;

function ahoraEnLaFinca(fecha = new Date()) {
  const partes = new Intl.DateTimeFormat('en-GB', { timeZone: ZONA, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(fecha);
  const v = (t: string) => partes.find((p) => p.type === t)?.value || '';
  const dia = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(v('weekday'));
  const min = Number(v('hour')) * 60 + Number(v('minute'));
  return { dia, min, hora: `${v('hour')}:${v('minute')}` };
}

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export function estadoVisitas(fecha = new Date()) {
  const { dia, min, hora } = ahoraEnLaFinca(fecha);
  if (hayVisita(dia)) {
    const enCurso = SALIDAS.find((s) => min >= s && min < s + DURA);
    if (enCurso != null) return { hora, enCurso: true, cuando: `ahora mismo: salió a las ${hhmm(enCurso)}`, falta: 0 };
    const hoy = SALIDAS.find((s) => s > min);
    if (hoy != null) return { hora, enCurso: false, cuando: `hoy a las ${hhmm(hoy)}`, falta: hoy - min };
  }
  for (let k = 1; k <= 7; k++) {
    const d = (dia + k) % 7;
    if (hayVisita(d)) return { hora, enCurso: false, cuando: `${k === 1 ? 'mañana' : `el ${DIAS[d]}`} a las ${hhmm(SALIDAS[0])}`, falta: null };
  }
  return { hora, enCurso: false, cuando: '', falta: null };
}

export function initVivo() {
  const hud = $('[data-hud]');
  const hudHora = $('[data-hud-hora]');
  const hudEstado = $('[data-hud-estado]');
  const vivo = $('[data-vivo]');
  const pintar = () => {
    const e = estadoVisitas();
    if (hudHora) hudHora.textContent = `Lanzarote ${e.hora}`;
    if (hudEstado) {
      hudEstado.textContent = e.enCurso ? 'Visita en curso en la finca' : `Próxima visita ${e.cuando}`;
      hudEstado.classList.toggle('abierta', e.enCurso);
    }
    if (vivo) {
      const falta = e.falta && e.falta <= 120 ? ` Quedan ${e.falta} minutos.` : '';
      vivo.innerHTML = e.enCurso
        ? `En la finca son las <strong>${e.hora}</strong> y hay un grupo bajando a un hoyo. Visitas de martes a sábado a las 11:00 y a las 17:00.`
        : `En la finca son las <strong>${e.hora}</strong>. La próxima visita sale <strong>${e.cuando}</strong>.${falta}`;
    }
  };
  pintar();
  setInterval(pintar, 30_000);

  // El HUD acompaña la historia (del hoyo a las uvas) y desaparece en la tienda, para no tapar ningún botón.
  if (hud) ScrollTrigger.create({
    trigger: '#hoyo', start: beats.hud.start, endTrigger: '#favoritos', end: beats.hud.end, refreshPriority: -1,
    onToggle: (s) => hud.classList.toggle('visible', s.isActive),
  });
}

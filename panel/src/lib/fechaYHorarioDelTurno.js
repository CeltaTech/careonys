import { fechaVisible } from './fechaVisible.js';
import { horaCorta } from './horarioDeTurnoGuardia.js';

/* El día y el horario de un turno de guardia en un renglón: «10/4/2027 · 08:00 – 16:00». Sin turno,
   un guion. */
export function fechaYHorarioDelTurno(turno_guardia, locale) {
  if (!turno_guardia) return '—';
  const { fecha, hora_inicio, hora_fin } = turno_guardia;
  return `${fechaVisible(fecha, locale)} · ${horaCorta(hora_inicio)} – ${horaCorta(hora_fin)}`;
}

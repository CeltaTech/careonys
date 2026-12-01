// Cuándo pasó o vence algo, dicho como lo dice el Inicio: «Hoy 14:30», «Ayer 08:00», o la fecha.
// ============================================================================
//
// Hay dos clases de momento. El de un turno de guardia es una hora de reloj escrita sin zona
// (`2026-12-01T08:00`): ya está en la hora de la Prestadora, y pasarlo por `new Date` lo correría
// según el aparato de quien mira. El de un hecho guardado por la base trae su zona
// (`2026-12-01T11:00:00Z`) y se pasa a la hora de la Prestadora.

import { diaDelMomento, horaDelMomento, sumarDias } from './horarios';

const SIN_ZONA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;

/** El día de un momento: el escrito, si no tiene zona; el de la Prestadora, si la tiene. */
function diaDe(momento) {
  if (typeof momento === 'string' && SIN_ZONA.test(momento)) return momento.slice(0, 10);
  return diaDelMomento(momento);
}

/** La hora de un momento, con el mismo criterio que el día. */
function horaDe(momento, locale) {
  if (typeof momento === 'string' && SIN_ZONA.test(momento)) return momento.slice(11, 16);
  if (typeof momento === 'string' && !momento.includes('T')) return '';
  return horaDelMomento(momento, locale);
}

/**
 * `{ relativo, fecha, hora }`:
 *   relativo → 'hoy', 'ayer' o 'manana' si cae en alguno de esos días; si no, `null`.
 *   fecha    → el día con día y mes, en el orden del idioma.
 *   hora     → la hora de reloj; vacía si el momento no tiene hora o si `soloDia`.
 * Sin momento, `null`.
 */
export function cuandoDelCaso(momento, hoy, { soloDia = false, locale } = {}) {
  if (!momento) return null;
  const dia = diaDe(momento);
  if (!dia) return null;
  let relativo = null;
  if (dia === hoy) relativo = 'hoy';
  else if (dia === sumarDias(hoy, -1)) relativo = 'ayer';
  else if (dia === sumarDias(hoy, 1)) relativo = 'manana';
  const fecha = new Date(`${dia}T12:00:00`).toLocaleDateString(locale, { day: '2-digit', month: '2-digit' });
  return { relativo, fecha, hora: soloDia ? '' : horaDe(momento, locale) };
}

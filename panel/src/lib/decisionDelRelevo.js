/* La alarma de relevo que espera una decisión: llegó el Asistente que faltaba.
   ==========================================================================

   El Asistente asignado al turno de guardia no llegaba, se buscó un reemplazo, y después llegó
   igual. Ahora hay dos personas para un solo turno, y el Coordinador decide quién se queda. Hasta
   que decide, la alarma sigue en pie aunque ya tuviera reemplazo: suena, se ve arriba y se ve en
   Continuidad.

   Un solo lugar para la regla, porque la piden la barra de arriba, Estado actual y Continuidad.
   Sin pantalla y sin base: se prueba solo. */

/** Quién se queda en el turno de guardia, con los mismos valores que admite la base. */
export const SE_QUEDA = Object.freeze({ TITULAR: 'titular', REEMPLAZO: 'reemplazo' });

/**
 * El filtro de las alarmas de relevo en pie: las que siguen sin resolver y las que esperan la
 * decisión, aunque ya estén resueltas. Va en `.or()` de la consulta.
 */
export const FILTRO_DE_LAS_ALARMAS_EN_PIE =
  'resuelto_at.is.null,and(titular_llego_at.not.is.null,titular_decision.is.null)';

/** Si la alarma espera que el Coordinador decida quién se queda. */
export function esperaLaDecision(incidente) {
  return Boolean(incidente?.titular_llego_at) && !incidente?.titular_decision;
}

/** Desde cuándo está en pie: la que espera la decisión, desde que llegó el Asistente que faltaba. */
export function desdeCuandoEstaEnPie(incidente) {
  return esperaLaDecision(incidente) ? incidente.titular_llego_at : incidente?.iniciado_at;
}

/** Adónde lleva la alarma que espera la decisión: a continuidad, con esa alarma señalada. */
export function destinoDeLaDecision(incidenteId) {
  return `/turnos-guardia?vista=continuidad&alarma=${encodeURIComponent(incidenteId)}`;
}

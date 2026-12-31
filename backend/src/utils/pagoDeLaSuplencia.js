/* Qué turnos de guardia cubrió otro Asistente
   ==========================================================================

   QUÉ ES UNA SUPLENCIA ACÁ. Un turno de guardia que le tocaba a un titular y terminó haciendo otro
   Asistente, el suplente. El turno queda a nombre del suplente (`cubrirTurnoGuardia.js`), así que
   el titular se reconoce por la constancia que quedó escrita aparte. Hay dos constancias posibles:
     - la reasignación por no llegada, en `auditoria_reasignaciones_por_emergencia`, que guarda al
       titular en `asistente_anterior_id`;
     - la cobertura de una ausencia, en `turnos_guardia_cobertura`, que guarda al titular en
       `asistente_titular_id` y apunta a la ausencia directo o a través de su cobertura.
   Si un turno pasó de mano más de una vez, el titular es el de la primera constancia.

   CUÁNTO VALE CADA TURNO CUBIERTO NO ESTÁ ACÁ. Lo resuelve la pieza del pago a los Asistentes
   (`pagoAsistentes/logica/suplencias.js`): el descuento al titular, el adicional al suplente y
   el pago con el valor de suplencia.

   Son funciones sin base de datos: entran datos y sale el resultado. */

import { ausenciaQueTapa, ultimoDiaDelTurnoGuardia } from './ausenciaQueTapa.js';

/** Las ausencias que tienen justificación: con una de éstas, al titular no se le descuenta nada. */
export const AUSENCIAS_JUSTIFICADAS = ['enfermedad_inculpable', 'accidente_inculpable', 'vacaciones', 'franco', 'otra_licencia'];

/** La única ausencia que da lugar al descuento al titular. */
export const AUSENCIA_NO_JUSTIFICADA = 'ausencia_no_justificada';

const ESTADO_HECHA = 'completada';
const lista = (x) => (Array.isArray(x) ? x : []);

/**
 * Los turnos de guardia completados que hizo un suplente en lugar de su titular.
 *
 * Devuelve `[{ turno, titularId, suplenteId, penaliza, avisoLaDemora }]`. `penaliza` dice si el
 * caso es de los que admiten descuento al titular: la no llegada, o una ausencia no justificada, y
 * en ninguno de los dos si una ausencia justificada del titular tapa el turno. `avisoLaDemora` dice
 * si el titular que no llegó a tiempo había avisado que llegaba tarde.
 *
 * @param {object} datos
 * @param {object[]} datos.turnos_guardia  los turnos, con `id`, `fecha`, `estado`, `asistente_id` y su horario
 * @param {object[]} datos.reasignaciones  filas de la reasignación por no llegada
 * @param {object[]} datos.coberturas  filas de la cobertura de un turno de guardia
 * @param {Map<string, object>} [datos.coberturasDeAusencia]  por id, con su `ausencia_id`
 * @param {Map<string, object>} [datos.ausenciasPorId]  por id, con su `tipo`
 * @param {object[]} [datos.ausenciasJustificadas]  las de los titulares, con sus fechas
 * @param {Set<string>} [datos.turnosConAvisoDeDemora]  los turnos cuyo titular avisó que llegaba tarde
 */
export function turnosCubiertos({ turnos_guardia, reasignaciones, coberturas, coberturasDeAusencia = new Map(), ausenciasPorId = new Map(), ausenciasJustificadas = [], turnosConAvisoDeDemora = new Set() }) {
  const constancias = new Map();
  const anotar = (turnoId, constancia) => {
    if (!turnoId) return;
    if (!constancias.has(turnoId)) constancias.set(turnoId, []);
    constancias.get(turnoId).push(constancia);
  };
  for (const r of lista(reasignaciones)) {
    anotar(r.turno_guardia_id, { cuando: r.created_at ?? '', titularId: r.asistente_anterior_id, porNoLlegada: true, ausenciaId: null });
  }
  for (const c of lista(coberturas)) {
    const ausenciaId = c.ausencia_id ?? coberturasDeAusencia.get(c.cobertura_de_ausencia_id)?.ausencia_id ?? null;
    anotar(c.turno_guardia_original_id, { cuando: c.created_at ?? '', titularId: c.asistente_titular_id, porNoLlegada: false, ausenciaId });
  }

  const cubiertos = [];
  for (const turno of lista(turnos_guardia)) {
    if (turno.estado !== ESTADO_HECHA) continue;
    const suyas = constancias.get(turno.id);
    if (!suyas) continue;
    const primera = [...suyas].sort((a, b) => String(a.cuando).localeCompare(String(b.cuando)))[0];
    const titularId = primera.titularId;
    const suplenteId = turno.asistente_id;
    if (!titularId || !suplenteId || titularId === suplenteId) continue;

    let penaliza = primera.porNoLlegada || ausenciasPorId.get(primera.ausenciaId)?.tipo === AUSENCIA_NO_JUSTIFICADA;
    if (penaliza && ausenciaQueTapa(titularId, ausenciasJustificadas, turno.fecha, ultimoDiaDelTurnoGuardia(turno))) {
      penaliza = false;
    }
    const avisoLaDemora = primera.porNoLlegada && turnosConAvisoDeDemora.has(turno.id);
    cubiertos.push({ turno, titularId, suplenteId, penaliza, avisoLaDemora });
  }
  return cubiertos;
}

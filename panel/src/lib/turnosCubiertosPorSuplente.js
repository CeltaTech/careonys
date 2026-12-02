import { supabase } from './supabaseClient';

/* LOS TURNOS DE GUARDIA QUE CUBRE UN SUPLENTE

   Un suplente es el Asistente que hace el turno de guardia en lugar de su titular, porque el titular
   no llegó, se fue o pidió un relevo de emergencia. Cuando eso pasa, la base anota el cambio en las
   reasignaciones por emergencia, con quién tenía el turno y quién lo tomó.

   Un turno de guardia está cubierto por suplente mientras lo tiene asignado alguien que lo tomó así.
   Si después el Coordinador se lo asigna a otro por el camino común, deja de estarlo. */

/**
 * @param {{ id: string, asistente_id?: string | null }[]} turnosGuardia
 * @returns {Promise<Set<string>>} los ids de los turnos de guardia cubiertos por un suplente.
 */
export async function cargarTurnosCubiertosPorSuplente(turnosGuardia) {
  const asignados = (turnosGuardia ?? []).filter((g) => g.id && g.asistente_id);
  if (asignados.length === 0) return new Set();

  const { data, error } = await supabase
    .from('auditoria_reasignaciones_por_emergencia')
    .select('turno_guardia_id, asistente_nuevo_id')
    .in('turno_guardia_id', asignados.map((g) => g.id));
  if (error) throw error;

  return turnosCubiertosPorSuplente(asignados, data);
}

/**
 * La cuenta, separada de la lectura para poder probarla sin base.
 *
 * @param {{ id: string, asistente_id?: string | null }[]} turnosGuardia
 * @param {{ turno_guardia_id: string, asistente_nuevo_id: string | null }[]} reasignaciones
 * @returns {Set<string>}
 */
export function turnosCubiertosPorSuplente(turnosGuardia, reasignaciones) {
  const suplentesPorTurno = new Map();
  for (const r of reasignaciones ?? []) {
    if (!r.asistente_nuevo_id) continue;
    if (!suplentesPorTurno.has(r.turno_guardia_id)) suplentesPorTurno.set(r.turno_guardia_id, new Set());
    suplentesPorTurno.get(r.turno_guardia_id).add(r.asistente_nuevo_id);
  }
  const cubiertos = new Set();
  for (const g of turnosGuardia ?? []) {
    if (g.asistente_id && suplentesPorTurno.get(g.id)?.has(g.asistente_id)) cubiertos.add(g.id);
  }
  return cubiertos;
}

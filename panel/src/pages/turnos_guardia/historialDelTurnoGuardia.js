import { supabase } from '../../lib/supabaseClient';
import { historialDelTurno } from './semanaDeGuardias';

/* LA HISTORIA DE UN TURNO DE GUARDIA, LEÍDA DE LA BASE

   Tres lecturas con la sesión de quien mira: las asignaciones del turno, las reasignaciones por
   emergencia y los momentos que el propio turno tiene anotados. Lo que la base no le deja ver a
   esa persona no entra. Cómo se ordena y qué evento es cada cosa está en `semanaDeGuardias.js`. */

const MOMENTOS = 'id, asistente_id, salida_checkin_at, checkin_at, checkout_at, cerrada_at';

export async function cargarHistorialDelTurnoGuardia(turnoGuardiaId) {
  const [asignaciones, emergencias, turno] = await Promise.all([
    supabase
      .from('asignaciones_de_turno_guardia')
      .select('id, asistente_id, asignado_at, estado, respondida_at, retirada_at, fuera_de_la_sugerencia')
      .eq('turno_guardia_id', turnoGuardiaId),
    supabase
      .from('auditoria_reasignaciones_por_emergencia')
      .select('id, asistente_nuevo_id, motivo, created_at, fuera_de_la_sugerencia')
      .eq('turno_guardia_id', turnoGuardiaId),
    supabase.from('turnos_guardia').select(MOMENTOS).eq('id', turnoGuardiaId).maybeSingle(),
  ]);
  const error = asignaciones.error || emergencias.error || turno.error;
  if (error) throw error;
  return historialDelTurno(asignaciones.data, emergencias.data, turno.data);
}

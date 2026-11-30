// El EGRESO SIN RELEVO en el Panel: el Asistente se fue del domicilio sin que llegara quien lo
// releva.
// ============================================================================
//
// Nadie lo carga desde el Panel. Lo anota el backend cuando lo avisa el Cliente con el botón
// «Paciente sin Asistente», cuando el relevo entra con el código del Cliente y no encuentra a
// nadie, o cuando el teléfono del Asistente dice que se fue. El Panel lo muestra en dos lugares:
// en Continuidad, los que nadie atendió todavía, y en el Legajo del Asistente, todos los suyos.
//
// Atenderlo dice que una persona del Panel se hizo cargo. No resuelve nada más y no aplica
// ninguna sanción: el hecho queda a la vista y nada más. La base deja atenderlo una sola vez, y
// sólo al Coordinador del Servicio o a la administración.

import { supabase } from './supabaseClient';
import { cargarPacientesDeTurnosGuardia, conPacientes } from './pacientesDeTurnoGuardia';
import { FICHA_NOMBRE, conSusFichas } from './fichaDelPaciente';

const TABLA = 'egresos_sin_relevo';
const COLUMNAS = 'id, turno_guardia_id, asistente_id, origen, detectado_at, atendido_at, cliente_avisado_at, veces_notificado';

/** Cómo se supo. Es la misma lista que hace cumplir la base; cada uno tiene su texto. */
export const ORIGENES_DEL_EGRESO = Object.freeze({
  BOTON_DEL_CLIENTE: 'boton_del_cliente',
  RELEVO_SIN_NADIE: 'relevo_sin_nadie',
  UBICACION_FUERA: 'ubicacion_fuera',
  APLICACION_CERRADA: 'aplicacion_cerrada',
});

/**
 * Une cada egreso con su turno de guardia, sus Pacientes y el nombre del Asistente. Función pura:
 * un dato que no llegó queda en nulo, y la pantalla dibuja un guion.
 */
export function filasDeLosEgresos(egresos, turnosPorId, nombresDeAsistentes) {
  return (egresos ?? []).map((e) => {
    const turno_guardia = turnosPorId.get(e.turno_guardia_id) ?? null;
    return {
      ...e,
      turno_guardia,
      pacientes_nombres: turno_guardia?.pacientes_nombres ?? [],
      asistente_nombre: nombresDeAsistentes[e.asistente_id] ?? null,
    };
  });
}

async function completar(egresos) {
  const idsTurnos = [...new Set(egresos.map((e) => e.turno_guardia_id).filter(Boolean))];
  const idsAsistentes = [...new Set(egresos.map((e) => e.asistente_id).filter(Boolean))];
  if (idsTurnos.length === 0) return filasDeLosEgresos(egresos, new Map(), {});

  const [turnos, asistentes, porTurnoGuardia] = await Promise.all([
    supabase.from('turnos_guardia').select('id, fecha, hora_inicio, hora_fin, paciente_id').in('id', idsTurnos),
    idsAsistentes.length
      ? supabase.from('asistentes').select('id, nombre').in('id', idsAsistentes)
      : Promise.resolve({ data: [], error: null }),
    cargarPacientesDeTurnosGuardia(idsTurnos),
  ]);
  if (turnos.error) throw turnos.error;
  if (asistentes.error) throw asistentes.error;

  const turnos_guardia = turnos.data ?? [];
  const idsPacientes = [
    ...new Set([...porTurnoGuardia.values()].flat().concat(turnos_guardia.map((g) => g.paciente_id))),
  ].filter(Boolean);
  const { data: pacientes, error: errorPacientes } = idsPacientes.length
    ? await supabase.from('pacientes').select(`id, ${FICHA_NOMBRE}`).in('id', idsPacientes)
    : { data: [], error: null };
  if (errorPacientes) throw errorPacientes;

  const nombresPacientes = Object.fromEntries(conSusFichas(pacientes).map((p) => [p.id, p.nombre]));
  const porId = new Map(conPacientes(turnos_guardia, porTurnoGuardia, nombresPacientes).map((g) => [g.id, g]));
  const nombresAsistentes = Object.fromEntries((asistentes.data ?? []).map((a) => [a.id, a.nombre]));
  return filasDeLosEgresos(egresos, porId, nombresAsistentes);
}

/**
 * Los Egresos sin relevo que nadie atendió, del más viejo al más nuevo. La protección por fila
 * decide cuáles ve cada persona. Un error de la base se lanza tal cual: lo traduce la pantalla.
 */
export async function cargarEgresosSinAtender(prestadoraId) {
  const { data, error } = await supabase
    .from(TABLA)
    .select(COLUMNAS)
    .eq('prestadora_id', prestadoraId)
    .is('atendido_at', null)
    .order('detectado_at', { ascending: true });
  if (error) throw error;
  return completar(data ?? []);
}

/** Todos los Egresos sin relevo de un Asistente, del más reciente al más viejo. */
export async function cargarEgresosDelAsistente(asistenteId) {
  const { data, error } = await supabase
    .from(TABLA)
    .select(COLUMNAS)
    .eq('asistente_id', asistenteId)
    .order('detectado_at', { ascending: false });
  if (error) throw error;
  return completar(data ?? []);
}

/**
 * Anota que una persona del Panel atendió el Egreso sin relevo. Si ya lo había atendido otra, la
 * base no cambia ninguna fila y se devuelve `false`.
 */
export async function atenderEgresoSinRelevo(id, usuarioId) {
  const { data, error } = await supabase
    .from(TABLA)
    .update({ atendido_at: new Date().toISOString(), atendido_por: usuarioId })
    .eq('id', id)
    .is('atendido_at', null)
    .select('id');
  if (error) throw error;
  return (data ?? []).length > 0;
}

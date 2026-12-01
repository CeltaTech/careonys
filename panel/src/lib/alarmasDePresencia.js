// LAS ALARMAS DE PRESENCIA en el Panel: durante el turno de guardia, la aplicación del Asistente
// estuvo cerrada más tiempo del que tolera la Prestadora, el teléfono quedó fuera del domicilio sin
// una Salida con el Paciente abierta, o la Salida con el Paciente pasó su tiempo máximo.
// ============================================================================
//
// Nadie la carga desde el Panel. La abre el backend en su vuelta de cada minuto, y la resuelve solo
// cuando la situación termina: vuelve la señal, el teléfono vuelve al domicilio o la salida
// termina. El Panel muestra en Continuidad todas las abiertas, hasta que se resuelven.
//
// Quien se hace cargo la toma, como las demás alarmas que suenan: tomarla no la cierra.

import { supabase } from './supabaseClient';
import { cargarPacientesDeTurnosGuardia, conPacientes } from './pacientesDeTurnoGuardia';
import { FICHA_NOMBRE, conSusFichas } from './fichaDelPaciente';

const TABLA = 'alarmas_de_presencia';
const COLUMNAS = 'id, turno_guardia_id, clase, abierta_at, resuelta_at, veces_notificado';

/** Qué la abrió. Es la misma lista que hace cumplir la base; cada una tiene su texto. */
export const CLASES_DE_ALARMA_DE_PRESENCIA = Object.freeze({
  APLICACION_CERRADA: 'aplicacion_cerrada',
  FUERA_SIN_AVISO: 'fuera_sin_aviso',
  SALIDA_EXCEDIDA: 'salida_excedida',
});

/**
 * Une cada alarma con su turno de guardia, sus Pacientes y el nombre del Asistente. Función pura:
 * un dato que no llegó queda en nulo, y la pantalla dibuja un guion.
 */
export function filasDeLasAlarmas(alarmas, turnosPorId, nombresDeAsistentes) {
  return (alarmas ?? []).map((a) => {
    const turno_guardia = turnosPorId.get(a.turno_guardia_id) ?? null;
    return {
      ...a,
      turno_guardia,
      pacientes_nombres: turno_guardia?.pacientes_nombres ?? [],
      asistente_nombre: turno_guardia?.asistente_id ? nombresDeAsistentes[turno_guardia.asistente_id] ?? null : null,
    };
  });
}

async function completar(alarmas) {
  const idsTurnos = [...new Set(alarmas.map((a) => a.turno_guardia_id).filter(Boolean))];
  if (idsTurnos.length === 0) return filasDeLasAlarmas(alarmas, new Map(), {});

  const [turnos, porTurnoGuardia] = await Promise.all([
    supabase.from('turnos_guardia').select('id, fecha, hora_inicio, hora_fin, paciente_id, asistente_id').in('id', idsTurnos),
    cargarPacientesDeTurnosGuardia(idsTurnos),
  ]);
  if (turnos.error) throw turnos.error;

  const turnos_guardia = turnos.data ?? [];
  const idsAsistentes = [...new Set(turnos_guardia.map((g) => g.asistente_id).filter(Boolean))];
  const idsPacientes = [
    ...new Set([...porTurnoGuardia.values()].flat().concat(turnos_guardia.map((g) => g.paciente_id))),
  ].filter(Boolean);
  const [asistentes, pacientes] = await Promise.all([
    idsAsistentes.length
      ? supabase.from('asistentes').select('id, nombre').in('id', idsAsistentes)
      : Promise.resolve({ data: [], error: null }),
    idsPacientes.length
      ? supabase.from('pacientes').select(`id, ${FICHA_NOMBRE}`).in('id', idsPacientes)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (asistentes.error) throw asistentes.error;
  if (pacientes.error) throw pacientes.error;

  const nombresPacientes = Object.fromEntries(conSusFichas(pacientes.data ?? []).map((p) => [p.id, p.nombre]));
  const porId = new Map(conPacientes(turnos_guardia, porTurnoGuardia, nombresPacientes).map((g) => [g.id, g]));
  const nombresAsistentes = Object.fromEntries((asistentes.data ?? []).map((a) => [a.id, a.nombre]));
  return filasDeLasAlarmas(alarmas, porId, nombresAsistentes);
}

/**
 * Las alarmas de presencia abiertas, de la más vieja a la más nueva. La
 * protección por fila decide cuáles ve cada persona. Un error de la base se lanza tal cual: lo
 * traduce la pantalla.
 */
export async function cargarAlarmasDePresenciaAbiertas(prestadoraId) {
  const { data, error } = await supabase
    .from(TABLA)
    .select(COLUMNAS)
    .eq('prestadora_id', prestadoraId)
    .is('resuelta_at', null)
    .order('abierta_at', { ascending: true });
  if (error) throw error;
  return completar(data ?? []);
}

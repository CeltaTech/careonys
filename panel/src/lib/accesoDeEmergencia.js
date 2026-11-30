import { llamarApiPanel } from './apiPanel';
import { supabase } from './supabaseClient';
import { informacionDeSalud } from './informacionDeSalud';

/* El acceso de emergencia a la información de salud de un Paciente, como el «break the glass» de
   Epic: quien no atiende al Paciente ve la información tapada, la abre con un motivo, y el acceso
   vence solo a la hora que pone la base.

   QUÉ PACIENTE TIENE LA INFORMACIÓN TAPADA. La lectura de la información de salud no trae fila de
   un Paciente al que la sesión no alcanza, y tampoco de uno que no tiene información cargada. Para
   no ofrecer el botón donde no hay nada que abrir, a cada Paciente sin fila se le pregunta a la
   base si la sesión lo alcanza. Si la pregunta falla, no se ofrece el botón: es un atajo, y abrir
   el acceso lo vuelve a decidir la base. */
export async function pacientesSinAlcance(ids) {
  const respuestas = await Promise.all(
    (ids ?? []).map(async (id) => {
      const { data, error } = await supabase.rpc('alcanza_la_informacion_de_salud_la_sesion', { p_paciente: id });
      return !error && data === false ? id : null;
    }),
  );
  return new Set(respuestas.filter(Boolean));
}

// Abre el acceso y devuelve hasta cuándo vale y la información de salud del Paciente, leída por
// el camino de siempre, que deja anotada la lectura.
export async function abrirAccesoDeEmergencia(pacienteId, motivo) {
  const { hasta } = await llamarApiPanel('/acceso-de-emergencia', {
    method: 'POST',
    body: JSON.stringify({ pacienteId, motivo }),
  });
  const { data, error } = await informacionDeSalud
    .from('informacion_de_salud_del_paciente')
    .select('paciente_id, patologias, nivel_complejidad')
    .in('paciente_id', [pacienteId]);
  if (error) throw error;
  return { hasta, salud: data?.[0] ?? null };
}

export async function traerAccesosDeEmergencia() {
  const r = await llamarApiPanel('/acceso-de-emergencia');
  return r.accesos ?? [];
}

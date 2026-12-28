import { idsDePacientesDeTurnoGuardia } from './pacientesDeTurnoGuardia.js';
import { finDeTurnoGuardia, inicioDeTurnoGuardia, sumarDias } from './horarios.js';
import { diasDeLaGuardiaMasLarga } from './guardiaMasLarga.js';

/* Marcar un turno de guardia como ausente y abrir el incidente de relevo.
   ==========================================================================

   POR QUÉ ESTE ARCHIVO EXISTE. Hasta el 2026-09-05 esto estaba escrito dos veces: acá lo hacía
   la detección automática (`ausenciaAutomatica.js`) y del otro lado lo hacía a mano el Panel,
   con su propia consulta contra la base (`TurnoGuardiaAcciones.jsx`). Eran dos versiones distintas
   de la misma decisión, y no daban lo mismo:

     - La del Panel buscaba por `turnos_guardia.paciente_id`, o sea por un solo Paciente. Si el turno
       cubría a un matrimonio, el turno de guardia anterior del otro no aparecía y el caso se anotaba como
       «Ausente sin relevo previo» —la alerta más grave del sistema— cuando en realidad había
       alguien esperando el relevo. La automática ya usaba la lista entera.
     - Las dos comparaban `hora_fin <= hora_inicio` como si las dos horas fueran del mismo día, y
       el turno de guardia de noche no lo es: un turno `22:00 → 06:00` termina a la mañana siguiente. Ese
       error tenía dos caras. Contra un turno entrante de las `08:00` del mismo día, el de la
       noche anterior figuraba como «terminó antes» y se lo señalaba como saliente, cuando en
       realidad todavía estaba corriendo. Y al revés: contra el turno entrante de las `08:00` del
       día siguiente, el saliente verdadero ni siquiera se buscaba, porque la consulta sólo
       miraba el mismo día.

   Ahora la operación entera vive acá y la hacen los dos caminos —la detección automática y el
   botón del Panel, que pasó a pedírsela al backend por `routes/panelTurnosGuardia.js`—. La cuenta de
   cuándo termina un turno sale de `utils/horarios.js`, que es copia máquina de
   `panel/src/lib/horarios.js` y donde la regla de la medianoche está escrita una sola vez para
   todo el producto (CLAUDE.md §8, «ningún patrón repetido sin punto único de verdad»).

   Entra con la conexión que le pasa quien llama: la detección automática, con la credencial del
   trabajo de esa Prestadora; la ruta del Panel, también, después de que la base le dejó ver la
   turno de guardia a quien pide. El filtro por Prestadora va escrito igual en cada consulta. */

/**
 * Deja el turno de guardia en `ausente` y le abre el incidente de relevo.
 *
 * `turno_guardia` tiene que traer al menos `id`, `fecha`, `hora_inicio` y `paciente_id` (esta última
 * es la red de seguridad de `idsDePacientesDeTurnoGuardia`).
 *
 * Sólo cambia un turno que sigue programado, sin llegada y a nombre del mismo Asistente que leyó
 * quien llama: si en el medio llegó o el turno pasó a otro, no se toca nada y no se abre pedido.
 *
 * Devuelve `{ ok: true }`, o `{ ok: false, motivo }` con un texto para registrar, con
 * `yaNoCorresponde: true` cuando el turno cambió en el medio. No levanta excepciones: los dos
 * caminos que la usan quieren seguir andando aunque un turno de guardia falle.
 */
export async function marcarAusenteYCrearIncidente({ db, turno_guardia, prestadoraId }) {
  let cambio = db
    .from('turnos_guardia')
    .update({ estado: 'ausente' })
    .eq('prestadora_id', prestadoraId)
    .eq('id', turno_guardia.id)
    .eq('estado', 'programada')
    .is('checkin_at', null);
  if (turno_guardia.asistente_id) cambio = cambio.eq('asistente_id', turno_guardia.asistente_id);
  const { data: marcados, error: errorUpdate } = await cambio.select('id');
  if (errorUpdate) return { ok: false, motivo: errorUpdate.message };
  if ((marcados ?? []).length === 0) {
    return { ok: false, yaNoCorresponde: true, motivo: 'El turno de guardia ya no está programado o ya tiene llegada' };
  }

  // Si el titular ya había avisado que se demoraba, o el sistema ya había abierto el pedido por
  // no verlo en camino, la búsqueda de relevo ya está corriendo: se sigue con ese mismo pedido y
  // con los candidatos que ya se consultaron, en vez de empezar otro de cero.
  const pedido = await abrirPedidoDeRelevo({ db, turno_guardia, prestadoraId });
  if (!pedido.ok) return pedido;

  return { ok: true };
}

/**
 * Abre el pedido de relevo de un turno de guardia, o devuelve el que ya está abierto.
 *
 * La usan los tres caminos que buscan a alguien para cubrir un turno: el titular que no llegó
 * (el turno ya está ausente), el titular que avisó que se demora más del margen de espera y el
 * titular al que el sistema no ve en camino a tiempo (en los dos el turno sigue programado).
 *
 * Nunca hay dos pedidos abiertos para el mismo turno: si ya hay uno, se devuelve ése.
 *
 * Con `unaSolaVez`, tampoco se abre si el turno ya tuvo un pedido, aunque esté resuelto. Es el
 * caso de la demora: si el Coordinador ya decidió quedarse con el titular, que el titular siga
 * demorado no tiene que volver a abrir la búsqueda cada vez que el sistema revisa. Con
 * `desdeLaReasignacion`, el momento en que el turno pasó a un reemplazo, cuentan sólo los pedidos
 * resueltos después: el que lo eligió a él no es una decisión sobre su demora.
 *
 * Devuelve `{ ok: true, incidenteId, abierto }` —`abierto` dice si se abrió ahora—, `{ ok: true,
 * incidenteId: null, abierto: false }` si no correspondía abrirlo, o `{ ok: false, motivo }`. No
 * levanta excepciones.
 */
export async function abrirPedidoDeRelevo({ db, turno_guardia, prestadoraId, unaSolaVez = false, desdeLaReasignacion = null }) {
  const { data: previos, error: errorPrevios } = await db
    .from('incidentes_relevo')
    .select('id, resuelto_at, titular_llego_at, titular_decision')
    .eq('prestadora_id', prestadoraId)
    .eq('turno_guardia_entrante_id', turno_guardia.id);
  if (errorPrevios) return { ok: false, motivo: errorPrevios.message };

  // También sigue abierto el que se resolvió con un reemplazo si el titular llegó después y quien
  // coordina todavía no decidió cuál de los dos se queda.
  const abiertoYa = (previos ?? []).find((p) => !p.resuelto_at || (p.titular_llego_at && !p.titular_decision));
  if (abiertoYa) return { ok: true, incidenteId: abiertoYa.id, abierto: false };
  const yaDecididos = (previos ?? []).filter((p) =>
    !desdeLaReasignacion || Date.parse(p.resuelto_at) > desdeLaReasignacion.getTime());
  if (unaSolaVez && yaDecididos.length > 0) return { ok: true, incidenteId: null, abierto: false };

  const saliente = await buscarTurnoGuardiaSaliente({ db, turno_guardia, prestadoraId });

  const { data: creado, error: errorIncidente } = await db
    .from('incidentes_relevo')
    .insert({
      prestadora_id: prestadoraId,
      turno_guardia_saliente_id: saliente,
      turno_guardia_entrante_id: turno_guardia.id,
      nivel_actual: 1,
    })
    .select('id')
    .single();
  if (errorIncidente?.code === '23505') {
    // Otro camino lo abrió en el mismo instante: la base deja uno solo abierto, y se sigue con ése.
    const { data: elOtro, error: errorElOtro } = await db
      .from('incidentes_relevo')
      .select('id')
      .eq('prestadora_id', prestadoraId)
      .eq('turno_guardia_entrante_id', turno_guardia.id)
      .is('resuelto_at', null)
      .maybeSingle();
    if (errorElOtro || !elOtro) return { ok: false, motivo: errorElOtro?.message ?? errorIncidente.message };
    return { ok: true, incidenteId: elOtro.id, abierto: false };
  }
  if (errorIncidente) return { ok: false, motivo: errorIncidente.message };

  return { ok: true, incidenteId: creado?.id ?? null, abierto: true };
}

/*
 * Quién estaba antes: el turno que terminó más cerca del que quedó vacío.
 *
 * Se busca por **todos** los Pacientes de este turno, no por uno. Si el Asistente venía a
 * atender a un matrimonio y no llegó, la persona que estuvo antes con cualquiera de los dos es
 * la que se quedó esperando el relevo, y es a la que hay que enganchar el incidente.
 *
 * Se miran dos días —el del turno y el anterior— porque el saliente de un turno de guardia de la mañana
 * suele ser el turno de guardia de noche, que empezó el día antes. Filtrar por un solo día dejaba a esa
 * afuera siempre.
 *
 * El más cercano se elige acá y no en la base: la base guarda dos horas de reloj y no sabe cuál
 * de las dos es del día siguiente, así que ordenar por `hora_fin` ordena mal justo en el turno de guardia
 * de noche. Además, ordenar por una columna de la tabla de adentro no ordena las filas de afuera.
 */
async function buscarTurnoGuardiaSaliente({ db, turno_guardia, prestadoraId }) {
  let pacienteIds;
  try {
    pacienteIds = await idsDePacientesDeTurnoGuardia(db, prestadoraId, turno_guardia);
  } catch (e) {
    console.error(`Error leyendo los Pacientes de la guardia ${turno_guardia.id}:`, e.message);
    return null;
  }
  if (pacienteIds.length === 0) return null;

  // Un turno de guardia no tiene tope de días: el saliente puede haber empezado tantos días antes
  // como dura el más largo, y nunca menos de uno, por el turno de noche del día anterior.
  let diasHaciaAtras;
  try {
    diasHaciaAtras = Math.max(1, await diasDeLaGuardiaMasLarga(db, prestadoraId));
  } catch (e) {
    console.error(`Error leyendo el turno más largo (guardia ${turno_guardia.id}):`, e.message);
    return null;
  }

  const { data: candidatas, error } = await db
    .from('turno_guardia_pacientes')
    .select('turnos_guardia!inner(id, fecha, hora_inicio, hora_fin, dias_hasta_el_fin)')
    .in('paciente_id', pacienteIds)
    .eq('prestadora_id', prestadoraId)
    .gte('turnos_guardia.fecha', sumarDias(turno_guardia.fecha, -diasHaciaAtras))
    .lte('turnos_guardia.fecha', turno_guardia.fecha)
    .neq('turnos_guardia.estado', 'cancelada')
    .neq('turnos_guardia.id', turno_guardia.id);
  if (error) {
    console.error(`Error buscando guardia saliente (guardia ${turno_guardia.id}):`, error.message);
    return null;
  }

  const filas = (candidatas ?? []).map((fila) => fila.turnos_guardia).filter(Boolean);
  return laQueTerminoJustoAntes(turno_guardia, filas)?.id ?? null;
}

/**
 * De las candidatas, la que terminó lo más cerca posible del arranque del turno vacío, sin
 * pasarse.
 *
 * Se exporta para poder probarla sola: es la parte que decide, y no necesita base.
 *
 * Una que termina exactamente cuando la otra empieza sí cuenta: es el relevo normal, el caso
 * que este incidente viene a describir. Una que todavía está corriendo cuando el turno vacío
 * arranca no cuenta, porque no es un relevo que quedó esperando.
 */
export function laQueTerminoJustoAntes(entrante, candidatas) {
  const arranque = inicioDeTurnoGuardia(entrante);
  let elegida = null;
  let finElegido = null;

  for (const candidata of candidatas ?? []) {
    const fin = finDeTurnoGuardia(candidata);
    if (fin > arranque) continue;
    if (finElegido === null || fin > finElegido) {
      elegida = candidata;
      finElegido = fin;
    }
  }
  return elegida;
}

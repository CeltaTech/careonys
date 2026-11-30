import { Router } from 'express';
import { requiereRolAsistente } from '../middleware/requiereRolAsistente.js';
import { clienteDelPedido } from '../db/connection.js';
import { ErrorConMotivo, responderError } from '../utils/errorConMotivo.js';
import { inicioDeTurnoGuardiaEnLaZona, zonaDeLaPrestadora } from '../utils/relojDeLaPrestadora.js';
import { turnosGuardiaEnLicencia } from '../utils/turnoGuardiaDeLicencia.js';

// ============================================================================
// El Asistente confirma que va al turno de guardia.
//
// Un solo botón en el teléfono, antes de salir. La Prestadora fija con cuánta anticipación tiene
// que estar la confirmación, y si no llega, el Coordinador recibe una alerta temprana: esa cuenta
// está en `utils/confirmacionPrevia.js` y la hace la tarea de las llegadas demoradas.
//
// Todo va con la credencial del Asistente. La base le deja ver y marcar sólo sus turnos de guardia,
// y la regla de lo que él puede cambiar exige además que la confirmación se marque una sola vez,
// que no se desmarque y que el turno de guardia siga programado. La hora la pone la base.
// ============================================================================

export const appAsistentesConfirmacionRouter = Router();

/**
 * El turno de guardia del Asistente de la sesión, o `null` si no es suyo, no está programado o cae
 * en una licencia: durante la licencia no tiene turnos de guardia, así que tampoco confirma ninguno.
 */
async function turnoGuardiaPorConfirmar(db, turnoGuardiaId, usuarioAsistente) {
  const { data, error } = await db
    .from('turnos_guardia')
    .select('id, prestadora_id, asistente_id, fecha, hora_inicio, hora_fin, dias_hasta_el_fin, estado, checkin_at, asistencia_confirmada_at')
    .eq('id', turnoGuardiaId)
    .eq('prestadora_id', usuarioAsistente.prestadoraId)
    .eq('asistente_id', usuarioAsistente.asistenteId)
    .maybeSingle();
  if (error) throw new Error(`no se pudo leer el turno de guardia (${error.message})`);
  if (!data || data.estado !== 'programada') return null;
  return (await turnosGuardiaEnLicencia(data.prestadora_id, [data])).has(data.id) ? null : data;
}

appAsistentesConfirmacionRouter.post('/turnos-guardia/:id', requiereRolAsistente, async (req, res) => {
  try {
    const db = clienteDelPedido(req);
    const turno_guardia = await turnoGuardiaPorConfirmar(db, req.params.id, req.usuarioAsistente);
    if (!turno_guardia) throw new ErrorConMotivo('no_encontrado', 'turno de guardia ajeno, no programado o en licencia');

    // Confirmar dos veces no es un error: el teléfono puede reenviar el pedido sin conexión.
    if (turno_guardia.asistencia_confirmada_at) {
      return res.json({ asistencia_confirmada_at: turno_guardia.asistencia_confirmada_at });
    }

    // Empezado el turno de guardia, lo que falta ya no es la confirmación sino la llegada.
    const zona = await zonaDeLaPrestadora(db, turno_guardia.prestadora_id);
    if (turno_guardia.checkin_at || Date.now() >= inicioDeTurnoGuardiaEnLaZona(turno_guardia, zona).getTime()) {
      return responderError(res, new ErrorConMotivo('turno_guardia_ya_empezado', 'la confirmación llega después del inicio'), 409);
    }

    const { data, error } = await db
      .from('turnos_guardia')
      .update({ asistencia_confirmada_at: new Date().toISOString() })
      .eq('id', turno_guardia.id)
      .eq('prestadora_id', turno_guardia.prestadora_id)
      .eq('asistente_id', req.usuarioAsistente.asistenteId)
      .eq('estado', 'programada')
      .is('asistencia_confirmada_at', null)
      .select('asistencia_confirmada_at');
    if (error) throw new Error(`no se pudo guardar la confirmación (${error.message})`);
    // Si no se escribió ninguna fila, el turno de guardia cambió mientras tanto: o ya estaba
    // confirmado, o dejó de estar programado, o pasó a otro Asistente.
    if (!data?.length) throw new ErrorConMotivo('no_encontrado', 'el turno de guardia cambió antes de confirmar');

    return res.json({ asistencia_confirmada_at: data[0].asistencia_confirmada_at });
  } catch (err) {
    return responderError(res, err);
  }
});

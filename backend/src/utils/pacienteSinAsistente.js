// El botón «Paciente sin Asistente» de la aplicación del Cliente.
//
// El Cliente avisa que su Paciente está solo. Lo que eso significa depende del turno de guardia
// que corre en este momento:
//
//   - El Asistente marcó la llegada y no marcó la salida: se fue sin que llegara el relevo. Se
//     anota el Egreso sin relevo, y la alarma de ese Egreso es la que le llega al Coordinador.
//   - El turno ya empezó y el Asistente no marcó la llegada: no vino. El turno queda ausente y se
//     abre el pedido de relevo, igual que en la detección automática, y al Coordinador le llega la
//     alarma «Paciente sin Asistente».
//   - El turno ya estaba ausente: el pedido de relevo ya corre, y al Coordinador le llega la misma
//     alarma, porque ahora además lo avisa el Cliente.
//
// Sin turno de guardia corriendo en este momento no hay a quién reclamarle, y la aplicación lo dice.
//
// CON LA CREDENCIAL DEL TRABAJO DE LA PRESTADORA. Quien llama ya comprobó, con la sesión del
// Cliente, que el Paciente es suyo.

import { enLaPrestadora } from '../db/connection.js';
import { mensajeDelSistema } from '../i18n/avisos.js';
import { idiomaDeLaPrestadora } from '../i18n/idiomaDeLaPrestadora.js';
import { ErrorConMotivo } from './errorConMotivo.js';
import { notificarCoordinador } from './whatsapp.js';
import { diasDeLaGuardiaMasLarga } from './guardiaMasLarga.js';
import { sumarDias } from './horarios.js';
import { marcarAusenteYCrearIncidente } from './marcarAusente.js';
import { finDeTurnoGuardiaEnLaZona, hoyEnLaPrestadora, inicioDeTurnoGuardiaEnLaZona, zonaDeLaPrestadora } from './relojDeLaPrestadora.js';
import { avisarAlTelefono, datosDeLosTurnosGuardia } from './revisarNotificacionesCoordinador.js';
import { anotarEgresoSinRelevo, ORIGENES_DEL_EGRESO } from './egresoSinRelevo.js';

const ESTADOS_QUE_CORREN = ['activa', 'programada', 'ausente'];

export const QUE_PASO = Object.freeze({
  SE_FUE: 'se_fue',
  NO_VINO: 'no_vino',
  YA_AUSENTE: 'ya_ausente',
});

/**
 * De los turnos de guardia del Paciente, el que corre en este momento y qué le pasó. Función pura,
 * para poder probarla sola. Devuelve `{ turno_guardia, quePaso }` o `null`.
 *
 * Si hay más de uno corriendo —un relevo que se superpone—, gana el del Asistente que sigue
 * adentro, porque es el único que puede haberse ido.
 */
export function turnoGuardiaQueCorre(turnos_guardia, ahora, zona) {
  const corriendo = (turnos_guardia ?? []).filter((t) => {
    if (!ESTADOS_QUE_CORREN.includes(t.estado)) return false;
    try {
      return inicioDeTurnoGuardiaEnLaZona(t, zona) <= ahora && ahora < finDeTurnoGuardiaEnLaZona(t, zona);
    } catch {
      return false;
    }
  });

  const adentro = corriendo.find((t) => t.checkin_at && !t.checkout_at);
  if (adentro) return { turno_guardia: adentro, quePaso: QUE_PASO.SE_FUE };

  const noVino = corriendo.find((t) => t.estado === 'programada' && !t.checkin_at && t.asistente_id);
  if (noVino) return { turno_guardia: noVino, quePaso: QUE_PASO.NO_VINO };

  const ausente = corriendo.find((t) => t.estado === 'ausente');
  if (ausente) return { turno_guardia: ausente, quePaso: QUE_PASO.YA_AUSENTE };

  return null;
}

/**
 * El Cliente apretó «Paciente sin Asistente». Devuelve qué se hizo: `{ quePaso }`. Lanza
 * `sin_turno_guardia_en_curso` si no hay ningún turno de guardia corriendo.
 */
export async function avisarPacienteSinAsistente({ prestadoraId, pacienteId, ahora = new Date() }) {
  return enLaPrestadora(prestadoraId, 'Paciente sin Asistente', async (db) => {
    const [zona, hoy, diasHaciaAtras] = await Promise.all([
      zonaDeLaPrestadora(db, prestadoraId),
      hoyEnLaPrestadora(db, prestadoraId, ahora),
      diasDeLaGuardiaMasLarga(db, prestadoraId),
    ]);

    const { data, error } = await db
      .from('turno_guardia_pacientes')
      .select('turnos_guardia!inner(id, fecha, hora_inicio, hora_fin, dias_hasta_el_fin, estado, checkin_at, checkout_at, asistente_id, paciente_id)')
      .eq('prestadora_id', prestadoraId)
      .eq('paciente_id', pacienteId)
      .gte('turnos_guardia.fecha', sumarDias(hoy, -Math.max(1, diasHaciaAtras)))
      .lte('turnos_guardia.fecha', hoy)
      .in('turnos_guardia.estado', ESTADOS_QUE_CORREN);
    if (error) throw error;

    const encontrado = turnoGuardiaQueCorre((data ?? []).map((f) => f.turnos_guardia).filter(Boolean), ahora, zona);
    if (!encontrado) {
      throw new ErrorConMotivo('sin_turno_guardia_en_curso', 'El Paciente no tiene un turno de guardia corriendo');
    }
    const { turno_guardia, quePaso } = encontrado;

    if (quePaso === QUE_PASO.SE_FUE) {
      await anotarEgresoSinRelevo({
        prestadoraId,
        turnoGuardiaId: turno_guardia.id,
        origen: ORIGENES_DEL_EGRESO.BOTON_DEL_CLIENTE,
        detectadoAt: ahora,
      });
      return { quePaso };
    }

    if (quePaso === QUE_PASO.NO_VINO) {
      const marcado = await marcarAusenteYCrearIncidente({ db, turno_guardia, prestadoraId });
      // Si el turno cambió en ese instante —llegó el Asistente, o ya es de otro—, no se lo marca
      // ausente, pero la alarma sale igual: el Cliente dijo que el Paciente está solo.
      if (!marcado.ok && !marcado.yaNoCorresponde) throw new Error(marcado.motivo);
    }

    const idioma = await idiomaDeLaPrestadora(db, prestadoraId);
    const turnos = await datosDeLosTurnosGuardia(prestadoraId, [turno_guardia.id], zona);
    const datos = turnos.get(turno_guardia.id) ?? {};
    const mensaje = mensajeDelSistema('paciente_sin_asistente', idioma, datos);
    await notificarCoordinador({ evento: 'paciente_sin_asistente', prestadoraId, ...mensaje });
    await avisarAlTelefono({ prestadoraId, usuarioId: datos.coordinadorId, ...mensaje });
    return { quePaso };
  });
}

// El Egreso sin relevo: el Asistente se fue del domicilio sin que llegara quien lo releva.
//
// Lo anota una sola función de la base, `anotar_egreso_sin_relevo`, que hace cumplir que el turno
// de guardia sea de esta Prestadora y que el Asistente haya marcado la llegada, y que deja uno solo
// por turno de guardia aunque lo detecten varios caminos a la vez. Este archivo es la única puerta
// del backend hacia esa función: la llaman el botón «Paciente sin Asistente» de la aplicación del
// Cliente, la entrada del relevo con el código del Cliente y la detección por ubicación o por
// aplicación cerrada.
//
// Al anotarse, el Coordinador del Servicio recibe la alarma en el momento —WhatsApp, correo, aviso
// al teléfono y, en el Panel, el sonido de la lista de Continuidad—. Mientras nadie lo atienda, la
// vuelta de cada minuto (`revisarNotificacionesCoordinador.js`) le insiste y, vencido el plazo que
// la administración carga en la configuración del relevo, le avisa al Cliente.
//
// Sin sanciones: anotarlo deja el hecho a la vista en el Panel y en el Legajo del Asistente, y nada
// más.

import { enLaPrestadora } from '../db/connection.js';
import { mensajeDelSistema } from '../i18n/avisos.js';
import { idiomaDeLaPrestadora } from '../i18n/idiomaDeLaPrestadora.js';
import { notificarCoordinador } from './whatsapp.js';
import { zonaDeLaPrestadora } from './relojDeLaPrestadora.js';
import { comprobacionCon, pacientesDelTurnoGuardia, turnosGuardiaSalientes } from './comprobacionDePresencia.js';
import { anotarElAviso, avisarAlTelefono, datosDeLosTurnosGuardia } from './revisarNotificacionesCoordinador.js';

// Cómo se supo. Es la misma lista que hace cumplir la base.
export const ORIGENES_DEL_EGRESO = Object.freeze({
  BOTON_DEL_CLIENTE: 'boton_del_cliente',
  RELEVO_SIN_NADIE: 'relevo_sin_nadie',
  UBICACION_FUERA: 'ubicacion_fuera',
  APLICACION_CERRADA: 'aplicacion_cerrada',
});

const MEDIO_CODIGO_DEL_CLIENTE = 'codigo_cliente';

/**
 * Anota el Egreso sin relevo de un turno de guardia y, si es nuevo, le manda la alarma al
 * Coordinador.
 *
 *   prestadoraId    la Prestadora del turno de guardia.
 *   turnoGuardiaId  el turno de guardia del Asistente que se fue. Tiene que tener la llegada
 *                   marcada: si no, la base lo rechaza.
 *   origen          uno de ORIGENES_DEL_EGRESO.
 *   detectadoAt     cuándo se supo; por omisión, este momento.
 *   avisar          falso para anotarlo sin mandar la alarma, cuando quien llama manda la suya.
 *
 * Devuelve `{ id, nuevo }`. Si el turno de guardia ya tenía uno anotado, devuelve ése con
 * `nuevo: false` y no vuelve a avisar. Lanza si la base lo rechaza.
 */
export async function anotarEgresoSinRelevo({ prestadoraId, turnoGuardiaId, origen, detectadoAt = null, avisar = true }) {
  return enLaPrestadora(prestadoraId, 'Anotar un Egreso sin relevo', (db) =>
    anotarCon(db, { prestadoraId, turnoGuardiaId, origen, detectadoAt, avisar }));
}

async function anotarCon(db, { prestadoraId, turnoGuardiaId, origen, detectadoAt, avisar }) {
  const parametros = { p_turno_guardia_id: turnoGuardiaId, p_origen: origen };
  if (detectadoAt) parametros.p_detectado_at = new Date(detectadoAt).toISOString();

  const { data, error } = await db.rpc('anotar_egreso_sin_relevo', parametros);
  if (error) throw error;

  const egreso = { id: data?.id ?? null, nuevo: Boolean(data?.nuevo) };
  if (egreso.nuevo && avisar && egreso.id) {
    await alarmaAlCoordinador(db, { prestadoraId, egreso, turnoGuardiaId, origen });
  }
  return egreso;
}

// La primera alarma sale en el momento y queda anotada, para que la vuelta de cada minuto cuente
// la insistencia desde acá y no la repita enseguida. El relevo que entró con el código del Cliente
// no insiste: ya hay alguien en el domicilio.
async function alarmaAlCoordinador(db, { prestadoraId, egreso, turnoGuardiaId, origen }) {
  if (origen !== ORIGENES_DEL_EGRESO.RELEVO_SIN_NADIE) {
    const anotado = await anotarElAviso({
      tabla: 'egresos_sin_relevo',
      prestadoraId,
      id: egreso.id,
      columna: 'ultima_notificacion_at',
      anterior: null,
      cambios: { ultima_notificacion_at: new Date().toISOString(), veces_notificado: 1 },
    });
    // La vuelta de cada minuto ya la mandó.
    if (!anotado) return;
  }

  const [idioma, zona] = await Promise.all([
    idiomaDeLaPrestadora(db, prestadoraId),
    zonaDeLaPrestadora(db, prestadoraId),
  ]);
  const turnos = await datosDeLosTurnosGuardia(prestadoraId, [turnoGuardiaId], zona);
  const turno_guardia = turnos.get(turnoGuardiaId) ?? {};

  const mensaje = mensajeDelSistema('egreso_sin_relevo', idioma, { ...turno_guardia, origen });
  await notificarCoordinador({ evento: 'egreso_sin_relevo', prestadoraId, ...mensaje });
  await avisarAlTelefono({ prestadoraId, usuarioId: turno_guardia.coordinadorId, ...mensaje });
}

/**
 * El relevo entró con el código del Cliente: no encontró a nadie en el domicilio. A cada Asistente
 * que todavía figura adentro —llegada marcada y salida sin marcar sobre alguno de los mismos
 * Pacientes— se le anota el Egreso sin relevo.
 *
 * Se llama después de marcar la llegada del relevo. Si la llegada no se comprobó con el código del
 * Cliente, no hace nada. Devuelve los egresos anotados.
 */
export async function egresosAlEntrarConElCodigoDelCliente(relevo) {
  return enLaPrestadora(relevo?.prestadora_id, 'Egreso sin relevo al entrar con el código del Cliente', async (db) => {
    const prestadoraId = relevo.prestadora_id;
    const llegada = await comprobacionCon(db, { prestadoraId, turnoGuardiaId: relevo.id, momento: 'checkin' });
    if (llegada?.estado !== 'comprobada' || llegada.medio !== MEDIO_CODIGO_DEL_CLIENTE) return [];

    const salientes = await turnosGuardiaSalientes(db, relevo, await pacientesDelTurnoGuardia(db, relevo));
    const anotados = [];
    for (const saliente of salientes) {
      try {
        anotados.push(await anotarCon(db, {
          prestadoraId,
          turnoGuardiaId: saliente.id,
          origen: ORIGENES_DEL_EGRESO.RELEVO_SIN_NADIE,
          detectadoAt: llegada.comprobada_en ?? null,
          avisar: true,
        }));
      } catch (err) {
        console.error(`No se anotó el Egreso sin relevo del turno de guardia ${saliente.id}:`, err?.message ?? err);
      }
    }
    return anotados;
  });
}

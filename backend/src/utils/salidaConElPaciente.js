// LA SALIDA CON EL PACIENTE.
//
// Durante el turno de guardia, el Asistente avisa desde la aplicación que sale del domicilio con el
// Paciente, con un motivo de la lista de la Prestadora, y avisa cuando vuelve. Mientras la salida
// está abierta, estar fuera del domicilio no es alarma; si dura más que el máximo de la Prestadora,
// sí (`presenciaDelTurnoGuardia.js`). Al Cliente se le avisa al salir y al volver.
//
// Las rutas viven en `routes/appAsistentes.js`; acá, la lista de motivos y el aviso al Cliente.

import { enLaPrestadora } from '../db/connection.js';
import { mensajeDelSistema } from '../i18n/avisos.js';
import { idiomaDeLaPrestadora } from '../i18n/idiomaDeLaPrestadora.js';
import { textoDeclarado } from './motorDeFormularios.js';
import { avisarAlCliente } from './revisarNotificacionesCoordinador.js';

export const LISTA_DE_MOTIVOS_DE_SALIDA = 'motivos_de_salida_con_el_paciente';
export const EVENTO_DE_LA_SALIDA = 'salida_con_el_paciente';

/**
 * Los motivos de la lista: los del producto y los de la Prestadora, en orden, con sus tres
 * idiomas, para que la aplicación elija el del Asistente. Usa la conexión de quien llama; sin
 * Prestadora no hay lista.
 */
export async function opcionesDeLosMotivosDeSalida(db, prestadoraId) {
  if (!prestadoraId) return [];
  const { data, error } = await db
    .from('opciones_de_lista')
    .select('clave, i18n, orden, listas_de_opciones!inner(clave, prestadora_id)')
    .eq('listas_de_opciones.clave', LISTA_DE_MOTIVOS_DE_SALIDA)
    .is('listas_de_opciones.prestadora_id', null)
    .eq('activa', true)
    .or(`prestadora_id.is.null,prestadora_id.eq.${prestadoraId}`)
    .order('orden');
  if (error) throw new Error(error.message);
  return (data ?? []).map(({ clave, i18n }) => ({ clave, i18n }));
}

/** Los mismos motivos, con el texto en el idioma pedido. */
export async function motivosDeSalida(db, prestadoraId, idioma) {
  const opciones = await opcionesDeLosMotivosDeSalida(db, prestadoraId);
  return opciones.map(({ clave, i18n }) => ({ clave, texto: textoDeclarado(i18n, idioma) }));
}

/**
 * El aviso al Cliente de los Pacientes del turno de guardia, al salir (`vuelta` falso, con el
 * motivo) o al volver. Va siempre: el Cliente tiene que saber que su familiar salió del domicilio.
 * Un aviso que no sale no traba la salida del Asistente: se anota en el registro y nada más.
 */
export async function avisarAlClienteDeLaSalida({ prestadoraId, turnoGuardia, motivoClave = null, vuelta = false }) {
  if (!prestadoraId || !turnoGuardia?.id) return;
  try {
    await enLaPrestadora(prestadoraId, 'aviso de la Salida con el Paciente', async (db) => {
      const idioma = await idiomaDeLaPrestadora(db, prestadoraId);
      let motivo = '';
      if (!vuelta && motivoClave) {
        const motivos = await motivosDeSalida(db, prestadoraId, idioma);
        motivo = motivos.find((m) => m.clave === motivoClave)?.texto ?? '';
      }
      const datos = {
        fecha: turnoGuardia.fecha,
        horaInicio: turnoGuardia.hora_inicio,
        horaFin: turnoGuardia.hora_fin,
        motivo,
      };
      const textos = mensajeDelSistema(vuelta ? 'vuelta_con_el_paciente_cliente' : 'salida_con_el_paciente_cliente', idioma, datos, prestadoraId);
      await avisarAlCliente({ evento: EVENTO_DE_LA_SALIDA, prestadoraId, turnoGuardiaId: turnoGuardia.id, textos });
    });
  } catch (err) {
    console.error(`No salió el aviso al Cliente de la Salida con el Paciente (${turnoGuardia.id}):`, err?.message ?? err);
  }
}

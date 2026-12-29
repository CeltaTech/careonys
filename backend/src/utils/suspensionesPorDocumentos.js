import { enLaPrestadora } from '../db/connection.js';
import { estaCertificada, exigirLaPrestadora } from './prestadoraCertificada.js';
import { notificarCoordinador } from './whatsapp.js';
import { mensajeDelSistema } from '../i18n/avisos.js';
import { idiomaDeLaPrestadora } from '../i18n/idiomaDeLaPrestadora.js';

const TRABAJO = 'suspensiones por documentos';
const EVENTO = 'documento_vencido_con_turnos';

/**
 * El Asistente al que se le terminó el plazo para renovar un documento que impide trabajar.
 *
 * No pierde los turnos de guardia: los conserva hasta que otro acepte reemplazarlo. Acá se le pide a
 * quien coordina que elija ese reemplazo, una sola vez, y se termina la suspensión cuando el
 * documento renovado queda aprobado o la Prestadora da más plazo. Todo lo decide y lo escribe la
 * base, en `revisar_suspensiones_por_documentos`; los turnos los pasan y los devuelven las
 * coberturas de ausencia (`coberturaDeAusencia.js`).
 */
export async function revisarSuspensionesPorDocumentos(prestadoraId) {
  exigirLaPrestadora(prestadoraId, 'revisarSuspensionesPorDocumentos');
  if (!(await estaCertificada(prestadoraId))) return;
  await enLaPrestadora(prestadoraId, TRABAJO, async (db) => {
    const { data: abiertas, error } = await db.rpc('revisar_suspensiones_por_documentos');
    if (error) {
      console.error(`${TRABAJO}: no se pudieron revisar las de ${prestadoraId}:`, error.message);
      return;
    }
    if (!abiertas?.length) return;

    const idioma = await idiomaDeLaPrestadora(db, prestadoraId);
    for (const { ausencia_id: ausenciaId, nombre, documentos } of abiertas) {
      try {
        await notificarCoordinador({
          evento: EVENTO,
          prestadoraId,
          ...mensajeDelSistema(EVENTO, idioma, { nombre, documentos }),
        });
      } catch (e) {
        console.error(`${TRABAJO}: no salió el mensaje de ${ausenciaId}:`, e.message);
      }
    }
  });
}

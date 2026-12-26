import { enLaPrestadora } from '../db/connection.js';
import { configuracionEvento, enviarEmail } from './email.js';
import { notificarCoordinador } from './whatsapp.js';
import { mensajeDelSistema } from '../i18n/avisos.js';
import { idiomaDeLaPrestadora } from '../i18n/idiomaDeLaPrestadora.js';
import { FICHA_NOMBRE, conSuFicha } from './fichaDelPaciente.js';

// El mensaje a la empresa cuando un Cliente revoca una autorización desde su aplicación. Lo reciben
// la casilla de la empresa y cada Coordinador de los Servicios vigentes de ese Cliente. La revocación
// ya está guardada cuando se llega acá: si un envío falla, se anota en el registro y no se deshace nada.

export const EVENTO_AUTORIZACION_REVOCADA = 'autorizacion_revocada';
const TRABAJO = 'aviso de autorización revocada';

async function leer(consulta) {
  const { data, error } = await consulta;
  if (error) throw error;
  return data;
}

/** Quién revocó, de qué Paciente y qué Coordinadores siguen hoy a ese Cliente, sin repetir. */
export async function datosDelAviso(db, { prestadoraId, pacienteId, usuarioId }) {
  const [usuario, fila] = await Promise.all([
    leer(db.from('usuarios').select('nombre').eq('prestadora_id', prestadoraId).eq('id', usuarioId).maybeSingle()),
    leer(db.from('pacientes').select(`id, cliente_id, ${FICHA_NOMBRE}`)
      .eq('prestadora_id', prestadoraId).eq('id', pacienteId).maybeSingle()),
  ]);
  const servicios = await leer(db.from('servicios').select('coordinador_id')
    .eq('prestadora_id', prestadoraId).eq('cliente_id', fila.cliente_id).eq('estado', 'vigente'));
  const ids = [...new Set((servicios ?? []).map((s) => s.coordinador_id).filter(Boolean))];
  const coordinadores = ids.length === 0 ? [] : await leer(db.from('usuarios').select('id, email, telefono')
    .eq('prestadora_id', prestadoraId).in('id', ids).is('desactivada_en', null));
  return { cliente: usuario?.nombre ?? '', paciente: conSuFicha(fila).nombre ?? '', coordinadores: coordinadores ?? [] };
}

/** Manda el mensaje a la empresa y a los Coordinadores. Nunca tira. */
export async function avisarLaRevocacion({ prestadoraId, pacienteId, usuarioId, autorizacion }) {
  const evento = EVENTO_AUTORIZACION_REVOCADA;
  try {
    const config = await configuracionEvento(evento, prestadoraId);
    if (config && config.activo === false) return;

    const { idioma, cliente, paciente, coordinadores } = await enLaPrestadora(prestadoraId, TRABAJO, async (db) => ({
      idioma: await idiomaDeLaPrestadora(db, prestadoraId),
      ...await datosDelAviso(db, { prestadoraId, pacienteId, usuarioId }),
    }));
    const { asunto, texto } = mensajeDelSistema(evento, idioma, { autorizacion, cliente, paciente }, prestadoraId);

    const intentar = async (aQuien, enviar) => {
      try {
        await enviar();
      } catch (err) {
        console.error(`${TRABAJO}: no se pudo mandar ${aQuien}:`, err.message);
      }
    };

    await intentar('a la empresa', () => notificarCoordinador({ evento, prestadoraId, asunto, texto }));
    for (const { email, telefono } of coordinadores) {
      if (email) await intentar('el correo al Coordinador', () => enviarEmail({ to: email, asunto, texto, prestadoraId }));
      if (telefono) {
        await intentar('al teléfono del Coordinador', () =>
          notificarCoordinador({ evento, prestadoraId, asunto, texto, telefono, sinCorreo: true }));
      }
    }
  } catch (err) {
    console.error(`${TRABAJO}: no se pudo armar:`, err.message);
  }
}

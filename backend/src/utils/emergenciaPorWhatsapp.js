import { enLaPrestadora, supabase } from '../db/connection.js';
import { idiomaDeLaPrestadora } from '../i18n/idiomaDeLaPrestadora.js';
import { mensajeDelSistema } from '../i18n/avisos.js';
import { escalarSiCorresponde, escalonesYaAvisados, minutosDesde } from './avisosDeEscalon.js';
import { TIPOS_DE_ALARMA } from './alarmasTomadas.js';
import { necesitaNotificar, sinCorreoAlInsistir } from './insistencia.js';
import { clientesDeQuienEscribe } from './jurisdiccionDeLaEmergencia.js';
import { buscarElServicioDeEmergencias } from './respuestaAutomaticaWhatsapp.js';
import { anotarElAviso, avisarAlTelefono, pasosDeLaAlarma, unaPorUna } from './revisarNotificacionesCoordinador.js';
import { numerosDeLaAlarma, situacionesDeLaPrestadora } from './situacionesDeAlarma.js';
import { tomadasAhora } from './tomasDeAlarma.js';
import { notificarCoordinador } from './whatsapp.js';

/* La emergencia que llega por WhatsApp.
   ======================================================================================

   ES UNA ALARMA COMO LAS DEMÁS. Queda abierta hasta que alguien la atiende, suena en el Panel, se
   toma, se repite al ritmo de las emergencias de la Prestadora y sube por la misma escalera: la
   administración la recibe en el momento, y todos los Coordinadores cuando lo decidió la Prestadora.

   A QUIÉN LE LLEGA. Si quien escribe es un Cliente y todos sus Servicios vigentes los coordina la
   misma persona, a ella. Si no se lo reconoce, o hay más de un Coordinador, la ven todos los
   Coordinadores: no se elige uno al azar.

   LA PRIMERA VEZ SALE EN EL MOMENTO, desde la entrada del mensaje, sin esperar la vuelta de cada
   minuto.

   NUNCA QUEDA ANOTADO UN AVISO QUE NO SALIÓ. El aviso se anota antes de mandarlo, para que dos
   vueltas no lo manden dos veces; si no salió por ningún canal, la anotación se deshace y la vuelta
   siguiente lo intenta de nuevo.

   EL CONTENIDO NO VIAJA. Ni el mensaje ni los registros llevan lo que la persona escribió, su nombre
   o su teléfono: se lee en la conversación, donde la base ya decide quién puede. */

const TABLA = 'emergencias_por_whatsapp';
const EVENTO = 'emergencia_por_whatsapp';

/** La conversación abierta en el Panel: al tocar el aviso al teléfono se llega directo a ella. */
export function direccionDeLaConversacion(conversacionId) {
  return `/comunicacion?conversacion=${encodeURIComponent(`whatsapp:${conversacionId}`)}`;
}

/** Quién coordina los Servicios vigentes de quien escribe, o `null` si no se sabe o son varios. */
async function coordinadorDeQuienEscribe(db, { prestadoraId, telefonoDeQuienEscribe }) {
  const clienteIds = await clientesDeQuienEscribe(db, { prestadoraId, telefonoDeQuienEscribe });
  if (!clienteIds.length) return null;

  const { data, error } = await db
    .from('servicios')
    .select('coordinador_id')
    .eq('prestadora_id', prestadoraId)
    .eq('estado', 'vigente')
    .in('cliente_id', clienteIds);
  if (error) {
    console.error(`Error buscando quién coordina una emergencia por WhatsApp (prestadora ${prestadoraId}):`, error.message);
    return null;
  }
  const coordinadores = new Set((data ?? []).map((s) => s.coordinador_id ?? null));
  return coordinadores.size === 1 ? [...coordinadores][0] : null;
}

/** Manda el aviso al Coordinador por sus canales. Devuelve si salió por alguno. */
async function mandarAlCoordinador({ prestadoraId, emergencia, mensaje, sinCorreo }) {
  let salio = false;
  try {
    salio = await notificarCoordinador({ evento: EVENTO, prestadoraId, ...mensaje, sinCorreo });
  } catch (e) {
    console.error(`No salió el aviso de una emergencia por WhatsApp (prestadora ${prestadoraId}):`, e.message);
  }
  const alTelefono = await avisarAlTelefono({
    prestadoraId,
    usuarioId: emergencia.coordinador_id,
    ...mensaje,
    url: direccionDeLaConversacion(emergencia.conversacion_id),
  });
  return Boolean(salio || alTelefono);
}

async function deshacerElAviso({ prestadoraId, emergencia, escrito }) {
  const { error } = await supabase
    .from(TABLA)
    .update({ ultima_notificacion_at: emergencia.ultima_notificacion_at, veces_notificado: emergencia.veces_notificado })
    .eq('prestadora_id', prestadoraId)
    .eq('id', emergencia.id)
    .eq('ultima_notificacion_at', escrito);
  if (error) console.error(`Error deshaciendo la anotación de un aviso que no salió (${emergencia.id}):`, error.message);
}

/** El mensaje, con el número de emergencias médicas del lugar si hay uno cargado. */
function mensajeDeLaEmergencia({ idioma, telefono, prestadoraId }) {
  return mensajeDelSistema(EVENTO, idioma, { telefono }, prestadoraId);
}

/**
 * Abre la alarma por un mensaje de emergencia recién llegado y avisa en el momento.
 *
 * @returns {Promise<{ salio: boolean, yaEstabaAbierta: boolean, telefono: string|null }>} `salio`
 *   dice si el aviso le llegó a mandar a alguien; `yaEstabaAbierta`, si la conversación ya tenía una
 *   emergencia sin atender, que sigue repitiéndose sola y no se abre dos veces.
 */
export async function abrirEmergenciaPorWhatsapp({ prestadoraId, conversacionId, telefonoDeQuienEscribe, ahora = new Date() }) {
  return enLaPrestadora(prestadoraId, 'emergencia por WhatsApp', async (db) => {
    const { telefono } = await buscarElServicioDeEmergencias({ prestadoraId, telefonoDeQuienEscribe });
    const coordinadorId = await coordinadorDeQuienEscribe(db, { prestadoraId, telefonoDeQuienEscribe });
    const momento = ahora.toISOString();

    const { data, error } = await db
      .from(TABLA)
      .insert({
        prestadora_id: prestadoraId,
        conversacion_id: conversacionId,
        coordinador_id: coordinadorId,
        reportado_at: momento,
        ultima_notificacion_at: momento,
        veces_notificado: 1,
      })
      .select('id')
      .single();
    if (error?.code === '23505') return { salio: false, yaEstabaAbierta: true, telefono };
    // Sin poder abrir la alarma se avisa igual: es lo único que queda para que alguien se entere.
    if (error) console.error(`Error abriendo una emergencia por WhatsApp (prestadora ${prestadoraId}):`, error.message);

    const emergencia = {
      id: data?.id ?? null,
      conversacion_id: conversacionId,
      coordinador_id: coordinadorId,
      ultima_notificacion_at: null,
      veces_notificado: 0,
    };
    const idioma = await idiomaDeLaPrestadora(db, prestadoraId);
    const mensaje = mensajeDeLaEmergencia({ idioma, telefono, prestadoraId });
    let salio = await mandarAlCoordinador({ prestadoraId, emergencia, mensaje, sinCorreo: false });
    if (!emergencia.id) return { salio, yaEstabaAbierta: false, telefono };
    if (!salio) await deshacerElAviso({ prestadoraId, emergencia, escrito: momento });

    const { data: config, error: errorConfig } = await db
      .from('configuracion_escalada_coordinador')
      .select('*')
      .eq('prestadora_id', prestadoraId)
      .maybeSingle();
    if (errorConfig) {
      console.error(`Error leyendo la escalada (prestadora ${prestadoraId}):`, errorConfig.message);
      return { salio, yaEstabaAbierta: false, telefono };
    }
    const situaciones = await situacionesDeLaPrestadora(prestadoraId);
    await escalar({
      config: { ...config, prestadora_id: prestadoraId, situaciones },
      emergencia,
      minutosPremura: 0,
      idioma,
      ahora,
      texto: mensaje.texto,
      yaSalieron: new Map(),
      alLlegar: () => { salio = true; },
    });
    return { salio, yaEstabaAbierta: false, telefono };
  });
}

function escalar({ config, emergencia, minutosPremura, idioma, ahora, texto, yaSalieron, alLlegar }) {
  return escalarSiCorresponde({
    prestadoraId: config.prestadora_id,
    tipo: TIPOS_DE_ALARMA.EMERGENCIA_POR_WHATSAPP,
    referenciaId: emergencia.id,
    minutosPremura,
    config: numerosDeLaAlarma(config, { id: null, clave: null }).escalada,
    idioma,
    ahora,
    yaSalieron,
    texto,
    url: direccionDeLaConversacion(emergencia.conversacion_id),
    alLlegar,
  });
}

/** La vuelta de cada minuto: repite las que nadie tomó y las sube de escalón. */
export async function revisarEmergenciasPorWhatsapp(config, ahora, idioma, reglaDeLasTomas) {
  const { prestadora_id: prestadoraId } = config;

  const { data: emergencias, error } = await supabase
    .from(TABLA)
    .select('id, conversacion_id, coordinador_id, reportado_at, ultima_notificacion_at, veces_notificado, conversacion:conversaciones_whatsapp(telefono)')
    .eq('prestadora_id', prestadoraId)
    .is('atendida_at', null);
  if (error) {
    console.error(`Error consultando ${TABLA} (prestadora ${prestadoraId}):`, error.message);
    return;
  }
  if (!emergencias?.length) return;

  const tipo = TIPOS_DE_ALARMA.EMERGENCIA_POR_WHATSAPP;
  const tomadas = await tomadasAhora({ prestadoraId, tipo, ahora, regla: reglaDeLasTomas });
  const yaSalieron = await escalonesYaAvisados({ prestadoraId, tipo });

  await unaPorUna(emergencias, 'emergencia por WhatsApp', async (emergencia) => {
    if (tomadas.has(emergencia.id)) return;
    const pasos = pasosDeLaAlarma('emergencia por WhatsApp', emergencia.id);
    const minutosPremura = minutosDesde(emergencia.reportado_at, ahora);
    const intervalo = numerosDeLaAlarma(config, { id: null, clave: null }).intervalo(minutosPremura);

    let armado = null;
    const armar = async () => {
      if (!armado) {
        const { telefono } = await buscarElServicioDeEmergencias({
          prestadoraId,
          telefonoDeQuienEscribe: emergencia.conversacion?.telefono ?? null,
        });
        armado = mensajeDeLaEmergencia({ idioma, telefono, prestadoraId });
      }
      return armado;
    };

    await pasos('la insistencia', async () => {
      if (!necesitaNotificar({ ultimaNotificacionAt: emergencia.ultima_notificacion_at, intervaloMinutos: intervalo, ahora })) return;
      const mensaje = await armar();
      const escrito = ahora.toISOString();
      const esMia = await anotarElAviso({
        tabla: TABLA,
        prestadoraId,
        id: emergencia.id,
        columna: 'ultima_notificacion_at',
        anterior: emergencia.ultima_notificacion_at,
        cambios: { ultima_notificacion_at: escrito, veces_notificado: (emergencia.veces_notificado ?? 0) + 1 },
      });
      if (!esMia) return;
      const salio = await mandarAlCoordinador({
        prestadoraId,
        emergencia,
        mensaje,
        sinCorreo: sinCorreoAlInsistir(emergencia.veces_notificado),
      });
      if (!salio) await deshacerElAviso({ prestadoraId, emergencia, escrito });
    });

    await pasos('la escalada', () => escalar({
      config,
      emergencia,
      minutosPremura,
      idioma,
      ahora,
      texto: async () => (await armar()).texto,
      yaSalieron,
    }));
  });
}

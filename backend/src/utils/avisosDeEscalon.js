import { supabase } from '../db/connection.js';
import { enviarEmail } from './email.js';
import { correosDe } from './correoDeUnaPersona.js';
import { enviarPushUsuarioPanel } from './push.js';
import { mensajeDelSistema } from '../i18n/avisos.js';
import { ESCALONES, escalonesQueCorresponden } from './ordenDeLaEscalada.js';

// LA ALARMA QUE NADIE ATIENDE SUBE DE ESCALÓN.
// ============================================================================
//
// QUÉ RESUELVE. Una alarma le insiste a quien coordina y, si no reacciona, pasa a su respaldo.
// Acá están los dos escalones que amplían quién se entera: la administración de esa Prestadora,
// que recibe la alarma desde el inicio, junto con la primera, y todos sus Coordinadores, cuando la
// alarma lleva el rato que configuró la Prestadora sin resolverse.
//
// ESCALAR NO ES VOLVER A INSISTIR. Insistir es repetirle lo mismo a la misma persona cada tantos
// minutos, y de eso se ocupa `insistencia.js`. Escalar es ampliar quién se entera, y eso pasa una
// sola vez por escalón: el segundo mensaje a la misma gente no agrega a nadie.
//
// CUÁNDO SALE CADA UNO. La administración, siempre en el minuto cero, sin nada que configurar. Todos
// los Coordinadores, en el minuto desde que la alarma empezó que puso la Prestadora
// (`configuracion_escalada_coordinador`); en nulo, ese escalón queda apagado. La regla y los
// bordes viven en `ordenDeLaEscalada.js`, que es el mismo archivo que le muestra la escalada al
// Panel.
//
// SALE POR CORREO Y NO POR WhatsApp. El WhatsApp de la Prestadora es un número solo, el mismo que
// ya recibió la insistencia: repetirle el mensaje ahí no le llegaría a nadie nuevo, que es justamente
// lo único que hace un escalón. Por correo cada persona lo recibe en el suyo.
//
// Y AL TELÉFONO DE CADA UNA. Además del correo, cada persona del escalón recibe el aviso en el
// teléfono donde lo haya pedido, y al tocarlo se abre Continuidad. Quien no tiene correo cargado
// igual se entera por el teléfono, así que el escalón sale si hay a quién avisarle por alguna de
// las dos vías.

const MS_POR_MINUTO = 60 * 1000;

/** Dónde se abre el Panel al tocar el aviso al teléfono: Continuidad, donde se atiende la alarma. */
export const URL_DE_CONTINUIDAD = '/continuidad';

/**
 * Qué escalones ya salieron, para las alarmas de esta clase en esta Prestadora.
 *
 * Una consulta por clase de alarma y por vuelta, no una por alarma. Devuelve, para cada fila
 * alarmada, el conjunto de escalones que ya se avisaron.
 */
export async function escalonesYaAvisados({ prestadoraId, tipo }) {
  const yaSalieron = new Map();

  const { data, error } = await supabase
    .from('escalones_de_alarma_avisados')
    .select('referencia_id, escalon')
    .eq('prestadora_id', prestadoraId)
    .eq('tipo', tipo);

  if (error) {
    // Sin poder leer qué salió, no se escala: el riesgo de repetirle a todo el mundo un mensaje que
    // ya recibió es peor que el de tardar una vuelta más. La vuelta siguiente lo intenta de nuevo.
    console.error(`Error consultando los escalones ya avisados (prestadora ${prestadoraId}, ${tipo}):`, error.message);
    return null;
  }

  for (const fila of data ?? []) {
    if (!yaSalieron.has(fila.referencia_id)) yaSalieron.set(fila.referencia_id, new Set());
    yaSalieron.get(fila.referencia_id).add(fila.escalon);
  }
  return yaSalieron;
}

/**
 * Hace subir a esta alarma los escalones que le correspondan y todavía no salieron.
 *
 * `texto` es el cuerpo que ya se le manda a quien coordina: el escalón no cuenta otra cosa, le
 * cuenta lo mismo a más gente. Lo que cambia es el asunto, que dice por qué está llegando.
 *
 * Puede venir hecho o venir como una función que lo arma. Lo segundo es para quien todavía no lo
 * tiene: la mayoría de las vueltas no escala nada, y armar un cuerpo que nadie va a mandar cuesta
 * consultas. Si es función, se la llama una sola vez y recién cuando hay a quién escribirle.
 *
 * `url` es dónde se abre el Panel al tocar el aviso al teléfono. `alLlegar` se llama cada vez que un
 * correo o un aviso al teléfono salió de verdad.
 *
 * @returns {Promise<string[]>} Los escalones que salieron en esta vuelta.
 */
export async function escalarSiCorresponde({
  prestadoraId,
  tipo,
  referenciaId,
  minutosPremura,
  config,
  idioma,
  texto,
  yaSalieron,
  ahora = new Date(),
  url = URL_DE_CONTINUIDAD,
  alLlegar = () => {},
}) {
  // Sin la lista de lo ya avisado no se escala. Ver el comentario de `escalonesYaAvisados`.
  if (!yaSalieron) return [];

  const salidos = [];
  const avisados = yaSalieron.get(referenciaId) ?? new Set();
  let cuerpo = typeof texto === 'function' ? null : texto;

  for (const escalon of escalonesQueCorresponden(config, minutosPremura)) {
    if (avisados.has(escalon)) continue;

    const { usuarioIds, correos: destinatarios } = await aQuienLeToca({ prestadoraId, escalon });

    // Sin nadie a quien avisarle no se deja constancia: un escalón marcado sin destinatarios
    // sería un mensaje dado por salido que no salió, y la alarma no volvería a intentarlo nunca. El
    // renglón en el registro es para que se pueda entender después por qué no llegó.
    if (!usuarioIds.length) {
      console.error(
        `El escalón "${escalon}" de la alarma ${tipo}/${referenciaId} no tiene a quién avisarle en la prestadora ${prestadoraId}.`
      );
      continue;
    }

    if (cuerpo === null) cuerpo = await texto();
    // Sin cuerpo no se manda nada, y tampoco se deja constancia: la vuelta siguiente lo reintenta.
    if (!cuerpo) return salidos;

    const { asunto } = mensajeDelSistema(ASUNTO_DE_CADA_ESCALON[escalon], idioma, {
      minutos: Math.round(minutosPremura),
    });

    // LA CONSTANCIA SE DEJA ANTES DE ESCRIBIR. Si se dejara después, un correo rechazado —el cupo
    // diario agotado, por ejemplo— no dejaría constancia y el escalón saldría de nuevo en cada
    // vuelta, gastando más cupo. La tabla no deja dos constancias del mismo escalón para la misma
    // alarma: si otra vuelta llegó primero, ésta no manda nada. `destinatarios` dice a cuántas personas se
    // les escribió; los que no llegaron quedan en el registro del servidor.
    const { error } = await supabase.from('escalones_de_alarma_avisados').insert({
      prestadora_id: prestadoraId,
      tipo,
      referencia_id: referenciaId,
      escalon,
      avisado_at: ahora.toISOString(),
      destinatarios: usuarioIds.length,
    });
    if (error) {
      avisados.add(escalon);
      if (error.code === '23505') continue;
      // Sin constancia no se manda: un escalón que no se puede anotar saldría en cada vuelta.
      console.error(`Error dejando constancia del escalón "${escalon}" (${tipo}/${referenciaId}):`, error.message);
      continue;
    }

    for (const to of destinatarios) {
      try {
        if (await enviarEmail({ to, asunto, texto: cuerpo, prestadoraId })) alLlegar();
      } catch (e) {
        console.error(`Error escalando la alarma ${tipo}/${referenciaId} al escalón "${escalon}":`, e.message);
      }
    }
    for (const usuarioId of usuarioIds) {
      try {
        if (await enviarPushUsuarioPanel(prestadoraId, usuarioId, { titulo: asunto, cuerpo, url })) alLlegar();
      } catch (e) {
        console.error(`Error avisando al teléfono la alarma ${tipo}/${referenciaId} en el escalón "${escalon}":`, e.message);
      }
    }

    avisados.add(escalon);
    salidos.push(escalon);
  }

  return salidos;
}

/** Con qué asunto llega cada escalón. El cuerpo es el mismo que ya se le manda a quien coordina. */
const ASUNTO_DE_CADA_ESCALON = {
  [ESCALONES.TODOS_LOS_COORDINADORES]: 'escalada_a_todos_los_coordinadores',
  [ESCALONES.ADMINISTRACION]: 'escalada_a_la_administracion',
};

/**
 * A quién le llega cada escalón.
 *
 * La administración es Admin_prestadora y nadie más. Superadmin es el rol técnico de CeltaTech
 * (`CLAUDE.md` §5): tiene el acceso de la administración para operar el producto, pero un turno de guardia
 * que quedó sin cubrir es un asunto de la Prestadora, no de quien le licencia el software.
 */
async function aQuienLeToca({ prestadoraId, escalon }) {
  const rol = escalon === ESCALONES.ADMINISTRACION ? 'admin_prestadora' : 'coordinador';

  const { data, error } = await supabase
    .from('usuarios')
    .select('id')
    .eq('prestadora_id', prestadoraId)
    .eq('rol', rol)
    .is('desactivada_en', null);

  if (error) {
    console.error(`Error buscando a quién le toca el escalón "${escalon}" (prestadora ${prestadoraId}):`, error.message);
    return { usuarioIds: [], correos: [] };
  }

  // El correo no está en `usuarios`: vive en la tabla de cuentas (`correoDeUnaPersona.js`).
  const usuarioIds = (data ?? []).map((u) => u.id);
  const correos = usuarioIds.length ? await correosDe({ prestadoraId, usuarioIds }) : [];
  return { usuarioIds, correos };
}

/** Minutos que lleva abierta una alarma que empezó en este momento. */
export function minutosDesde(momento, ahora) {
  const inicio = new Date(momento);
  if (Number.isNaN(inicio.getTime())) return 0;
  return (ahora.getTime() - inicio.getTime()) / MS_POR_MINUTO;
}

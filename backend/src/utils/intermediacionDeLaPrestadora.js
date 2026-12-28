// ---------------------------------------------------------------------------
// intermediacionDeLaPrestadora.js — dos preguntas que se hacen desde varios lados y
// que tienen que contestarse igual siempre.
//
//   1. ¿Esta Prestadora ofrece la modalidad Match?
//   2. ¿Tiene encendida una de las dos funciones de riesgo legal?
//
// La primera la hace el perfil —para saber si dibujar la vidriera en el menú— y
// la hace cada ruta de la vidriera, que es donde está el candado de verdad. Si
// cada una consultara por su cuenta, alcanzaría con que una se olvidara del
// filtro `activa` para que una Prestadora que apagó la modalidad siguiera
// mostrando su gente.
//
// La segunda decide el orden de la lista, y no se responde con una lista escrita
// en el código: sale de `configuracion_funciones_intermediacion`, donde **sin fila
// guardada la función está apagada** — una Prestadora recién creada no necesita
// que nadie le siembre dos filas para estar en el estado en el que ya está.
//
// CON QUÉ CREDENCIAL. Las dos preguntas las hace el trabajo de esa Prestadora, que ve sólo
// las filas de la suya. No van con la credencial de quien pide porque ni el Asistente ni el
// Cliente alcanzan estas filas: son configuración de la Prestadora.
// ---------------------------------------------------------------------------

import { enLaPrestadora } from '../db/connection.js';
import { MODALIDAD, modalidadesHabilitadas } from './modalidades.js';

/** Las modalidades activas de una Prestadora. Sin ninguna configurada vale la directa. Si la base no
 *  contesta, lanza: una falla no quiere decir que no ofrezca Match. */
export async function modalidadesDeLaPrestadora(prestadoraId) {
  if (!prestadoraId) return modalidadesHabilitadas([]);
  const { data, error } = await enLaPrestadora(prestadoraId, 'leer las modalidades de la Prestadora', (db) =>
    db.from('prestadora_modalidades').select('modalidad').eq('prestadora_id', prestadoraId).eq('activa', true),
  );
  if (error) throw new Error(error.message);
  return modalidadesHabilitadas((data || []).map((f) => f.modalidad));
}

/** Si esta Prestadora ofrece Match. Es la puerta de toda la vidriera. */
export async function ofreceIntermediacion(prestadoraId) {
  const modalidades = await modalidadesDeLaPrestadora(prestadoraId);
  return modalidades.includes(MODALIDAD.INTERMEDIACION);
}

/**
 * Si el Cliente puede entrar a Match desde su aplicación. Hoy no, en ninguna Prestadora: Match no
 * está terminado, y hasta entonces el Cliente no ve la vidriera, ni conversa, ni abre contactos,
 * ni ve un acceso. Se reabre cuando Match esté terminado, y es el único lugar que lo decide.
 *
 * Y al reabrirse, entra sólo el Cliente que es de Match. Un Cliente de prestación directa no ve
 * nunca la vidriera de Asistentes: no es suficiente que su Prestadora ofrezca Match.
 */
export function elClienteEntraAMatch() {
  return false;
}

/**
 * Si una de las dos funciones de riesgo está encendida.
 *
 * Falla cerrado a propósito: si la consulta no contesta, la función se da por apagada. Con una
 * función de riesgo legal, el error de leer de menos es que la lista salga mezclada; el de leer
 * de más es que la Prestadora use una función que nunca encendió y sin la advertencia que le
 * corresponde.
 */
export async function funcionDeRiesgoEncendida(prestadoraId, clave) {
  if (!prestadoraId || !clave) return false;
  try {
    const { data, error } = await enLaPrestadora(prestadoraId, 'leer las funciones de riesgo de la Prestadora', (db) =>
      db
        .from('configuracion_funciones_intermediacion')
        .select('activa')
        .eq('prestadora_id', prestadoraId)
        .eq('funcion_clave', clave)
        .maybeSingle(),
    );
    if (error) return false;
    return Boolean(data?.activa);
  } catch {
    return false;
  }
}

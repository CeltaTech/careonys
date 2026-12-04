// Los avisos comerciales que manda CeltaTech: cambios de suscripción y de funciones compradas.
//
// Llegan por la puerta firmada de `routes/eventosDeCeltaTech.js`, con el contrato de
// `celtatech/docs/MODELO_COMERCIAL_CELTATECH.md`, §6.2. Acá se aplica el aviso, una vez que la
// firma ya se comprobó.
//
// QUÉ HACE, EN ORDEN.
//   1. Comprueba que el aviso traiga todo lo que el contrato pide, y dice qué falta.
//   2. Averigua si la Prestadora del aviso (`tenant_ref`) existe, pidiendo la lista de
//      Prestadoras. Una que no existe no tiene cuenta automática con la que trabajar, y se contesta
//      lo mismo que a un aviso ajeno.
//   3. Le pide a la base, adentro de esa Prestadora y sólo de ella, que aplique el aviso. La base
//      comprueba que la suscripción sea la de esa Prestadora, descarta el repetido y el viejo, y
//      guarda las funciones si el aviso las trae.
//
// SIN LLAVE MAESTRA. La lista de Prestadoras se pide con la cuenta de la lista, que no lee nada
// más; el aviso se aplica con la cuenta automática de la propia Prestadora.
import { enLaPrestadora, sinPrestadora } from '../db/connection.js';
import { ErrorConMotivo } from './errorConMotivo.js';

/** El nombre del trabajo, para el registro de la base. */
const TRABAJO = 'avisos comerciales de CeltaTech';

/** Los motivos que la base devuelve escritos así a propósito. Cualquier otro texto es una falla. */
const MOTIVOS_DE_LA_BASE = ['faltan_datos', 'tipo_desconocido', 'aviso_ajeno', 'funciones_ilegibles'];

/** El motivo de un aviso cuya Prestadora no existe. Hacia afuera se contesta igual que el ajeno. */
export const PRESTADORA_DESCONOCIDA = 'prestadora_desconocida';

const FORMA_DE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function texto(valor) {
  return typeof valor === 'string' ? valor.trim() : '';
}

function esObjeto(valor) {
  return valor !== null && typeof valor === 'object' && !Array.isArray(valor);
}

/**
 * El primer dato que falta o vino mal en el aviso, con el nombre que tiene en el contrato. `null`
 * si está todo. `idDeLaCabecera` es el de `X-CeltaTech-Evento-Id`: si viene, tiene que ser el mismo
 * que el del cuerpo.
 */
export function loQueFaltaEnElAviso(aviso, idDeLaCabecera) {
  if (!esObjeto(aviso)) return 'cuerpo';
  if (!FORMA_DE_UUID.test(texto(aviso.id))) return 'id';
  if (idDeLaCabecera != null && texto(idDeLaCabecera).toLowerCase() !== texto(aviso.id).toLowerCase()) {
    return 'X-CeltaTech-Evento-Id';
  }
  if (!texto(aviso.tipo)) return 'tipo';
  if (!texto(aviso.emitido_en) || Number.isNaN(Date.parse(aviso.emitido_en))) return 'emitido_en';
  if (!texto(aviso.suscripcion_id)) return 'suscripcion_id';
  if (!texto(aviso.tenant_ref)) return 'tenant_ref';
  if (aviso.payload != null && !esObjeto(aviso.payload)) return 'payload';
  if (aviso.payload?.entitlements != null && !esObjeto(aviso.payload.entitlements)) return 'payload.entitlements';
  return null;
}

/** Lo que se usa de verdad. Las pruebas pasan lo suyo, sin base. */
const DE_VERDAD = {
  async prestadoraExiste(prestadoraId) {
    const { data, error } = await sinPrestadora(TRABAJO).rpc('prestadoras_a_recorrer');
    if (error) throw new Error(error.message);
    return Array.isArray(data) && data.some((id) => String(id).toLowerCase() === prestadoraId.toLowerCase());
  },
  llamarEnLaPrestadora: (prestadoraId, funcion, parametros) =>
    enLaPrestadora(prestadoraId, TRABAJO, (conexion) => conexion.rpc(funcion, parametros)),
};

/**
 * Aplica el aviso. Devuelve `{ aplicado, repetido }`: los dos falsos quieren decir que el aviso era
 * más viejo que el último aplicado y quedó anotado sin aplicarse.
 * Falla con `ErrorConMotivo` cuando el aviso choca con algo; con `Error` cuando falló la base.
 */
export async function aplicarAvisoComercial(aviso, dependencias = {}) {
  const usar = { ...DE_VERDAD, ...dependencias };
  const prestadoraId = texto(aviso.tenant_ref);

  if (!FORMA_DE_UUID.test(prestadoraId) || !(await usar.prestadoraExiste(prestadoraId))) {
    throw new ErrorConMotivo(PRESTADORA_DESCONOCIDA);
  }

  const funciones = aviso.payload?.entitlements ?? null;
  const { data, error } = await usar.llamarEnLaPrestadora(prestadoraId, 'aplicar_aviso_comercial', {
    p_aviso: texto(aviso.id),
    p_tipo: texto(aviso.tipo),
    p_emitido_en: texto(aviso.emitido_en),
    p_suscripcion: texto(aviso.suscripcion_id),
    p_funciones: funciones,
  });
  if (error) {
    if (MOTIVOS_DE_LA_BASE.includes(error.message)) throw new ErrorConMotivo(error.message);
    throw new Error(error.message);
  }
  if (!esObjeto(data)) throw new Error('aplicarAvisoComercial: la base no devolvió el resultado');
  return { aplicado: data.aplicado === true, repetido: data.repetido === true };
}

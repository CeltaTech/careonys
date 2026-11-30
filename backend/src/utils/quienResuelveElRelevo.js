// Punto único de verdad de QUIÉN PUEDE RESOLVER UN PEDIDO DE RELEVO.
// ==================================================================
//
// La usan las dos puntas: Continuidad, para mostrar o no los botones de resolver, y el backend,
// para aceptar o rechazar el pedido que llega de esos botones. Si cada una tuviera su propia
// cuenta, un día una mostraría un botón que la otra rechaza.
//
// LA REGLA, en este orden:
//   1. Sin persona, nadie.
//   2. Si otra persona tomó la alarma, sólo ella.
//   3. La administración de la Prestadora, siempre.
//   4. Quien coordina el Servicio del turno de guardia.
//   5. Quien tomó la alarma.
//   Cualquier otro caso, no. Falla cerrado: un dato que falta nunca deja pasar.
//
// No lee nada: recibe la toma vigente de la alarma —o ninguna— y los Servicios que coordina quien
// pide, ya leídos por cada punta.

import { esAdminOSuperior } from './roles.js';

export const RESOLVER_EL_RELEVO = Object.freeze({
  PUEDE: 'puede',
  TOMADA_POR_OTRA_PERSONA: 'alarma_tomada_por_otra_persona',
  SIN_PERMISO: 'sin_permiso',
});

/**
 * @param {object} datos
 * @param {string} datos.usuarioId           Quien pide.
 * @param {string} datos.rol                 Su rol del Panel.
 * @param {string|null} datos.servicioId     El Servicio del turno de guardia, si tiene.
 * @param {string[]|null} datos.serviciosQueCoordino  Los Servicios que coordina quien pide. Puede
 *   venir vacío si no hizo falta leerlos (la administración, o un turno sin Servicio).
 * @param {{tomada_por: string}|null} datos.toma  La toma vigente de la alarma, o ninguna.
 * @returns {'puede'|'alarma_tomada_por_otra_persona'|'sin_permiso'}
 */
export function quienPuedeResolverElRelevo({ usuarioId, rol, servicioId, serviciosQueCoordino, toma } = {}) {
  if (!usuarioId) return RESOLVER_EL_RELEVO.SIN_PERMISO;
  const tomadaPor = toma?.tomada_por ?? null;
  if (toma && tomadaPor !== usuarioId) return RESOLVER_EL_RELEVO.TOMADA_POR_OTRA_PERSONA;
  if (esAdminOSuperior(rol)) return RESOLVER_EL_RELEVO.PUEDE;
  if (servicioId && Array.isArray(serviciosQueCoordino) && serviciosQueCoordino.includes(servicioId)) {
    return RESOLVER_EL_RELEVO.PUEDE;
  }
  if (toma && tomadaPor === usuarioId) return RESOLVER_EL_RELEVO.PUEDE;
  return RESOLVER_EL_RELEVO.SIN_PERMISO;
}

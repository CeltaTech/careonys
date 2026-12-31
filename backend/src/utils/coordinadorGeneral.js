/* Quién es el Coordinador general de una Prestadora.
   ==================================================

   QUÉ ES. La persona que reparte los Servicios entre los coordinadores y responde por todos ellos.
   La nombra el Administrador en Configuración → Servicios
   (`configuracion_coordinacion.coordinador_general_id`).

   SIN ELECCIÓN, ES EL ADMINISTRADOR. Qué alcanza la persona nombrada lo decide la base, en
   `interno.es_coordinador_general()`: acá sólo se lee y se muestra. */

import { enLaPrestadora } from '../db/connection.js';
import { resolverResponsable } from './responsableDelReclutamiento.js';

/** El Coordinador general que rige, o null si no se puede resolver a nadie. */
export async function coordinadorGeneral(prestadoraId, personas) {
  if (!prestadoraId) return null;
  const { data, error } = await enLaPrestadora(prestadoraId, 'Coordinador general elegido', (db) => db
    .from('configuracion_coordinacion')
    .select('coordinador_general_id')
    .eq('prestadora_id', prestadoraId)
    .maybeSingle());
  if (error) throw new Error(error.message);
  return resolverResponsable(data?.coordinador_general_id ?? null, personas);
}

/** Si la sesión de este pedido es la del Coordinador general nombrado. Ante cualquier duda, no. */
export async function esCoordinadorGeneral(db) {
  const { data, error } = await db.rpc('soy_coordinador_general');
  return !error && data === true;
}

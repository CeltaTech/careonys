// El nombre visible del Cliente, leído de la base.
//
// Cómo se nombra a un Cliente lo decide `public.nombres_de_los_clientes`, que es el punto único de
// verdad: el apellido y los nombres de su Paciente, con la localidad y el Número de Cliente cuando
// coincide con otro. Lee con los permisos de quien pregunta: el Cliente que esa persona no ve no
// viene, y el nombre de un Paciente que no alcanza, tampoco.
//
// Sirve para nombrar al Cliente. A una persona por su rol —el Contratante, a cuyo nombre sale la
// factura, quien firma— se la nombra con sus propios datos y no con esto.
//
// Lo usan el backend y el Panel. El original vive en el backend y la copia del Panel se mantiene
// sola (scripts/copias_entre_apps.mjs).

/**
 * @param {object} db La base, con la credencial de quien pregunta.
 * @param {string[]|null} [ids] De qué Clientes. Sin la lista, de todos los que esa persona ve.
 * @returns {Promise<{nombres: Map<string, string|null>, error: object|null}>}
 */
export async function nombresDeClientes(db, ids = null) {
  const pedidos = ids === null ? null : [...new Set(ids.filter(Boolean))];
  if (pedidos?.length === 0) return { nombres: new Map(), error: null };

  const { data, error } = await db.rpc('nombres_de_los_clientes', { p_clientes: pedidos });
  if (error) return { nombres: new Map(), error };
  return { nombres: new Map((data ?? []).map((fila) => [fila.cliente_id, fila.nombre ?? null])), error: null };
}

import { enLaPrestadora } from '../db/connection.js';

// De qué cuenta cuelga un Legajo de Asistente o una Ficha del cliente, escrito una sola vez.
//
// Desde que una misma persona puede estar en varias Prestadoras, el Legajo de Asistente y el de
// Cliente tienen identificador propio, y ese número ya no es el de la cuenta. Todo lo que cuelga
// del Legajo —turnos de guardia, matrículas, pacientes, mensajes— guarda el del Legajo; lo de la persona
// —cómo se llama, qué teléfono tiene, con qué entra— sigue estando en la cuenta.
//
// Preguntarle a `usuarios` con un número de Legajo no devuelve nada, y el defecto no se nota: la
// pantalla muestra un nombre vacío y nadie sabe por qué. Por eso el paso de uno al otro se hace
// acá y en ningún otro lado.
//
// Lo lee el trabajo de la Prestadora: quien pide no siempre ve la cuenta de la otra persona —el
// Asistente, la de su Cliente—, y la base acota ese trabajo a una sola Prestadora.

// Cada una de estas tablas llega a `usuarios` por más de una clave: sin nombrar la de la propia
// persona, la base no sabe cuál seguir y rechaza la consulta.
const CLAVE_DE_LA_CUENTA = Object.freeze({
  asistentes: 'asistentes_usuario_id_fkey',
  clientes: 'clientes_usuario_id_fkey',
});

/**
 * La cuenta de un solo renglón. Devuelve el identificador de la cuenta, o `null`.
 *
 * `trabajo` es el trabajo de la Prestadora que lee. Un renglón de un lote importado que todavía
 * espera la conformidad sólo lo ve el trabajo de la importación: con cualquier otro la base no lo
 * devuelve, y la cuenta de ese renglón quedaría sin encontrar.
 */
export async function cuentaDeLaFila(tabla, filaId, prestadoraId, { trabajo = 'La cuenta de un Legajo' } = {}) {
  if (!filaId || !prestadoraId) return null;
  const { data, error } = await enLaPrestadora(prestadoraId, trabajo, (db) => db
    .from(tabla)
    .select('usuario_id')
    .eq('id', filaId)
    .eq('prestadora_id', prestadoraId)
    .maybeSingle());
  if (error) throw new Error(error.message);
  return data?.usuario_id || null;
}

/**
 * Datos de la cuenta de varios renglones de una vez, en un mapa de renglón a datos.
 *
 * `columnas` son las de `usuarios` que hacen falta —`nombre`, `telefono`—, y nunca todas: lo que
 * no se pide no viaja.
 */
export async function cuentasDeLasFilas(tabla, filaIds, columnas, prestadoraId) {
  const mapa = new Map();
  const unicos = [...new Set((filaIds ?? []).filter(Boolean))];
  if (unicos.length === 0 || !prestadoraId) return mapa;

  const clave = CLAVE_DE_LA_CUENTA[tabla];
  if (!clave) throw new Error(`cuentasDeLasFilas: no se sabe qué cuenta le corresponde a ${tabla}`);

  const { data, error } = await enLaPrestadora(prestadoraId, 'Las cuentas de varios Legajos', (db) => db
    .from(tabla)
    .select(`id, usuarios!${clave}!inner(${columnas})`)
    .in('id', unicos)
    .eq('prestadora_id', prestadoraId));
  if (error) throw new Error(error.message);

  for (const fila of data ?? []) mapa.set(fila.id, fila.usuarios ?? null);
  return mapa;
}

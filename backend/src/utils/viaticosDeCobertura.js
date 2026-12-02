// Los viáticos que se cargan al cubrir un turno de guardia: lo que la Prestadora le paga al
// Asistente que cubre, además de su trabajo, por un motivo de su catálogo (traslado, comida, o
// los que ella agregue). Cada uno lleva su importe y su moneda; sin moneda, la base pone la de la
// Prestadora.
//
// Este archivo sólo revisa lo que llega en el pedido, antes de grabar nada. La base controla lo
// mismo otra vez al guardar: el motivo, contra el catálogo encendido; el importe, mayor que cero.

const MONEDA = /^[A-Z]{3}$/;

/**
 * Revisa la lista de viáticos del pedido. Sin lista, ninguno.
 * Devuelve `{ ok: true, viaticos: [{ motivo, importe, moneda }] }` o `{ ok: false }`.
 */
export function leerViaticos(entrada) {
  if (entrada === undefined || entrada === null) return { ok: true, viaticos: [] };
  if (!Array.isArray(entrada)) return { ok: false };
  const viaticos = [];
  for (const renglon of entrada) {
    if (!renglon || typeof renglon !== 'object') return { ok: false };
    const motivo = typeof renglon.motivo === 'string' ? renglon.motivo.trim() : '';
    const importe = typeof renglon.importe === 'string' ? Number(renglon.importe) : renglon.importe;
    const moneda = renglon.moneda === undefined || renglon.moneda === null || renglon.moneda === ''
      ? null
      : String(renglon.moneda).trim().toUpperCase();
    if (!motivo) return { ok: false };
    if (typeof importe !== 'number' || !Number.isFinite(importe) || importe <= 0) return { ok: false };
    // Hasta centavos: la base guarda dos decimales y no se redondea a escondidas.
    if (Math.abs(importe * 100 - Math.round(importe * 100)) > 1e-6) return { ok: false };
    if (moneda !== null && !MONEDA.test(moneda)) return { ok: false };
    viaticos.push({ motivo, importe, moneda });
  }
  return { ok: true, viaticos };
}

/**
 * Si todos los motivos están encendidos en el catálogo de la Prestadora, leído con la sesión de
 * quien pide. Sirve para rechazar el pedido entero antes de grabar la cobertura.
 * Devuelve `{ ok: true }`, `{ ok: false }` o `{ error }`.
 */
export async function motivosDelCatalogo(db, prestadoraId, viaticos) {
  if (!viaticos.length) return { ok: true };
  const { data, error } = await db
    .from('motivos_viatico_turno_guardia')
    .select('clave, nombre')
    .eq('prestadora_id', prestadoraId)
    .eq('activo', true);
  if (error) return { error };
  const encendidos = new Set((data ?? []).map((m) => m.clave ?? m.nombre));
  return { ok: viaticos.every((v) => encendidos.has(v.motivo)) };
}

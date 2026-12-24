import { ErrorConMotivo } from './errorConMotivo.js';
import { esDireccionDeCorreo } from './email.js';

/* El delegado de protección de datos de la Prestadora: su nombre y su correo.
   ==========================================================================

   A QUIÉN LE TOCA. Lo decide el país de la Prestadora contra el catálogo
   `delegado_de_proteccion_de_datos_por_pais`, que trae la norma. Un país sin fila no lo pide.

   NO BLOQUEA. Los dos datos son opcionales: se pueden dejar vacíos y se pueden vaciar. */

/** ¿La ley de este país nombra al delegado? */
export async function elPaisTieneDelegado(db, pais) {
  if (!pais) return false;
  const { data, error } = await db.from('delegado_de_proteccion_de_datos_por_pais').select('pais').eq('pais', pais).maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

export async function delegadoGuardado(db, prestadoraId) {
  const { data, error } = await db
    .from('delegado_de_proteccion_de_datos')
    .select('nombre, correo')
    .eq('prestadora_id', prestadoraId)
    .maybeSingle();
  if (error) throw error;
  return { nombre: data?.nombre ?? null, correo: data?.correo ?? null };
}

/** Los datos que vinieron en el pedido, limpios. El que no vino no se toca; el vacío queda sin dato. */
export function delegadoQueSePuedeGuardar(cuerpo) {
  const fila = {};
  for (const campo of ['nombre', 'correo']) {
    const valor = cuerpo?.[campo];
    if (valor === undefined) continue;
    if (valor !== null && typeof valor !== 'string') throw new ErrorConMotivo('faltan_datos', `${campo} no es un texto`);
    fila[campo] = valor?.trim() || null;
  }
  if (Object.keys(fila).length === 0) throw new ErrorConMotivo('faltan_datos', 'no vino ningún dato del delegado');
  if (fila.correo && !esDireccionDeCorreo(fila.correo)) throw new ErrorConMotivo('correo_invalido');
  return fila;
}

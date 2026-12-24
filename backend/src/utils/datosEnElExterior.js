import { paisDeLaPrestadora } from './catalogoDeLugares.js';

/* La autorización del Cliente para guardar sus datos fuera del país.
   ==================================================================

   A QUIÉN LE TOCA. Lo decide el país de la Prestadora contra el catálogo
   `autorizacion_datos_en_el_exterior_por_pais`, que trae la norma y si la autorización es
   obligatoria. Donde no lo es, la función queda lista y sin aparecer en ninguna parte de la
   interfaz: encenderla es poner `exigido` en verdadero, sin tocar el código.

   La base lo vuelve a comprobar adentro de sus propias funciones. */

export async function seExigeAutorizarDatosEnElExterior(db, prestadoraId) {
  const pais = await paisDeLaPrestadora(db, prestadoraId);
  if (!pais) return false;
  const { data, error } = await db
    .from('autorizacion_datos_en_el_exterior_por_pais')
    .select('exigido')
    .eq('pais', pais)
    .maybeSingle();
  if (error) throw error;
  return data?.exigido === true;
}

export const AUTORIZACION_DATOS_EN_EL_EXTERIOR = {
  tabla: 'autorizaciones_datos_en_el_exterior',
  categoria: 'autorizaciones_datos_en_el_exterior',
  nombre: 'la autorización para guardar datos fuera del país',
  archivo: 'datos-en-el-exterior',
  documento: 'documento_autorizacion_datos_en_el_exterior',
  registrar: 'registrar_autorizacion_datos_en_el_exterior_del_titular',
  cerrar: 'cerrar_autorizacion_datos_en_el_exterior_con_documento_firmado',
  revisar: 'revisar_autorizacion_datos_en_el_exterior',
  seExige: seExigeAutorizarDatosEnElExterior,
};

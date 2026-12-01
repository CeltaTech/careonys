// El enlace temporal de un archivo privado: el sistema lo genera en el momento, sólo para quien
// tiene permiso de verlo, y deja de funcionar a los pocos minutos.
//
// **Con qué conexión.** Se pide siempre con la conexión que el depósito deja leer ese archivo. Si el
// depósito no la deja, no hay enlace: la respuesta es nulo y nunca el texto del error, que describe
// el depósito por dentro. El detalle queda en el registro del servidor.
//
// **La foto del Asistente.** El Legajo guarda la ruta de la foto en el depósito privado de fotos de
// identidad. Toda salida que muestra la foto pasa por `enlaceDeLaFotoDelAsistente`: la pantalla
// recibe el enlace temporal, nunca la ruta, porque con la ruta sola no se ve nada.

import { DEPOSITO_FOTOS_DEL_LEGAJO } from './legajoDeLaPostulacion.js';

/** Lo que dura el enlace de un archivo que se abre apenas se pide. */
export const SEGUNDOS_DEL_ENLACE = 60;

/**
 * Lo que dura el enlace de la foto del Asistente. La pantalla la muestra después de cargar el
 * resto de la página, y la vuelve a pedir cada vez que se abre.
 */
export const SEGUNDOS_DEL_ENLACE_DE_LA_FOTO = 10 * 60;

/**
 * El enlace temporal de `ruta` en `deposito`, o nulo si no hay ruta o el depósito no lo deja ver.
 * Nunca lanza.
 */
export async function enlaceTemporal(db, deposito, ruta, segundos = SEGUNDOS_DEL_ENLACE) {
  if (!ruta) return null;
  try {
    const { data, error } = await db.storage.from(deposito).createSignedUrl(ruta, segundos);
    if (error || !data?.signedUrl) {
      if (error) console.error(`enlaceTemporal: no se pudo generar el enlace en ${deposito}: ${error.message}`);
      return null;
    }
    return data.signedUrl;
  } catch (error) {
    console.error(`enlaceTemporal: no se pudo generar el enlace en ${deposito}: ${error?.message ?? error}`);
    return null;
  }
}

/**
 * El enlace de la foto del Asistente a partir de lo que guarda el Legajo. Si ya es una dirección
 * completa, se devuelve como está; si es una ruta del depósito, se firma con `db`.
 */
export async function enlaceDeLaFotoDelAsistente(db, valor) {
  const guardado = typeof valor === 'string' ? valor.trim() : '';
  if (!guardado) return null;
  if (/^https?:\/\//i.test(guardado)) return guardado;
  return enlaceTemporal(db, DEPOSITO_FOTOS_DEL_LEGAJO, guardado, SEGUNDOS_DEL_ENLACE_DE_LA_FOTO);
}

/**
 * El mismo Asistente con el enlace de su foto en lugar de la ruta. Sin Asistente, lo devuelve
 * como vino; sin la columna de la foto, no la agrega.
 */
export async function conLaFotoDelAsistente(db, asistente) {
  if (!asistente || typeof asistente !== 'object' || !('foto_url' in asistente)) return asistente;
  return { ...asistente, foto_url: await enlaceDeLaFotoDelAsistente(db, asistente.foto_url) };
}

import { llamarApiConfiguracion } from './apiConfiguracion';
import { ajusteDeLaRegla } from './ajustePorIndice';

/* El ajuste por índice del valor del Legajo de los Asistentes, para toda la Prestadora: qué
   índice, cada cuántos meses y si se aplica solo o con revisión previa. Tiene su propia dirección
   en el backend, separada de cómo se les paga a los Asistentes. */

export const RUTA_DEL_AJUSTE_DEL_LEGAJO = '/ajuste-del-legajo';

/** Lee el ajuste guardado y lo devuelve como lo muestran los casilleros. */
export async function leerAjusteDelLegajo() {
  const respuesta = await llamarApiConfiguracion(RUTA_DEL_AJUSTE_DEL_LEGAJO);
  return ajusteDeLaRegla(respuesta?.condiciones);
}

/** Guarda el ajuste ya revisado: sólo las claves que difieren de fábrica. */
export async function guardarAjusteDelLegajo(condiciones) {
  await llamarApiConfiguracion(RUTA_DEL_AJUSTE_DEL_LEGAJO, {
    method: 'PUT',
    body: JSON.stringify({ condiciones }),
  });
}

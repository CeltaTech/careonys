// ---------------------------------------------------------------------------
// frecuenciaDePago.js — cada cuánto se le cobra a un Cliente, y qué período se le arma
//
// LA CUENTA ES UNA SOLA. Cortar el calendario en días, semanas, quincenas o meses es lo mismo
// para el cobro al Cliente y para el pago al Asistente, y vive en `cuentasDelPeriodo.js`. Acá
// queda lo propio del Cliente: su día de corte de fábrica y los períodos con que se le cobra.
// Lo que se vuelve a ofrecer desde acá es para quien ya lo buscaba en este archivo.
//
// LO DEL ASISTENTE NO ESTÁ ACÁ. Cada cuánto se le paga a cada Asistente vive en la pieza del
// pago a los Asistentes (`pagoAsistentes/logica/frecuenciaDelPago.js`).
//
// Y ESTE ARCHIVO NO TOCA UN SOLO IMPORTE. Sólo dice desde qué día hasta qué día va cada
// período. Cuánto se cobra adentro de ese período lo resuelve `calcularLiquidacion.js`.
//
// SÓLO IMPORTA A UN HERMANO COPIADO. El backend usa una copia generada
// (`backend/src/utils/frecuenciaDePago.js`, ver `scripts/copias_entre_apps.mjs`), y
// `cuentasDelPeriodo.js` también vive en las dos carpetas con el mismo nombre, así que la ruta
// relativa vale igual de los dos lados.
// ---------------------------------------------------------------------------

import { DIAS_DE_LA_SEMANA, FRECUENCIAS, diaCorrido, esDiaDeCorte, periodoConCorte } from './cuentasDelPeriodo.js';

export {
  DIAS_DE_LA_SEMANA,
  FRECUENCIAS,
  FRECUENCIAS_POSIBLES,
  diaCorrido,
  diaDeLaSemanaDe,
  esDiaDeCorte,
  periodoConCorte,
  primerDiaDelMesDe,
  ultimoDiaDelMesDe,
  usaDiaDeCorte,
} from './cuentasDelPeriodo.js';

/* ==========================================================================
   Los períodos con los que se le cobra al Cliente.

   Es la misma cuenta y la misma lista de frecuencias que la del Asistente. Lo que cambia es el
   día de corte de fábrica —el domingo, la semana de lunes a domingo— y de dónde sale la
   frecuencia: del Cliente la deciden `condicionesDelCliente.js` (fábrica, Prestadora y
   Servicio). Las claves coinciden con las de ese archivo ('dia', 'semana', 'quincena', 'mes'),
   y se escriben acá sin importarlo para que este archivo siga sin depender de ningún otro.
   ========================================================================== */

export const FRECUENCIA_DIARIA = FRECUENCIAS.DIA;

// Qué día cierra la semana del Cliente cuando no se dijo otro.
export const DIA_DE_CORTE_DEL_CLIENTE = DIAS_DE_LA_SEMANA.DOMINGO;

/** El período de cobro al Cliente que contiene esta fecha. */
export function periodoDeCobroQueContiene(fecha, cadaCuanto, diaDeCorte = DIA_DE_CORTE_DEL_CLIENTE) {
  return periodoConCorte(fecha, cadaCuanto, esDiaDeCorte(diaDeCorte) ? diaDeCorte : DIA_DE_CORTE_DEL_CLIENTE);
}

/** Los períodos de cobro al Cliente que tocan el tramo pedido, en orden. Mismo tope que arriba. */
export function periodosDeCobroQueTocan(desde, hasta, cadaCuanto, diaDeCorte = DIA_DE_CORTE_DEL_CLIENTE, topeDeVueltas = 1000) {
  if (!desde || !hasta || String(hasta) < String(desde)) return [];
  const periodos = [];
  let actual = periodoDeCobroQueContiene(desde, cadaCuanto, diaDeCorte);
  for (let vuelta = 0; vuelta < topeDeVueltas; vuelta += 1) {
    periodos.push(actual);
    if (actual.hasta >= String(hasta)) return periodos;
    actual = periodoDeCobroQueContiene(diaCorrido(actual.hasta, 1), cadaCuanto, diaDeCorte);
  }
  return periodos;
}

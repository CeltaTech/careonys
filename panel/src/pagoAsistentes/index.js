/* La entrada de la pieza del pago a los Asistentes en el Panel.
   ==========================================================================

   El producto usa la pieza sólo por este archivo. Lo que no está acá es de adentro de la pieza y
   puede cambiar sin avisar. */

// Las pantallas.
export { PagosAsistentes } from './PagosAsistentes.jsx';
export { PagoAsistentesTab } from './PagoAsistentesTab.jsx';
export { PagoDeLasSuplencias } from './PagoDeLasSuplencias.jsx';
export { DatosBancariosTab } from './DatosBancariosTab.jsx';

// Cada cuánto cobra un Asistente con un arreglo propio, para la ficha del Asistente.
export { CamposDeLaFrecuenciaDelAsistente } from './CamposDeLaFrecuenciaDelAsistente.jsx';
export { useFrecuenciaDelAsistente } from './useFrecuenciaDelAsistente.js';

// Las cuentas del pago, sin pantalla.
export {
  REGLA_DE_PAGO,
  REGLA_DE_PAGO_QUE_SE_PUEDE_TOCAR,
  reglaDePagoDe,
  revisarReglaDePago,
  soloLoQueCorreDelPago,
} from './logica/reglaDePago.js';
export {
  FRECUENCIA_DE_PAGO,
  FRECUENCIA_QUE_SE_PUEDE_TOCAR,
  entraEnElBorde,
  fechaDePagoDe,
  frecuenciaDePagoDe,
  periodoQueContiene,
  periodoSiguienteA,
  periodosQueCierranEn,
  periodosQueTocan,
  revisarFrecuenciaDePago,
  soloLoQueCorreDeLaFrecuencia,
} from './logica/frecuenciaDelPago.js';
export { calcularLiquidacion, renglonesDeUnPago, UNIDADES_POR_TURNO } from './logica/liquidacionDelAsistente.js';
export { obtenerValorEscala, resolverEscalasVigentes } from './logica/escalasLegales.js';

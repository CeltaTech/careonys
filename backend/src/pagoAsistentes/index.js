import { Router } from 'express';
import { crearRutasDeLiquidaciones } from './rutas/liquidaciones.js';
import { crearRutasDeConfiguracion } from './rutas/configuracion.js';
import { crearRutasDeDatosBancariosDelPanel } from './rutas/datosBancariosDelPanel.js';
import { crearRutasDeDatosBancariosDeLaAplicacion } from './rutas/datosBancariosDeLaAplicacion.js';

/* La pieza del pago a los Asistentes: la única puerta de entrada.
   ==========================================================================

   El producto usa la pieza sólo por este archivo. La pieza no conoce al producto: todo lo que necesita
   de él —los turnos de guardia, los Asistentes, sus Legajos, las frases, las guardas de permisos,
   la conexión con la credencial de quien pide— lo recibe en el objeto `producto`, que arma el
   adaptador del producto. Por eso la pieza se puede sacar entera y llevar a otro software: alcanza
   con escribirle otro adaptador.

   Las direcciones nacen con su versión: las del Panel van debajo de
   `/api/panel/pago-asistentes/v1` y las de la aplicación de los Asistentes debajo de
   `/api/app-asistentes/pago-asistentes/v1`. Dónde se montan lo decide el adaptador. */

/**
 * Las direcciones del Panel: los resúmenes de pago, los datos bancarios de cada Asistente, la
 * configuración del pago de la Prestadora, el pago de las suplencias y el calendario de pago que
 * se arregló con cada Asistente.
 */
export function crearRutasDelPanel(producto) {
  const router = Router();
  router.use('/liquidaciones', crearRutasDeLiquidaciones(producto));
  router.use('/datos-bancarios', crearRutasDeDatosBancariosDelPanel(producto));
  router.use('/', crearRutasDeConfiguracion(producto));
  return router;
}

/** Las direcciones de la aplicación de los Asistentes: sus propios datos bancarios. */
export function crearRutasDeLaAplicacion(producto) {
  const router = Router();
  router.use('/datos-bancarios', crearRutasDeDatosBancariosDeLaAplicacion(producto));
  return router;
}

/**
 * Los períodos de pago ya pagados del Asistente que inició sesión: sólo las fechas, sin importes.
 * La base contesta lo de la sesión, así que no recibe ningún identificador.
 */
export function periodosPagadosDeLaSesion(db) {
  return db.rpc('periodos_pagados_de_la_sesion');
}

// Las cuentas, sin base de datos, para quien las necesite y para las pruebas.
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
export {
  acumularTurnosGuardia,
  escalasEstablesDelPeriodo,
  ESTADO_HECHA,
  tramoPedido,
  vinculoVigenteEnElPeriodo,
} from './logica/liquidacionDelPeriodo.js';
export {
  importeDeLaSuplencia,
  importeDelViatico,
  MODOS,
  reglaEncendida,
  sumarRenglones,
  UNIDAD_POR_HORA,
  UNIDAD_POR_TURNO_GUARDIA,
  UNIDAD_PORCENTAJE,
  unidadDelRenglonDeSuplencia,
  valorDelTurno,
  valorDeSuplencia,
  valoresDeLaSuplencia,
} from './logica/suplencias.js';
export { bordesDelPeriodo, esPeriodoValido, primerDia, ultimoDia } from './comun/cuentasDelPeriodo.js';
export { cambiosDelPagoDeLasSuplencias, encendidaSinImporte } from './rutas/configuracion.js';

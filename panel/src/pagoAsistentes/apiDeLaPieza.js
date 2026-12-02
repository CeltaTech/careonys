import { llamadorDe } from './producto.js';

/* Las direcciones del backend de la pieza del pago a los Asistentes.
   Todas cuelgan de '/pago-asistentes/v1'. El fetch, la sesión y el manejo del error los pone el
   camino único del Panel, que llega por el puente. */

/** Lo que va después de '/api/panel/pago-asistentes/v1', empezando con '/'. */
export const llamarApiPagoAsistentes = llamadorDe('/pago-asistentes/v1');

/** Las liquidaciones y los conceptos: lo que va después de '.../v1/liquidaciones'. */
export const llamarApiLiquidaciones = llamadorDe('/pago-asistentes/v1/liquidaciones');

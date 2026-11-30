/* Las dos etapas de la puesta en marcha de una Prestadora nueva, sin pantalla y sin base.
   ==========================================================================

   ETAPA 1, CONFIGURACIÓN INICIAL: datos y zonas. La lista de precios es optativa y no es paso. Qué está hecho no se decide acá: lo
   contesta el backend (`GET /api/panel/cuentas/configuracion-inicial`), que es el mismo criterio
   con el que rechaza el alta de Asistentes y de Clientes mientras falte algo. El Panel no lo
   copia, así que la guía y el candado no pueden discrepar.

   ETAPA 2, LA GENTE: Asistentes, sus tipos, Clientes y equipo. Aparece recién con la etapa 1
   completa: antes no se puede cargar a nadie, y mostrarla sería pedir algo imposible.

   EL RELEVO: la configuración de qué se hace cuando el relevo no llega. Va al final, con la
   etapa 2, porque sin ella confirmada no se le puede asignar Asistente a ningún turno de guardia.
   Lo contesta el backend en la misma respuesta (`relevo.confirmado`). Falla cerrado: si no lo
   dice, el paso figura pendiente. No toca el candado de la carga de gente.

   LA INSCRIPCIÓN DE LAS BASES DE DATOS: el registro ante el organismo de control del país. Va
   después del relevo, y sólo si el backend manda `inscripcion`, que lo manda únicamente cuando el
   país de la Prestadora pide el trámite. Falla cerrado como el relevo: si no dice exactamente
   inscripta, figura pendiente. No bloquea nada: el producto avisa, no frena por razones legales.

   `clave` nombra los textos de cada paso (`t.guia_primeros_pasos.paso_<clave>_*`). */

/** A dónde lleva el botón de cada paso. */
export const RUTA_DE_CADA_PASO = {
  datos: '/configuracion/prestadora',
  zonas: '/configuracion/prestadora',
  gente: '/asistentes',
  tipos: '/asistentes',
  cliente: '/clientes',
  equipo: '/usuarios-panel',
  relevo: '/configuracion/avisos',
  inscripcion: '/configuracion/prestadora',
};

/**
 * Los pasos de la etapa 2, derivados de lo que ya está cargado.
 *
 * «Sus tipos de Asistente» está hecho mientras no haya ningún Asistente sin clasificar —el mismo
 * criterio que usa `pages/Asistentes.jsx` (`sinTipo`)—. Con cero Asistentes también: los tipos
 * de fábrica ya sirven sin que la Prestadora toque nada.
 */
export function pasosDeLaSegundaEtapa({ gente = [], clientes = [], hayCoordinador = false }) {
  return [
    { clave: 'gente', hecho: gente.length > 0 },
    { clave: 'tipos', hecho: gente.every((a) => Boolean(a.tipo_asistente_id)) },
    { clave: 'cliente', hecho: clientes.some((c) => !c.deleted_at) },
    { clave: 'equipo', hecho: hayCoordinador === true },
  ];
}

/**
 * Los pasos que muestra la guía, en orden y con su ruta: siempre los de la configuración inicial,
 * y los de la etapa 2 sólo cuando la configuración inicial está completa.
 *
 * @param {{ pasos: {clave: string, hecho: boolean}[], completa: boolean, relevo?: {confirmado: boolean}, inscripcion?: {inscripta: boolean} } | null} configuracion
 * @param {{clave: string, hecho: boolean}[]} segundaEtapa
 */
export function pasosVisibles(configuracion, segundaEtapa = []) {
  if (!configuracion) return [];
  const primera = configuracion.pasos ?? [];
  const relevo = { clave: 'relevo', hecho: configuracion.relevo?.confirmado === true };
  const inscripcion = configuracion.inscripcion
    ? [{ clave: 'inscripcion', hecho: configuracion.inscripcion.inscripta === true }]
    : [];
  const todos = configuracion.completa === true ? [...primera, ...segundaEtapa, relevo, ...inscripcion] : primera;
  return todos.map((p) => ({ ...p, ruta: RUTA_DE_CADA_PASO[p.clave] }));
}

/**
 * Si los botones que cargan Asistentes o Clientes van apagados. Falla cerrado: sólo se encienden
 * cuando se sabe que la configuración inicial está completa. Mientras carga, si la consulta
 * falló o si no hay Organización, quedan apagados — el backend rechazaría igual.
 */
export function cargaDeGenteBloqueada(configuracion) {
  return configuracion?.completa !== true;
}

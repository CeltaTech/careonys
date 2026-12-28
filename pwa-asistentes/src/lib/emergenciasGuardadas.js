// Lo que hace falta para avisar una emergencia, guardado en el teléfono: las situaciones que se
// pueden elegir y los teléfonos de emergencias médicas, bomberos y policía. Llega con el perfil y se
// lee de acá, porque una emergencia puede pasar sin señal y con la aplicación recién abierta.
//
// ES DE QUIEN TIENE LA SESIÓN. Se guarda con el identificador de su cuenta y a cualquier otra cuenta
// se le contesta como si no hubiera nada: cada Prestadora tiene su lista, y el teléfono puede pasar
// de una persona a otra.

const CLAVE = 'emergencias-del-asistente';
const SIN_NADA = Object.freeze({ telefonos: Object.freeze({}), situaciones: Object.freeze([]) });

let guardado;
const oyentes = new Set();

function leerDelTelefono() {
  try {
    return JSON.parse(localStorage.getItem(CLAVE)) ?? null;
  } catch {
    return null;
  }
}

/** Lo último guardado, sea de quien sea. Devuelve siempre el mismo objeto mientras no cambie. */
export function loGuardado() {
  if (guardado === undefined) guardado = leerDelTelefono();
  return guardado;
}

export function alCambiarLoGuardado(fn) {
  oyentes.add(fn);
  return () => oyentes.delete(fn);
}

export function anotarEmergencias(emergencias, duenoId) {
  if (!emergencias || !duenoId) return;
  guardado = {
    duenoId,
    telefonos: emergencias.telefonos ?? {},
    situaciones: Array.isArray(emergencias.situaciones) ? emergencias.situaciones : [],
  };
  try {
    localStorage.setItem(CLAVE, JSON.stringify(guardado));
  } catch {
    // Sin depósito, la lista igual sirve mientras la aplicación siga abierta.
  }
  oyentes.forEach((fn) => fn());
}

/** Lo guardado, si es de esta cuenta. */
export function emergenciasDe(lo, duenoId) {
  return duenoId && lo?.duenoId === duenoId ? lo : SIN_NADA;
}

/** El nombre de una situación en el idioma de la pantalla. La que agregó la Prestadora tiene uno solo. */
export function nombreDeLaSituacion(situacion, locale) {
  return situacion.i18n?.[locale] ?? situacion.nombre;
}

/**
 * Lo que se manda, y lo que queda en la cola si no sale.
 *
 * El nombre viaja con el identificador: si la situación ya no existe cuando el aviso llega, el
 * Coordinador lee igual qué eligió el Asistente. Y se dice cuando la lista de este teléfono no
 * pedía detalle, para que el aviso entre aunque ahora lo pida.
 */
export function datosDeLaEmergencia({ situacion, detalle, ocurridoAt, clienteUuid }) {
  return {
    ...(situacion && {
      situacion_id: situacion.id,
      situacion_nombre: situacion.nombre,
      sin_pedir_detalle: !situacion.pide_detalle,
    }),
    detalle: (detalle ?? '').trim(),
    ocurrido_at: ocurridoAt,
    clienteUuid,
  };
}

/**
 * A quién se llama: al servicio de esa situación y, si no tiene o no hay número, a la Prestadora.
 * `servicio` nulo es la Prestadora. Sin ningún número devuelve `null` y no hay botón.
 */
export function aQuienLlamar({ situacion, telefonos, telefonoDeLaPrestadora }) {
  const servicio = situacion?.servicio_de_emergencia;
  if (servicio && telefonos?.[servicio]) return { servicio, telefono: telefonos[servicio] };
  return telefonoDeLaPrestadora ? { servicio: null, telefono: telefonoDeLaPrestadora } : null;
}

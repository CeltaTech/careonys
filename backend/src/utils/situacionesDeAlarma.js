import { enLaPrestadora } from '../db/connection.js';
import { intervaloDeEmergencia, intervaloParaPremura } from './umbralesPremura.js';

/* QUÉ SITUACIÓN ES CADA ALARMA, Y QUÉ DECIDIÓ LA PRESTADORA PARA ELLA
   =================================================================

   Cada Prestadora tiene dos listas, las emergencias y las urgencias, y a cada situación le pone
   sus acciones y sus tiempos. Este es el único lugar donde una alarma abierta se convierte en la
   situación que le toca, y de ahí en los números con los que trabajan las revisiones.

   NINGUNA ALARMA SE CALLA POR ESTE CAMINO. Si la lectura de las listas falla, si la Prestadora
   quitó la situación o si a un tiempo no le puso número, rigen los valores generales de su
   configuración, que son los que regían antes de que existieran las listas. */

export const CLASES = Object.freeze({ EMERGENCIA: 'emergencia', URGENCIA: 'urgencia' });

export const ACCIONES = Object.freeze({
  DEMAS_COORDINADORES: 'avisar_a_los_demas_coordinadores',
  CLIENTE: 'avisar_al_cliente',
  REEMPLAZO: 'buscar_reemplazo',
});

export const MODOS = Object.freeze({ SOLA: 'sola', PERSONA: 'persona' });

export const SITUACIONES = Object.freeze({
  RELEVO_DE_EMERGENCIA: 'relevo_de_emergencia',
  PACIENTE_SIN_ASISTENTE: 'paciente_sin_asistente',
  POSIBLE_AUSENCIA: 'posible_ausencia',
  RELEVO_QUE_NO_LLEGO: 'relevo_que_no_llego',
  TURNO_PROXIMO: 'turno_proximo_sin_asistente',
  ASISTENTE_FUERA: 'asistente_fuera_del_domicilio',
});

/** Las que nacen como urgencia. Sólo se usa cuando no se pudo leer la lista de la Prestadora. */
const URGENCIAS_DE_FABRICA = new Set([
  SITUACIONES.POSIBLE_AUSENCIA,
  SITUACIONES.RELEVO_QUE_NO_LLEGO,
  SITUACIONES.TURNO_PROXIMO,
  SITUACIONES.ASISTENTE_FUERA,
]);

const COLUMNAS = 'id, clave, nombre, clase, la_elige_el_asistente, pide_detalle, servicio_de_emergencia, '
  + 'minutos_entre_avisos, activo, orden, acciones:acciones_de_situacion(accion, modo, minutos)';

/** Qué acciones admite cada situación. Lo consultan la configuración y los botones de Continuidad. */
export function accionesQueAdmite({ clave, clase }) {
  const { DEMAS_COORDINADORES, CLIENTE, REEMPLAZO } = ACCIONES;
  // En una emergencia, cuándo se enteran los demás Coordinadores es una sola opción para todas.
  const demas = clase === CLASES.URGENCIA ? [DEMAS_COORDINADORES] : [];
  switch (clave) {
    case SITUACIONES.PACIENTE_SIN_ASISTENTE:
    case SITUACIONES.RELEVO_QUE_NO_LLEGO:
      return [...demas, REEMPLAZO];
    case SITUACIONES.POSIBLE_AUSENCIA:
    case SITUACIONES.TURNO_PROXIMO:
      return demas;
    default:
      return [...demas, CLIENTE];
  }
}

/** Las dos listas de una Prestadora con la conexión que se le pase. Lanza si la base falla. */
export async function leerSituaciones(db, prestadoraId) {
  const { data, error } = await db
    .from('situaciones_de_alarma')
    .select(COLUMNAS)
    .eq('prestadora_id', prestadoraId)
    .order('orden', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) throw error;
  return data ?? [];
}

/** Lo mismo, para el trabajo sin persona. Devuelve null si no se pudo leer: rigen los generales. */
export async function situacionesDeLaPrestadora(prestadoraId) {
  if (!prestadoraId) return null;
  try {
    return await enLaPrestadora(prestadoraId, 'emergencias y urgencias de la Prestadora', (db) =>
      leerSituaciones(db, prestadoraId));
  } catch (e) {
    console.error(`Error leyendo las emergencias y urgencias (prestadora ${prestadoraId}):`, e.message);
    return null;
  }
}

/**
 * La situación que le toca a una alarma, por su identificador o por su clave de fábrica. La que la
 * Prestadora quitó no se devuelve: esa alarma sigue con los valores generales.
 */
export function situacionDe(situaciones, { id = null, clave = null } = {}) {
  const lista = situaciones ?? [];
  const encontrada = id
    ? lista.find((s) => s.id === id)
    : clave && lista.find((s) => s.clave === clave);
  return encontrada?.activo ? encontrada : null;
}

export function accionDe(situacion, accion) {
  return situacion?.acciones?.find((a) => a.accion === accion) ?? null;
}

function claseDe(situaciones, { id, clave }) {
  // La clase se respeta también en la situación quitada: la decidió la Prestadora.
  const fila = (situaciones ?? []).find((s) => (id ? s.id === id : clave && s.clave === clave));
  if (fila) return fila.clase;
  return URGENCIAS_DE_FABRICA.has(clave) ? CLASES.URGENCIA : CLASES.EMERGENCIA;
}

/** A los cuántos minutos se les avisa a los demás Coordinadores. Nulo es que no se les avisa solo. */
function minutosDeLosDemasCoordinadores(config, situacion, clase) {
  const general = config?.minutos_antes_todos_los_coordinadores ?? null;
  if (clase === CLASES.EMERGENCIA) {
    // `undefined` es una configuración leída a medias, y ahí rige el valor general.
    if (config?.cualquier_coordinador_en_emergencia === undefined) return general;
    return config.cualquier_coordinador_en_emergencia
      ? config.minutos_cualquier_coordinador_en_emergencia ?? general
      : null;
  }
  if (!situacion) return general;
  const accion = accionDe(situacion, ACCIONES.DEMAS_COORDINADORES);
  if (accion?.modo !== MODOS.SOLA) return null;
  return accion.minutos ?? general;
}

/**
 * Los números con los que trabaja una alarma.
 *
 * @returns {{situacion, clase, escalada, intervalo: (minutosPremura) => number}} `escalada` es la
 *   configuración de la Prestadora con el tiempo de los demás Coordinadores de esta situación, lista
 *   para `escalarSiCorresponde`.
 */
export function numerosDeLaAlarma(config, cual) {
  const situacion = situacionDe(config?.situaciones, cual);
  const clase = claseDe(config?.situaciones, cual);
  return {
    situacion,
    clase,
    escalada: {
      ...config,
      minutos_antes_todos_los_coordinadores: minutosDeLosDemasCoordinadores(config, situacion, clase),
    },
    intervalo: (minutosPremura) => situacion?.minutos_entre_avisos
      ?? (clase === CLASES.EMERGENCIA
        ? intervaloDeEmergencia(config, minutosPremura)
        : intervaloParaPremura(config?.umbrales_premura, minutosPremura)),
  };
}

/** Si a esta alarma ya le toca una acción que la Prestadora dejó para que se haga sola. */
export function leTocaSola(situacion, accion, minutosPasados) {
  const fila = accionDe(situacion, accion);
  return fila?.modo === MODOS.SOLA && minutosPasados >= (fila.minutos ?? 0);
}

/** Qué situación es un turno de guardia al que le falta el Asistente. */
export function claveDelIncidente(incidente) {
  return incidente?.turno_guardia_saliente_id
    ? SITUACIONES.RELEVO_QUE_NO_LLEGO
    : SITUACIONES.PACIENTE_SIN_ASISTENTE;
}

export function claveDelEgreso(origen) {
  return origen === 'boton_del_cliente'
    ? SITUACIONES.PACIENTE_SIN_ASISTENTE
    : SITUACIONES.ASISTENTE_FUERA;
}

/**
 * La configuración de la búsqueda de reemplazo para un incidente: si arranca sola y cuándo salen de
 * su situación, y el resto de la forma de consultar sigue siendo de la configuración del relevo.
 */
export function configDeLaBusqueda(config, situaciones, incidente) {
  if (!config) return config;
  const situacion = situacionDe(situaciones, { clave: claveDelIncidente(incidente) });
  if (!situacion) return config;
  const accion = accionDe(situacion, ACCIONES.REEMPLAZO);
  const resuelta = { ...config, fase_automatica_activa: accion?.modo === MODOS.SOLA };
  if (accion?.modo === MODOS.SOLA && accion.minutos != null) {
    resuelta.convocatoria_arranque = 'si_no_actua';
    resuelta.minutos_antes_fase_automatica = accion.minutos;
  }
  return resuelta;
}

/** Si en esta Prestadora la búsqueda de reemplazo arranca sola en alguna de sus dos situaciones. */
export function algunaBusquedaArrancaSola(config, situaciones) {
  return [{ turno_guardia_saliente_id: null }, { turno_guardia_saliente_id: 'cualquiera' }]
    .some((incidente) => configDeLaBusqueda(config, situaciones, incidente)?.fase_automatica_activa);
}

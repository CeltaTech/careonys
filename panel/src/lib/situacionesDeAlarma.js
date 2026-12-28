/* Las emergencias y las urgencias de cada Prestadora, del lado del Panel.
   ==========================================================================

   Cada situación trae qué acciones admite, y cada acción se hace sola, la dispara una persona o no
   se hace. Los valores guardados son los mismos del backend
   (`backend/src/utils/situacionesDeAlarma.js`). Acá está lo que se calcula para mostrarlas, sin
   interfaz y sin base: se prueba solo. */

import { MINUTOS_REPETIR_EMERGENCIA } from './minutosRepetirEmergencia';

export const CLASES = { EMERGENCIA: 'emergencia', URGENCIA: 'urgencia' };

/** Las dos listas, en el orden en que se muestran. */
export const LISTAS = [CLASES.EMERGENCIA, CLASES.URGENCIA];

export const laOtraClase = (clase) => (clase === CLASES.EMERGENCIA ? CLASES.URGENCIA : CLASES.EMERGENCIA);

export const ACCIONES = {
  DEMAS_COORDINADORES: 'avisar_a_los_demas_coordinadores',
  CLIENTE: 'avisar_al_cliente',
  REEMPLAZO: 'buscar_reemplazo',
};

export const MODOS = { SOLA: 'sola', PERSONA: 'persona' };

/** Las claves de fábrica que le tocan a una alarma, iguales a las del backend. */
export const SITUACIONES = {
  RELEVO_DE_EMERGENCIA: 'relevo_de_emergencia',
  PACIENTE_SIN_ASISTENTE: 'paciente_sin_asistente',
  RELEVO_QUE_NO_LLEGO: 'relevo_que_no_llego',
  TURNO_PROXIMO: 'turno_proximo_sin_asistente',
  ASISTENTE_FUERA: 'asistente_fuera_del_domicilio',
};

const URGENCIAS_DE_FABRICA = new Set([SITUACIONES.RELEVO_QUE_NO_LLEGO, SITUACIONES.TURNO_PROXIMO, SITUACIONES.ASISTENTE_FUERA]);

/**
 * A los cuántos minutos se les avisa solo a los demás Coordinadores, con la regla del backend
 * (`numerosDeLaAlarma`). `null`: no se les avisa solo.
 *
 * @param {{ todos: number|null, emergencia: number|null }} escalada
 * @param {object[]|null} situaciones Las listas de la Prestadora, con sus acciones.
 * @param {{ id?: string|null, clave?: string|null }} cual La situación de esa alarma.
 */
export function minutosDeLosDemasCoordinadores(escalada, situaciones, { id = null, clave = null } = {}) {
  const situacion = (situaciones ?? []).find((s) => (id ? s.id === id : clave && s.clave === clave));
  const clase = situacion?.clase ?? (URGENCIAS_DE_FABRICA.has(clave) ? CLASES.URGENCIA : CLASES.EMERGENCIA);
  if (clase === CLASES.EMERGENCIA) return escalada.emergencia ?? null;
  if (!situacion?.activo) return escalada.todos ?? null;
  const accion = accionDe(situacion, ACCIONES.DEMAS_COORDINADORES);
  if (accion?.modo !== MODOS.SOLA) return null;
  return accion.minutos ?? escalada.todos ?? null;
}

/** A quién se llama. La llamada la hace siempre una persona. */
export const SERVICIOS = ['salud', 'bomberos', 'policia'];

/** Los bordes de la espera antes de una acción que se hace sola: desde el comienzo hasta un día. */
export const MINUTOS_DE_ESPERA = { minimo: 0, maximo: 1440 };

/** Cada cuánto se puede repetir el aviso. Una emergencia insiste más seguido que una urgencia. */
export const bordesDeLaRepeticion = (clase) =>
  clase === CLASES.EMERGENCIA ? MINUTOS_REPETIR_EMERGENCIA : { minimo: 1, maximo: 1440 };

/** Si lo escrito es un número entero dentro de los bordes. Vacío vale: rige el valor general. */
export function minutosValidos(texto, { minimo, maximo }) {
  if (String(texto ?? '').trim() === '') return true;
  const minutos = Number(texto);
  return Number.isInteger(minutos) && minutos >= minimo && minutos <= maximo;
}

/** Lo escrito, tal como viaja al servidor: un número, o nulo si quedó vacío. */
export const enMinutos = (texto) => (String(texto ?? '').trim() === '' ? null : Number(texto));

/**
 * La espera que rige cuando la situación no tiene la suya. `null`: no hay ninguna, y sin un número
 * propio la acción no se haría nunca. `undefined`: no es un solo número —la de la búsqueda de
 * reemplazo sale de la configuración del relevo—.
 */
export function esperaGeneral(accion, generales) {
  if (accion === ACCIONES.DEMAS_COORDINADORES) return generales?.minutos_antes_todos_los_coordinadores ?? null;
  if (accion === ACCIONES.CLIENTE) return 0;
  return undefined;
}

/** Cada cuánto se repite el aviso cuando la situación no tiene su número. En una urgencia depende de
    cuánto lleva abierta: no es un solo número. */
export function repeticionGeneral(clase, generales) {
  return clase === CLASES.EMERGENCIA ? generales?.minutos_insistencia_emergencia ?? undefined : undefined;
}

export const accionDe = (situacion, accion) => situacion?.acciones?.find((a) => a.accion === accion) ?? null;

/** Los modos que se ofrecen. Buscar reemplazo sola, sólo con la búsqueda automática contratada. */
export function modosQueSeOfrecen(accion, conRelevoAutomatico) {
  const sola = accion !== ACCIONES.REEMPLAZO || conRelevoAutomatico;
  return sola ? [null, MODOS.SOLA, MODOS.PERSONA] : [null, MODOS.PERSONA];
}

/**
 * Cómo se hace hoy una acción: 'sola', 'persona' o nulo si no se hace. Dice lo que pasa y no sólo lo
 * guardado: sin ninguna espera que valga, o sin la búsqueda automática contratada, no se hace sola.
 */
export function modoQueRige(situacion, accion, { generales, conRelevoAutomatico } = {}) {
  const guardada = accionDe(situacion, accion);
  if (!guardada) return null;
  if (guardada.modo !== MODOS.SOLA) return guardada.modo;
  if (!modosQueSeOfrecen(accion, conRelevoAutomatico).includes(MODOS.SOLA)) return MODOS.PERSONA;
  if (guardada.minutos === null && esperaGeneral(accion, generales) === null) return null;
  return MODOS.SOLA;
}

/** La situación con una acción cambiada, tal como queda guardada. Con `modo` nulo, sin la acción. */
export function conLaAccion(situacion, accion, modo, minutos) {
  const otras = (situacion.acciones ?? []).filter((a) => a.accion !== accion);
  if (!modo) return { ...situacion, acciones: otras };
  return { ...situacion, acciones: [...otras, { accion, modo, minutos: modo === MODOS.SOLA ? minutos : null }] };
}

// La única cuenta que contesta "¿este Asistente está de licencia el día de este turno de guardia?".
//
// POR QUÉ VIVE EN UN ARCHIVO PROPIO. La pregunta se hace en dos lados que no se pueden
// importar entre sí: el Panel, cuando arma la lista de quién puede cubrir un hueco
// (`lib/candidatos.js`), y el backend, que le esconde al Asistente los turnos de guardia que caen en su
// licencia (`utils/turnoGuardiaDeLicencia.js`). Escrita dos veces, las dos versiones se separan el día que
// alguien corrija una sola —y la que quede vieja va a dar por trabajando a quien está de
// licencia (regla «ningún patrón repetido sin punto único de verdad», CeltaTech §8)—. El
// original es éste y la copia la mantiene `scripts/sincronizar_copias.mjs`.

import { finDeTurnoGuardia, diaDelMomento, hoyISO } from './horarios.js';

const lista = (x) => (Array.isArray(x) ? x : []);

/**
 * La suspensión del Asistente al que se le terminó el plazo para renovar un documento. No lleva
 * fecha prevista de fin. No tapa ningún turno de guardia: los que siguen a su nombre los trabaja él
 * hasta que otro acepte reemplazarlo. Por eso quien pregunta quién falta la deja afuera.
 */
export const SUSPENSION_POR_DOCUMENTOS = 'suspension_por_documentos';

/** Las vacaciones: la persona confirma la vuelta antes de que terminen. */
export const VACACIONES = 'vacaciones';

/** El franco: termina solo y la base pone la vuelta al día siguiente del último. */
export const FRANCO = 'franco';

/** Si la persona sigue ausente: no tiene la vuelta anotada, o la tiene para un día que no llegó. */
export function todaviaNoVolvio(ausencia, hoy = hoyISO()) {
  return !ausencia?.fecha_vuelta_real || ausencia.fecha_vuelta_real > hoy;
}

/**
 * Hasta qué día dura de verdad una ausencia, o `null` si sigue abierta.
 *
 * `fecha_fin` es el último día previsto, y se carga siempre. Cuando la persona vuelve se anota
 * `fecha_vuelta_real`, y `fecha_fin` pasa a ser el día anterior. Si la fecha prevista ya pasó y
 * nadie anotó la vuelta, no se sabe si volvió: la ausencia se sigue contando abierta, porque darla
 * por terminada dejaría sus turnos de guardia sin nadie y sin que nadie se entere.
 */
export function finEfectivoDeLaAusencia(ausencia, hoy = hoyISO()) {
  if (!ausencia?.fecha_fin) return null;
  if (!ausencia.fecha_vuelta_real && ausencia.fecha_fin < hoy) return null;
  return ausencia.fecha_fin;
}

/**
 * Hasta qué día estaba previsto que durara, sin mirar si ya pasó. Lo usa quien tiene delante a la
 * persona misma: si se presenta a trabajar pasada la fecha prevista, volvió, aunque nadie lo haya
 * anotado todavía, y frenarla en la puerta sería cargarle a ella lo que no anotó otro.
 */
export function finPrevistoDeLaAusencia(ausencia) {
  return ausencia?.fecha_fin ?? null;
}

/**
 * El último día que ocupa un turno de guardia, en el formato de la base: `2026-08-01`.
 *
 * Casi siempre es el mismo día en que empieza, pero la de noche arranca a las 22:00 y termina
 * a las 06:00 del día siguiente, así que "el día del turno de guardia" en realidad son dos. Todo lo
 * que mire el almanaque —una licencia, una Matrícula— tiene que llegar hasta el final y no
 * quedarse en el comienzo.
 */
export function ultimoDiaDelTurnoGuardia(turno_guardia) {
  return diaDelMomento(finDeTurnoGuardia(turno_guardia));
}

/**
 * La ausencia registrada del Asistente que tapa este turno de guardia, o `null` si no hay ninguna.
 *
 * Estar de licencia pesa lo mismo que tener otro turno de guardia encima: a esa persona no se la
 * propone, pero quien coordina puede asignarla igual, con la advertencia a la vista.
 *
 * Se compara contra los **dos** días que puede ocupar el turno de guardia, el primero y el último: la de
 * noche arranca a las 22:00 y termina a las 06:00 del día siguiente, y una licencia que empieza
 * ese día siguiente igual la parte al medio.
 *
 * Hasta dónde llega lo decide `finEfectivoDeLaAusencia`: la que sigue abierta cuenta desde su
 * inicio y hacia adelante sin límite.
 *
 * **El tipo de ausencia no entra acá, a propósito.** Una licencia por enfermedad o por accidente
 * es información de salud (CLAUDE.md §6) y no tiene por qué salir del legajo, ni viajar hasta
 * una lista de candidatos, ni terminar en un renglón de pantalla. Y no hace ninguna falta: las
 * cuatro clases que admite la tabla contestan lo mismo a la única pregunta de acá —ese día esa
 * persona no está—, así que distinguirlas agregaría un dato sensible sin cambiar ninguna
 * decisión. Quien llama tampoco lo trae en su consulta.
 */
export function ausenciaQueTapa(asistenteId, ausencias, primerDia, ultimoDia, finDe = finEfectivoDeLaAusencia) {
  return (
    lista(ausencias).find((a) => {
      if (a.asistente_id !== asistenteId || !a.fecha_inicio || a.fecha_inicio > ultimoDia) return false;
      const fin = finDe(a);
      return fin === null || fin >= primerDia;
    }) ?? null
  );
}

/**
 * ¿Hay una ausencia registrada que tape este turno de guardia entero, de punta a punta?
 *
 * Es la misma pregunta de arriba, hecha desde el otro lado: quien llama tiene el turno de guardia y no
 * los dos días sueltos. Existe para que ninguno de los dos que la usan tenga que acordarse de
 * que el turno de guardia de noche ocupa dos días.
 */
export function ausenciaQueTapaElTurnoGuardia(turno_guardia, ausencias, finDe = finEfectivoDeLaAusencia) {
  if (!turno_guardia?.asistente_id || !turno_guardia?.fecha) return null;
  return ausenciaQueTapa(turno_guardia.asistente_id, ausencias, turno_guardia.fecha, ultimoDiaDelTurnoGuardia(turno_guardia), finDe);
}

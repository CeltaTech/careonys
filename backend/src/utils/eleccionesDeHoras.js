import { finDeTurnoGuardiaEnLaZona, inicioDeTurnoGuardiaEnLaZona } from './relojDeLaPrestadora.js';
import { horasRealesDelTurnoGuardia } from './horasTrabajadas.js';
import { reglaDePagoDe } from '../pagoAsistentes/index.js';

/* Las horas que se pagan, las que se informan y las que se cobran.
   ==========================================================================

   QUÉ ES. Cada Prestadora elige tres cosas por separado (tabla `elecciones_de_horas`):
     - qué horas se le pagan al Asistente;
     - qué horas se le informan a la obra social;
     - qué horas se le cobran al Cliente.

   CADA ELECCIÓN RIGE DESDE UN DÍA, y la elección nueva es una fila nueva. La cuenta de un turno de
   guardia usa la elección que regía el día del turno de guardia, no la de hoy. Así una liquidación,
   un informe o una factura de un período viejo se vuelve a armar y da el mismo número que dio
   entonces.

   EL VALOR DE FÁBRICA vive acá y en ningún otro lado: sin ninguna fila, el pago va por las horas
   reales, y el informe y el cobro por las horas cubiertas.

   SIN LAS DOS MARCAS NO SE PAGA, con cualquier elección. Un turno de guardia que no se cerró no se
   paga hasta que el Coordinador lo cierra con la hora de salida.

   Sin base de datos adentro: entra el turno de guardia, la zona horaria y la elección, sale la
   cuenta. */

export const QUE_SE_ELIGE = {
  PAGO_ASISTENTE: 'pago_asistente',
  INFORME_OBRA_SOCIAL: 'informe_obra_social',
  COBRO_CLIENTE: 'cobro_cliente',
};

export const OPCIONES_DE_HORAS = {
  PROGRAMADAS: 'programadas',
  REALES: 'reales',
  PROGRAMADAS_CON_TOLERANCIA: 'programadas_con_tolerancia',
  CUBIERTAS: 'cubiertas',
  PROGRAMADAS_CON_NO_CUBIERTAS_APARTE: 'programadas_con_no_cubiertas_aparte',
};

/** Las opciones de cada elección, en el orden en que se muestran. Las mismas que exige la base. */
export const OPCIONES_DE_CADA_ELECCION = {
  [QUE_SE_ELIGE.PAGO_ASISTENTE]: [
    OPCIONES_DE_HORAS.PROGRAMADAS,
    OPCIONES_DE_HORAS.REALES,
    OPCIONES_DE_HORAS.PROGRAMADAS_CON_TOLERANCIA,
  ],
  [QUE_SE_ELIGE.INFORME_OBRA_SOCIAL]: [
    OPCIONES_DE_HORAS.PROGRAMADAS,
    OPCIONES_DE_HORAS.CUBIERTAS,
    OPCIONES_DE_HORAS.PROGRAMADAS_CON_NO_CUBIERTAS_APARTE,
  ],
  [QUE_SE_ELIGE.COBRO_CLIENTE]: [
    OPCIONES_DE_HORAS.PROGRAMADAS,
    OPCIONES_DE_HORAS.CUBIERTAS,
    OPCIONES_DE_HORAS.PROGRAMADAS_CON_NO_CUBIERTAS_APARTE,
  ],
};

/** Lo que rige sin ninguna fila guardada. */
export const ELECCION_DE_FABRICA = {
  [QUE_SE_ELIGE.PAGO_ASISTENTE]: OPCIONES_DE_HORAS.REALES,
  [QUE_SE_ELIGE.INFORME_OBRA_SOCIAL]: OPCIONES_DE_HORAS.CUBIERTAS,
  [QUE_SE_ELIGE.COBRO_CLIENTE]: OPCIONES_DE_HORAS.CUBIERTAS,
};

/**
 * La función de cada elección en el catálogo de advertencias legales. La advertencia acompaña a la
 * primera opción de cada elección, las horas programadas; si el documento del país no dice nada,
 * no hay advertencia.
 */
export const FUNCION_DE_LA_ADVERTENCIA = {
  [QUE_SE_ELIGE.PAGO_ASISTENTE]: 'horas_pago_programadas',
  [QUE_SE_ELIGE.INFORME_OBRA_SOCIAL]: 'horas_obra_social_programadas',
  [QUE_SE_ELIGE.COBRO_CLIENTE]: 'horas_cobro_programadas',
};

/** La opción que lleva la advertencia legal. */
export const OPCION_CON_ADVERTENCIA = OPCIONES_DE_HORAS.PROGRAMADAS;

/** Los bordes de la tolerancia, los mismos que exige la base. */
export const MINUTOS_DE_TOLERANCIA = { minimo: 1, maximo: 240 };

const MS_POR_MINUTO = 60 * 1000;

function minutosEntre(desde, hasta) {
  return Math.max(0, Math.round((hasta - desde) / MS_POR_MINUTO));
}

function momento(valor) {
  if (!valor) return null;
  const fecha = new Date(valor);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

/**
 * La elección que regía un día. La fila más reciente cuyo `rige_desde` no pasó ese día; sin
 * ninguna, la de fábrica.
 *
 * @param {Array<{que_se_elige: string, opcion: string, minutos_tolerancia: number|null, rige_desde: string}>} historial
 * @param {string} que   una de QUE_SE_ELIGE
 * @param {string} fecha el día del hecho, AAAA-MM-DD
 * @returns {{ opcion: string, minutos_tolerancia: number|null, rige_desde: string|null }}
 */
export function eleccionVigente(historial, que, fecha) {
  if (!OPCIONES_DE_CADA_ELECCION[que]) throw new Error(`eleccionVigente: elección desconocida «${que}»`);
  let vigente = null;
  for (const fila of historial || []) {
    if (fila.que_se_elige !== que) continue;
    if (!fila.rige_desde || fila.rige_desde > fecha) continue;
    if (!OPCIONES_DE_CADA_ELECCION[que].includes(fila.opcion)) continue;
    if (!vigente || fila.rige_desde > vigente.rige_desde) vigente = fila;
  }
  if (!vigente) return { opcion: ELECCION_DE_FABRICA[que], minutos_tolerancia: null, rige_desde: null };
  return {
    opcion: vigente.opcion,
    minutos_tolerancia: vigente.minutos_tolerancia ?? null,
    rige_desde: vigente.rige_desde,
  };
}

/** Los minutos programados de un turno de guardia. */
export function minutosProgramados(turno_guardia, zona) {
  return minutosEntre(inicioDeTurnoGuardiaEnLaZona(turno_guardia, zona), finDeTurnoGuardiaEnLaZona(turno_guardia, zona));
}

/**
 * Los minutos del horario programado en los que hubo un Asistente: desde la más tardía entre el
 * inicio programado y la llegada, hasta la más temprana entre el fin programado y el cierre.
 *
 * Sin las dos marcas devuelve null: no hay de dónde saber qué se cubrió.
 */
export function minutosCubiertos(turno_guardia, zona) {
  const llegada = momento(turno_guardia.checkin_at);
  const cierre = momento(turno_guardia.checkout_at);
  if (!llegada || !cierre) return null;
  const inicio = inicioDeTurnoGuardiaEnLaZona(turno_guardia, zona);
  const fin = finDeTurnoGuardiaEnLaZona(turno_guardia, zona);
  return minutosEntre(new Date(Math.max(inicio.getTime(), llegada.getTime())), new Date(Math.min(fin.getTime(), cierre.getTime())));
}

/**
 * Las horas que se le pagan al Asistente por un turno de guardia, según la elección que regía ese
 * día. Devuelve el mismo renglón que `horasRealesDelTurnoGuardia`, con la elección anotada.
 *
 *   - Reales: la cuenta de las marcas con la regla de pago de la Prestadora.
 *   - Programadas: el horario programado entero, sin horas extra.
 *   - Programadas con tolerancia: si la llegada y el cierre quedaron cada uno a no más de la
 *     tolerancia de su hora programada, el horario programado entero; si no, la cuenta de las
 *     marcas.
 *
 * Con cualquier elección, sin las dos marcas no se paga nada y se avisa.
 *
 * Cuando el titular llega tarde, el reemplazo ya estaba trabajando y el Coordinador decide que se
 * quede el titular, el reemplazo entrega la guardia: su turno se cierra y el titular sigue en otro
 * turno de la misma guardia. Cada uno de esos dos turnos se paga siempre por sus horas reales, con
 * cualquier elección. Pagar el horario programado entero le pagaría a cada uno horas que hizo el otro. Quien
 * arma el turno lo marca con `turno_partido`.
 */
export function horasAPagarDelTurnoGuardia(turno_guardia, zona, reglaDePago, historial) {
  const renglon = horasSegunLaEleccion(turno_guardia, zona, reglaDePago, historial);
  return conLaEsperaDelRelevo(renglon, turno_guardia, zona, reglaDePago);
}

/**
 * El rato que el Asistente se quedó después de su hora esperando a que llegara el relevo se le paga
 * siempre como horas extra, con cualquier elección y con cualquier regla de pago: no se podía ir y
 * dejar solo al Paciente. Al Cliente no se le cobra, porque ese rato ya es parte del turno
 * siguiente, que es el que paga.
 *
 * Quien arma el turno le pone `minutos_esperando_relevo`, que salen de las esperas anotadas. Lo que
 * la regla de pago ya contó como tiempo después del fin no se vuelve a sumar.
 */
function conLaEsperaDelRelevo(renglon, turno_guardia, zona, reglaDePago) {
  const espera = Math.max(0, Math.round(Number(turno_guardia.minutos_esperando_relevo) || 0));
  if (renglon.sin_marca || espera === 0) return renglon;
  const yaContados =
    renglon.minutos_extra > 0 && reglaDePagoDe(reglaDePago).pagar_tiempo_despues_del_fin
      ? minutosDespuesDelFin(turno_guardia, zona)
      : 0;
  const faltan = Math.max(0, espera - yaContados);
  return faltan === 0 ? renglon : { ...renglon, minutos_extra: renglon.minutos_extra + faltan };
}

function minutosDespuesDelFin(turno_guardia, zona) {
  const llegada = momento(turno_guardia.checkin_at);
  const cierre = momento(turno_guardia.checkout_at);
  if (!llegada || !cierre) return 0;
  const fin = finDeTurnoGuardiaEnLaZona(turno_guardia, zona);
  return minutosEntre(new Date(Math.max(fin.getTime(), llegada.getTime())), cierre);
}

function horasSegunLaEleccion(turno_guardia, zona, reglaDePago, historial) {
  const eleccion = eleccionVigente(historial, QUE_SE_ELIGE.PAGO_ASISTENTE, turno_guardia.fecha);
  const renglon = { ...horasRealesDelTurnoGuardia(turno_guardia, zona, reglaDePago), eleccion };
  if (renglon.sin_marca || eleccion.opcion === OPCIONES_DE_HORAS.REALES) return renglon;
  if (turno_guardia.turno_partido === true) return renglon;

  const programados = minutosProgramados(turno_guardia, zona);
  if (eleccion.opcion === OPCIONES_DE_HORAS.PROGRAMADAS) {
    return { ...renglon, minutos: programados, minutos_extra: 0 };
  }

  // Programadas con tolerancia.
  const tolerancia = eleccion.minutos_tolerancia ?? 0;
  const inicio = inicioDeTurnoGuardiaEnLaZona(turno_guardia, zona);
  const fin = finDeTurnoGuardiaEnLaZona(turno_guardia, zona);
  const llegada = momento(turno_guardia.checkin_at);
  const cierre = momento(turno_guardia.checkout_at);
  const dentro =
    Math.abs(llegada.getTime() - inicio.getTime()) <= tolerancia * MS_POR_MINUTO &&
    Math.abs(cierre.getTime() - fin.getTime()) <= tolerancia * MS_POR_MINUTO;
  return dentro ? { ...renglon, minutos: programados, minutos_extra: 0 } : renglon;
}

/**
 * Las horas que se informan a la obra social o se cobran al Cliente por un turno de guardia.
 *
 *   - Programadas: el horario programado entero.
 *   - Cubiertas: los minutos del horario programado en que hubo un Asistente. Sin las dos marcas
 *     no hay de dónde medir y se toma el horario programado.
 *   - Programadas con las Horas no cubiertas aparte: el horario programado entero, y aparte las
 *     horas de ese horario en que no hubo nadie.
 *
 * @param {'informe_obra_social'|'cobro_cliente'} que
 * @returns {{ horas: number, horas_no_cubiertas: number, eleccion: object }}
 *          `horas` es lo que se informa o se cobra como horas cubiertas; `horas_no_cubiertas` va
 *          aparte, y sólo con la tercera opción es distinto de cero.
 */
export function horasAInformarOCobrar(turno_guardia, zona, historial, que) {
  if (que !== QUE_SE_ELIGE.INFORME_OBRA_SOCIAL && que !== QUE_SE_ELIGE.COBRO_CLIENTE) {
    throw new Error(`horasAInformarOCobrar: elección desconocida «${que}»`);
  }
  const eleccion = eleccionVigente(historial, que, turno_guardia.fecha);
  const programados = minutosProgramados(turno_guardia, zona);
  if (eleccion.opcion === OPCIONES_DE_HORAS.PROGRAMADAS) {
    return { horas: programados / 60, horas_no_cubiertas: 0, eleccion };
  }
  const cubiertos = minutosCubiertos(turno_guardia, zona) ?? programados;
  if (eleccion.opcion === OPCIONES_DE_HORAS.CUBIERTAS) {
    return { horas: cubiertos / 60, horas_no_cubiertas: 0, eleccion };
  }
  return { horas: cubiertos / 60, horas_no_cubiertas: (programados - cubiertos) / 60, eleccion };
}

/**
 * El tramo del horario programado de `ventana` en que estuvo un pedazo: desde su llegada hasta su
 * cierre, recortado al horario. Sin las dos marcas se toma el horario programado del pedazo.
 */
function tramoDelPedazo(pedazo, ventana, zona) {
  const llegada = momento(pedazo.checkin_at);
  const cierre = momento(pedazo.checkout_at);
  const desde = llegada && cierre ? llegada : inicioDeTurnoGuardiaEnLaZona(pedazo, zona);
  const hasta = llegada && cierre ? cierre : finDeTurnoGuardiaEnLaZona(pedazo, zona);
  return [Math.max(ventana.inicio.getTime(), desde.getTime()), Math.min(ventana.fin.getTime(), hasta.getTime())];
}

/** Los minutos en que hubo alguien, contando una sola vez el rato en que estuvieron dos. */
function minutosDeLaUnion(tramos) {
  const ordenados = tramos.filter(([desde, hasta]) => hasta > desde).sort((a, b) => a[0] - b[0]);
  let total = 0;
  let abierto = null;
  for (const [desde, hasta] of ordenados) {
    if (abierto && desde <= abierto[1]) {
      abierto[1] = Math.max(abierto[1], hasta);
      continue;
    }
    if (abierto) total += abierto[1] - abierto[0];
    abierto = [desde, hasta];
  }
  if (abierto) total += abierto[1] - abierto[0];
  return Math.round(total / MS_POR_MINUTO);
}

/**
 * Las horas que se informan a la obra social o se cobran al Cliente por un turno partido: el turno
 * de guardia original y sus continuaciones cuentan como un solo turno de guardia, con el horario
 * programado del original.
 *
 * Cuando el titular llega tarde, el reemplazo ya estaba trabajando y el Coordinador decide que se
 * quede el titular, la guardia tiene dos turnos: el del reemplazo y el del titular. Cada uno tiene
 * sus propias marcas, y al Cliente se le cobra una sola guardia: las horas cubiertas son las del horario programado del
 * original en que hubo alguien. El rato en que estuvieron los dos a la vez se cuenta una sola vez,
 * y nunca más que el horario programado del original.
 *
 * Las horas en que el Asistente que salía se quedó esperando al relevo también son pedazos de este
 * turno: cuentan como horas cubiertas de él y nunca se suman encima. Con `elOriginalNoCubrio`, el
 * Asistente del turno no llegó y sólo cuentan los pedazos de los demás.
 *
 * Sin continuaciones da lo mismo que `horasAInformarOCobrar`.
 */
export function horasAInformarOCobrarDelTurnoPartido(original, continuaciones, zona, historial, que, { elOriginalNoCubrio = false } = {}) {
  const delOriginal = horasAInformarOCobrar(original, zona, historial, que);
  if (!continuaciones?.length && !elOriginalNoCubrio) return delOriginal;
  const { eleccion } = delOriginal;
  if (eleccion.opcion === OPCIONES_DE_HORAS.PROGRAMADAS) return delOriginal;
  const programados = minutosProgramados(original, zona);
  const ventana = { inicio: inicioDeTurnoGuardiaEnLaZona(original, zona), fin: finDeTurnoGuardiaEnLaZona(original, zona) };
  const pedazos = elOriginalNoCubrio ? continuaciones || [] : [original, ...continuaciones];
  const cubiertos = Math.min(programados, minutosDeLaUnion(pedazos.map((p) => tramoDelPedazo(p, ventana, zona))));
  if (eleccion.opcion === OPCIONES_DE_HORAS.CUBIERTAS) {
    return { horas: cubiertos / 60, horas_no_cubiertas: 0, eleccion };
  }
  return { horas: cubiertos / 60, horas_no_cubiertas: (programados - cubiertos) / 60, eleccion };
}

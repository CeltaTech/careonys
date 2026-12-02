// ---------------------------------------------------------------------------
// cuentasDelPeriodo.js — las cuentas de fechas y de períodos que usan el pago y el cobro
//
// POR QUÉ EXISTE ESTE ARCHIVO. El pago a los Asistentes y el cobro a los Clientes cortan el
// calendario en períodos con la misma cuenta: qué día de la semana cae una fecha, cuál es el
// último día del mes, qué semana o qué quincena contiene a un día. También redondean los
// importes igual. Esa parte compartida vive acá, sola, y cada lado la usa sin depender del otro.
//
// NO IMPORTA NADA A PROPÓSITO. Este archivo lo usa el Panel, y en otras carpetas se usan copias
// generadas (ver `scripts/copias_entre_apps.mjs`). Lo que se copia no puede traerse medio Panel
// atrás.
// ---------------------------------------------------------------------------

/** Una fecha escrita como `AAAA-MM-DD`. */
export const ES_UN_DIA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Un período puede venir de dos formas, y las dos son válidas.
 *
 * Como texto `AAAA-MM` es el mes calendario entero, que es lo que el sistema hizo siempre y lo
 * que sigue haciendo quien no cambió nada. Como `{ desde, hasta }` es cualquier tramo, que es lo
 * que arma `frecuenciaDePago.js` cuando a alguien se le paga los viernes o cada catorce días.
 */
export function esPeriodoValido(periodo) {
  if (periodo && typeof periodo === 'object') {
    if (!ES_UN_DIA.test(periodo.desde ?? '') || !ES_UN_DIA.test(periodo.hasta ?? '')) return false;
    return periodo.desde <= periodo.hasta;
  }
  if (typeof periodo !== 'string' || !/^\d{4}-\d{2}$/.test(periodo)) return false;
  const mes = Number(periodo.slice(5, 7));
  return mes >= 1 && mes <= 12;
}

/**
 * Desde qué día hasta qué día va el período, y cómo se lo nombra.
 *
 * La etiqueta es para los avisos que lee una persona, y por eso dice el mes cuando el período es
 * un mes: «no hay escala vigente durante todo 2026-03» se entiende, y «durante todo 2026-03-01 a
 * 2026-03-31» dice lo mismo con más ruido.
 */
export function bordesDelPeriodo(periodo) {
  if (periodo && typeof periodo === 'object') {
    return { desde: periodo.desde, hasta: periodo.hasta, etiqueta: `${periodo.desde} a ${periodo.hasta}` };
  }
  return { desde: primerDia(periodo), hasta: ultimoDia(periodo), etiqueta: periodo };
}

export function primerDia(periodo) {
  return `${periodo}-01`;
}

export function ultimoDia(periodo) {
  const [anio, mes] = periodo.split('-').map(Number);
  // El día 0 del mes siguiente es el último del mes pedido, sin tener que saber cuáles
  // tienen 30, 31 o 28 días.
  return new Date(Date.UTC(anio, mes, 0)).toISOString().slice(0, 10);
}

// Los importes se guardan con dos decimales. Se redondea al escribir cada renglón y no al
// final, para que la suma de los renglones dé exactamente el total y nadie tenga que
// explicar un centavo de diferencia.
export function redondear(numero) {
  return Math.round((numero + Number.EPSILON) * 100) / 100;
}

/**
 * Cada cuánto se cierra un período. Son identificadores guardados: no se renombran nunca.
 *
 * Es una sola lista para los dos lados: cada cuánto se le paga al Asistente y cada cuánto se le
 * cobra al Cliente. Lo único que cambia de un lado al otro es el día de corte de fábrica.
 */
export const FRECUENCIAS = {
  DIA: 'dia',
  SEMANA: 'semana',
  QUINCENA: 'quincena',
  MES: 'mes',
};

export const FRECUENCIAS_POSIBLES = Object.values(FRECUENCIAS);

/** Los días de la semana, como los numera la norma internacional: 1 es lunes y 7 domingo. */
export const DIAS_DE_LA_SEMANA = { LUNES: 1, VIERNES: 5, DOMINGO: 7 };

const MILISEGUNDOS_DE_UN_DIA = 86400000;

// En hora universal a propósito: una fecha de período no tiene hora, y construirla en la hora
// local del navegador haría que el mismo día diera un día distinto según dónde esté quien mira.
function enMedianoche(fecha) {
  const [anio, mes, dia] = String(fecha).split('-').map(Number);
  return new Date(Date.UTC(anio, mes - 1, dia));
}

const enTexto = (fecha) => fecha.toISOString().slice(0, 10);

const correrDias = (fecha, dias) => new Date(enMedianoche(fecha).getTime() + dias * MILISEGUNDOS_DE_UN_DIA);

/** La fecha que queda al correr tantos días, en texto. Negativo va para atrás. */
export function diaCorrido(fecha, dias) {
  return enTexto(correrDias(fecha, dias));
}

/** Qué día de la semana cae una fecha, del 1 al 7. El domingo de JavaScript es 0 y acá es 7. */
export function diaDeLaSemanaDe(fecha) {
  return enMedianoche(fecha).getUTCDay() || DIAS_DE_LA_SEMANA.DOMINGO;
}

/** El último día del mes al que pertenece esta fecha, sin tener que saber cuáles tienen 28. */
export function ultimoDiaDelMesDe(fecha) {
  const f = enMedianoche(fecha);
  return enTexto(new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + 1, 0)));
}

/** El primer día del mes al que pertenece esta fecha. */
export function primerDiaDelMesDe(fecha) {
  return `${String(fecha).slice(0, 7)}-01`;
}

const diasDesdeElOrigen = (fecha) => Math.round(enMedianoche(fecha).getTime() / MILISEGUNDOS_DE_UN_DIA);

/**
 * El período que contiene a esta fecha, desde un día hasta otro, para cualquier frecuencia y
 * cualquier día de corte. Es la cuenta única: la usan el pago al Asistente y el cobro al Cliente.
 *
 * - dia: ese mismo día.
 * - semana: los siete días que terminan en el día de corte. Si el corte es el viernes, va de
 *   sábado a viernes.
 * - quincena: dos de esas semanas juntas, catorce días. Qué semanas van juntas sale de contar las
 *   semanas desde un origen fijo, así que el par es siempre el mismo sin importar desde qué fecha
 *   se pregunte. No es la mitad del mes: la mitad del mes tiene trece, catorce, quince o dieciséis
 *   días, y cobrar lo mismo por las dos mitades paga distinto el mismo trabajo.
 * - mes: el mes calendario entero.
 *
 * Una frecuencia desconocida se trata como el mes, y un día de corte fuera de borde como el que
 * se pase de reserva.
 *
 * Los bordes no se cruzan y no dejan huecos: todo día del calendario pertenece a exactamente un
 * período. De eso depende que ningún turno de guardia se pague ni se cobre dos veces ni se quede afuera.
 */
export function periodoConCorte(fecha, cadaCuanto, diaDeCorte) {
  const dia = enTexto(enMedianoche(fecha));
  if (cadaCuanto === FRECUENCIAS.DIA) return { desde: dia, hasta: dia };

  if (usaDiaDeCorte(cadaCuanto)) {
    // Cuántos días faltan desde esta fecha hasta el próximo día de corte, contando que si la
    // fecha ES el día de corte, la semana termina ahí mismo.
    const faltan = (diaDeCorte - diaDeLaSemanaDe(dia) + 7) % 7;
    const hasta = enTexto(correrDias(dia, faltan));
    const semana = { desde: enTexto(correrDias(hasta, -6)), hasta };
    if (cadaCuanto === FRECUENCIAS.SEMANA) return semana;
    const numero = Math.floor(diasDesdeElOrigen(semana.hasta) / 7);
    if (numero % 2 === 0) return { desde: semana.desde, hasta: enTexto(correrDias(semana.hasta, 7)) };
    return { desde: enTexto(correrDias(semana.desde, -7)), hasta: semana.hasta };
  }

  return { desde: primerDiaDelMesDe(dia), hasta: ultimoDiaDelMesDe(dia) };
}

/** Si con esta frecuencia el período cierra en un día de la semana: la semana y la quincena. */
export function usaDiaDeCorte(cadaCuanto) {
  return cadaCuanto === FRECUENCIAS.SEMANA || cadaCuanto === FRECUENCIAS.QUINCENA;
}

/** Si el valor es un día de la semana válido, del 1 al 7. */
export const esDiaDeCorte = (valor) => Number.isInteger(valor) && valor >= DIAS_DE_LA_SEMANA.LUNES && valor <= DIAS_DE_LA_SEMANA.DOMINGO;

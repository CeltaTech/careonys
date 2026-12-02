// ---------------------------------------------------------------------------
// formaDePago.js — con qué se mide el trabajo de cada Asistente, y qué es una hora extra
//
// POR QUÉ EXISTE ESTE ARCHIVO. A cada Asistente se le paga por hora, por guardia, por semana o por
// mes, y
// la hora de más se le paga aparte: la Asistente que se queda tres horas después de su turno
// cobra esas horas.
//
// LAS DOS COSAS QUE NO SON LO MISMO. Con qué se mide el trabajo —por hora, por guardia, por
// semana o por mes— es esto. Cada cuánto se le paga —los viernes, a treinta días— es otra
// cosa, se arregla con cada persona y no cambia ni un centavo de esta cuenta. Acá está sólo
// la medición.
//
// DE DÓNDE SALEN LAS HORAS EXTRA. De las marcas de llegada y de cierre que dejó el Asistente,
// comparadas con el horario programado, y según lo que decidió cada Prestadora en su regla de
// pago: si el tiempo después del fin programado se paga como horas extra, y si el tiempo antes
// del inicio programado también. La cuenta vive en `backend/src/utils/horasTrabajadas.js`.
//
// Y TAMPOCO HAY JORNADA NORMAL DE OCHO HORAS. Existen guardias de veinticuatro, cuarenta y
// ocho y setenta y dos horas cubiertas por una sola persona. Un tope de jornada convertiría
// casi todo turno de guardia largo en horas extra, que es exactamente lo contrario de lo que significan.
//
// LA REGLA DE PAGO NO ESTÁ ACÁ. Lo que cada Prestadora decide sobre cómo se cuentan las horas
// vive en la pieza del pago a los Asistentes (`pagoAsistentes/logica/reglaDePago.js`). Acá queda
// sólo lo que comparten el pago al Asistente y el cobro al Cliente.
//
// NO IMPORTA NADA A PROPÓSITO. Este archivo lo usa el Panel, y en otras carpetas se usan copias
// generadas (la del backend es `backend/src/utils/formaDePago.js`; la lista completa está en
// `scripts/copias_entre_apps.mjs`). Lo que se copia no puede traerse medio Panel atrás.
// ---------------------------------------------------------------------------

/** Con qué se mide el trabajo. Son identificadores guardados: no se renombran nunca. */
export const UNIDADES = {
  HORA: 'hora',
  TURNO_GUARDIA: 'turno_guardia',
  SEMANA: 'semana',
  MES: 'mes',
};

export const UNIDADES_POSIBLES = Object.values(UNIDADES);

/** En qué columna de la remuneración del Asistente vive el valor de cada unidad. */
export const COLUMNA_DEL_VALOR = {
  [UNIDADES.HORA]: 'valor_hora',
  [UNIDADES.TURNO_GUARDIA]: 'valor_turno_guardia',
  [UNIDADES.SEMANA]: 'valor_semana',
  [UNIDADES.MES]: 'valor_mes',
};

/** Un día tiene una sola forma de contarse; una semana, siete días. No es una decisión. */
export const DIAS_DE_UNA_SEMANA = 7;

/** Un monto fijo se paga esté la persona o no; lo demás se paga por lo que hizo. */
export function esMontoFijo(unidad) {
  return unidad === UNIDADES.SEMANA || unidad === UNIDADES.MES;
}

/**
 * Con qué se le mide el trabajo a esta persona.
 *
 * Un Legajo del Asistente que todavía no eligió ninguna se mide por hora.
 */
export function unidadDeMedicionDe(asistente) {
  const elegida = asistente?.unidad_medicion;
  if (UNIDADES_POSIBLES.includes(elegida)) return elegida;
  return UNIDADES.HORA;
}

/**
 * Cuánto vale una unidad para esta persona.
 *
 * Devuelve `null` cuando el Legajo del Asistente no lo tiene cargado, y no cero: un cero se lee como «no se
 * le paga nada», que es una afirmación distinta de «no sabemos cuánto».
 */
export function valorDeLaUnidad(pago, unidad) {
  const crudo = pago?.[COLUMNA_DEL_VALOR[unidad]];
  if (crudo === null || crudo === undefined || crudo === '') return null;
  return Number(crudo);
}

/** Cuánto se le paga la hora de más a esta persona. Puede ser igual o distinto al normal. */
export function valorDeLaHoraExtra(pago) {
  const crudo = pago?.valor_hora_extra;
  if (crudo === null || crudo === undefined || crudo === '') return null;
  return Number(crudo);
}

/** Cuántos días hay entre dos fechas `AAAA-MM-DD`, contando los dos extremos. */
export function diasEntre(desde, hasta) {
  const ida = enMedianoche(desde);
  const vuelta = enMedianoche(hasta);
  if (vuelta < ida) return 0;
  return Math.round((vuelta - ida) / MILISEGUNDOS_DE_UN_DIA) + 1;
}

const MILISEGUNDOS_DE_UN_DIA = 86400000;

// En hora universal a propósito: una fecha de alta no tiene hora, y construirla en la hora
// local del navegador haría que el mismo día diera un día distinto según dónde esté quien mira.
function enMedianoche(fecha) {
  const [anio, mes, dia] = fecha.split('-').map(Number);
  return Date.UTC(anio, mes - 1, dia);
}

/**
 * Cuántos días del período estuvo esta persona en la Prestadora.
 *
 * Sin prorrateo el período cuenta entero: el monto fijo se paga completo sin mirar desde
 * cuándo estaba.
 */
export function diasCubiertos({ desde, hasta, fechaAlta, fechaBaja, prorratear }) {
  if (!prorratear) return diasEntre(desde, hasta);
  const arranca = fechaAlta && fechaAlta > desde ? fechaAlta : desde;
  const termina = fechaBaja && fechaBaja < hasta ? fechaBaja : hasta;
  return diasEntre(arranca, termina);
}

/** Cuántos días tiene el mes de una fecha `AAAA-MM-DD`. */
function diasDelMes(fecha) {
  const [anio, mes] = fecha.split('-').map(Number);
  return new Date(Date.UTC(anio, mes, 0)).getUTCDate();
}

/** El último día del mes de una fecha `AAAA-MM-DD`. */
function finDelMes(fecha) {
  return `${fecha.slice(0, 8)}${String(diasDelMes(fecha)).padStart(2, '0')}`;
}

/** El primer día del mes siguiente al de una fecha `AAAA-MM-DD`. */
function primeroDelMesSiguiente(fecha) {
  const [anio, mes] = fecha.split('-').map(Number);
  const siguiente = new Date(Date.UTC(anio, mes, 1));
  return siguiente.toISOString().slice(0, 10);
}

/**
 * Cuántos meses del período estuvo esta persona en la Prestadora.
 *
 * Cada mes calendario cuenta por su parte: los días que estuvo en ese mes divididos por los días
 * que tiene el mes. Un mes entero vale uno, sea de 28 o de 31 días; la primera quincena de un mes
 * de 30 días vale media. Sin prorrateo, la persona cuenta todos los días del período.
 */
export function mesesCubiertos({ desde, hasta, fechaAlta, fechaBaja, prorratear }) {
  const arranca = prorratear && fechaAlta && fechaAlta > desde ? fechaAlta : desde;
  const termina = prorratear && fechaBaja && fechaBaja < hasta ? fechaBaja : hasta;
  let meses = 0;
  let dia = arranca;
  while (dia <= termina) {
    const fin = finDelMes(dia) < termina ? finDelMes(dia) : termina;
    meses += diasEntre(dia, fin) / diasDelMes(dia);
    dia = primeroDelMesSiguiente(dia);
  }
  return meses;
}

/**
 * Cuántas unidades se le pagan a esta persona en el período, y de ahí sale el importe.
 *
 * Por hora y por guardia, lo que hizo. Por semana, los días que estuvo divididos por siete. Por
 * mes, la parte de cada mes calendario en que estuvo.
 */
export function unidadesDelPeriodo({ unidad, acumulado, diasDeLaPersona, mesesDeLaPersona }) {
  if (unidad === UNIDADES.HORA) return acumulado?.horas ?? 0;
  if (unidad === UNIDADES.TURNO_GUARDIA) return acumulado?.turnos_guardia ?? 0;
  if (unidad === UNIDADES.SEMANA) return diasDeLaPersona / DIAS_DE_UNA_SEMANA;
  if (unidad === UNIDADES.MES) return mesesDeLaPersona ?? 0;
  return 0;
}

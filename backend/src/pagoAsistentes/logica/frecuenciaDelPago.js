// ---------------------------------------------------------------------------
// frecuenciaDelPago.js — cada cuánto cobra cada Asistente, y qué período se le arma
//
// POR QUÉ EXISTE ESTE ARCHIVO. Lo que se arregla con cada persona cuando entra —y que es de las
// primeras cosas que se arreglan— es cada cuánto se le paga: por día, los viernes, cada catorce
// días, o el mes cerrado a treinta días de terminado. Acá está dónde se anota y cómo se arma el
// período que se le liquida.
//
// LAS DOS COSAS QUE NO SON LO MISMO, Y ESTA ES LA SEGUNDA. Con qué se mide el trabajo —por
// hora, por guardia o por semana— está en `formaDePago.js`. Cada cuánto se cobra es
// esto. Son independientes: se le puede pagar por hora y cobrar por mes, o por semana y
// cobrar cada catorce días.
//
// Y ESTE ARCHIVO NO TOCA UN SOLO IMPORTE. Sólo dice desde qué día hasta qué día va cada
// período y qué día se paga. Cuánto se paga adentro de ese período lo resuelve
// `liquidacionDelAsistente.js`, sin enterarse de dónde salieron los bordes.
//
// LA PRESTADORA DECIDE, EL PRODUCTO OFRECE LAS FORMAS. Acá están las formas y los valores de
// fábrica; cuál rige lo elige cada Prestadora en su configuración, y se puede correr persona
// por persona, porque con cada una se arregla distinto.
//
// SÓLO IMPORTA DE `comun/`. La cuenta de cortar el calendario en períodos es la misma que usa
// el cobro al Cliente, y vive en `cuentasDelPeriodo.js`.
// ---------------------------------------------------------------------------

import { DIAS_DE_LA_SEMANA, FRECUENCIAS, FRECUENCIAS_POSIBLES, diaCorrido, periodoConCorte } from '../comun/cuentasDelPeriodo.js';

/**
 * Lo que cada Prestadora puede correr, y con qué arranca.
 *
 * El mes calendario, pagado al cierre, es exactamente lo que el sistema hacía hasta ahora: una
 * Prestadora que no toque nada sigue liquidando igual que el mes pasado.
 *
 * `dias_hasta_el_pago` es el plazo entre el día en que el período cierra y el día en que la
 * plata sale. Es lo que en el oficio se dice «a treinta días». En cero, se paga el mismo día
 * que cierra.
 */
export const FRECUENCIA_DE_PAGO = {
  cada_cuanto: FRECUENCIAS.MES,
  dia_de_corte: DIAS_DE_LA_SEMANA.VIERNES,
  dias_hasta_el_pago: 0,
};

/** Dentro de qué bordes puede moverse cada valor. Fuera de ellos, vale el de fábrica. */
export const FRECUENCIA_QUE_SE_PUEDE_TOCAR = {
  cada_cuanto: { tipo: 'lista', valores: FRECUENCIAS_POSIBLES },
  dia_de_corte: { tipo: 'entero', minimo: DIAS_DE_LA_SEMANA.LUNES, maximo: DIAS_DE_LA_SEMANA.DOMINGO },
  // Noventa días es plazo largo hasta para el peor de los casos, y un tope hace falta: sin él
  // un cero de más manda la fecha de pago a un año y medio y nadie lo nota hasta que alguien
  // reclama.
  dias_hasta_el_pago: { tipo: 'entero', minimo: 0, maximo: 90 },
};

/** Si este valor está dentro de los bordes que admite su clave. */
export const entraEnElBorde = (clave, valor) => {
  const borde = FRECUENCIA_QUE_SE_PUEDE_TOCAR[clave];
  if (!borde) return false;
  if (borde.tipo === 'lista') return borde.valores.includes(valor);
  return Number.isInteger(valor) && valor >= borde.minimo && valor <= borde.maximo;
};

/**
 * La frecuencia que rige para esta persona.
 *
 * Son tres capas, de la más general a la más particular: lo de fábrica, lo que corrió la
 * Prestadora, y lo que se arregló con esta persona. Cada capa pisa sólo lo que dice, así que
 * una persona con quien se arregló pagar los viernes conserva el plazo de pago de la
 * Prestadora sin tener que repetirlo.
 *
 * Un valor guardado fuera de borde se ignora en vez de romper: una liquidación que no se puede
 * generar es peor que una que sale con el valor de fábrica, y el borde se vuelve a revisar al
 * guardar.
 */
export function frecuenciaDePagoDe(deLaPrestadora, deLaPersona) {
  const frecuencia = { ...FRECUENCIA_DE_PAGO };
  for (const capa of [deLaPrestadora, deLaPersona]) {
    for (const clave of Object.keys(FRECUENCIA_DE_PAGO)) {
      const valor = capa?.[clave];
      if (valor !== undefined && entraEnElBorde(clave, valor)) frecuencia[clave] = valor;
    }
  }
  return frecuencia;
}

/** Avisa qué valor está mal antes de guardarlo, con la clave para poder nombrarlo. */
export function revisarFrecuenciaDePago(corrida) {
  for (const [clave, valor] of Object.entries(corrida ?? {})) {
    if (!entraEnElBorde(clave, valor)) return { ok: false, clave };
  }
  return { ok: true };
}

/**
 * Sólo lo que difiere de fábrica.
 *
 * Guardar lo que coincide con fábrica congelaría a esa Prestadora el día que el valor de
 * fábrica cambie: quedaría con el viejo sin haber decidido nada.
 */
export function soloLoQueCorreDeLaFrecuencia(frecuencia) {
  const corridos = {};
  for (const [clave, valor] of Object.entries(frecuencia ?? {})) {
    if (!(clave in FRECUENCIA_DE_PAGO)) continue;
    if (valor !== FRECUENCIA_DE_PAGO[clave]) corridos[clave] = valor;
  }
  return corridos;
}

/** El período de pago al Asistente que contiene a esta fecha, con la frecuencia que rige. */
export function periodoQueContiene(fecha, frecuencia) {
  const regla = frecuenciaDePagoDe(frecuencia);
  return periodoConCorte(fecha, regla.cada_cuanto, regla.dia_de_corte);
}

/** El período siguiente al que termina en esta fecha. */
export function periodoSiguienteA(periodo, frecuencia) {
  return periodoQueContiene(diaCorrido(periodo.hasta, 1), frecuencia);
}

/**
 * Todos los períodos que tocan el tramo pedido, en orden.
 *
 * Toca quiere decir que se superponen aunque sea un día: un período que arranca el 28 de un
 * mes y termina el 3 del siguiente aparece en los dos meses. Es a propósito — quien busca qué
 * se liquidó en marzo tiene que ver esa semana, aunque haya cerrado en abril.
 *
 * El tope de vueltas existe porque un tramo mal armado —el año 9999 por un dedo— colgaría la
 * pantalla sin decir por qué.
 */
export function periodosQueTocan(desde, hasta, frecuencia, topeDeVueltas = 1000) {
  if (!desde || !hasta || String(hasta) < String(desde)) return [];
  const periodos = [];
  let actual = periodoQueContiene(desde, frecuencia);
  for (let vuelta = 0; vuelta < topeDeVueltas; vuelta += 1) {
    periodos.push(actual);
    if (actual.hasta >= String(hasta)) return periodos;
    actual = periodoSiguienteA(actual, frecuencia);
  }
  return periodos;
}

/**
 * Los períodos que cierran entre las dos fechas, en orden.
 *
 * Es lo que se liquida: un período se paga cuando terminó. El que cierra el primer día pedido
 * entra aunque haya empezado antes, y el que todavía no cerró el último día queda para la vez
 * siguiente. Como cada día pertenece a un solo período, pedir tramos seguidos no paga ningún
 * día dos veces ni deja ninguno afuera.
 */
export function periodosQueCierranEn(desde, hasta, frecuencia, topeDeVueltas = 1000) {
  return periodosQueTocan(desde, hasta, frecuencia, topeDeVueltas).filter(
    (periodo) => periodo.hasta >= String(desde) && periodo.hasta <= String(hasta)
  );
}

/** Qué día se paga un período que cierra este día. */
export function fechaDePagoDe(periodo, frecuencia) {
  const regla = frecuenciaDePagoDe(frecuencia);
  return diaCorrido(periodo.hasta, regla.dias_hasta_el_pago);
}

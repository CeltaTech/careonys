/* Un resumen de pago por moneda, y el tipo de cambio que los junta
   ==========================================================================

   NINGÚN IMPORTE QUEDA AFUERA. Pesos y dólares no se suman: cada moneda tiene su propio resumen
   de pago, del mismo Asistente y del mismo período, con sus renglones y su total. Así se paga el
   viático en otra moneda, la suplencia de suma fija en otra moneda, el porcentaje sobre un valor
   del Legajo en otra moneda, y el período en el que el Legajo cambió de moneda.

   EL TIPO DE CAMBIO LO DECIDE LA PRESTADORA. Si carga uno para esa operación, el resumen en la otra
   moneda se convierte y se suma al de la moneda principal. Cada renglón convertido guarda el
   importe original, su moneda y el tipo de cambio: volver a generarlo da siempre el mismo número.

   GENERAR NO ES PAGAR. Un resumen de pago nace sin pagar. Pagado queda sólo cuando se registra el
   pago, y lo pagado no se toca.

   Son funciones sin base de datos: entran datos y sale el resultado. */

import { sumarRenglones } from './suplencias.js';

const redondear = (n) => Math.round(n * 100) / 100;

/** La moneda de un tramo de la cuenta: la de su fila del Legajo, o la de la Prestadora. */
export function monedaDelTramo(tramo, monedaDeLaPrestadora) {
  return tramo?.valores?.moneda ?? monedaDeLaPrestadora ?? null;
}

/**
 * Los tramos del período agrupados por moneda.
 *
 * La moneda principal es la del Legajo al cierre del período, que es el último tramo real; sin
 * tramos, la de la Prestadora. El grupo principal va primero. Cada grupo lleva sus tramos de
 * suplencia y sus tramos reales, en el orden en que llegaron.
 *
 * @returns {{ principal: string, grupos: Map<string, { suplencia: object[], reales: object[] }> }}
 */
export function agruparTramosPorMoneda(tramosDeSuplencia, tramosReales, monedaDeLaPrestadora) {
  const principal = tramosReales.length > 0 ? monedaDelTramo(tramosReales[tramosReales.length - 1], monedaDeLaPrestadora) : monedaDeLaPrestadora;
  const grupos = new Map([[principal, { suplencia: [], reales: [] }]]);
  const grupoDe = (moneda) => {
    if (!grupos.has(moneda)) grupos.set(moneda, { suplencia: [], reales: [] });
    return grupos.get(moneda);
  };
  for (const tramo of tramosDeSuplencia) grupoDe(monedaDelTramo(tramo, monedaDeLaPrestadora)).suplencia.push(tramo);
  for (const tramo of tramosReales) grupoDe(monedaDelTramo(tramo, monedaDeLaPrestadora)).reales.push(tramo);
  return { principal, grupos };
}

/** La moneda de un concepto del catálogo: la de su escala o la propia. Un porcentaje no tiene. */
export function monedaDelConcepto(concepto, escalasPorTipo) {
  if (concepto.unidad === 'porcentaje') return null;
  if (concepto.origen_valor === 'escala_legal') return escalasPorTipo?.get?.(concepto.escala_tipo)?.moneda ?? null;
  return concepto.moneda ?? null;
}

/**
 * Los conceptos del catálogo que van en el resumen de una moneda.
 *
 * DECISIÓN: cada resumen aplica los conceptos sobre el trabajo que él mismo paga. El porcentaje va
 * en todos, sobre el bruto de cada uno. El importe con moneda va en el resumen de esa moneda. El
 * importe sin moneda va sólo en el principal. Un importe en una moneda que no tiene resumen propio
 * va en el principal, que avisa que no se aplicó, igual que siempre.
 */
export function conceptosDelResumen(conceptos, { moneda, principal, monedasConResumen, escalasPorTipo }) {
  const esPrincipal = moneda === principal;
  return (conceptos || []).filter((concepto) => {
    if (concepto.unidad === 'porcentaje') return true;
    const suya = monedaDelConcepto(concepto, escalasPorTipo);
    if (suya === null) return esPrincipal;
    if (suya === moneda) return true;
    return esPrincipal && !monedasConResumen.has(suya);
  });
}

/**
 * Un resumen de pago sin trabajo propio, para una moneda que sólo aparece en renglones sueltos:
 * un viático, una suplencia de suma fija. Copia los datos del principal y deja todo importe en cero.
 */
export function resumenSinBase(principal, moneda) {
  return {
    liquidacion: {
      ...principal.liquidacion,
      moneda,
      base_valor: 0,
      horas: 0,
      turnos_guardia_contados: 0,
      horas_extra: 0,
      valor_hora_extra: null,
      importe_horas_extra: 0,
      bruto: 0,
      total_sumas: 0,
      total_restas: 0,
      neto: 0,
    },
    items: [],
    sinEscala: [],
    detalle: [],
  };
}

/**
 * Los renglones de un resumen en otra moneda, convertidos a la moneda principal con el tipo de
 * cambio que cargó la Prestadora.
 *
 * Cada renglón se multiplica y se redondea a centavos, y guarda el importe original, su moneda y
 * el tipo de cambio. La diferencia de centavos del redondeo la absorbe el último renglón, para que
 * el total convertido dé exactamente el total original por el tipo de cambio.
 */
export function convertirRenglones(resumen, tipoDeCambio) {
  const tipo = Number(tipoDeCambio);
  const monedaOriginal = resumen.liquidacion.moneda;
  const renglones = resumen.items.map((item) => ({
    concepto_id: item.concepto_id ?? null,
    fecha: item.fecha,
    descripcion: item.descripcion,
    signo: item.signo,
    unidad: item.unidad,
    valor_aplicado: item.valor_aplicado,
    monto: redondear(Number(item.monto) * tipo),
    importe_original: Number(item.monto),
    moneda_original: monedaOriginal,
    tipo_de_cambio: tipo,
    orden: 0,
  }));
  if (renglones.length === 0) return renglones;

  const neto = (lista) => redondear(lista.reduce((suma, r) => suma + (r.signo === 'resta' ? -r.monto : r.monto), 0));
  const esperado = redondear(Number(resumen.liquidacion.neto) * tipo);
  const diferencia = redondear(esperado - neto(renglones));
  if (diferencia !== 0) {
    const ultimo = renglones[renglones.length - 1];
    ultimo.monto = redondear(ultimo.monto + (ultimo.signo === 'resta' ? -diferencia : diferencia));
  }
  return renglones;
}

/**
 * Suma al resumen principal un resumen en otra moneda, convertido con el tipo de cambio.
 *
 * Los renglones convertidos entran como sumas y restas del principal. Las horas y los turnos de
 * guardia también se suman, porque son trabajo del mismo período; los importes de la cabecera del
 * principal no cambian salvo los totales.
 */
export function sumarAlPrincipal(principal, otro, tipoDeCambio) {
  const conRenglones = sumarRenglones(principal, convertirRenglones(otro, tipoDeCambio));
  return {
    ...conRenglones,
    liquidacion: {
      ...conRenglones.liquidacion,
      horas: redondear(Number(principal.liquidacion.horas || 0) + Number(otro.liquidacion.horas || 0)),
      turnos_guardia_contados: Number(principal.liquidacion.turnos_guardia_contados || 0) + Number(otro.liquidacion.turnos_guardia_contados || 0),
      horas_extra: redondear(Number(principal.liquidacion.horas_extra || 0) + Number(otro.liquidacion.horas_extra || 0)),
    },
    sinEscala: [...(principal.sinEscala || []), ...(otro.sinEscala || [])],
    detalle: [...(principal.detalle || []), ...(otro.detalle || [])],
  };
}

/**
 * Las monedas que ya tienen un resumen pagado en ese período: la de cada resumen pagado y la de
 * cada renglón que se le sumó convertido. Esos importes ya están en un pago registrado y no se
 * vuelven a poner en ningún resumen.
 */
export function monedasYaPagadas(pagados, renglonesConvertidos) {
  const monedas = new Set();
  for (const pagado of pagados) {
    monedas.add(pagado.moneda);
    for (const renglon of renglonesConvertidos.get(pagado.id) ?? []) monedas.add(renglon.moneda_original);
  }
  return monedas;
}

/**
 * Cómo quedan los resúmenes de pago de un período, una vez calculado cada uno en su moneda.
 *
 * - Lo que está en una moneda ya pagada se deja afuera: no se toca lo pagado.
 * - Lo que tiene un tipo de cambio cargado hacia la moneda principal se convierte y se suma al
 *   principal, salvo que el principal ya esté pagado.
 * - Lo demás queda como resumen aparte, que sabe a qué principal se puede sumar con un tipo de
 *   cambio, o no lo sabe si el principal ya está pagado.
 *
 * @param {Map<string, object>} porMoneda  cada resumen calculado, por moneda; el principal primero
 * @param {Set<string>} yaPagadas
 * @param {(origen: string, destino: string) => number|null} tipoDeCambio
 * @returns {{ resumenes: object[], omitidas: boolean }}
 */
export function resolverLosResumenes({ porMoneda, principal, yaPagadas, tipoDeCambio }) {
  const principalPagado = yaPagadas.has(principal);
  let elPrincipal = porMoneda.get(principal) ?? null;
  const aparte = [];
  let omitidas = false;
  for (const [moneda, resumen] of porMoneda) {
    if (moneda === principal) continue;
    if (yaPagadas.has(moneda)) {
      omitidas = true;
      continue;
    }
    const tipo = principalPagado || !elPrincipal ? null : tipoDeCambio(moneda, principal);
    if (tipo) {
      elPrincipal = sumarAlPrincipal(elPrincipal, resumen, tipo);
    } else {
      aparte.push({ ...resumen, monedaDelResumenPrincipal: principalPagado || !elPrincipal ? null : principal });
    }
  }
  const resumenes = [];
  if (elPrincipal) {
    if (principalPagado) omitidas = true;
    else resumenes.push({ ...elPrincipal, monedaDelResumenPrincipal: null });
  }
  return { resumenes: [...resumenes, ...aparte], omitidas };
}

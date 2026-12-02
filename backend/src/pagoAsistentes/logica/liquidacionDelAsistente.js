// ---------------------------------------------------------------------------
// liquidacionDelAsistente.js — cuánto se le paga a un Asistente por un período
//
// EL PERÍODO YA NO ES SIEMPRE UN MES. Desde qué día hasta qué día va lo decide
// `frecuenciaDelPago.js`, porque con cada persona se arregla distinto: los viernes, cada catorce
// días, el mes cerrado. Acá eso llega hecho y esta cuenta no se entera de dónde salieron los
// bordes. Quien no cambió nada sigue liquidando el mes calendario, exactamente igual que antes.
//
// El original vive en el Panel y el backend usa una copia generada (ver
// `scripts/copias_entre_apps.mjs`). Sólo importa de su misma carpeta y de `comun/`, que también
// se copian, así que la ruta relativa vale igual de los dos lados.
//
// LO QUE NO ES: un comprobante fiscal. El producto no emite facturas ni notas y no está
// previsto que lo haga. Esto es la cuenta interna de qué se le paga a quién.
//
// LO QUE TAMPOCO HACE: inventar un número. Ningún porcentaje ni monto legal está escrito acá
// adentro. Los conceptos los arma cada Prestadora, y el que responde a una escala legal se
// resuelve contra `escalas_legales` a la fecha del período; si esa escala no está, el concepto
// queda afuera y se avisa, nunca se estima.
// ---------------------------------------------------------------------------

import {
  COLUMNA_DEL_VALOR,
  UNIDADES,
  diasCubiertos,
  mesesCubiertos,
  unidadDeMedicionDe,
  unidadesDelPeriodo,
  valorDeLaHoraExtra,
  valorDeLaUnidad,
} from '../comun/formaDePago.js';
import { bordesDelPeriodo, redondear } from '../comun/cuentasDelPeriodo.js';
import { reglaDePagoDe } from './reglaDePago.js';

/**
 * La liquidación de un Asistente en un período, con sus renglones.
 *
 * Devuelve `{ faltaBase: true }` cuando el Legajo del Asistente no tiene el valor con el que se paga. No se
 * estima, no se completa con el de otro, no se pone cero: un cero se lee como "no se le paga
 * nada", que es una afirmación distinta de "no sabemos cuánto".
 *
 * `sinEscala` sale con los conceptos que quedaron afuera por no tener escala utilizable.
 *
 * CADA DÍA SE PAGA CON EL VALOR QUE REGÍA ESE DÍA. El valor del Legajo cambia con el tiempo, y
 * `tramos` dice qué valor rigió en cada parte del período: `[{ desde, hasta, valores, acumulado }]`,
 * seguidos, sin huecos y en orden. `valores` es la fila del Legajo de ese tramo —unidad, valores y
 * moneda— y `acumulado` es el trabajo hecho en esos días. Cada tramo paga su parte con su valor:
 *   - por hora y por turno de guardia, lo que se hizo en sus días;
 *   - por semana, sus días divididos por siete, recortados al alta y a la baja si se prorratea.
 *   - por mes, la parte de cada mes calendario que cubren sus días, con el mismo recorte.
 *     Es la misma cuenta del período entero aplicada a cada parte, así que la suma de los tramos
 *     de un período sin cambios da lo mismo que antes;
 *   - las horas extra, con el valor de la hora extra de su tramo.
 * Sin `tramos`, el período entero es un solo tramo con los valores de `asistente` y el
 * `acumulado` suelto, que es como se calculaba antes de que el valor tuviera historia.
 *
 * UNA SOLA MONEDA POR LIQUIDACIÓN. Cada tramo trae la moneda de su fila del Legajo, o la de la
 * Prestadora si no trae ninguna. Si dos tramos están en monedas distintas, devuelve
 * `{ variasMonedas: [...] }` y no calcula nada: sumar pesos con dólares no da ningún número, y
 * convertir obligaría a guardar una cotización, que es una decisión de la Prestadora.
 */
export function calcularLiquidacion({ asistente, acumulado, tramos, conceptos, escalasPorTipo, moneda, jurisdiccion, periodo, reglaDePago }) {
  const regla = reglaDePagoDe(reglaDePago);
  const { desde, hasta, etiqueta } = bordesDelPeriodo(periodo);
  const losTramos =
    Array.isArray(tramos) && tramos.length > 0
      ? tramos
      : [{ desde, hasta, valores: asistente, acumulado }];
  const variosTramos = losTramos.length > 1;

  const monedasDeLosTramos = [...new Set(losTramos.map((tramo) => tramo.valores?.moneda ?? moneda))];
  if (monedasDeLosTramos.length > 1) return { variasMonedas: monedasDeLosTramos };
  const monedaDeLaLiquidacion = monedasDeLosTramos[0] ?? null;

  // Qué paga cada tramo. Si a alguno le falta el valor de su unidad, la liquidación entera
  // queda sin hacer: pagar una parte y callar la otra sería decir un total que no es.
  const pagos = [];
  for (const tramo of losTramos) {
    const unidad = unidadDeMedicionDe(tramo.valores);
    const valor = valorDeLaUnidad(tramo.valores, unidad);
    if (valor === null) return { faltaBase: true };
    const delTramo = tramo.acumulado ?? { turnos_guardia: 0, horas: 0, horasExtra: 0 };
    const presencia = {
      desde: tramo.desde,
      hasta: tramo.hasta,
      fechaAlta: asistente.fecha_alta,
      fechaBaja: asistente.fecha_baja,
      prorratear: regla.prorratear_monto_fijo,
    };
    const cuantas = unidadesDelPeriodo({
      unidad,
      acumulado: delTramo,
      diasDeLaPersona: diasCubiertos(presencia),
      mesesDeLaPersona: mesesCubiertos(presencia),
    });
    pagos.push({ tramo, unidad, columna: COLUMNA_DEL_VALOR[unidad], valor, cuantas, delTramo, monto: redondear(cuantas * valor) });
  }

  // El trabajo del período entero es la suma del de sus tramos. Con un solo tramo es el
  // `acumulado` de siempre.
  const total = variosTramos
    ? pagos.reduce(
        (suma, { delTramo }) => ({
          turnos_guardia: suma.turnos_guardia + (delTramo.turnos_guardia ?? 0),
          horas: suma.horas + (delTramo.horas ?? 0),
          horasExtra: suma.horasExtra + (delTramo.horasExtra ?? 0),
        }),
        { turnos_guardia: 0, horas: 0, horasExtra: 0 }
      )
    : pagos[0].delTramo;
  const horas = redondear(total.horas ?? 0);

  // El renglón de la base va primero y no viene de ningún concepto. La descripción se escribe
  // con datos y no con una frase: la etiqueta que lee la Coordinadora la arma la pantalla en los
  // tres idiomas, mientras que esto es el detalle que permite volver a explicar el importe años
  // después sin depender del idioma en que se generó.
  //
  // UN RENGLÓN POR TURNO DE GUARDIA. Quien cobra por hora o por turno de guardia ve cada turno con
  // su fecha y su importe. La suma de los renglones de un tramo da exactamente lo que paga el
  // tramo: si el redondeo de cada turno deja un centavo de diferencia, lo absorbe el último.
  // Quien cobra por semana o por mes ve un solo renglón por tramo, con la fecha del cierre.
  // El tramo que no pagó nada no lleva renglón, salvo que ninguno haya pagado nada.
  const conPago = variosTramos ? pagos.filter((pago) => pago.cuantas > 0) : pagos;
  const renglonesDeLaBase = conPago.length > 0 ? conPago : [pagos[pagos.length - 1]];
  const items = [];
  const tramoDeCadaRenglon = [];
  for (const pago of renglonesDeLaBase) {
    const indiceDelTramo = pagos.indexOf(pago);
    for (const renglon of renglonesDeUnPago(pago, variosTramos)) {
      items.push(renglon);
      tramoDeCadaRenglon.push(indiceDelTramo);
    }
  }
  const montoBase = redondear(pagos.reduce((suma, pago) => suma + pago.monto, 0));
  // La cabecera guarda un solo valor de la base: el del último tramo que pagó, que es el que
  // rige al cierre. El detalle de cada tramo queda en los renglones.
  const baseDeLaCabecera = renglonesDeLaBase[renglonesDeLaBase.length - 1];

  // Las horas de más son remuneración, así que entran al bruto: un concepto que se calcula
  // como porcentaje del bruto tiene que verlas. Y si nadie cargó cuánto vale la hora extra,
  // no se estiman con el valor hora normal ni se pagan a cero: quedan afuera y se avisa, que
  // es lo mismo que ya se hace con un concepto sin escala vigente.
  const sinEscala = [];
  const extras = [];
  for (const pago of pagos) {
    const horasExtraDelTramo = redondear(pago.delTramo.horasExtra ?? 0);
    if (!(horasExtraDelTramo > 0)) continue;
    const valorHoraExtra = valorDeLaHoraExtra(pago.tramo.valores);
    const cuando = variosTramos ? ` entre ${pago.tramo.desde} y ${pago.tramo.hasta}` : '';
    if (valorHoraExtra === null) {
      sinEscala.push(`horas extra: hay ${horasExtraDelTramo.toFixed(2)} h anotadas${cuando} y la ficha no tiene cargado el valor de la hora extra`);
      continue;
    }
    extras.push({ pago, horasExtra: horasExtraDelTramo, valor: valorHoraExtra, monto: redondear(horasExtraDelTramo * valorHoraExtra) });
  }
  for (const extra of extras) {
    tramoDeCadaRenglon.push(pagos.indexOf(extra.pago));
    items.push({
      concepto_id: null,
      fecha: extra.pago.tramo.hasta,
      descripcion:
        `valor_hora_extra ${extra.valor.toFixed(2)} × ${extra.horasExtra.toFixed(2)} h` +
        (variosTramos ? ` ${extra.pago.tramo.desde} a ${extra.pago.tramo.hasta}` : ''),
      signo: 'suma',
      unidad: 'horas_extra',
      valor_aplicado: extra.valor,
      monto: extra.monto,
      orden: 1,
    });
  }
  const importeHorasExtra = redondear(extras.reduce((suma, extra) => suma + extra.monto, 0));
  const horasExtra = redondear(total.horasExtra ?? 0);

  const bruto = redondear(montoBase + importeHorasExtra);

  let totalSumas = 0;
  let totalRestas = 0;

  for (const concepto of conceptos) {
    let valorAplicado;
    if (concepto.origen_valor === 'escala_legal') {
      const escala = escalasPorTipo.get(concepto.escala_tipo);
      if (!escala) {
        sinEscala.push(`${concepto.nombre}: no hay una escala «${concepto.escala_tipo}» vigente en ${jurisdiccion} durante todo ${etiqueta}`);
        continue;
      }
      // La escala dice el número y también en qué unidad está. Si no habla de lo mismo que el
      // concepto —un valor en días aplicado como porcentaje, por ejemplo— el importe que
      // saldría no significaría nada, así que no se calcula.
      if (escala.unidad !== concepto.unidad) {
        sinEscala.push(`${concepto.nombre}: la escala «${concepto.escala_tipo}» está en ${escala.unidad} y el concepto en ${concepto.unidad}`);
        continue;
      }
      // Un importe en otra moneda no se convierte: convertirlo obligaría a guardar una
      // cotización y una fecha, y eso es una decisión de la Prestadora, no del sistema.
      // Un porcentaje no es plata y no trae moneda: ahí no hay nada que comparar.
      if (escala.moneda && escala.moneda !== monedaDeLaLiquidacion) {
        sinEscala.push(`${concepto.nombre}: la escala «${concepto.escala_tipo}» está en ${escala.moneda} y la liquidación en ${monedaDeLaLiquidacion}`);
        continue;
      }
      valorAplicado = Number(escala.valor);
    } else {
      // El concepto propio que es plata trae su moneda, y vale lo mismo que con la escala.
      if (concepto.moneda && concepto.moneda !== monedaDeLaLiquidacion) {
        sinEscala.push(`${concepto.nombre}: el concepto está en ${concepto.moneda} y la liquidación en ${monedaDeLaLiquidacion}`);
        continue;
      }
      valorAplicado = Number(concepto.valor);
    }

    let monto;
    if (concepto.unidad === 'porcentaje') monto = (bruto * valorAplicado) / 100;
    else if (concepto.unidad === 'monto_por_hora') monto = (total.horas ?? 0) * valorAplicado;
    else monto = valorAplicado;
    monto = redondear(monto);

    if (concepto.signo === 'resta') totalRestas += monto;
    else totalSumas += monto;

    tramoDeCadaRenglon.push(null);
    items.push({
      concepto_id: concepto.id,
      fecha: hasta,
      // El nombre se copia, no se busca: si mañana la Prestadora le cambia el nombre al
      // concepto, el mes de marzo tiene que seguir diciendo lo que decía en marzo.
      descripcion: concepto.nombre,
      signo: concepto.signo,
      unidad: concepto.unidad,
      valor_aplicado: valorAplicado,
      monto,
      orden: items.length,
    });
  }

  // El orden es la posición en el renglón, no el `orden` del catálogo: dos conceptos pueden
  // tener el mismo número ahí y los renglones quedarían empatados. Con varios tramos hay varios
  // renglones de la base y de horas extra, así que se numera recién al final.
  items.forEach((item, posicion) => {
    item.orden = posicion;
  });

  totalSumas = redondear(totalSumas);
  totalRestas = redondear(totalRestas);

  // La hora extra que va en la cabecera es la del último tramo que la pagó, por la misma razón
  // que la base. Sin horas extra pagadas no hay valor que guardar, y guardar el del Legajo del
  // Asistente diría que se pagó algo que no se pagó.
  const ultimaExtra = extras[extras.length - 1];

  return {
    liquidacion: {
      asistente_id: asistente.id,
      // `periodo` es el día en que el período empieza, y con período mensual eso es el primero
      // del mes, igual que siempre. Los dos bordes van aparte y son los que mandan.
      periodo: desde,
      periodo_desde: desde,
      periodo_hasta: hasta,
      // La moneda va explícita porque es la del Legajo, que puede no ser la de la Prestadora.
      // Los renglones la toman de acá.
      moneda: monedaDeLaLiquidacion,
      relacion_laboral: asistente.relaciones_laborales?.nombre ?? null,
      base_unidad: baseDeLaCabecera.columna,
      base_valor: baseDeLaCabecera.valor,
      horas,
      turnos_guardia_contados: total.turnos_guardia,
      horas_extra: horasExtra,
      valor_hora_extra: importeHorasExtra > 0 && ultimaExtra ? ultimaExtra.valor : null,
      importe_horas_extra: importeHorasExtra,
      bruto,
      total_sumas: totalSumas,
      total_restas: totalRestas,
      neto: redondear(bruto + totalSumas - totalRestas),
    },
    items,
    // De qué tramo salió cada renglón, en el mismo orden que `items`: el número del tramo en
    // `tramos`, o `null` para los conceptos. Va aparte y no adentro de cada renglón porque los
    // renglones se guardan tal cual y la base no tiene dónde ponerlo.
    tramoDeCadaRenglon,
    sinEscala,
  };
}

export const UNIDADES_POR_TURNO = new Set([UNIDADES.HORA, UNIDADES.TURNO_GUARDIA]);

/**
 * Los renglones de la base de un tramo.
 *
 * Por hora o por turno de guardia, uno por cada turno de guardia del detalle, con su fecha. Por
 * hora, el turno que no tiene ninguna hora pagada no lleva renglón. El último renglón se ajusta
 * para que la suma dé exactamente el monto del tramo. Sin detalle, o por semana o por mes, un solo
 * renglón con la fecha del cierre del tramo.
 */
export function renglonesDeUnPago(pago, variosTramos) {
  const cuandoDelTramo = variosTramos ? ` ${pago.tramo.desde} a ${pago.tramo.hasta}` : '';
  const unSoloRenglon = () => [
    {
      concepto_id: null,
      fecha: pago.tramo.hasta,
      descripcion: `${pago.columna} ${pago.valor.toFixed(2)} × ${pago.cuantas.toFixed(2)} ${pago.unidad}${cuandoDelTramo}`,
      signo: 'suma',
      unidad: 'base',
      valor_aplicado: pago.valor,
      monto: pago.monto,
      orden: 0,
    },
  ];
  const detalle = Array.isArray(pago.delTramo?.detalle) ? pago.delTramo.detalle : [];
  if (!UNIDADES_POR_TURNO.has(pago.unidad) || detalle.length === 0 || !(pago.monto > 0)) return unSoloRenglon();

  const porHora = pago.unidad === UNIDADES.HORA;
  const turnos = detalle
    .map((turno) => {
      const cuantas = porHora ? (turno.minutos ?? 0) / 60 : 1;
      return { turno, cuantas, monto: redondear(cuantas * pago.valor) };
    })
    .filter((uno) => !porHora || uno.monto > 0);
  if (turnos.length === 0) return unSoloRenglon();

  const yaPuesto = redondear(turnos.slice(0, -1).reduce((suma, uno) => suma + uno.monto, 0));
  turnos[turnos.length - 1].monto = redondear(pago.monto - yaPuesto);

  return turnos.map(({ turno, cuantas, monto }) => ({
    concepto_id: null,
    fecha: turno.fecha ?? pago.tramo.hasta,
    descripcion: `${pago.columna} ${pago.valor.toFixed(2)} × ${cuantas.toFixed(2)} ${pago.unidad} turno_guardia ${turno.turno_guardia_id ?? ''}`.trim(),
    signo: 'suma',
    unidad: 'base',
    valor_aplicado: pago.valor,
    monto,
    orden: 0,
  }));
}

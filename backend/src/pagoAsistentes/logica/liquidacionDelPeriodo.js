import { bordesDelPeriodo, esPeriodoValido } from '../comun/cuentasDelPeriodo.js';
import { COLUMNA_DEL_VALOR, UNIDADES, unidadDeMedicionDe, valorDeLaUnidad } from '../comun/formaDePago.js';
import { resolverEscalasVigentes } from './escalasLegales.js';
import { unidadDelRenglonDeSuplencia } from './suplencias.js';

/* Las cuentas de la liquidación de un período, sin base de datos adentro.
   ==========================================================================

   Entran datos, sale el resultado. Están aparte de las rutas para que se puedan probar sin
   levantar nada y para que la cuenta se lea de corrido, sin consultas por el medio.

   Lo que depende del producto —cuántas horas se pagan de cada turno de guardia, cuántos minutos
   tenía programados, qué día se paga— ya llega calculado en cada turno: el renglón de horas en
   `renglon` y los minutos programados en `minutos_programados`. Acá sólo se suman. */

// Los turnos de guardia cerrados son los únicos que se pagan: uno programado todavía no pasó y uno
// cancelado no se hizo. Es el mismo criterio que usa la pantalla de pagos.
export const ESTADO_HECHA = 'completada';

// Un mes tiene a lo sumo treinta y un días: el período que cierra el primer día del tramo
// empezó, como mucho, treinta días antes.
export const DIAS_ANTES_DEL_TRAMO = 30;

export const MENSAJE_TRAMO_INVALIDO =
  'Faltan las dos fechas del tramo, en formato AAAA-MM-DD, y la primera no puede ser posterior a la segunda';

/**
 * Las dos fechas que se pidieron, o nada si no sirven.
 *
 * Llegan como `{ desde, hasta }`, en el cuerpo o en la dirección. Un mes escrito `AAAA-MM`
 * sigue valiendo y quiere decir del primero al último día de ese mes.
 */
export function tramoPedido(pedido) {
  const candidato = pedido && typeof pedido === 'object' && 'desde' in pedido
    ? { desde: pedido.desde, hasta: pedido.hasta }
    : pedido && typeof pedido === 'object'
      ? pedido.periodo
      : pedido;
  if (!esPeriodoValido(candidato)) return null;
  const { desde, hasta } = bordesDelPeriodo(candidato);
  return { desde, hasta };
}

/**
 * Si el vínculo de esa persona estaba en pie en algún momento del período que se liquida.
 *
 * Hace falta porque quien cobra por semana cobra los días que estuvo aunque no haya hecho
 * ningún turno de guardia: sin este control, al generar un período anterior a su ingreso le saldría
 * una liquidación de un trabajo que nunca hizo. Las fechas son texto `AAAA-MM-DD`, que se compara
 * igual que un número.
 */
export function vinculoVigenteEnElPeriodo(asistente, periodo) {
  const { desde, hasta } = bordesDelPeriodo(periodo);
  if (asistente.fecha_alta && asistente.fecha_alta > hasta) return false;
  if (asistente.fecha_baja && asistente.fecha_baja < desde) return false;
  return true;
}

/**
 * Cuántos turnos de guardia y cuántas horas hizo cada Asistente.
 *
 * Se cuenta UNA FILA POR TURNO DE GUARDIA, a propósito: un mismo turno de guardia puede atender a
 * varias personas, y al Asistente se le pagan las horas enteras una sola vez, atienda a uno o a
 * cinco. Si se repitiera el turno por cada persona atendida, un turno de ocho horas para dos
 * personas se pagaría como dieciséis.
 *
 * Cada turno llega con su renglón de horas ya calculado (`renglon`): los minutos que se pagan, los
 * minutos de horas extra, si le falta una marca y desde cuándo estaba programado. Las horas extra
 * van aparte porque se pagan a otro valor. Cada renglón queda además en `detalle`, que se guarda
 * con la liquidación para que se pueda ver de dónde salió cada hora.
 */
export function acumularTurnosGuardia(turnos_guardia) {
  const porAsistente = new Map();
  for (const g of turnos_guardia) {
    if (g.estado !== ESTADO_HECHA) continue;
    const acumulado = porAsistente.get(g.asistente_id) || { turnos_guardia: 0, horas: 0, horasExtra: 0, minutos: 0, minutosExtra: 0, detalle: [], sinMarca: 0 };
    const renglon = g.renglon;
    acumulado.turnos_guardia += 1;
    acumulado.minutos += renglon.minutos;
    acumulado.minutosExtra += renglon.minutos_extra;
    acumulado.horas = acumulado.minutos / 60;
    acumulado.horasExtra = acumulado.minutosExtra / 60;
    if (renglon.sin_marca) acumulado.sinMarca += 1;
    acumulado.detalle.push(renglon);
    porAsistente.set(g.asistente_id, acumulado);
  }
  for (const acumulado of porAsistente.values()) {
    acumulado.detalle.sort((a, b) => a.programado_desde.localeCompare(b.programado_desde));
  }
  return porAsistente;
}

/**
 * Qué escala legal rige cada tipo durante todo el período que se liquida.
 *
 * La vigencia la decide `resolverEscalasVigentes`. Acá sólo se le pregunta dos veces, por el
 * primer día y por el último, porque una liquidación no es un hecho de un día. Si las dos
 * respuestas no son la misma fila, la escala cambió en la mitad del período y no hay forma de
 * saber cuál corresponde sin inventar un prorrateo: ese concepto queda afuera y se avisa. Lo mismo
 * si la única fila vigente es de una categoría de convenio: un concepto apunta a un tipo de
 * escala, no a una categoría, y elegirle una sería adivinar.
 */
export function escalasEstablesDelPeriodo(filasEscalas, periodo, jurisdiccion) {
  const { desde, hasta } = bordesDelPeriodo(periodo);
  const alEmpezar = resolverEscalasVigentes(filasEscalas, desde, jurisdiccion);
  const alTerminar = resolverEscalasVigentes(filasEscalas, hasta, jurisdiccion);

  const sinCategoria = (resueltas, tipo) =>
    [...resueltas.values()].find((f) => f.tipo === tipo && !f.categoria) || null;

  const porTipo = new Map();
  for (const fila of alTerminar.values()) {
    if (fila.categoria) continue;
    const alPrincipio = sinCategoria(alEmpezar, fila.tipo);
    if (!alPrincipio || alPrincipio.vigencia_desde !== fila.vigencia_desde) continue;
    porTipo.set(fila.tipo, fila);
  }
  return porTipo;
}

/**
 * Los tramos de la cuenta para los turnos de guardia que se pagan con el valor de suplencia.
 *
 * Un tramo por cada valor distinto, con los turnos que se pagan con él. La hora del turno cubierto
 * se paga entera al valor de suplencia, aunque pase del horario: no hay valor de suplencia para la
 * hora extra, y pagarla al valor de la hora extra común sería mezclar dos acuerdos.
 */
export function tramosDeLasSuplencias(turnosDelPeriodo, conValorDeSuplencia, asistenteId, periodo) {
  const grupos = new Map();
  for (const g of turnosDelPeriodo) {
    const valores = conValorDeSuplencia.get(g.id);
    if (!valores) continue;
    const llave = JSON.stringify(valores);
    if (!grupos.has(llave)) grupos.set(llave, { valores, turnos: [] });
    grupos.get(llave).turnos.push(g);
  }
  const tramos = [];
  for (const { valores, turnos } of grupos.values()) {
    const acumulado = acumularTurnosGuardia(turnos).get(asistenteId);
    if (!acumulado) continue;
    const minutos = acumulado.minutos + acumulado.minutosExtra;
    tramos.push({
      desde: periodo.desde,
      hasta: periodo.hasta,
      valores,
      acumulado: {
        ...acumulado,
        minutos,
        minutosExtra: 0,
        horas: minutos / 60,
        horasExtra: 0,
        // Cada turno lleva también sus minutos de más, igual que el total: así el renglón de cada
        // turno de guardia suma lo mismo que el tramo.
        detalle: acumulado.detalle.map((renglon) => ({ ...renglon, minutos: renglon.minutos + renglon.minutos_extra, minutos_extra: 0 })),
      },
    });
  }
  return tramos;
}

/**
 * Les pone a los renglones de los turnos pagados con el valor de suplencia su unidad y su frase.
 *
 * Los tramos de suplencia van delante en `tramos`, así que son los primeros `tramosDeSuplencia.length`.
 * La cuenta dice de qué tramo salió cada renglón, y cada renglón de la base de uno de esos tramos
 * —uno por turno de guardia— se rotula como suplencia. La cabecera guarda el valor de la base del
 * Legajo, nunca el de la suplencia.
 *
 * `rotulos` trae las dos frases ya escritas en el idioma de la Prestadora: `porHora` y `porTurno`.
 */
export function rotularLasSuplencias(calculada, tramosDeSuplencia, tramosReales, rotulos) {
  if (tramosDeSuplencia.length === 0) return calculada;
  const deCadaRenglon = calculada.tramoDeCadaRenglon ?? [];
  const items = calculada.items.map((item, posicion) => {
    const indice = deCadaRenglon[posicion];
    if (item.unidad !== 'base' || indice === null || indice === undefined || indice >= tramosDeSuplencia.length) return { ...item };
    const tramo = tramosDeSuplencia[indice];
    return {
      ...item,
      unidad: unidadDelRenglonDeSuplencia(tramo.valores),
      descripcion: tramo.valores.unidad_medicion === UNIDADES.HORA ? rotulos.porHora : rotulos.porTurno,
    };
  });
  let liquidacion = calculada.liquidacion;
  if (!items.some((item) => item.unidad === 'base') && tramosReales.length > 0) {
    const ultimo = tramosReales[tramosReales.length - 1].valores;
    const unidad = unidadDeMedicionDe(ultimo);
    liquidacion = { ...liquidacion, base_unidad: COLUMNA_DEL_VALOR[unidad], base_valor: valorDeLaUnidad(ultimo, unidad) };
  }
  return { ...calculada, items, liquidacion };
}

// ---------------------------------------------------------------------------------------
// El catálogo de conceptos
// ---------------------------------------------------------------------------------------

const SIGNOS = ['suma', 'resta'];
const UNIDADES_CONCEPTO = ['monto_fijo_mensual', 'porcentaje', 'monto_por_hora'];
const ORIGENES_VALOR = ['propio', 'escala_legal'];

/**
 * Qué le falta o qué está mal en un concepto que llega de afuera.
 *
 * La base tiene las mismas reglas escritas como restricciones y no dependemos de esto para
 * que se cumplan; esto existe para contestar con una frase entendible en vez de con el
 * mensaje crudo de la base.
 */
export function loQueEstaMalEnElConcepto(cuerpo) {
  if (!cuerpo.nombre || !String(cuerpo.nombre).trim()) return 'El concepto necesita un nombre';
  if (!SIGNOS.includes(cuerpo.signo)) return 'El concepto tiene que sumar o restar';
  if (!UNIDADES_CONCEPTO.includes(cuerpo.unidad)) return 'La unidad del concepto no es una de las previstas';
  if (!ORIGENES_VALOR.includes(cuerpo.origen_valor)) return 'El valor del concepto sale de la Prestadora o de una escala legal';
  if (cuerpo.origen_valor === 'propio' && (cuerpo.valor === null || cuerpo.valor === undefined || Number.isNaN(Number(cuerpo.valor)))) {
    return 'Un concepto propio de la Prestadora necesita su valor';
  }
  if (cuerpo.origen_valor === 'escala_legal' && (!cuerpo.escala_tipo || !String(cuerpo.escala_tipo).trim())) {
    return 'Un concepto que sale de una escala legal necesita decir de qué escala';
  }
  return null;
}

/**
 * Los campos de un concepto, tal como se guardan.
 *
 * La moneda no se recibe nunca de afuera: la completa la base con la de la Prestadora, y sólo
 * cuando el concepto es plata propia. Un porcentaje no lleva moneda y uno que sale de una escala
 * la trae de la escala, así que en esos dos casos tiene que quedar en nulo o la fila no entra.
 */
export function camposDelConcepto(cuerpo) {
  const esPropio = cuerpo.origen_valor === 'propio';
  return {
    nombre: String(cuerpo.nombre).trim(),
    signo: cuerpo.signo,
    unidad: cuerpo.unidad,
    origen_valor: cuerpo.origen_valor,
    valor: esPropio ? Number(cuerpo.valor) : null,
    escala_tipo: esPropio ? null : String(cuerpo.escala_tipo).trim(),
    activo: cuerpo.activo ?? true,
    orden: cuerpo.orden ?? 100,
  };
}

// ---------------------------------------------------------------------------------------
// Leer de a páginas
// ---------------------------------------------------------------------------------------

// La base corta cualquier respuesta a mil filas. Un mes de guardias de una Prestadora mediana pasa
// ese número sin esfuerzo, y la liquidación que saliera de una lista cortada pagaría de menos sin
// que nadie se entere. Se pide de a mil hasta que no venga más nada.
const TAMANO_PAGINA = 1000;

export async function traerPaginado(armarConsulta) {
  const todas = [];
  for (let desde = 0; ; desde += TAMANO_PAGINA) {
    const { data, error } = await armarConsulta().range(desde, desde + TAMANO_PAGINA - 1);
    if (error) throw new Error(error.message);
    todas.push(...(data || []));
    if (!data || data.length < TAMANO_PAGINA) return todas;
  }
}

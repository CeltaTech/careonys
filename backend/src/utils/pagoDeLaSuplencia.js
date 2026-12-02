/* El pago de las suplencias: qué turnos de guardia cubrió otro Asistente y cuánto vale cada uno
   ==========================================================================

   QUÉ ES UNA SUPLENCIA ACÁ. Un turno de guardia que le tocaba a un titular y terminó haciendo otro
   Asistente, el suplente. El turno queda a nombre del suplente (`cubrirTurnoGuardia.js`), así que
   el titular se reconoce por la constancia que quedó escrita aparte. Hay dos constancias posibles:
     - la reasignación por no llegada, en `auditoria_reasignaciones_por_emergencia`, que guarda al
       titular en `asistente_anterior_id`;
     - la cobertura de una ausencia, en `turnos_guardia_cobertura`, que guarda al titular en
       `asistente_titular_id` y apunta a la ausencia directo o a través de su cobertura.
   Si un turno pasó de mano más de una vez, el titular es el de la primera constancia.

   QUÉ SE HACE CON ELLA. Tres cosas, que decide la Prestadora en su configuración y el Legajo:
     - descontarle al titular, sólo si no llegó o si faltó sin justificar, y nunca si una ausencia
       justificada tapa ese día;
     - darle un adicional al suplente, por cualquier camino y cualquier tipo de ausencia;
     - pagarle al suplente el turno con el valor de suplencia de su Legajo, si lo tiene cargado y
       vigente ese día. En ese caso no recibe además el adicional.

   Son funciones sin base de datos: entran datos y sale el resultado. */

import { ausenciaQueTapa, ultimoDiaDelTurnoGuardia } from './ausenciaQueTapa.js';
import { COLUMNA_DEL_VALOR, UNIDADES, unidadDeMedicionDe, valorDeLaUnidad } from './formaDePago.js';

/** Las ausencias que tienen justificación: con una de éstas, al titular no se le descuenta nada. */
export const AUSENCIAS_JUSTIFICADAS = ['enfermedad_inculpable', 'accidente_inculpable', 'otra_licencia'];

/** La única ausencia que da lugar al descuento al titular. */
export const AUSENCIA_NO_JUSTIFICADA = 'ausencia_no_justificada';

export const MODOS = { SUMA_FIJA: 'suma_fija', PORCENTAJE: 'porcentaje' };

/** Las unidades con que se guardan los renglones nuevos. Son nombres guardados: no se renombran. */
export const UNIDAD_POR_TURNO_GUARDIA = 'monto_por_turno_guardia';
export const UNIDAD_POR_HORA = 'monto_por_hora';
export const UNIDAD_PORCENTAJE = 'porcentaje';

const ESTADO_HECHA = 'completada';
const lista = (x) => (Array.isArray(x) ? x : []);
const redondear = (n) => Math.round(n * 100) / 100;

/**
 * Los turnos de guardia completados que hizo un suplente en lugar de su titular.
 *
 * Devuelve `[{ turno, titularId, suplenteId, penaliza }]`. `penaliza` dice si el caso es de los
 * que admiten descuento al titular: la no llegada, o una ausencia no justificada, y en ninguno de
 * los dos si una ausencia justificada del titular tapa el turno.
 *
 * @param {object} datos
 * @param {object[]} datos.turnos_guardia  los turnos, con `id`, `fecha`, `estado`, `asistente_id` y su horario
 * @param {object[]} datos.reasignaciones  filas de la reasignación por no llegada
 * @param {object[]} datos.coberturas  filas de la cobertura de un turno de guardia
 * @param {Map<string, object>} [datos.coberturasDeAusencia]  por id, con su `ausencia_id`
 * @param {Map<string, object>} [datos.ausenciasPorId]  por id, con su `tipo`
 * @param {object[]} [datos.ausenciasJustificadas]  las de los titulares, con sus fechas
 */
export function turnosCubiertos({ turnos_guardia, reasignaciones, coberturas, coberturasDeAusencia = new Map(), ausenciasPorId = new Map(), ausenciasJustificadas = [] }) {
  const constancias = new Map();
  const anotar = (turnoId, constancia) => {
    if (!turnoId) return;
    if (!constancias.has(turnoId)) constancias.set(turnoId, []);
    constancias.get(turnoId).push(constancia);
  };
  for (const r of lista(reasignaciones)) {
    anotar(r.turno_guardia_id, { cuando: r.created_at ?? '', titularId: r.asistente_anterior_id, porNoLlegada: true, ausenciaId: null });
  }
  for (const c of lista(coberturas)) {
    const ausenciaId = c.ausencia_id ?? coberturasDeAusencia.get(c.cobertura_de_ausencia_id)?.ausencia_id ?? null;
    anotar(c.turno_guardia_original_id, { cuando: c.created_at ?? '', titularId: c.asistente_titular_id, porNoLlegada: false, ausenciaId });
  }

  const cubiertos = [];
  for (const turno of lista(turnos_guardia)) {
    if (turno.estado !== ESTADO_HECHA) continue;
    const suyas = constancias.get(turno.id);
    if (!suyas) continue;
    const primera = [...suyas].sort((a, b) => String(a.cuando).localeCompare(String(b.cuando)))[0];
    const titularId = primera.titularId;
    const suplenteId = turno.asistente_id;
    if (!titularId || !suplenteId || titularId === suplenteId) continue;

    let penaliza = primera.porNoLlegada || ausenciasPorId.get(primera.ausenciaId)?.tipo === AUSENCIA_NO_JUSTIFICADA;
    if (penaliza && ausenciaQueTapa(titularId, ausenciasJustificadas, turno.fecha, ultimoDiaDelTurnoGuardia(turno))) {
      penaliza = false;
    }
    cubiertos.push({ turno, titularId, suplenteId, penaliza });
  }
  return cubiertos;
}

/**
 * Cuánto vale un turno de guardia para el Asistente de esa fila del Legajo, o `null` si no se sabe.
 *
 * Quien cobra por turno de guardia, su valor por turno. Quien cobra por hora, su valor por hora por
 * las horas programadas del turno. Quien cobra por semana o por mes no tiene un valor del turno en
 * su unidad: se usa su valor por turno de guardia si lo tiene cargado, y si no, su valor por hora
 * por las horas programadas. Sin ninguno de los dos no se inventa un número.
 */
export function valorDelTurno(fila, minutosProgramados) {
  if (!fila) return null;
  const unidad = unidadDeMedicionDe(fila);
  const porTurno = valorDeLaUnidad(fila, UNIDADES.TURNO_GUARDIA);
  const porHora = valorDeLaUnidad(fila, UNIDADES.HORA);
  const porLasHoras = porHora === null ? null : (porHora * (minutosProgramados ?? 0)) / 60;
  if (unidad === UNIDADES.TURNO_GUARDIA) return porTurno;
  if (unidad === UNIDADES.HORA) return porLasHoras;
  return porTurno ?? porLasHoras;
}

/**
 * El renglón de un descuento o de un adicional por un turno, sin la descripción.
 *
 * Devuelve `{ unidad, valor_aplicado, monto }`, `{ problema: 'otra_moneda' }` cuando la suma fija o
 * el valor del turno no están en la moneda de la liquidación, `{ problema: 'sin_valor' }` cuando el
 * porcentaje no tiene sobre qué calcularse, o `null` cuando no hay nada que aplicar.
 *
 * @param {object} regla  `{ modo, valor, moneda }` de la configuración
 * @param {object|null} fila  la fila del Legajo de quien da el valor del turno, en el día del turno
 */
export function importeDeLaSuplencia(regla, { fila, minutosProgramados, monedaDeLaLiquidacion }) {
  const valor = Number(regla?.valor);
  if (!regla?.modo || !(valor > 0)) return null;
  if (regla.modo === MODOS.SUMA_FIJA) {
    if (regla.moneda && monedaDeLaLiquidacion && regla.moneda !== monedaDeLaLiquidacion) return { problema: 'otra_moneda' };
    return { unidad: UNIDAD_POR_TURNO_GUARDIA, valor_aplicado: valor, monto: redondear(valor) };
  }
  if (regla.modo === MODOS.PORCENTAJE) {
    const delTurno = valorDelTurno(fila, minutosProgramados);
    if (delTurno === null) return { problema: 'sin_valor' };
    if (fila?.moneda && monedaDeLaLiquidacion && fila.moneda !== monedaDeLaLiquidacion) return { problema: 'otra_moneda' };
    const monto = redondear((delTurno * valor) / 100);
    if (!(monto > 0)) return null;
    return { unidad: UNIDAD_PORCENTAJE, valor_aplicado: valor, monto };
  }
  return null;
}

/** La regla de un lado de la configuración, o `null` si está apagada. */
export function reglaEncendida(configuracion, prefijo) {
  if (!configuracion?.[`${prefijo}_activa`]) return null;
  return {
    modo: configuracion[`${prefijo}_modo`] ?? null,
    valor: configuracion[`${prefijo}_valor`] ?? null,
    moneda: configuracion[`${prefijo}_moneda`] ?? null,
  };
}

/** El valor de suplencia de esa fila del Legajo, o `null` si no lo tiene cargado. */
export function valorDeSuplencia(fila) {
  const crudo = fila?.valor_suplencia;
  if (crudo === null || crudo === undefined || crudo === '') return null;
  const numero = Number(crudo);
  return Number.isFinite(numero) && numero > 0 ? numero : null;
}

/**
 * Los valores con que se paga, con el valor de suplencia, un grupo de turnos cubiertos.
 *
 * Quien cobra por hora cobra cada hora del turno cubierto al valor de suplencia. Quien cobra por
 * turno de guardia cobra el turno cubierto al valor de suplencia.
 *
 * DECISIÓN: quien cobra por semana o por mes no cobra por turno, y su monto fijo no cambia porque
 * haga un turno de más. El turno cubierto se le paga aparte, y el valor de suplencia de su Legajo
 * se toma como valor por turno de guardia. Es la única lectura que no le paga el turno dos veces
 * ni se lo deja sin pagar.
 *
 * Devuelve la forma de una fila del Legajo, que es la que entiende la cuenta de la liquidación.
 */
export function valoresDeLaSuplencia(fila) {
  const valor = valorDeSuplencia(fila);
  if (valor === null) return null;
  const unidad = unidadDeMedicionDe(fila) === UNIDADES.HORA ? UNIDADES.HORA : UNIDADES.TURNO_GUARDIA;
  return {
    unidad_medicion: unidad,
    [COLUMNA_DEL_VALOR[unidad]]: valor,
    valor_hora_extra: null,
    moneda: fila.moneda ?? null,
  };
}

/** La unidad del renglón de los turnos pagados con el valor de suplencia. */
export function unidadDelRenglonDeSuplencia(valores) {
  return valores?.unidad_medicion === UNIDADES.HORA ? UNIDAD_POR_HORA : UNIDAD_POR_TURNO_GUARDIA;
}

/**
 * Suma a una liquidación ya calculada los renglones de descuento y de adicional, y rehace sus
 * totales. Los renglones nuevos van al final, y el orden se vuelve a numerar por posición.
 */
export function sumarRenglones(calculada, renglones) {
  if (!renglones.length) return calculada;
  const items = [...calculada.items, ...renglones];
  items.forEach((item, posicion) => {
    item.orden = posicion;
  });
  let totalSumas = Number(calculada.liquidacion.total_sumas) || 0;
  let totalRestas = Number(calculada.liquidacion.total_restas) || 0;
  for (const renglon of renglones) {
    if (renglon.signo === 'resta') totalRestas += renglon.monto;
    else totalSumas += renglon.monto;
  }
  totalSumas = redondear(totalSumas);
  totalRestas = redondear(totalRestas);
  return {
    ...calculada,
    items,
    liquidacion: {
      ...calculada.liquidacion,
      total_sumas: totalSumas,
      total_restas: totalRestas,
      neto: redondear(Number(calculada.liquidacion.bruto) + totalSumas - totalRestas),
    },
  };
}

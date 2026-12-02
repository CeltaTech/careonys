// ---------------------------------------------------------------------------
// reglaDePago.js — cómo cuenta cada Prestadora las horas que le paga a un Asistente
//
// Es la regla de pago: si el monto fijo se prorratea, y cómo se cuentan las horas de un turno de
// guardia contra las marcas de llegada y de cierre. Lo que viene de fábrica está acá, y cada
// Prestadora corre encima sólo lo que decide distinto.
//
// NO IMPORTA NADA A PROPÓSITO. El original vive en el Panel y el backend usa una copia generada
// (ver `scripts/copias_entre_apps.mjs`).
// ---------------------------------------------------------------------------

/**
 * Lo que cada Prestadora puede correr, y con qué arranca.
 *
 * Prorratear quiere decir que a quien cobra un monto fijo, el mes en que entra o se va se le
 * paga la parte de los días que estuvo. Viene puesto porque es lo corriente en una
 * liquidación, y se puede apagar.
 *
 * Las otras tres dicen cómo se cuentan las horas de un turno de guardia contra sus marcas:
 *   - pagar_llegada_anticipada: el tiempo entre la llegada y el inicio programado, cuando llega
 *     antes, se paga como horas extra. De fábrica no se paga: nadie pidió ese tiempo.
 *   - descontar_llegada_tarde_y_salida_anticipada: llegar tarde o irse antes descuenta ese
 *     tiempo. Apagada, con las dos marcas se pagan como horas normales las programadas enteras.
 *   - pagar_tiempo_despues_del_fin: el tiempo entre el fin programado y el cierre se paga como
 *     horas extra. Apagada, no se cuenta.
 */
export const REGLA_DE_PAGO = {
  prorratear_monto_fijo: true,
  pagar_llegada_anticipada: false,
  descontar_llegada_tarde_y_salida_anticipada: true,
  pagar_tiempo_despues_del_fin: true,
};

export const REGLA_DE_PAGO_QUE_SE_PUEDE_TOCAR = {
  prorratear_monto_fijo: { tipo: 'booleano' },
  pagar_llegada_anticipada: { tipo: 'booleano' },
  descontar_llegada_tarde_y_salida_anticipada: { tipo: 'booleano' },
  pagar_tiempo_despues_del_fin: { tipo: 'booleano' },
};

/** La regla que rige, que es la de fábrica con lo que esta Prestadora haya corrido encima. */
export function reglaDePagoDe(corrida) {
  const regla = { ...REGLA_DE_PAGO };
  for (const clave of Object.keys(REGLA_DE_PAGO)) {
    const valor = corrida?.[clave];
    if (typeof valor === 'boolean') regla[clave] = valor;
  }
  return regla;
}

/** Avisa qué valor está mal antes de guardarlo, con la clave para poder nombrarlo. */
export function revisarReglaDePago(corrida) {
  for (const [clave, valor] of Object.entries(corrida ?? {})) {
    const borde = REGLA_DE_PAGO_QUE_SE_PUEDE_TOCAR[clave];
    if (!borde) return { ok: false, clave };
    if (borde.tipo === 'booleano' && typeof valor !== 'boolean') return { ok: false, clave };
  }
  return { ok: true };
}

/**
 * Sólo lo que difiere de fábrica.
 *
 * Guardar lo que coincide con fábrica congelaría a esa Prestadora el día que el valor de
 * fábrica cambie: quedaría con el viejo sin haber decidido nada.
 */
export function soloLoQueCorreDelPago(regla) {
  const corridos = {};
  for (const [clave, valor] of Object.entries(regla ?? {})) {
    if (!(clave in REGLA_DE_PAGO)) continue;
    if (valor !== REGLA_DE_PAGO[clave]) corridos[clave] = valor;
  }
  return corridos;
}

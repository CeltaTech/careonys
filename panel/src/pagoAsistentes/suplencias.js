/* Lo que se paga cuando un suplente cubre el turno de guardia de un titular.
   ==========================================================================

   Dos decisiones de cada Prestadora, independientes entre sí:
   · Descontar al titular: si falta y otro cubre su turno de guardia, se le descuenta del pago una
     suma fija o un porcentaje del valor de ese turno. Apagada, no se descuenta nada.
   · Pagar un adicional al suplente: por cada turno de guardia cubierto recibe una suma fija o un
     porcentaje del valor del turno. Apagada, cobra sólo el turno. Si el Legajo del suplente tiene
     cargado un valor por suplencia, cobra con ese valor y no recibe este adicional.

   Las dos viven en la configuración del pago a los Asistentes, con el mismo molde de campos:
   `<prefijo>_activa`, `<prefijo>_modo`, `<prefijo>_valor` y `<prefijo>_moneda`. Cada cambio se
   guarda solo, de a un campo. */

/** El camino del backend de la pieza que lee estas dos decisiones y las guarda de a un campo por vez. */
export const RUTA_DEL_PAGO_DE_LAS_SUPLENCIAS = '/suplencias';

/** Identificadores guardados del modo: no se renombran nunca. */
export const MODOS_DEL_IMPORTE = Object.freeze(['suma_fija', 'porcentaje']);

/** Las dos decisiones. `advertencia` es la función del documento legal que se consulta al encender. */
export const PAGOS_DE_LA_SUPLENCIA = Object.freeze([
  Object.freeze({ prefijo: 'penalizar_titular', advertencia: 'penalizacion_inasistencias' }),
  Object.freeze({ prefijo: 'compensar_suplente', advertencia: null }),
]);

/* Un importe en cero no descuenta ni paga nada: para eso está el interruptor. Un porcentaje no
   pasa del valor entero del turno de guardia. La suma fija no tiene tope. */
const BORDES_DEL_IMPORTE = Object.freeze({
  suma_fija: Object.freeze({ minimo: 0.01, maximo: Number.MAX_SAFE_INTEGER }),
  porcentaje: Object.freeze({ minimo: 0.01, maximo: 100 }),
});

/** Entre qué números se puede cargar el importe de ese modo. Sin modo, no hay casillero. */
export function bordesDelImporte(modo) {
  return BORDES_DEL_IMPORTE[modo] ?? null;
}

/** Lo que está guardado de una de las dos decisiones, leído de la configuración. */
export function pagoDeLaSuplencia(configuracion, prefijo) {
  const modo = configuracion?.[`${prefijo}_modo`];
  const valor = configuracion?.[`${prefijo}_valor`];
  return {
    activa: configuracion?.[`${prefijo}_activa`] === true,
    modo: MODOS_DEL_IMPORTE.includes(modo) ? modo : null,
    valor: valor === null || valor === undefined ? null : Number(valor),
    moneda: configuracion?.[`${prefijo}_moneda`] ?? null,
  };
}

/**
 * Si la decisión tiene todo lo que hace falta para encenderse: la forma de cálculo y el importe.
 * La base no deja encender una a la que le falte cualquiera de los dos.
 */
export function pagoCompleto(pago) {
  return Boolean(pago?.modo) && pago?.valor !== null && pago?.valor !== undefined;
}

/** El cuerpo que se manda al encender o apagar una de las dos decisiones. */
export function cuerpoDelEncendido(prefijo, activa) {
  return { [`${prefijo}_activa`]: activa === true };
}

/**
 * El cuerpo que se manda al cargar el importe. La forma de cálculo viaja siempre con él: un importe
 * sin su forma no dice nada, y cambiar la forma sin cambiar el importe haría que 5000 pesos pasen a
 * querer decir 5000 por ciento. Con `encender`, la decisión se enciende en el mismo envío: es la
 * persona que encendió el interruptor y recién ahora completó lo que faltaba.
 */
export function cuerpoDelImporte(prefijo, { modo, valor, encender = false }) {
  if (!MODOS_DEL_IMPORTE.includes(modo)) throw new Error(`modo desconocido: ${modo}`);
  const numero = Number(valor);
  const bordes = bordesDelImporte(modo);
  if (valor === '' || valor === null || !Number.isFinite(numero) || numero < bordes.minimo || numero > bordes.maximo) {
    throw new Error(`importe fuera de lugar: ${valor}`);
  }
  return {
    [`${prefijo}_modo`]: modo,
    [`${prefijo}_valor`]: numero,
    ...(encender && { [`${prefijo}_activa`]: true }),
  };
}

/** Los ocho campos que devuelve la lectura de las dos decisiones. */
const CAMPOS_DE_LAS_SUPLENCIAS = PAGOS_DE_LA_SUPLENCIA.flatMap(({ prefijo }) =>
  ['activa', 'modo', 'valor', 'moneda'].map((campo) => `${prefijo}_${campo}`),
);

/**
 * Los ocho campos de la respuesta del backend, vengan sueltos o dentro de un objeto con nombre.
 * Lo que no llegó queda sin valor, y la pantalla muestra la decisión apagada.
 */
export function camposDeLasSuplencias(respuesta) {
  const tieneAlguno = (objeto) => objeto && typeof objeto === 'object' && CAMPOS_DE_LAS_SUPLENCIAS.some((c) => c in objeto);
  const origen = tieneAlguno(respuesta)
    ? respuesta
    : (Object.values(respuesta ?? {}).find(tieneAlguno) ?? {});
  return Object.fromEntries(CAMPOS_DE_LAS_SUPLENCIAS.map((campo) => [campo, origen[campo] ?? null]));
}

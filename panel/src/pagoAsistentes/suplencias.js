/* Lo que se paga cuando un suplente cubre el turno de guardia de un titular.
   ==========================================================================

   Tres decisiones de cada Prestadora, independientes entre sí:
   · Descontar al titular: si falta y otro cubre su turno de guardia, se le descuenta del pago una
     suma fija o un porcentaje del valor de ese turno. Apagada, no se descuenta nada.
   · Pagar un adicional al suplente: por cada turno de guardia cubierto recibe una suma fija o un
     porcentaje del valor del turno. Apagada, cobra sólo el turno. Si el Legajo del suplente tiene
     cargado un valor por suplencia, cobra con ese valor y no recibe este adicional.
   · Pagar un adicional al reemplazo cancelado: llegó a cubrir una ausencia, llegó también el
     Asistente que faltaba y el Coordinador decidió que se quede ese otro. Por el turno de guardia
     que se le canceló recibe una suma fija o un porcentaje de su valor. Apagada, no cobra nada.

   Las tres viven en la configuración del pago a los Asistentes, con el mismo molde de campos:
   `<prefijo>_activa`, `<prefijo>_modo`, `<prefijo>_valor` y `<prefijo>_moneda`. Cada cambio se
   guarda solo, de a un campo.

   El descuento al titular lleva además su propia opción: si alcanza también al titular que avisó
   que llegaba tarde y no llegó a tiempo. Encendida de fábrica: el descuento alcanza a los dos. */

/** El camino del backend de la pieza que lee estas tres decisiones y las guarda de a un campo por vez. */
export const RUTA_DEL_PAGO_DE_LAS_SUPLENCIAS = '/suplencias';

/** Identificadores guardados del modo: no se renombran nunca. */
export const MODOS_DEL_IMPORTE = Object.freeze(['suma_fija', 'porcentaje']);

/** Las tres decisiones. `advertencia` es la función del documento legal que se consulta al encender. */
export const PAGOS_DE_LA_SUPLENCIA = Object.freeze([
  Object.freeze({ prefijo: 'penalizar_titular', advertencia: 'penalizacion_inasistencias' }),
  Object.freeze({ prefijo: 'compensar_suplente', advertencia: null }),
  Object.freeze({ prefijo: 'compensar_reemplazo_cancelado', advertencia: null }),
]);

/** La opción de descontar también al titular que avisó su demora. Nombre guardado: no se renombra. */
export const CAMPO_DEL_TITULAR_QUE_AVISO = 'penalizar_titular_que_aviso';

/** Si el descuento alcanza también al titular que avisó su demora. Sin dato guardado, sí. */
export function descuentaAlQueAviso(configuracion) {
  return configuracion?.[CAMPO_DEL_TITULAR_QUE_AVISO] !== false;
}

/** El cuerpo que se manda al tocar esa opción. */
export function cuerpoDelTitularQueAviso(descontar) {
  return { [CAMPO_DEL_TITULAR_QUE_AVISO]: descontar === true };
}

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

/** Lo que está guardado de una de las tres decisiones, leído de la configuración. */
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

/** El cuerpo que se manda al encender o apagar una de las tres decisiones. */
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

/** Los trece campos que devuelve la lectura: los doce de las tres decisiones y la opción del titular que avisó. */
const CAMPOS_DE_LAS_SUPLENCIAS = [
  ...PAGOS_DE_LA_SUPLENCIA.flatMap(({ prefijo }) => ['activa', 'modo', 'valor', 'moneda'].map((campo) => `${prefijo}_${campo}`)),
  CAMPO_DEL_TITULAR_QUE_AVISO,
];

/**
 * Los trece campos de la respuesta del backend, vengan sueltos o dentro de un objeto con nombre.
 * Lo que no llegó queda sin valor, y la pantalla muestra la decisión apagada.
 */
export function camposDeLasSuplencias(respuesta) {
  const tieneAlguno = (objeto) => objeto && typeof objeto === 'object' && CAMPOS_DE_LAS_SUPLENCIAS.some((c) => c in objeto);
  const origen = tieneAlguno(respuesta)
    ? respuesta
    : (Object.values(respuesta ?? {}).find(tieneAlguno) ?? {});
  return Object.fromEntries(CAMPOS_DE_LAS_SUPLENCIAS.map((campo) => [campo, origen[campo] ?? null]));
}

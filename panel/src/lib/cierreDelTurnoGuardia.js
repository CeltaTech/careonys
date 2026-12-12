// El cierre de un turno de guardia desde el Panel: lo que comparten el cierre a mano y la
// autorización de una salida.
//
// Los dos piden la hora de salida en el mismo casillero, y la base la valida en un solo lugar con
// tres límites: no antes de la llegada del turno, no después del momento en que se registra y no
// después de la llegada del turno siguiente del mismo Paciente. Cuando la base rechaza la hora, el
// texto va al pie del casillero de la hora, no a una franja suelta.

/** Los motivos con los que la base rechaza la hora de salida. */
export const MOTIVOS_DE_LA_HORA = [
  'hora_de_salida_obligatoria',
  'hora_de_salida_futura',
  'hora_de_salida_anterior_a_la_llegada',
  'hora_de_salida_posterior_al_relevo',
];

/**
 * El texto para el pie del casillero de la hora, si el error es de la hora. `null` si es otro
 * error, que va a la franja de la ventana.
 */
export function errorDeLaHora(error, t) {
  const motivo = error && typeof error === 'object' ? String(error.motivo ?? '') : '';
  if (!MOTIVOS_DE_LA_HORA.includes(motivo)) return null;
  return t?.cierre_turno_guardia?.errores_hora?.[motivo] ?? null;
}

/**
 * La hora de salida que se propone al cerrar a mano: la última vez que se supo que el Asistente
 * estaba en la casa. Es la más tardía entre la llegada, la última ubicación recibida y las
 * comprobaciones de presencia hechas. Nunca después de `ahora`. `null` si no hay ninguna.
 */
export function horaPropuestaDeSalida(turno_guardia, comprobaciones = [], ahora = new Date()) {
  const momentos = [
    turno_guardia?.checkin_at,
    turno_guardia?.ubicacion_actual_at,
    ...(comprobaciones ?? []).map((c) => c?.comprobada_en),
  ]
    .filter(Boolean)
    .map((valor) => new Date(valor))
    .filter((fecha) => !Number.isNaN(fecha.getTime()) && fecha <= ahora);
  if (momentos.length === 0) return null;
  return new Date(Math.max(...momentos.map((fecha) => fecha.getTime())));
}

/** Los motivos que se ofrecen para elegir: los que escribe la base solos quedan afuera. */
export function motivosQueSeEligen(filas) {
  return (filas ?? []).filter((fila) => !fila.lo_escribe_el_sistema);
}

/** El nombre visible de un motivo: el del producto, traducido por su clave; el de la Prestadora, tal cual. */
export function nombreDelMotivoDeSalida(motivo, t) {
  if (!motivo) return '';
  const delProducto = motivo.clave ? t?.cierre_turno_guardia?.motivos?.[motivo.clave] : null;
  return delProducto ?? motivo.nombre ?? '';
}

/**
 * Qué falta para poder cerrar. Devuelve un objeto con un texto por casillero que falta; vacío si
 * está todo. Se muestra recién al apretar el botón.
 */
export function revisarCierre({ motivo, detalle, hora }, t) {
  const textos = t?.cierre_turno_guardia ?? {};
  const faltan = {};
  if (!motivo) faltan.motivo = textos.falta_motivo;
  if (motivo?.pide_detalle && !String(detalle ?? '').trim()) faltan.detalle = textos.falta_detalle;
  if (!hora) faltan.hora = textos.errores_hora?.hora_de_salida_obligatoria;
  return faltan;
}

/** La clave del motivo con que el Coordinador registra que cubrió el turno en persona. */
export const LO_CUBRIO_EL_COORDINADOR = 'lo_cubrio_el_coordinador';

// Los motivos con que el Coordinador autoriza la salida desde el Panel: la registra en el
// momento, así que la hora que se propone es la de ese momento. El cierre por olvido, en cambio,
// propone la última vez que se supo que el Asistente estaba en la casa.
const MOTIVOS_QUE_AUTORIZAN = new Set([
  LO_CUBRIO_EL_COORDINADOR,
  'fallo_el_telefono_del_asistente',
  'fallo_la_ubicacion_del_asistente',
]);

/** Si el motivo autoriza la salida en el momento en que se registra. */
export function autorizaLaSalida(motivo) {
  return Boolean(motivo?.clave) && MOTIVOS_QUE_AUTORIZAN.has(motivo.clave);
}

/**
 * La hora que se propone según el motivo: la del momento para la autorización, la última
 * presencia del Asistente para el cierre por olvido y los demás motivos.
 */
export function horaPropuestaSegunElMotivo(motivo, turno_guardia, comprobaciones = [], ahora = new Date()) {
  if (autorizaLaSalida(motivo)) return ahora;
  return horaPropuestaDeSalida(turno_guardia, comprobaciones, ahora);
}

/** El motivo de la lista de la Prestadora que tiene esa clave, o `null` si no lo tiene activo. */
export function motivoPorClave(filas, clave) {
  return (filas ?? []).find((fila) => fila?.clave === clave) ?? null;
}

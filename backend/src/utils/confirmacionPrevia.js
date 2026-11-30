// El Asistente confirma que va al turno de guardia.
//
// La Prestadora fija cuántos minutos antes del inicio tiene que estar la confirmación. Con ese
// número salen las dos fechas de este archivo, y ningún otro lugar las vuelve a calcular:
//
//   1. EL AVISO AL TELÉFONO, que le pide al Asistente que confirme. Sale una sola vez, cuando falta
//      el doble del plazo para el inicio. Así el Asistente tiene tanto tiempo para confirmar como
//      el plazo mismo, antes de que el Coordinador se entere.
//   2. LA ALERTA TEMPRANA AL COORDINADOR, cuando llega el plazo y el Asistente no confirmó. Se mira
//      sólo hasta la hora de inicio: después de esa hora, lo que falta ya no es la confirmación
//      sino la llegada, y de eso se ocupan las otras alertas.

const MS_POR_MINUTO = 60 * 1000;

// Cuánto antes del inicio tiene que estar la confirmación, mientras la Prestadora no haya elegido
// otra cosa. Es el valor por defecto de la columna en la base: está escrito en los dos lados para
// que una Prestadora que nunca tocó el número se comporte igual que una que guardó el de fábrica.
export const MINUTOS_CONFIRMACION_PREVIA = 120;

// Los mismos topes que la regla de la base. Se exponen para que el backend rechace el número antes
// que la base, y el Panel reciba un mensaje entendible en vez del error crudo.
export const LIMITES_CONFIRMACION_PREVIA = { minimo: 15, maximo: 1440 };

/** El plazo que guardó la Prestadora, o el de fábrica si no hay uno válido. */
export function minutosDeConfirmacionPrevia(fila) {
  const minutos = fila?.minutos_confirmacion_previa;
  if (!Number.isInteger(minutos)) return MINUTOS_CONFIRMACION_PREVIA;
  if (minutos < LIMITES_CONFIRMACION_PREVIA.minimo || minutos > LIMITES_CONFIRMACION_PREVIA.maximo) {
    return MINUTOS_CONFIRMACION_PREVIA;
  }
  return minutos;
}

/**
 * Si al turno de guardia le corresponde la alerta de que el Asistente no confirmó.
 *
 * Corresponde desde el plazo hasta la hora de inicio, sin confirmación y sin marca de salida: quien
 * ya salió hacia la casa del Paciente está yendo, y eso dice más que cualquier confirmación.
 */
export function faltaLaConfirmacion({ turno_guardia, inicio, ahora, minutos }) {
  if (turno_guardia.asistencia_confirmada_at || turno_guardia.salida_checkin_at) return false;
  const desde = inicio.getTime() - minutos * MS_POR_MINUTO;
  return ahora.getTime() >= desde && ahora.getTime() < inicio.getTime();
}

/** Si ya es momento de pedirle al Asistente que confirme: falta el doble del plazo, o menos. */
export function tocaPedirLaConfirmacion({ turno_guardia, inicio, ahora, minutos }) {
  if (turno_guardia.asistencia_confirmada_at || turno_guardia.salida_checkin_at) return false;
  const desde = inicio.getTime() - 2 * minutos * MS_POR_MINUTO;
  return ahora.getTime() >= desde && ahora.getTime() < inicio.getTime();
}

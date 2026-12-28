/** Si el turno de guardia que se volvió a leer ya tiene la salida. Sin lectura, no se sabe: `false`. */
export function salidaYaRegistrada(leido) {
  return Boolean(leido?.turno_guardia?.checkout_at);
}

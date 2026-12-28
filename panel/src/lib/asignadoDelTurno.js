/* A quién tiene un turno de guardia: a su Asistente, o a la persona a la que se le ofreció y
   todavía no contestó. `sinNadie` es el texto de cuando no hay ninguna de las dos. */
export function textoDelAsignado(turno_guardia, t, sinNadie) {
  if (turno_guardia.asistente_id) return turno_guardia.asistente_nombre;
  if (turno_guardia.pendiente_nombre) {
    return `${turno_guardia.pendiente_nombre} · ${t.turnos_guardia.pendiente_de_respuesta}`;
  }
  return sinNadie;
}

/** Las personas que no se sugieren para ese turno: la que ya lo tiene y la que debe contestar. */
export function aQuienesNoSugerir({ asistente_id, pendiente_asistente_id }) {
  return [asistente_id, pendiente_asistente_id].filter(Boolean);
}

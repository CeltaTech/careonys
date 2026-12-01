// Cómo se nombra a quien se postuló: nombre y apellido, que se guardan aparte. Está en un solo
// lugar porque lo usan el tablero, la ficha y el resumen del Inicio.
export function nombreCompleto(postulacion) {
  return [postulacion?.nombre, postulacion?.apellido]
    .map((parte) => String(parte ?? '').trim())
    .filter(Boolean)
    .join(' ');
}

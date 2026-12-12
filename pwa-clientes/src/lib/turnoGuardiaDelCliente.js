// Qué del turno de guardia se le muestra al Cliente.
//
// Cuando el Asistente no fue y el Coordinador cubrió el turno en persona, el turno sigue teniendo
// anotado al Asistente que faltó, y las horas guardadas son las del cierre del Coordinador. Al
// Cliente no se le muestra ese nombre ni esas horas: el turno está cubierto, y basta con decirlo.

/** El estado guardado del turno de guardia que cubrió el Coordinador porque el Asistente no fue. */
export const CUBIERTA_POR_EL_COORDINADOR = 'cubierta_por_el_coordinador';

/** Si la tarjeta del turno de guardia muestra quién lo hizo y a qué hora llegó y se retiró. */
export function muestraAlAsistente(turno_guardia) {
  return turno_guardia?.estado !== CUBIERTA_POR_EL_COORDINADOR;
}

// El turno de guardia que terminó sin que el Asistente presentara su Reporte se cumplió igual
// para el Paciente: el Reporte atrasado es asunto de la Prestadora con su Asistente. El Cliente
// lo ve completado.
const ESTADO_QUE_VE_EL_CLIENTE = { salida_sin_reporte: 'completada' };

/** El estado del turno de guardia tal como se le muestra al Cliente. */
export function estadoParaElCliente(turno_guardia) {
  const estado = turno_guardia?.estado;
  return ESTADO_QUE_VE_EL_CLIENTE[estado] ?? estado;
}

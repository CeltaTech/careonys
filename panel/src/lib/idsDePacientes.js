// A quiénes atiende un turno de guardia, leído del turno mismo.
//
// Un turno de guardia puede atender a varios Pacientes. Cuando ya viene con la lista
// (`paciente_ids`), se usa esa; si llega sin ella, se cae al Paciente de la columna vieja.
// La usa el ordenamiento de candidatos (`candidatos.js`), en el Panel y en el backend.
export function idsDePacientes(turno_guardia) {
  if (turno_guardia?.paciente_ids?.length) return turno_guardia.paciente_ids;
  return turno_guardia?.paciente_id ? [turno_guardia.paciente_id] : [];
}

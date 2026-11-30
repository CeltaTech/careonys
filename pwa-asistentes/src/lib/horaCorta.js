// La hora sin los ceros que no dicen nada: 08:00 es «8» y 08:30 es «8:30». La usan las pantallas
// que dicen un horario en una frase, como la asignación sin responder y la consulta de relevo.
export function horaCorta(hora) {
  if (!hora) return '';
  const [h, m] = String(hora).slice(0, 5).split(':');
  return m === '00' ? String(Number(h)) : `${Number(h)}:${m}`;
}

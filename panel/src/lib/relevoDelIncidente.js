/* Lo que el Coordinador ve y puede hacer con los candidatos de un relevo que no llega.
   ==========================================================================

   La lista de candidatos y las respuestas las arma el backend (`GET /api/panel/relevo/:id`).
   Acá queda sólo lo que decide la pantalla: a quién se puede convocar, qué dice cada respuesta y
   qué botones lleva. Sin pantalla y sin base: se prueba solo.

   A NADIE SE LE PREGUNTA DOS VECES por la misma alarma: la base lo hace cumplir, y la pantalla no
   ofrece convocar a quien ya tiene una consulta. */

/** Las respuestas posibles, las mismas que admite la base. Sin respuesta: `null`. */
export const RESPUESTAS = { DISPONIBLE: 'disponible', NO_DISPONIBLE: 'no_disponible' };

/** La clave del texto de cada respuesta. */
export function claveDeLaRespuesta(consulta) {
  if (consulta?.respuesta === RESPUESTAS.DISPONIBLE) return 'relevo_respuesta_puede';
  if (consulta?.respuesta === RESPUESTAS.NO_DISPONIBLE) return 'relevo_respuesta_no_puede';
  return 'relevo_respuesta_sin_respuesta';
}

/** Los identificadores de los Asistentes que ya tienen una consulta por esta alarma. */
export function yaConsultados(consultas) {
  return new Set((consultas ?? []).map((c) => c.asistenteId));
}

/** Si a este candidato todavía se lo puede convocar. A quien la base rechaza no se le pregunta. */
export function sePuedeConvocar(candidato, consultas) {
  return Boolean(candidato?.asistenteId) && !candidato.bloqueado && !yaConsultados(consultas).has(candidato.asistenteId);
}

/** Lo marcado que todavía se puede convocar, en el orden de la lista. */
export function aConvocar(candidatos, marcados, consultas) {
  return (candidatos ?? [])
    .filter((c) => marcados.has(c.asistenteId) && sePuedeConvocar(c, consultas))
    .map((c) => c.asistenteId);
}

/** Contestó que puede y no fue descartado. */
function sigueEnPie(consulta) {
  return consulta?.respuesta === RESPUESTAS.DISPONIBLE && !consulta.descartada_at;
}

/** Se elige sólo a quien contestó que puede, no fue descartado y la base no rechaza. */
export function sePuedeElegir(consulta, candidatos) {
  return sigueEnPie(consulta)
    && !(candidatos ?? []).some((c) => c.asistenteId === consulta.asistenteId && c.bloqueado);
}

/** Se descarta una respuesta que puede y no fue descartada: es lo que hace seguir a la automática. */
export function sePuedeDescartar(consulta) {
  return sigueEnPie(consulta);
}

/** Los minutos, en número o `null`: un cero es un dato («ya está ahí»), no una ausencia. */
export function minutosDe(valor) {
  if (valor === null || valor === undefined || valor === '') return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
}

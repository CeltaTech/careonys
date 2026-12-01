// Cuándo toca volver a avisar algo que sigue sin resolverse.
//
// Todos los procesos que le escriben a alguien desde este backend corren cada cinco minutos y
// todos tienen el mismo problema: si lo mandaran en cada corrida, el Coordinador recibiría el
// mismo mensaje doce veces por hora y a la tercera armaría un filtro en su casilla. La respuesta
// es siempre la misma cuenta —"¿ya pasó el intervalo desde la última vez?"— y por eso vive
// escrita una sola vez acá (regla 12 de CLAUDE.md §7) en vez de repetida en cada proceso.
//
// La escribió primero revisarNotificacionesCoordinador.js; cuando se sumó el mensaje de
// turno de guardia sin cubrir hubiera quedado copiada en dos lugares, así que se mudó a este archivo
// y los dos la importan.

// Unos segundos de tolerancia. La revisión que corre cada minuto no arranca justo a los sesenta
// segundos de la anterior: a veces arranca apenas antes, y sin margen el aviso que tocaba se
// saltearía hasta la vuelta siguiente — una emergencia avisada cada dos minutos en vez de cada uno.
const MARGEN_MS = 5_000;

/**
 * ¿Corresponde avisar ahora?
 *
 * Sin un mensaje anterior, siempre sí. Con uno anterior, solo cuando ya pasó el intervalo, con
 * unos segundos de tolerancia.
 *
 * @param {string|null} ultimaNotificacionAt fecha del último mensaje, o null si nunca se avisó
 * @param {number} intervaloMinutos cuánto hay que esperar entre un mensaje y el siguiente
 * @param {Date} ahora el momento contra el que se compara
 */
export function necesitaNotificar({ ultimaNotificacionAt, intervaloMinutos, ahora }) {
  if (!ultimaNotificacionAt) return true;
  const proxima = new Date(ultimaNotificacionAt).getTime() + intervaloMinutos * 60_000;
  return ahora.getTime() >= proxima - MARGEN_MS;
}

// EL CORREO NO INSISTE. Una alarma que se repite cada pocos minutos —la emergencia, el Asistente
// que se fue sin relevo, la presencia en el turno de guardia— insiste por los medios que suenan:
// el aviso al teléfono, WhatsApp y el mensaje de texto. El correo sale una sola vez, en el primer
// aviso, para que quede escrito. Repetido cada minuto no lo lee nadie y agota el tope diario del
// servicio de correo, y con el tope agotado no sale ningún otro correo de ninguna Prestadora.
//
// @param {number|null} vecesAnteriores cuántas veces se avisó esta alarma antes de este aviso
export function sinCorreoAlInsistir(vecesAnteriores) {
  return (vecesAnteriores ?? 0) > 0;
}

import { estaSinCubrir } from '../../lib/cobertura';
import { tocaElDia, tramosDelTurno } from '../../lib/agendaTurnosGuardia';
import { grupoDe } from '../../lib/sugerenciasDeAsistentes';

/* LA PÁGINA DE GUARDIAS, SIN INTERFAZ

   Lo que la página de Guardias calcula y no depende de cómo se dibuja: qué vista y qué eje pide la
   dirección, las horas de la semana de cada Asistente, la cobertura de cada día, si una
   asignación salió de la sugerencia y la historia de un turno de guardia. */

export const VISTAS_DE_GUARDIAS = ['semana', 'lista', 'continuidad', 'emergencias', 'verificacion'];
export const EJES_DE_GUARDIAS = ['asistente', 'paciente'];

/** La vista que pide la dirección (`?vista=`). Sin vista, o con una desconocida, la semana. */
export function vistaDeLaDireccion(valor) {
  return VISTAS_DE_GUARDIAS.includes(valor) ? valor : 'semana';
}

/** El eje que pide la dirección (`?eje=`), o `null` si no pide ninguno conocido. */
export function ejeDeLaDireccion(valor) {
  return EJES_DE_GUARDIAS.includes(valor) ? valor : null;
}

const NO_CUENTAN = ['cancelada'];
const cuenta = (turno) => turno && !NO_CUENTAN.includes(turno.estado);

/**
 * Horas de guardia de cada Asistente en los días dados. Un turno cancelado no suma. De un turno
 * que empieza o termina fuera de esos días suma sólo la parte que cae adentro.
 *
 * @returns {Map<string, number>} Asistente → horas.
 */
export function horasDeLaSemanaPorAsistente(turnos, dias) {
  const horas = new Map();
  for (const turno of turnos ?? []) {
    if (!cuenta(turno) || !turno.asistente_id) continue;
    const duracion = tramosDelTurno(turno, dias ?? []).reduce((suma, tramo) => suma + (tramo.hastaHora - tramo.desdeHora), 0);
    if (!Number.isFinite(duracion) || duracion <= 0) continue;
    horas.set(turno.asistente_id, (horas.get(turno.asistente_id) ?? 0) + duracion);
  }
  return horas;
}

/** Horas redondeadas a medio, para mostrarlas sin decimales largos. */
export function horasParaMostrar(horas) {
  return Math.round((horas ?? 0) * 2) / 2;
}

/**
 * Cobertura de cada día: cuántos turnos de guardia tocan ese día y cuántos tienen a alguien.
 * Los cancelados no cuentan.
 *
 * @returns {Record<string, {cubiertos: number, total: number}>}
 */
export function coberturaPorDia(turnos, dias) {
  const resultado = {};
  for (const dia of dias ?? []) {
    let cubiertos = 0;
    let total = 0;
    for (const turno of turnos ?? []) {
      if (!cuenta(turno) || !tocaElDia(turno, dia)) continue;
      total += 1;
      if (!estaSinCubrir(turno)) cubiertos += 1;
    }
    resultado[dia] = { cubiertos, total };
  }
  return resultado;
}

/**
 * ¿Asignar a esta persona sale de la sugerencia? Sale cuando no está entre las propuestas sin
 * advertencias. Sin candidatos cargados no se puede saber, y no se marca.
 */
export function fueraDeLaSugerencia(candidatos, asistenteId) {
  if (!asistenteId || !Array.isArray(candidatos) || candidatos.length === 0) return false;
  return !candidatos.some((c) => c?.asistente?.id === asistenteId && grupoDe(c) === 0);
}

/**
 * La historia de un turno de guardia, de lo más nuevo a lo más viejo.
 *
 * Junta tres fuentes: las asignaciones (quién lo recibió y qué contestó), las reasignaciones por
 * emergencia y los momentos del propio turno (salida, llegada, fin y cierre). Cada evento trae una
 * `clave` de texto, el momento y, cuando corresponde, el Asistente.
 */
export function historialDelTurno(asignaciones, emergencias, turno) {
  const eventos = [];
  const sumar = (clave, momento, asistenteId = null, extra = {}) => {
    if (momento) eventos.push({ clave, momento, asistenteId, ...extra });
  };
  for (const a of asignaciones ?? []) {
    sumar('asignada', a.asignado_at, a.asistente_id, { id: `${a.id}-asignada`, fueraDeLaSugerencia: a.fuera_de_la_sugerencia === true });
    if (a.estado === 'aceptada') sumar('aceptada', a.respondida_at, a.asistente_id, { id: `${a.id}-aceptada` });
    if (a.estado === 'rechazada') sumar('rechazada', a.respondida_at, a.asistente_id, { id: `${a.id}-rechazada` });
    if (a.retirada_at) sumar('retirada', a.retirada_at, a.asistente_id, { id: `${a.id}-retirada` });
  }
  for (const e of emergencias ?? []) {
    sumar('emergencia', e.created_at, e.asistente_nuevo_id, {
      id: `${e.id}-emergencia`,
      motivo: e.motivo || null,
      fueraDeLaSugerencia: e.fuera_de_la_sugerencia === true,
    });
  }
  if (turno) {
    sumar('salida', turno.salida_checkin_at, turno.asistente_id, { id: 'salida' });
    sumar('llegada', turno.checkin_at, turno.asistente_id, { id: 'llegada' });
    sumar('fin', turno.checkout_at, turno.asistente_id, { id: 'fin' });
    sumar('cierre', turno.cerrada_at, null, { id: 'cierre' });
  }
  return eventos.sort((x, y) => new Date(y.momento) - new Date(x.momento));
}

/* Si la asignación vigente del turno se hizo fuera de la sugerencia: lo dice la más reciente de
   las asignaciones y reasignaciones por emergencia de la historia, que viene ordenada de la más
   nueva a la más vieja. */
export function asignacionVigenteFueraDeLaSugerencia(eventos) {
  const ultima = (eventos ?? []).find((e) => e.clave === 'asignada' || e.clave === 'emergencia');
  return ultima?.fueraDeLaSugerencia === true;
}

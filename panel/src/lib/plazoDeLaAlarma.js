/* Cuánto tiempo le queda a una alarma antes de pasar a la siguiente persona, y de qué color se
   muestra esa cuenta regresiva.

   DE DÓNDE SALE EL PLAZO. No se inventa ninguno: es el minuto de la escalada que la Prestadora ya
   configuró. Una alarma suena primero para quien coordina; si nadie la atiende, al minuto
   configurado pasa al Coordinador de respaldo o a todos los Coordinadores. Ese primer minuto es el
   plazo de quien la está mirando.

   Qué clases de alarma tienen escalada lo decide el backend, y acá se repite tal cual:
     * el relevo que no llegó pasa al respaldo (si la Prestadora eligió uno) y después a todos;
     * el turno sin cubrir, la emergencia, la que llega por WhatsApp y el egreso sin relevo pasan a
       todos;
     * a los cuántos minutos pasan a todos, o si no pasan, lo dice la situación de la alarma en las
       listas de emergencias y urgencias de la Prestadora (`minutosDeLosDemasCoordinadores`);
     * la alarma de presencia y el Asistente en la puerta no escalan: muestran cuánto hace que
       empezaron, sin color de plazo.

   UNA ALARMA TOMADA no escala mientras dure la toma. Su plazo es el fin de la toma: a esa hora
   vuelve a sonar para todos.

   EL COLOR. Verde mientras sobra tiempo; ámbar en la última quinta parte del plazo; rojo sólo
   cuando el plazo pasó. La proporción y no un número fijo de minutos, porque los plazos van de
   cinco minutos a un día y ningún número fijo sirve para los dos.

   VIVE ACÁ, EN lib/, porque es una regla que se prueba sola, sin abrir un navegador. */

import { TIPOS_DE_ALARMA, REGLA_DE_LA_TOMA, hastaCuandoDura } from './alarmasTomadas';
import { minutosDeLosDemasCoordinadores } from './situacionesDeAlarma';

const MS_POR_MINUTO = 60 * 1000;

/** La parte final del plazo que se muestra en ámbar. */
export const FRACCION_QUE_AVISA = 0.2;

export const TONOS = {
  VERDE: 'verde',
  AMBAR: 'ambar',
  VENCIDO: 'vencido',
  NEUTRO: 'neutro',
};

/** Las columnas de la configuración de la escalada que hacen falta para el plazo. */
export const COLUMNAS_DE_LA_ESCALADA = [
  'coordinador_backup_id',
  'minutos_antes_backup',
  'minutos_antes_todos_los_coordinadores',
  'cualquier_coordinador_en_emergencia',
  'minutos_cualquier_coordinador_en_emergencia',
];

const enMinutos = (valor) => {
  if (valor === null || valor === undefined || valor === '') return null;
  const numero = Number(valor);
  return Number.isFinite(numero) && numero >= 0 ? numero : null;
};

/** Los minutos de la escalada, leídos de la fila de configuración. Sin fila, `null`. */
export function escaladaDeLaFila(fila) {
  if (!fila) return null;
  return {
    respaldo: fila.coordinador_backup_id ? enMinutos(fila.minutos_antes_backup) : null,
    todos: enMinutos(fila.minutos_antes_todos_los_coordinadores),
    emergencia: fila.cualquier_coordinador_en_emergencia === true ? enMinutos(fila.minutos_cualquier_coordinador_en_emergencia) : null,
  };
}

const PASAN_A_TODOS = new Set([
  TIPOS_DE_ALARMA.INCIDENTE_RELEVO,
  TIPOS_DE_ALARMA.TURNO_GUARDIA_SIN_CUBRIR,
  TIPOS_DE_ALARMA.EMERGENCIA,
  TIPOS_DE_ALARMA.EGRESO_SIN_RELEVO,
  TIPOS_DE_ALARMA.EMERGENCIA_POR_WHATSAPP,
]);

/** El primer minuto en que esta clase de alarma deja de ser sólo de quien coordina. Sin escalada, `null`. */
export function minutoDelPrimerEscalon({ tipo, situacion }, escalada, situaciones = null) {
  if (!escalada || !PASAN_A_TODOS.has(tipo)) return null;
  const minutos = [minutosDeLosDemasCoordinadores(escalada, situaciones, situacion)];
  if (tipo === TIPOS_DE_ALARMA.INCIDENTE_RELEVO) minutos.push(escalada.respaldo);
  const validos = minutos.filter((m) => m !== null && m !== undefined);
  return validos.length ? Math.min(...validos) : null;
}

function tonoDelPlazo(inicio, limite, ahora) {
  const total = limite - inicio;
  const falta = limite - ahora;
  if (falta <= 0) return TONOS.VENCIDO;
  if (total <= 0 || falta <= total * FRACCION_QUE_AVISA) return TONOS.AMBAR;
  return TONOS.VERDE;
}

/**
 * El plazo de una alarma en pie.
 *
 * @param {{ tipo: string, desde: string, situacion?: object }} alarma
 * @param {{ escalada?: object|null, situaciones?: object[]|null, toma?: object|null, ahora?: Date, regla?: object }} contexto
 * @returns {{ tono: string, limite: Date|null, minutos: number, motivo: 'toma'|'escalada'|null }}
 *   `minutos` es lo que falta para el límite; pasado el límite, o sin límite, lo que ya transcurrió
 *   (desde el límite, o desde que empezó la alarma).
 */
export function plazoDeLaAlarma(alarma, { escalada = null, situaciones = null, toma = null, ahora = new Date(), regla = REGLA_DE_LA_TOMA } = {}) {
  const inicio = new Date(alarma.desde).getTime();
  const reloj = ahora.getTime();
  const minutosEntre = (a, b) => Math.max(0, Math.floor((b - a) / MS_POR_MINUTO));

  if (toma) {
    const tomadaEn = new Date(toma.tomada_at ?? toma.vence_at).getTime();
    const limite = Math.min(new Date(toma.vence_at).getTime(), hastaCuandoDura(new Date(tomadaEn), regla).getTime());
    const vencida = limite <= reloj;
    return {
      tono: tonoDelPlazo(tomadaEn, limite, reloj),
      limite: new Date(limite),
      minutos: vencida ? minutosEntre(limite, reloj) : Math.ceil((limite - reloj) / MS_POR_MINUTO),
      motivo: 'toma',
    };
  }

  const minuto = minutoDelPrimerEscalon(alarma, escalada, situaciones);
  if (minuto === null || !Number.isFinite(inicio)) {
    return { tono: TONOS.NEUTRO, limite: null, minutos: Number.isFinite(inicio) ? minutosEntre(inicio, reloj) : 0, motivo: null };
  }
  const limite = inicio + minuto * MS_POR_MINUTO;
  const vencida = limite <= reloj;
  return {
    tono: tonoDelPlazo(inicio, limite, reloj),
    limite: new Date(limite),
    minutos: vencida ? minutosEntre(limite, reloj) : Math.ceil((limite - reloj) / MS_POR_MINUTO),
    motivo: 'escalada',
  };
}

/** El orden de la lista: primero las vencidas, después las que vencen antes, al final las que no tienen plazo. */
export function ordenarPorPlazo(conPlazo) {
  const peso = { [TONOS.VENCIDO]: 0, [TONOS.AMBAR]: 1, [TONOS.VERDE]: 2, [TONOS.NEUTRO]: 3 };
  return [...conPlazo].sort((a, b) => {
    const p = peso[a.plazo.tono] - peso[b.plazo.tono];
    if (p) return p;
    const la = a.plazo.limite?.getTime() ?? new Date(a.desde).getTime();
    const lb = b.plazo.limite?.getTime() ?? new Date(b.desde).getTime();
    return la - lb;
  });
}

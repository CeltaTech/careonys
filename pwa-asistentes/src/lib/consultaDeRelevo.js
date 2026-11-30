import { con } from './textos.js';
import { horaCorta } from './horaCorta.js';

// La consulta de relevo, del lado del Asistente: cuando nadie cubre un turno de guardia, a varios
// se les pregunta si pueden ir y en cuánto llegan. Acá está todo lo que la pantalla decide y que
// no es dibujo: en qué estado está la consulta, qué frase la describe, si los minutos están bien
// cargados y qué cuerpo se manda. Va aparte de la pantalla para que una prueba lo pueda recorrer
// sin navegador.
//
// NUNCA NADA DEL PACIENTE. La consulta dice día, horario y zona, y nada más: quién es y dónde vive
// lo sabe recién quien queda asignado. Esta frase no lee ningún otro dato aunque venga.

/** Lo más que se puede decir que se tarda: un día. Es el mismo tope que valida el backend. */
export const MINUTOS_MAXIMOS = 24 * 60;

/** Los estados de la consulta, además de cargando y error, que son de la pantalla. */
export const ESTADOS = ['vacia', 'pendiente', 'contestada', 'cerrada'];

/**
 * En qué estado está la consulta que se leyó.
 *
 * - `vacia`: no se encontró. No existe, no es de esta persona, o ya salió de la lista de abiertas.
 * - `cerrada`: el pedido se cerró —otro tomó el turno de guardia o llegó el titular—.
 * - `contestada`: esta persona ya contestó.
 * - `pendiente`: espera la respuesta.
 *
 * Falla cerrado: una consulta que dice estar cerrada no se ofrece para contestar, aunque no tenga
 * respuesta.
 */
export function estadoDeLaConsulta(consulta) {
  if (!consulta || typeof consulta !== 'object') return 'vacia';
  if (consulta.cerrada === true || consulta.estado === 'cerrada' || consulta.resuelto_at || consulta.descartada_at) {
    return 'cerrada';
  }
  if (consulta.respuesta) return 'contestada';
  return 'pendiente';
}

/** La consulta con ese identificador, de la lista de las abiertas, o `null`. */
export function buscarLaConsulta(consultas, id) {
  if (!Array.isArray(consultas) || !id) return null;
  return consultas.find((c) => String(c?.id) === String(id)) ?? null;
}

/**
 * El estado al que lleva un rechazo del backend al contestar, o `null` si es un error de verdad.
 * Contestar dos veces, o contestar cuando el pedido ya se cerró, no es una falla: es que la
 * consulta cambió mientras la persona miraba.
 */
export function estadoTrasElRechazo(error) {
  const motivo = error?.motivo;
  if (motivo === 'ya_resuelta') return 'contestada';
  if (motivo === 'ya_cerrada') return 'cerrada';
  if (motivo === 'no_encontrado') return 'vacia';
  return null;
}

/**
 * Los minutos que escribió la persona, leídos. Devuelve `{ minutos }` si están bien, o
 * `{ falta }` con la clave de la frase que va al pie del campo.
 */
export function leerMinutos(texto) {
  const limpio = String(texto ?? '').trim();
  if (!limpio) return { falta: 'falta_minutos' };
  if (!/^\d+$/.test(limpio)) return { falta: 'minutos_invalidos' };
  const minutos = Number(limpio);
  if (!Number.isInteger(minutos) || minutos > MINUTOS_MAXIMOS) return { falta: 'minutos_invalidos' };
  return { minutos };
}

/**
 * Lo que se manda al contestar. El punto del teléfono va sólo si puede y si se consiguió: con él
 * el sistema calcula cuánto tardaría según el GPS, y lo usa únicamente si el consentimiento de
 * seguimiento de esa persona está vigente, cosa que decide el backend y no el teléfono.
 */
export function cuerpoDeLaRespuesta(respuesta, minutos, punto) {
  if (respuesta !== 'disponible') return { respuesta: 'no_disponible' };
  const cuerpo = { respuesta: 'disponible', minutos };
  if (typeof punto?.lat === 'number' && typeof punto?.lng === 'number') {
    cuerpo.lat = punto.lat;
    cuerpo.lng = punto.lng;
  }
  return cuerpo;
}

// La zona, si la consulta la trae: un texto o una lista de barrios.
function zonaDeLaConsulta(consulta) {
  const zona = consulta?.zona;
  if (Array.isArray(zona)) return zona.filter(Boolean).join(' · ');
  if (typeof zona === 'string') return zona.trim();
  return '';
}

/**
 * La pregunta, en una línea: «¿Puede cubrir un turno de guardia el martes 3, de 8 a 20, en
 * Palermo?». Sin zona, la misma frase sin el final.
 */
export function fraseDeLaConsulta(consulta, t, locale) {
  const textos = t?.consulta_relevo ?? {};
  const fecha = new Date(`${consulta?.fecha}T00:00:00`);
  const valida = !Number.isNaN(fecha.getTime());
  const zona = zonaDeLaConsulta(consulta);
  return con(zona ? textos.pregunta : textos.pregunta_sin_zona, {
    dia: valida ? fecha.toLocaleDateString(locale, { weekday: 'long' }) : '',
    numero: valida ? String(fecha.getDate()) : '',
    inicio: horaCorta(consulta?.hora_inicio),
    fin: horaCorta(consulta?.hora_fin),
    zona,
  });
}

/** Lo que contestó, dicho para mostrarlo. */
export function fraseDeLaRespuesta(consulta, t) {
  const textos = t?.consulta_relevo ?? {};
  if (consulta?.respuesta === 'disponible') {
    return Number.isInteger(consulta.minutos)
      ? con(textos.contestada_puede, { minutos: consulta.minutos })
      : textos.contestada_puede_sin_minutos;
  }
  if (consulta?.respuesta === 'no_disponible') return textos.contestada_no_puede;
  return textos.contestada;
}

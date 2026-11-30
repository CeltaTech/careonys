import { llamadorDe } from './apiPanel';
import { bajarArchivo } from './exportarCsv';

/* LO QUE UNA PERSONA PIDE SOBRE SUS DATOS, del lado del Panel: las llamadas al backend y la cuenta
   de en qué situación está cada solicitud. El vencimiento lo calcula la base con el plazo del país
   de la Prestadora; acá sólo se lo compara con el momento actual. */

const api = llamadorDe('/derechos-de-la-persona');

export function traerTiposDeDerecho(idioma) {
  return api(`/tipos?idioma=${encodeURIComponent(idioma)}`);
}

export function traerSolicitudes() {
  return api('');
}

export function cargarSolicitud({ personaId, tipo, recibidaEn }) {
  return api('', {
    method: 'POST',
    body: JSON.stringify({ persona_id: personaId, tipo, recibida_en: recibidaEn }),
  });
}

export function marcarRespondida(id) {
  return api(`/${id}/respondida`, { method: 'POST' });
}

/** Baja en un archivo los datos de la persona, para entregárselos. */
export async function bajarDatosDeLaPersona(personaId, nombreDelArchivo) {
  const datos = await api(`/personas/${personaId}/exportacion`);
  bajarArchivo(
    `${nombreDelArchivo}.json`,
    new Blob([JSON.stringify(datos, null, 2)], { type: 'application/json' }),
  );
}

const DIA_EN_MS = 24 * 60 * 60 * 1000;

/**
 * En qué situación está una solicitud:
 *   `respondida`, `sin_vencimiento` (el país no fija plazo), `vencida`, `por_vencer` (dentro de los
 *   días de aviso del plazo) o `en_plazo`.
 */
export function situacionDeLaSolicitud(solicitud, ahora = new Date()) {
  if (solicitud?.estado === 'respondida') return 'respondida';
  if (!solicitud?.vence_en) return 'sin_vencimiento';
  const vence = new Date(solicitud.vence_en).getTime();
  if (Number.isNaN(vence)) return 'sin_vencimiento';
  const momento = ahora.getTime();
  if (vence <= momento) return 'vencida';
  const diasDeAviso = Number(solicitud.plazo?.dias_de_aviso);
  if (Number.isFinite(diasDeAviso) && vence - momento <= diasDeAviso * DIA_EN_MS) return 'por_vencer';
  return 'en_plazo';
}

/** El tono de la etiqueta de cada situación, de los tonos del producto. */
export const TONO_DE_LA_SITUACION = {
  respondida: 'badge-exito',
  sin_vencimiento: 'badge-neutro',
  vencida: 'badge-critico',
  por_vencer: 'badge-atencion',
  en_plazo: 'badge-info',
};

/** Cómo se llama la persona: el nombre que calcula la base, o nombre y apellido si no vino. */
export function nombreDeLaPersona(persona) {
  if (!persona) return '';
  return persona.nombre_visible || [persona.nombre, persona.apellido].filter(Boolean).join(' ');
}

/** La primera letra en mayúscula: el catálogo trae los nombres como van dentro de una frase. */
export function conMayuscula(texto) {
  if (!texto) return '';
  return texto.charAt(0).toLocaleUpperCase() + texto.slice(1);
}

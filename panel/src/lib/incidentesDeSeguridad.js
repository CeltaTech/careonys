import { llamadorDe } from './apiPanel';
import { supabase } from './supabaseClient';
import { FICHA_NOMBRE, conSusFichas } from './fichaDelPaciente';

/* LOS INCIDENTES DE SEGURIDAD, del lado del Panel: las llamadas al backend y la cuenta regresiva
   del aviso. Los plazos de cada país los calcula la base; acá sólo se los compara con el momento
   actual. */

const api = llamadorDe('/incidentes-de-seguridad');

export const FACTORES = [
  'factor_naturaleza_y_alcance',
  'factor_quien_recibio',
  'factor_adquiridos_o_vistos',
  'factor_mitigacion',
];

export const CONCLUSIONES = ['baja_probabilidad_de_compromiso', 'se_presume_brecha'];

export const DESTINATARIOS = ['autoridad', 'titular', 'responsable'];

/** En qué columna del incidente queda anotado cada aviso. */
export const COLUMNA_DEL_AVISO = {
  autoridad: 'autoridad_notificada_at',
  titular: 'titulares_notificados_at',
  responsable: 'responsable_notificado_at',
};

export function traerIncidentes() {
  return api('');
}

export function registrarIncidente({ ocurridoAt, conocidoAt, descripcion }) {
  return api('', {
    method: 'POST',
    body: JSON.stringify({ ocurrido_at: ocurridoAt, conocido_at: conocidoAt, descripcion }),
  });
}

/** El detalle, con los textos de aviso escritos en la zona horaria de quien mira. */
export function traerDetalle(id) {
  const zona = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return api(`/${id}?zona=${encodeURIComponent(zona ?? '')}`);
}

export function agregarPacientes(id, pacientes) {
  return api(`/${id}/pacientes`, { method: 'POST', body: JSON.stringify({ pacientes }) });
}

export function guardarEvaluacion(id, evaluacion) {
  return api(`/${id}/evaluacion`, { method: 'PUT', body: JSON.stringify(evaluacion) });
}

export function registrarAviso(id, destinatario) {
  return api(`/${id}/notificado`, { method: 'POST', body: JSON.stringify({ destinatario }) });
}

/** Los Pacientes de la Prestadora, con su nombre, para elegir los alcanzados. */
export async function traerPacientes(prestadoraId) {
  const { data, error } = await supabase
    .from('pacientes')
    .select(`id, ${FICHA_NOMBRE}`)
    .eq('prestadora_id', prestadoraId)
    .is('deleted_at', null);
  if (error) throw error;
  return conSusFichas(data ?? [])
    .sort((a, b) => String(a.nombre ?? '').localeCompare(String(b.nombre ?? '')));
}

/**
 * En qué situación está el incidente: `sin_evaluar`, `sin_brecha` (la evaluación concluyó baja
 * probabilidad de compromiso) o `con_brecha`.
 */
export function situacionDelIncidente(incidente) {
  if (incidente?.conclusion === 'baja_probabilidad_de_compromiso') return 'sin_brecha';
  if (incidente?.conclusion === 'se_presume_brecha') return 'con_brecha';
  return 'sin_evaluar';
}

export const TONO_DE_LA_SITUACION = {
  sin_evaluar: 'badge-atencion',
  sin_brecha: 'badge-exito',
  con_brecha: 'badge-critico',
};

const HORA_EN_MS = 60 * 60 * 1000;

/**
 * La cuenta regresiva del plazo que manda y todavía no se avisó. `null` cuando no corre ninguna: el
 * país no fija plazo, ya se avisó, o la evaluación concluyó que no hubo brecha.
 *
 * Devuelve `{ vencido: true }` o `{ vencido: false, horas }` / `{ vencido: false, dias }`: debajo
 * de dos días se cuenta en horas, que es como se mide un plazo de 72 horas.
 */
export function cuentaRegresiva(incidente, plazos, ahora = new Date()) {
  if (situacionDelIncidente(incidente) === 'sin_brecha') return null;
  const pendientes = (plazos ?? []).filter((plazo) => !plazo.notificado_at && plazo.vence_at);
  if (pendientes.length === 0) return null;
  const plazo = pendientes.find((p) => p.manda)
    ?? [...pendientes].sort((a, b) => new Date(a.vence_at) - new Date(b.vence_at))[0];
  const falta = new Date(plazo.vence_at).getTime() - ahora.getTime();
  if (Number.isNaN(falta)) return null;
  if (falta <= 0) return { vencido: true };
  const horas = Math.ceil(falta / HORA_EN_MS);
  if (horas < 48) return { vencido: false, horas };
  return { vencido: false, dias: Math.floor(horas / 24) };
}

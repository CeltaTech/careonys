import { LIMITES_CONFIRMACION_PREVIA } from './confirmacionPrevia.js';

/* Cuándo está completa la sección «Reemplazos» de una Prestadora.
   ==========================================================================

   QUÉ ES. La Prestadora elige cómo se busca el reemplazo de un Asistente que falta: a quién se
   escala, en qué orden se llama, si se pregunta de a uno o a todos juntos, cuánto se espera y cómo
   suena la alarma del Panel. Ningún dato tiene valor de fábrica, y cada uno se guarda solo al
   cargarlo.

   NO HAY MARCA DE «YA COMPLETÓ». Se calcula en vivo cada vez que se pregunta, igual que la
   configuración inicial: una marca guardada podría decir que sí mientras la Prestadora borró un
   dato.

   ÚNICO PUNTO DE VERDAD. El criterio vive acá. Lo usan la pantalla de Configuración, la guía de
   primeros pasos y la búsqueda automática de reemplazo. La base exige lo mismo al asignar un turno
   de guardia (`interno.relevo_configurado`): las dos condiciones tienen que decir lo mismo. */

export const MINUTOS_DE_UN_DIA = 24 * 60;

// Los valores que admite la base para cada elección: los mismos que exige su restricción.
export const MODOS_DE_CONVOCATORIA = ['de_a_uno', 'todos_juntos'];
export const ARRANQUES_DE_CONVOCATORIA = ['siempre', 'si_no_actua'];
export const GRUPOS_DEL_ORDEN_DE_LLAMADO = ['emergencia', 'franquero', 'padron'];

// Los tiempos del sonido de alarma del Panel: cada cuántos segundos suena al principio, cuántos
// minutos tarda en llegar al ritmo más rápido y cada cuántos segundos suena a ese ritmo.
// Obligatorios sólo si el sonido está encendido.
export const TIEMPOS_DEL_SONIDO_DE_ALARMA = [
  'segundos_entre_sonidos_al_principio', 'minutos_hasta_el_sonido_mas_rapido', 'segundos_entre_sonidos_mas_rapido',
];

// Los dos plazos del aviso al Cliente: cuántos minutos esperan, sin que el Coordinador resuelva,
// el Asistente que no vino y el que se fue antes de que el Cliente reciba el aviso. Pueden ser
// cero: avisar en el momento.
export const PLAZOS_DEL_AVISO_AL_CLIENTE = ['minutos_aviso_cliente_no_vino', 'minutos_aviso_cliente_se_fue'];

export const COLUMNAS_DEL_RELEVO = [
  'coordinador_backup_id', 'minutos_antes_backup', 'convocatoria_modo', 'orden_de_llamado',
  'convocatoria_minutos_por_persona', 'fase_automatica_activa', 'convocatoria_arranque',
  'minutos_antes_fase_automatica', 'minutos_confirmacion_previa', 'sonido_de_alarma_activo',
  ...TIEMPOS_DEL_SONIDO_DE_ALARMA, ...PLAZOS_DEL_AVISO_AL_CLIENTE,
].join(', ');

export const esMinutoValido = (valor) => Number.isInteger(valor) && valor > 0 && valor <= MINUTOS_DE_UN_DIA;
export const esPlazoDelClienteValido = (valor) => Number.isInteger(valor) && valor >= 0 && valor <= MINUTOS_DE_UN_DIA;
export const esConfirmacionPreviaValida = (valor) => Number.isInteger(valor)
  && valor >= LIMITES_CONFIRMACION_PREVIA.minimo && valor <= LIMITES_CONFIRMACION_PREVIA.maximo;

// El tope de los segundos es el del número entero que guarda la base, nada más.
const MAYOR_ENTERO_DE_LA_BASE = 2147483647;
export const esSegundoValido = (valor) => Number.isInteger(valor) && valor > 0 && valor <= MAYOR_ENTERO_DE_LA_BASE;

/** El sonido de alarma está encendido salvo que la Prestadora lo haya apagado. */
export const sonidoEncendido = (relevo) => relevo?.sonido_de_alarma_activo !== false;

/** Qué dato obligatorio le falta a la sección, sin mirar los niveles de escalada. Vacío: nada. */
export function loQueFaltaDelRelevo(relevo) {
  const falta = [];
  if (!relevo?.coordinador_backup_id) falta.push('coordinador_backup_id');
  if (!esMinutoValido(relevo?.minutos_antes_backup)) falta.push('minutos_antes_backup');
  if (!MODOS_DE_CONVOCATORIA.includes(relevo?.convocatoria_modo)) falta.push('convocatoria_modo');
  if (!Array.isArray(relevo?.orden_de_llamado) || relevo.orden_de_llamado.length === 0) falta.push('orden_de_llamado');
  if (relevo?.convocatoria_modo === 'de_a_uno' && !relevo?.convocatoria_minutos_por_persona) {
    falta.push('convocatoria_minutos_por_persona');
  }
  if (relevo?.fase_automatica_activa === true && !ARRANQUES_DE_CONVOCATORIA.includes(relevo?.convocatoria_arranque)) {
    falta.push('convocatoria_arranque');
  }
  // La búsqueda automática que espera al Coordinador necesita saber cuánto esperar.
  if (
    relevo?.fase_automatica_activa === true && relevo?.convocatoria_arranque === 'si_no_actua'
    && !esMinutoValido(relevo?.minutos_antes_fase_automatica)
  ) {
    falta.push('minutos_antes_fase_automatica');
  }
  if (!esConfirmacionPreviaValida(relevo?.minutos_confirmacion_previa)) falta.push('minutos_confirmacion_previa');
  for (const campo of PLAZOS_DEL_AVISO_AL_CLIENTE) {
    if (!esPlazoDelClienteValido(relevo?.[campo])) falta.push(campo);
  }
  if (sonidoEncendido(relevo)) {
    if (!esSegundoValido(relevo?.segundos_entre_sonidos_al_principio)) falta.push('segundos_entre_sonidos_al_principio');
    if (!esMinutoValido(relevo?.minutos_hasta_el_sonido_mas_rapido)) falta.push('minutos_hasta_el_sonido_mas_rapido');
    if (!esSegundoValido(relevo?.segundos_entre_sonidos_mas_rapido)) falta.push('segundos_entre_sonidos_mas_rapido');
  }
  return falta;
}

/** Si algún nivel de escalada tiene minutos de demora: es el margen de espera al titular. */
export const hayMargenDeEspera = (niveles) => (niveles ?? []).some((n) => Number.isInteger(n?.minutos_demora) && n.minutos_demora > 0);

/** Completa: ningún dato obligatorio falta y hay margen de espera. */
export const relevoEstaCompleto = (relevo, niveles) => loQueFaltaDelRelevo(relevo).length === 0 && hayMargenDeEspera(niveles);

/**
 * Lee de la base lo guardado de la sección y los niveles de escalada, y contesta
 * `{ guardado, completo }`. Si la base falla, tira el error: no contesta «incompleta», que sería
 * decirle a la Prestadora que le falta algo que tal vez ya cargó.
 */
export async function relevoGuardadoDe(db, prestadoraId) {
  const [config, niveles] = await Promise.all([
    db.from('configuracion_escalada_coordinador').select(COLUMNAS_DEL_RELEVO).eq('prestadora_id', prestadoraId).maybeSingle(),
    db.from('configuracion_escalada_relevo').select('minutos_demora').eq('prestadora_id', prestadoraId),
  ]);
  if (config.error) throw config.error;
  if (niveles.error) throw niveles.error;
  const guardado = config.data ?? {};
  return { guardado, completo: relevoEstaCompleto(guardado, niveles.data) };
}

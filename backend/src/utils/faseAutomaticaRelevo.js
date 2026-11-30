import { randomUUID } from 'node:crypto';
import { supabase } from '../db/connection.js';
import { enviarPushAsistente } from './push.js';
import { avisarPorWhatsapp } from './whatsapp.js';
import { configuracionEvento } from './email.js';
import { seSuperponen } from './horarios.js';
import { sumarDias } from './fechas.js';
import { diasDeLaGuardiaMasLarga } from './guardiaMasLarga.js';
import { mensajeDelSistema } from '../i18n/avisos.js';

/*
 * La fase automática de la escalada de relevo.
 * ============================================
 *
 * QUÉ PASA ANTES DE ACÁ. Un Asistente faltó y nadie lo relevó, así que quedó abierto un incidente
 * de continuidad. A quien coordina se le insiste con la frecuencia que la Prestadora configuró, y
 * si no reacciona el mensaje pasa a su respaldo. Cuando se agota también ese plazo —y sólo si la
 * Prestadora encendió `fase_automatica_activa`— el sistema deja de esperar a una persona y sale a
 * buscar quién cubre. Eso es lo que hace este archivo.
 *
 * A QUIÉN SE LE ESCRIBE, Y EN QUÉ ORDEN, LO DECIDE LA PRESTADORA. Está en
 * `configuracion_escalada_relevo`: una fila por nivel, con `orden_prioridad` —los roles, en el
 * orden en que quiere que se los llame— y `plantilla_mensaje`, que es el texto que ella escribió.
 * Acá no hay ningún orden escrito: si la fila del nivel no existe o no tiene orden cargado, no se
 * contacta a nadie y quien coordina se entera de por qué.
 *
 * SE LES ESCRIBE A TODOS JUNTOS, no de a uno esperando respuesta. El turno de guardia ya empezó o está por
 * empezar y el Paciente está sin nadie: preguntarle a uno, esperar y recién después preguntarle al
 * siguiente gasta justo lo único que no sobra. El orden igual se respeta, porque es el orden en
 * que la Prestadora quiere que aparezcan los candidatos, y quien queda nombrado por dos roles se
 * contacta una sola vez.
 *
 * EL FAMILIAR NO ENTRA ACÁ. Que un familiar cubra un turno de guardia no es asignarle trabajo a alguien
 * del Padrón: es una excepción que una persona de la Prestadora autoriza y firma
 * (`excepciones_familiar_relevo`, con quién la autorizó y por qué motivo). El sistema no la puede
 * tomar por su cuenta. Si el orden de la Prestadora llega a ese rol, se le dice a quien coordina
 * que ese escalón le queda a él.
 *
 * CUANDO LA PRESTADORA YA CONFIRMÓ LA CONVOCATORIA DE RELEVOS, ESTE ARCHIVO NO HACE NADA. Esa
 * convocatoria (`utils/convocatoriaDeRelevo.js`) pregunta con la lista de todo el Padrón, de a uno o
 * a todos juntos, como la Prestadora la configuró. Dos procesos preguntando por el mismo pedido le
 * escribirían dos veces a la misma gente.
 *
 * NUNCA SE LE VUELVE A PREGUNTAR A QUIEN YA FUE CONSULTADO por ese pedido, lo haya consultado el
 * Coordinador o este proceso.
 */

/** Los roles del orden de prioridad a los que este proceso sí les puede escribir. */
export const ROLES_DE_PERSONAL = ['suplente', 'franquero', 'emergencia'];

/** El rol que no se contacta solo, porque hace falta que alguien lo autorice. */
export const ROL_FAMILIAR = 'familiar';

const EVENTO_INCIDENTE = 'incidente_relevo_sin_resolver';

/**
 * La lista final de a quiénes se les escribe, en el orden que pidió la Prestadora.
 *
 * Función pura para que se pueda probar sola: recibe el orden de roles y quiénes hay en cada uno,
 * y devuelve los identificadores sin repetir. Quien está en dos roles queda en el primero que lo
 * nombra — recibir dos veces el mismo pedido no lo hace más disponible.
 */
export function aQuienesSeLesEscribe(ordenPrioridad, porRol) {
  const vistos = new Set();
  const lista = [];

  for (const rol of ordenPrioridad ?? []) {
    for (const asistenteId of porRol.get(rol) ?? []) {
      if (vistos.has(asistenteId)) continue;
      vistos.add(asistenteId);
      lista.push({ asistenteId, rol });
    }
  }

  return lista;
}

/** Quiénes están anotados en el roster de emergencia de la Prestadora, por tipo. */
async function personalDeEmergencia(prestadoraId) {
  const { data, error } = await supabase
    .from('personal_emergencia')
    .select('asistente_id, tipo, asistentes(estado, disponible, cuenta_desactivada)')
    .eq('prestadora_id', prestadoraId)
    .eq('activo', true);

  if (error) throw new Error(error.message);

  const porTipo = new Map();
  for (const fila of data ?? []) {
    // Quien se fue de la Prestadora sigue anotado en el roster y no es un candidato peor puesto:
    // no es un candidato. Mismo criterio que `estaEnElPadron` en el panel de cobertura.
    if (fila.asistentes?.estado !== 'activo') continue;
    // Ni quien tiene la cuenta desactivada: no entra, y no se le asigna nada.
    if (fila.asistentes?.cuenta_desactivada !== false) continue;
    // Y quien dijo que no está disponible tampoco. Estar anotado en el roster de emergencia no
    // convierte a nadie en alguien a quien se le escribe igual: el interruptor lo mueve el
    // Asistente y esto es exactamente lo que apaga (`asistentes.disponible`).
    if (fila.asistentes?.disponible === false) continue;
    if (!porTipo.has(fila.tipo)) porTipo.set(fila.tipo, []);
    porTipo.get(fila.tipo).push(fila.asistente_id);
  }
  return porTipo;
}

/**
 * Los suplentes: el Padrón activo, sin el que faltó y sin los que ya están en otro turno de guardia a esa
 * misma hora.
 *
 * Que dos turnos de guardia se pisen no se decide restando horas acá: lo dice `seSuperponen()`, que sabe que
 * el turno de guardia de noche termina al día siguiente (`utils/horarios.js`).
 */
async function suplentesDisponibles(prestadoraId, turno_guardia) {
  const { data: padron, error } = await supabase
    .from('asistentes')
    .select('id')
    .eq('prestadora_id', prestadoraId)
    .eq('estado', 'activo')
    // Quien tiene la cuenta desactivada no es suplente de nadie.
    .eq('cuenta_desactivada', false)
    // El interruptor que mueve el Asistente. Acá se respeta sin preguntar, y esa es la
    // diferencia con el panel de cobertura: allá la lista la lee una persona, que puede decidir
    // llamarlo igual; acá no hay nadie leyendo, sale un mensaje solo.
    .eq('disponible', true);

  if (error) throw new Error(error.message);

  // Un turno de guardia no tiene tope de días: se miran hacia atrás tantos días como dura el más
  // largo, y nunca menos de uno, por el turno de noche que empezó el día anterior.
  const diasHaciaAtras = Math.max(1, await diasDeLaGuardiaMasLarga(supabase, prestadoraId));
  const { data: turnosGuardiaDelDia, error: errorTurnosGuardia } = await supabase
    .from('turnos_guardia')
    .select('id, asistente_id, fecha, hora_inicio, hora_fin, dias_hasta_el_fin')
    .eq('prestadora_id', prestadoraId)
    .neq('estado', 'cancelada')
    .not('asistente_id', 'is', null)
    .gte('fecha', sumarDias(turno_guardia.fecha, -diasHaciaAtras))
    .lte('fecha', turno_guardia.fecha);

  if (errorTurnosGuardia) throw new Error(errorTurnosGuardia.message);

  const ocupados = new Set(
    (turnosGuardiaDelDia ?? [])
      .filter((otra) => otra.id !== turno_guardia.id && seSuperponen(otra, turno_guardia))
      .map((otra) => otra.asistente_id),
  );

  return (padron ?? [])
    .map((a) => a.id)
    .filter((id) => id !== turno_guardia.asistente_id && !ocupados.has(id));
}

/**
 * Sale a buscar quién cubre el turno de guardia del incidente.
 *
 * @returns {Promise<{contactados: number, sinNivel: boolean, sinOrden: boolean, quedaElFamiliar: boolean}>}
 *   lo que hizo, para que quien llama se lo pueda contar a quien coordina. Este proceso no resuelve
 *   el incidente ni asigna a nadie: pregunta quién puede, y quien conteste lo toma una persona.
 */
export async function correrFaseAutomatica({ incidente, prestadoraId, idioma }) {
  const sinHacerNada = { contactados: 0, sinNivel: false, sinOrden: false, quedaElFamiliar: false };

  const { data: convocatoria, error: errorConvocatoria } = await supabase
    .from('configuracion_escalada_coordinador')
    .select('relevo_confirmado_at')
    .eq('prestadora_id', prestadoraId)
    .maybeSingle();
  if (errorConvocatoria) throw new Error(errorConvocatoria.message);
  if (convocatoria?.relevo_confirmado_at) return { ...sinHacerNada, gobiernaLaConvocatoria: true };

  const { data: nivel } = await supabase
    .from('configuracion_escalada_relevo')
    .select('orden_prioridad, plantilla_mensaje')
    .eq('prestadora_id', prestadoraId)
    .eq('nivel', incidente.nivel_actual)
    .maybeSingle();

  if (!nivel) return { ...sinHacerNada, sinNivel: true };

  const rolesPedidos = (nivel.orden_prioridad ?? []).filter(Boolean);
  if (rolesPedidos.length === 0) return { ...sinHacerNada, sinOrden: true };

  const { data: turno_guardia } = await supabase
    .from('turnos_guardia')
    .select('id, asistente_id, fecha, hora_inicio, hora_fin, dias_hasta_el_fin')
    .eq('prestadora_id', prestadoraId)
    .eq('id', incidente.turno_guardia_entrante_id)
    .single();

  if (!turno_guardia) return sinHacerNada;

  const porRol = await personalDeEmergencia(prestadoraId);
  if (rolesPedidos.includes('suplente')) {
    porRol.set('suplente', await suplentesDisponibles(prestadoraId, turno_guardia));
  }

  const { data: yaConsultadas, error: errorConsultadas } = await supabase
    .from('consultas_de_relevo')
    .select('asistente_id')
    .eq('prestadora_id', prestadoraId)
    .eq('incidente_id', incidente.id);
  if (errorConsultadas) throw new Error(errorConsultadas.message);
  const yaConsultados = new Set((yaConsultadas ?? []).map((c) => c.asistente_id));

  const destinatarios = aQuienesSeLesEscribe(
    rolesPedidos.filter((rol) => ROLES_DE_PERSONAL.includes(rol)),
    porRol,
  ).filter(({ asistenteId }) => !yaConsultados.has(asistenteId));

  const { titulo } = mensajeDelSistema('convocatoria_de_relevo', idioma, {
    fecha: turno_guardia.fecha,
    horaInicio: turno_guardia.hora_inicio,
    horaFin: turno_guardia.hora_fin,
  });
  // El cuerpo es el texto que escribió la Prestadora para ese nivel, tal cual. No se le agrega
  // nada ni se le reemplaza nada: es el mensaje que ella eligió mandarle a su gente, y el Panel
  // se lo muestra a quien coordina con esas mismas palabras (pantalla de Continuidad).
  const cuerpo = nivel.plantilla_mensaje;

  const config = await configuracionEvento(EVENTO_INCIDENTE, prestadoraId);
  let contactados = 0;
  for (const { asistenteId, rol } of destinatarios) {
    const consultaId = await anotarLaConsulta({ prestadoraId, incidenteId: incidente.id, asistenteId, rol });
    if (!consultaId) continue;
    if (!(await avisarAlAsistente({ prestadoraId, asistenteId, titulo, cuerpo, config, url: `/relevo/${consultaId}` }))) {
      await marcarSinAviso({ prestadoraId, consultaId });
      continue;
    }
    contactados += 1;
  }

  return {
    contactados,
    sinNivel: false,
    sinOrden: false,
    quedaElFamiliar: rolesPedidos.includes(ROL_FAMILIAR),
  };
}

/**
 * Queda anotado a quién se le pregunta, antes de escribirle, para que el aviso lleve a esa consulta
 * y para que dos revisiones a la vez no le pregunten dos veces lo mismo.
 *
 * Devuelve el identificador de la consulta, o nada si ya estaba anotada —se le preguntó antes— o si
 * no se pudo anotar. Que no se pueda anotar no frena a los que siguen.
 */
async function anotarLaConsulta({ prestadoraId, incidenteId, asistenteId, rol }) {
  const id = randomUUID();
  const { data, error } = await supabase
    .from('consultas_de_relevo')
    .upsert(
      { id, prestadora_id: prestadoraId, incidente_id: incidenteId, asistente_id: asistenteId, rol, origen: 'automatica' },
      { onConflict: 'incidente_id,asistente_id', ignoreDuplicates: true },
    )
    .select('id');
  if (error) {
    console.error(`Error anotando la consulta de relevo al asistente ${asistenteId}:`, error.message);
    return null;
  }
  return data?.[0]?.id ?? null;
}

/**
 * A quien no se le pudo escribir le queda la consulta con el plazo ya vencido: quien coordina ve que
 * no se le llegó, y nadie le vuelve a preguntar por este pedido.
 */
async function marcarSinAviso({ prestadoraId, consultaId }) {
  const { error } = await supabase
    .from('consultas_de_relevo')
    .update({ plazo_vence_at: new Date().toISOString() })
    .eq('prestadora_id', prestadoraId)
    .eq('id', consultaId)
    .is('respuesta', null);
  if (error) console.error(`Error marcando la consulta de relevo ${consultaId} sin aviso:`, error.message);
}

/**
 * Le llega al celular, y si no, por WhatsApp.
 *
 * Es el mismo criterio que los mensajes de rutina al Asistente (`revisarRecordatoriosPush.js`): el
 * push no cuesta nada y llega a quien tiene la aplicación abierta; el de WhatsApp se manda sólo
 * cuando el push no salió, para no pagar dos veces el mismo mensaje. La diferencia con los de rutina es que
 * acá no se calla un error: si no se pudo contactar a alguien, quien coordina tiene que saber a
 * cuántos se llegó de verdad.
 */
async function avisarAlAsistente({ prestadoraId, asistenteId, titulo, cuerpo, config, url }) {
  const porPush = await enviarPushAsistente(prestadoraId, asistenteId, { titulo, cuerpo, url });
  if (porPush) return true;

  const { data: asistente } = await supabase
    .from('asistentes')
    .select('telefono')
    .eq('prestadora_id', prestadoraId)
    .eq('id', asistenteId)
    .single();
  if (!asistente?.telefono) return false;

  try {
    // Lo empieza la Prestadora, así que sale por la plantilla que le eligió al mensaje de incidentes.
    return await avisarPorWhatsapp({ config, prestadoraId, telefono: asistente.telefono, valores: [titulo, cuerpo] });
  } catch (err) {
    console.error(`Error convocando por WhatsApp al asistente ${asistenteId}:`, err.message);
    return false;
  }
}

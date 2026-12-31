import { supabase } from '../db/connection.js';
import { notificarCoordinador } from './whatsapp.js';
import { necesitaNotificar } from './insistencia.js';
import { pacientesDeTurnosGuardia } from './pacientesDeTurnoGuardia.js';
import { mensajeDelSistema } from '../i18n/avisos.js';
import { idiomaDeLaPrestadora } from '../i18n/idiomaDeLaPrestadora.js';
import {
  COMO_LLEGO,
  REGLA_QUE_SE_PUEDE_TOCAR,
  comoLlegoLaAusencia,
  reglaDeAvisoDe,
} from './avisoDeAusencia.js';
import { FRANCO, SUSPENSION_POR_DOCUMENTOS, VACACIONES } from './ausenciaQueTapa.js';
import { sumarDias } from './horarios.js';
import { FICHA_NOMBRE } from './fichaDelPaciente.js';
import { diaEnLaZona, inicioDeTurnoGuardiaEnLaZona } from './relojDeLaPrestadora.js';

// Mensaje a la Coordinadora cuando falta un Asistente, y distinto según cómo llegó la falta.
//
// POR QUÉ NO ALCANZABA CON LO QUE YA HABÍA. El mensaje de guardia sin cubrir mira los turnos que no
// tienen a nadie asignado. Un turno cuya Asistente está de licencia sigue teniéndola asignada: la
// falta está en la ausencia, no en el turno, y por eso ese proceso no lo ve. Este es el que lo ve.
//
// LAS DOS CLASES SON DOS TRABAJOS DISTINTOS. La que avisó con margen es una tarea para cuando se
// pueda y se dice una sola vez. La que deja un turno que empieza enseguida es una alarma y se
// repite cada tantas horas mientras siga sin resolverse. Los dos números los decide cada
// Prestadora; los de fábrica están en `avisoDeAusencia.js` y no se escriben acá.
//
// Y LA CLASE NO SE GUARDA: SE RECALCULA EN CADA VUELTA. Mide con cuánto margen llegó el aviso, así
// que no cambia sola con el reloj, pero sí cambia si se corrige cuándo se supo, si aparece un turno
// más cercano o si la Prestadora corre el número. Cuando cambia se avisa de nuevo aunque no haya
// pasado el intervalo: dejó de ser el mismo problema.
//
// Corre como tarea programada, adentro del trabajo de una sola Prestadora por vez
// (`paraCadaPrestadora`, en `server.js`): la base no le deja ver ninguna otra.

const MS_POR_DIA = 24 * 60 * 60 * 1000;

// Cuánto se sigue avisando una ausencia después del turno que dejó sin nadie. No es una regla de
// negocio sino el borde de la ventana: pasado un día ese turno ya no se puede tapar y el mensaje
// sería ruido. Es el mismo día del turno sin cubrir, a propósito.
const DIAS_HACIA_ATRAS = 1;

// Hasta dónde se mira hacia adelante al traer las filas. Es el máximo que una Prestadora puede
// configurar: más lejos que eso no hay ninguna que quiera enterarse todavía. El recorte fino lo
// hace después la regla de cada una.
const DIAS_HACIA_ADELANTE = Math.ceil(REGLA_QUE_SE_PUEDE_TOCAR.horas_para_considerarla_con_tiempo.maximo / 24);

const EVENTO_POR_CLASE = {
  [COMO_LLEGO.CON_TIEMPO]: 'ausencia_avisada_con_tiempo',
  [COMO_LLEGO.DE_GOLPE]: 'ausencia_de_golpe',
};

// Cada consulta nombra además la Prestadora para la que trabaja.
//
// Los días y las horas se cuentan en la zona horaria de la Prestadora, no en la del servidor, que
// cuenta en hora universal: un turno de las 08:00 de Argentina se leía como de las 05:00, y la
// pregunta por la vuelta salía el último día de la ausencia, entre las 21 y las 24. Sin zona, esa Prestadora no se
// revisa.
export async function revisarAusenciasAvisadas(ahora = new Date()) {
  const { data: prestadoras, error } = await supabase
    .from('prestadoras')
    .select('id, zona_horaria')
    .eq('estado', 'certificada');

  if (error) {
    console.error('Error consultando prestadoras para los avisos de ausencia:', error.message);
    return;
  }

  for (const { id: prestadoraId, zona_horaria: zona } of prestadoras ?? []) {
    let desde;
    let hasta;
    try {
      desde = diaEnLaZona(new Date(ahora.getTime() - DIAS_HACIA_ATRAS * MS_POR_DIA), zona);
      hasta = diaEnLaZona(new Date(ahora.getTime() + DIAS_HACIA_ADELANTE * MS_POR_DIA), zona);
    } catch (e) {
      console.error(`Sin zona horaria válida no se revisan las ausencias (prestadora ${prestadoraId}):`, e.message);
      continue;
    }
    await revisarPrestadora({ prestadoraId, zona, desde, hasta, ahora });
  }
}

async function revisarPrestadora({ prestadoraId, zona, desde, hasta, ahora }) {
  // Las que todavía pueden dejar un turno sin nadie: empezaron o empiezan dentro de la ventana, y
  // no terminaron antes de ayer. Una sin vuelta anotada sigue vigente aunque su fecha prevista
  // haya pasado (`finEfectivoDeLaAusencia`, utils/ausenciaQueTapa.js).
  const { data: todas, error: errorAusencias } = await supabase
    .from('ausencias')
    .select('id, tipo, asistente_id, usuario_id, fecha_inicio, fecha_fin, fecha_vuelta_real, avisada_en, created_at, aviso_ausencia_at, aviso_ausencia_veces, aviso_ausencia_clase, pregunta_vuelta_at, pregunta_vuelta_veces')
    .eq('prestadora_id', prestadoraId)
    .neq('tipo', SUSPENSION_POR_DOCUMENTOS)
    .lte('fecha_inicio', hasta)
    .or(`fecha_vuelta_real.is.null,fecha_fin.gte.${desde}`);

  if (errorAusencias) {
    console.error(`Error consultando ausencias para avisar (prestadora ${prestadoraId}):`, errorAusencias.message);
    return;
  }
  if (!todas?.length) return;

  // Sin fila de configuración corren los valores de fábrica: que una Prestadora no haya tocado
  // nada no puede dejarla sin mensajes.
  const { data: configuracion, error: errorConfig } = await supabase
    .from('configuracion_ausencias')
    .select('regla')
    .eq('prestadora_id', prestadoraId)
    .maybeSingle();

  if (errorConfig) {
    console.error(`Error leyendo la configuracion de ausencias (prestadora ${prestadoraId}):`, errorConfig.message);
    return;
  }

  const regla = reglaDeAvisoDe(configuracion?.regla);
  // Una sola vez por Prestadora: todos los mensajes de esta vuelta los lee la misma gente.
  const idioma = await idiomaDeLaPrestadora(supabase, prestadoraId);

  await preguntarLaVuelta({ prestadoraId, ausencias: todas, regla, idioma, hoy: diaEnLaZona(ahora, zona), ahora });

  const ausencias = todas.filter((a) => a.asistente_id);
  if (!ausencias.length) return;

  const asistentes = [...new Set(ausencias.map((a) => a.asistente_id))];
  const { data: turnos_guardia, error: errorTurnosGuardia } = await supabase
    .from('turnos_guardia')
    .select('id, asistente_id, paciente_id, fecha, hora_inicio, hora_fin, estado')
    .eq('prestadora_id', prestadoraId)
    .in('asistente_id', asistentes)
    .eq('estado', 'programada')
    .gte('fecha', desde)
    .lte('fecha', hasta);

  if (errorTurnosGuardia) {
    console.error(`Error consultando las guardias de los ausentes (prestadora ${prestadoraId}):`, errorTurnosGuardia.message);
    return;
  }

  const turnosGuardiaPorAsistente = new Map();
  for (const turno_guardia of turnos_guardia ?? []) {
    if (!turnosGuardiaPorAsistente.has(turno_guardia.asistente_id)) turnosGuardiaPorAsistente.set(turno_guardia.asistente_id, []);
    turnosGuardiaPorAsistente.get(turno_guardia.asistente_id).push(turno_guardia);
  }

  // Los nombres de los Pacientes que se quedan sin atender. Se piden todos los del turno y no uno:
  // de ese tamaño depende con qué urgencia sale la Coordinadora a taparlo.
  let pacientesPorTurnoGuardia;
  try {
    pacientesPorTurnoGuardia = await pacientesDeTurnosGuardia(supabase, prestadoraId, turnos_guardia ?? [], `id, ${FICHA_NOMBRE}`);
  } catch (e) {
    console.error(`Error leyendo los Pacientes de las guardias de los ausentes (prestadora ${prestadoraId}):`, e.message);
    return;
  }

  const nombres = await nombresDeAsistentes(asistentes, prestadoraId);

  for (const ausencia of ausencias) {
    const { como, horas, primerTurnoGuardia, turnos_guardia: turnosSinNadie } = comoLlegoLaAusencia({
      ausencia,
      turnos_guardia: turnosGuardiaPorAsistente.get(ausencia.asistente_id) ?? [],
      regla,
    });

    // No deja ningún turno sin nadie: no hay nada que resolver y avisar sería llenar la pantalla
    // de tareas que no son tareas.
    if (como === COMO_LLEGO.SIN_TURNOS_GUARDIA) continue;

    const inicio = inicioDeTurnoGuardiaEnLaZona(primerTurnoGuardia, zona);
    // Ya pasó el plazo en que taparlo servía de algo.
    if (inicio.getTime() < ahora.getTime() - DIAS_HACIA_ATRAS * MS_POR_DIA) continue;

    if (!corresponde({ como, ausencia, regla, ahora })) continue;

    const veces = (ausencia.aviso_ausencia_veces ?? 0) + 1;
    const yaEmpezo = inicio.getTime() <= ahora.getTime();

    await notificarCoordinador({
      evento: EVENTO_POR_CLASE[como],
      prestadoraId,
      ...mensajeDelSistema(EVENTO_POR_CLASE[como], idioma, {
        asistente: nombres.get(ausencia.asistente_id) ?? null,
        fechaInicio: ausencia.fecha_inicio,
        fechaFin: ausencia.fecha_fin,
        fecha: primerTurnoGuardia.fecha,
        horaInicio: primerTurnoGuardia.hora_inicio,
        horaFin: primerTurnoGuardia.hora_fin,
        pacientes: (pacientesPorTurnoGuardia.get(primerTurnoGuardia.id) ?? []).map((p) => p.nombre),
        turnos_guardia: turnosSinNadie.length,
        yaEmpezo,
        horas: Math.round(Math.abs(horas ?? 0)),
        veces,
      }),
    });

    const { error: errorUpdate } = await supabase
      .from('ausencias')
      .update({
        aviso_ausencia_at: ahora.toISOString(),
        aviso_ausencia_veces: veces,
        aviso_ausencia_clase: como,
      })
      .eq('prestadora_id', prestadoraId)
      .eq('id', ausencia.id);
    if (errorUpdate) {
      console.error(`Error marcando el aviso de ausencia (${ausencia.id}):`, errorUpdate.message);
    }
  }
}

/** Las que la persona confirma antes de volver. Si terminan solas, la base ya les puso la vuelta. */
const conVueltaAConfirmar = (ausencia) => ausencia.tipo === VACACIONES || ausencia.tipo === FRANCO;

/** Qué mensaje sale por una vuelta sin confirmar, según la clase de ausencia y de quién es. */
function eventoDeLaVuelta(ausencia) {
  if (conVueltaAConfirmar(ausencia)) {
    return ausencia.asistente_id
      ? 'vuelta_de_vacaciones_sin_confirmar'
      : 'vuelta_de_vacaciones_de_coordinador_sin_confirmar';
  }
  return ausencia.asistente_id ? 'vuelta_de_ausencia_sin_confirmar' : 'vuelta_de_coordinador_sin_confirmar';
}

/** Desde qué día se pregunta por la vuelta: la que se confirma, antes de que termine. */
function desdeCuandoSePregunta(ausencia, regla) {
  const vuelve = sumarDias(ausencia.fecha_fin, 1);
  return conVueltaAConfirmar(ausencia) ? sumarDias(vuelve, -regla.dias_para_confirmar_la_vuelta) : vuelve;
}

/** Cada cuántas horas se repite, antes de la fecha de vuelta y después. */
function horasEntrePreguntas(ausencia, regla, hoy) {
  return ausencia.fecha_fin < hoy ? regla.horas_entre_mensajes_pasada_la_vuelta : regla.horas_entre_mensajes_antes_de_la_vuelta;
}

/**
 * Se le pide a quien corresponde que confirme la vuelta de una persona ausente.
 *
 * Vacaciones y francos: la Prestadora decide, para cada clase, si la persona confirma la vuelta. Si no
 * la pide, la base pone la vuelta y no hay mensaje. Si la pide y faltan los días que fijó, sale el
 * mensaje para que la llamen, y se repite cada tantas horas, distintas antes y después de la fecha.
 * Las demás ausencias: pasada la fecha prevista se pregunta si la persona volvió, y se insiste hasta que alguien anote la vuelta o una nueva
 * fecha prevista. Cambiar la fecha vuelve a poner la cuenta en cero (lo hace la base).
 *
 * Por un Asistente se le pregunta a quien coordina; por un Coordinador, a la administración. Son dos
 * mensajes distintos para que la Prestadora pueda mandar cada uno a quien corresponde.
 */
async function preguntarLaVuelta({ prestadoraId, ausencias, regla, idioma, hoy, ahora }) {
  const sinConfirmar = ausencias.filter((a) =>
    !a.fecha_vuelta_real && a.fecha_fin && a.fecha_inicio <= hoy && desdeCuandoSePregunta(a, regla) <= hoy
    && necesitaNotificar({
      ultimaNotificacionAt: a.pregunta_vuelta_at,
      intervaloMinutos: horasEntrePreguntas(a, regla, hoy) * 60,
      ahora,
    }));
  if (!sinConfirmar.length) return;

  const nombresAsistentes = await nombresDeAsistentes(
    [...new Set(sinConfirmar.map((a) => a.asistente_id).filter(Boolean))], prestadoraId);
  const nombresUsuarios = await nombresDeUsuarios(
    [...new Set(sinConfirmar.map((a) => a.usuario_id).filter(Boolean))], prestadoraId);

  for (const ausencia of sinConfirmar) {
    const evento = eventoDeLaVuelta(ausencia);
    const veces = (ausencia.pregunta_vuelta_veces ?? 0) + 1;
    await notificarCoordinador({
      evento,
      prestadoraId,
      ...mensajeDelSistema(evento, idioma, {
        nombre: ausencia.asistente_id
          ? nombresAsistentes.get(ausencia.asistente_id)
          : nombresUsuarios.get(ausencia.usuario_id),
        fecha: ausencia.fecha_fin,
        vencida: ausencia.fecha_fin < hoy,
        esFranco: ausencia.tipo === FRANCO,
        veces,
      }),
    });

    const { error } = await supabase
      .from('ausencias')
      .update({ pregunta_vuelta_at: ahora.toISOString(), pregunta_vuelta_veces: veces })
      .eq('prestadora_id', prestadoraId)
      .eq('id', ausencia.id);
    if (error) console.error(`Error marcando la pregunta de la vuelta (${ausencia.id}):`, error.message);
  }
}

/** Cómo se llama cada Coordinador ausente. */
async function nombresDeUsuarios(ids, prestadoraId) {
  const nombres = new Map();
  if (!ids.length) return nombres;
  const { data, error } = await supabase
    .from('usuarios')
    .select('id, nombre')
    .eq('prestadora_id', prestadoraId)
    .in('id', ids);
  if (error) {
    console.error(`Error leyendo los nombres de los Coordinadores ausentes (prestadora ${prestadoraId}):`, error.message);
    return nombres;
  }
  for (const fila of data ?? []) nombres.set(fila.id, fila.nombre);
  return nombres;
}

/**
 * Si toca avisar ahora.
 *
 * La que cambió de clase avisa siempre: lo que entró como tarea resultó ser una alarma, y callarla
 * porque «ya se avisó» sería perder el momento en que el mensaje importa. La que sigue igual,
 * depende de la clase: la urgente insiste cada tantas horas, la que llegó con margen se dice una
 * sola vez. Repetir cada dos horas algo que tiene tres días es el modo más rápido de que la
 * Coordinadora deje de leer los mensajes.
 */
function corresponde({ como, ausencia, regla, ahora }) {
  if (ausencia.aviso_ausencia_clase && ausencia.aviso_ausencia_clase !== como) return true;
  if (como === COMO_LLEGO.CON_TIEMPO) return !ausencia.aviso_ausencia_at;
  return necesitaNotificar({
    ultimaNotificacionAt: ausencia.aviso_ausencia_at,
    intervaloMinutos: regla.horas_entre_avisos * 60,
    ahora,
  });
}

/** Cómo se llama cada ausente, para que el mensaje diga quién falta y no un identificador. */
async function nombresDeAsistentes(ids, prestadoraId) {
  const nombres = new Map();
  if (!ids.length) return nombres;
  const { data, error } = await supabase
    .from('asistentes')
    .select('id, nombre')
    .eq('prestadora_id', prestadoraId)
    .in('id', ids);
  if (error) {
    // Sin el nombre el mensaje sale igual, diciendo «Un Asistente»: es peor no avisar.
    console.error(`Error leyendo los nombres de los ausentes (prestadora ${prestadoraId}):`, error.message);
    return nombres;
  }
  for (const fila of data ?? []) nombres.set(fila.id, fila.nombre);
  return nombres;
}

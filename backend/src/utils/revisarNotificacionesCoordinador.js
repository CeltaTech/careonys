import { supabase } from '../db/connection.js';
import { notificarCoordinador, avisarPorWhatsapp } from './whatsapp.js';
import { enviarPushCliente, enviarPushUsuarioPanel } from './push.js';
import { configuracionEvento, enviarEmail } from './email.js';
import { correoDe } from './correoDeUnaPersona.js';
import { cuentasDeLasFilas } from './cuentaDeLaFila.js';
import { escalonesYaAvisados, escalarSiCorresponde, URL_DE_CONTINUIDAD } from './avisosDeEscalon.js';
import { revisarEmergenciasPorWhatsapp } from './emergenciaPorWhatsapp.js';
import { necesitaNotificar, sinCorreoAlInsistir } from './insistencia.js';
import { pacientesDeTurnoGuardia, pacientesDeTurnosGuardia } from './pacientesDeTurnoGuardia.js';
import { avisarCierre } from './convocatoriaDeRelevo.js';
import { intervaloParaPremura, intervaloDeEmergencia } from './umbralesPremura.js';
import { reglaDeLaToma, tomadasAhora } from './tomasDeAlarma.js';
import { TIPOS_DE_ALARMA } from './alarmasTomadas.js';
import {
  ACCIONES, SITUACIONES, claveDelEgreso, claveDelIncidente, leTocaSola, numerosDeLaAlarma, situacionesDeLaPrestadora,
} from './situacionesDeAlarma.js';
import { horasEntre } from './horasDeTurnoGuardia.js';
import { mensajeDelSistema } from '../i18n/avisos.js';
import { idiomaDeLaPrestadora } from '../i18n/idiomaDeLaPrestadora.js';
import { FICHA_NOMBRE } from './fichaDelPaciente.js';
import { notificaClientePorDefecto } from './catalogoAvisos.js';
import { diaEnLaZona, momentoEnLaZona, zonaDeLaPrestadora } from './relojDeLaPrestadora.js';

// Insistencia al Coordinador según premura, con coordinador de respaldo si no hay
// reacción, parametrizado por prestadora
// (configuracion_escalada_coordinador). Corre cada pocos minutos, mismo patrón que
// ausenciaAutomatica.js — recorre TODAS las prestadoras licenciatarias por igual.
//
// "Premura" = minutos transcurridos desde que se detectó la alerta/incidente. Cada
// prestadora define sus propios tramos en umbrales_premura (más urgente = intervalo de
// insistencia más corto). Mientras no pase ultima_notificacion_at + intervalo_actual, el
// cron no vuelve a avisar — evita mandar el mismo mensaje en cada corrida de 5 minutos.
//
// Las tres revisiones corren cada una aparte: si la de las alertas falla, los incidentes y los
// turnos de guardia sin cerrar se revisan igual en esta vuelta.
export async function revisarNotificacionesCoordinador() {
  await recorrerLasConfiguraciones(async (config, ahora, idioma, reglaDeLasTomas) => {
    await revisionAparte('alertas tempranas', config, () => revisarAlertas(config, ahora, idioma, reglaDeLasTomas));
    await revisionAparte('incidentes de relevo', config, () => revisarIncidentes(config, ahora, idioma, reglaDeLasTomas));
    await revisionAparte('guardias sin cerrar', config, () => revisarTurnosGuardiaSinCerrar(config, ahora, idioma, reglaDeLasTomas));
  });
}

async function revisionAparte(clase, config, revisar) {
  try {
    await revisar();
  } catch (err) {
    console.error(`No se pudo revisar ${clase} (prestadora ${config.prestadora_id}):`, err?.message ?? err);
  }
}

// Las emergencias no van en la vuelta de cinco minutos: tienen la suya, cada minuto
// (`server.js`). Con la de cinco, una emergencia que la Prestadora pidió repetir cada minuto se
// repetía igual cada cinco. El Egreso sin relevo va en esta misma vuelta: insiste al ritmo de las
// emergencias, porque el Paciente puede estar solo.
export async function revisarEmergenciasSinTomar() {
  await recorrerLasConfiguraciones(async (config, ahora, idioma, reglaDeLasTomas) => {
    await revisionAparte('emergencias', config, () => revisarEmergencias(config, ahora, idioma, reglaDeLasTomas));
    await revisionAparte('emergencias por WhatsApp', config, () => revisarEmergenciasPorWhatsapp(config, ahora, idioma, reglaDeLasTomas));
    await revisionAparte('egresos sin relevo', config, () => revisarEgresos(config, ahora, idioma, reglaDeLasTomas));
  });
}

async function recorrerLasConfiguraciones(revisar) {
  // SIN PRESTADORA A PROPÓSITO
  // Es el arranque de un trabajo de fondo, que no tiene sesión de nadie. No trae dato de ninguna
  // Prestadora: trae la configuración de cada una con su identificador, y a partir de ahí el
  // trabajo recorre de a una, nombrándola en cada consulta de adentro —el idioma, la regla de las
  // tomas, las alertas, las emergencias, los incidentes y los turnos de guardia sin cerrar salen todos de `config.prestadora_id`.
  const { data: configuraciones, error } = await supabase
    .from('configuracion_escalada_coordinador')
    .select('*');

  if (error) {
    console.error('Error consultando configuracion_escalada_coordinador:', error.message);
    return;
  }
  if (!configuraciones?.length) {
    // Sin ninguna configuración a la vista no se revisa nada: que quede dicho, porque una
    // configuración que el trabajo no alcanza a leer deja todas las alarmas calladas.
    console.error('Ninguna configuración de la escalada al Coordinador a la vista: no se revisó ninguna alarma.');
    return;
  }

  const ahora = new Date();

  // El idioma se pregunta una vez por Prestadora y no una por mensaje: todos los que salen en esta
  // vuelta los lee la misma gente, la del Panel de esa Prestadora.
  for (const config of configuraciones) {
    // La hora de los turnos de guardia es la de la casa del Paciente, no la del servidor: se leen
    // en la zona de la Prestadora. Sin zona, esa Prestadora no se revisa en esta vuelta.
    let zona;
    try {
      zona = await zonaDeLaPrestadora(supabase, config.prestadora_id);
    } catch (e) {
      console.error(`Error leyendo la zona horaria (prestadora ${config.prestadora_id}):`, e.message);
      continue;
    }
    const idioma = await idiomaDeLaPrestadora(supabase, config.prestadora_id);
    // Cuánto dura hacerse cargo de una alarma también se pregunta una vez por Prestadora: es el
    // mismo número para todas las clases de alarma que siguen.
    const reglaDeLasTomas = await reglaDeLaToma(config.prestadora_id);
    // Las emergencias y urgencias de la Prestadora, con sus acciones y sus tiempos. Sin poder leerlas
    // rigen los valores generales: ver `situacionesDeAlarma.js`.
    const situaciones = await situacionesDeLaPrestadora(config.prestadora_id);
    await revisar({ ...config, zona, situaciones }, ahora, idioma, reglaDeLasTomas);
  }
}

// Mensaje de guardia que terminó y nadie cerró.
//
// Un turno de guardia sin cerrar suele ser señal de problemas, así que nunca puede quedar así: quien
// coordina tiene que tomar cartas en el asunto apenas pasa la hora de cierre.
//
// Los minutos de espera no están escritos acá (regla 1 de CLAUDE.md §7): salen de
// `minutos_gracia_cierre_turno_guardia`, que cada Prestadora edita desde el Panel. Quince es con lo
// que arranca la columna en la base, no una regla del producto.
//
// Va adentro de este archivo y no en uno propio porque es el mismo recorrido: una vuelta por
// Prestadora, con la misma configuración de premura, la misma insistencia y el mismo
// Coordinador de respaldo que las alertas tempranas y los incidentes de relevo. Un proceso
// aparte tendría que volver a leer la misma tabla para hacer exactamente lo mismo.
const MS_POR_MINUTO = 60 * 1000;
const MS_POR_HORA = 60 * MS_POR_MINUTO;

async function revisarTurnosGuardiaSinCerrar(config, ahora, idioma, reglaDeLasTomas) {
  const {
    prestadora_id: prestadoraId,
    umbrales_premura: umbrales,
    minutos_antes_backup: minutosAntesBackup,
    coordinador_backup_id: backupId,
    minutos_gracia_cierre_turno_guardia: minutosDeGracia,
    horas_antes_aviso_grave_sin_cerrar: horasAntesDeEscalar,
    zona,
  } = config;

  // Sin margen configurado no se avisa nada. La columna tiene valor por defecto, así que esto
  // solo pasa si alguien lo puso en nulo a mano: mejor callarse que inventar un número.
  if (!minutosDeGracia) return;

  // No hay tope hacia atrás: un turno de guardia sin cerrar no se arregla con el paso del tiempo, y
  // ninguna puede envejecer fuera de la vista. La pantalla del Panel ya pregunta lo mismo sin
  // límite; esta revisión preguntaba sólo por la última semana y se contradecían.
  const { data: turnos_guardia, error } = await supabase
    .from('turnos_guardia')
    .select('id, fecha, hora_inicio, hora_fin, dias_hasta_el_fin, paciente_id, checkout_at, aviso_sin_cerrar_at, aviso_sin_cerrar_veces, aviso_sin_cerrar_backup_at, aviso_sin_cerrar_grave_at, asistentes(nombre)')
    .eq('prestadora_id', prestadoraId)
    .eq('estado', 'activa')
    .is('cerrada_at', null)
    .lte('fecha', diaEnLaZona(ahora, zona));

  if (error) {
    console.error(`Error consultando guardias sin cerrar (prestadora ${prestadoraId}):`, error.message);
    return;
  }
  if (!turnos_guardia?.length) return;

  // A quiénes atendía el turno de guardia. Mismo criterio que el mensaje de guardia sin cubrir: un turno
  // puede cubrir a más de un Paciente y nombrar a uno solo le esconde al Coordinador la mitad
  // de lo que quedó sin confirmar.
  let pacientesPorTurnoGuardia;
  try {
    pacientesPorTurnoGuardia = await pacientesDeTurnosGuardia(supabase, prestadoraId, turnos_guardia, `id, ${FICHA_NOMBRE}`);
  } catch (e) {
    console.error(`Error leyendo los Pacientes de las guardias sin cerrar (prestadora ${prestadoraId}):`, e.message);
    return;
  }

  // De cuáles ya se hizo cargo alguien. Una alarma tomada no insiste y tampoco escala: escalar
  // existe porque nadie reacciona, y acá alguien reaccionó. Cuando a la toma se le cumple el rato,
  // la alarma vuelve al punto en que estaba.
  const tomadas = await tomadasAhora({
    prestadoraId,
    tipo: TIPOS_DE_ALARMA.TURNO_GUARDIA_SIN_CERRAR,
    ahora,
    regla: reglaDeLasTomas,
  });

  // Y hasta qué escalón subió cada una. Una consulta por clase de alarma, no una por turno de guardia.
  const escalonesQueSalieron = await escalonesYaAvisados({
    prestadoraId,
    tipo: TIPOS_DE_ALARMA.TURNO_GUARDIA_SIN_CERRAR,
  });

  await unaPorUna(turnos_guardia, 'guardia sin cerrar', async (turno_guardia) => {
    if (tomadas.has(turno_guardia.id)) return;
    const fin = finDelTurnoGuardia(turno_guardia, zona);
    if (!fin) return;

    // El plazo que la Prestadora eligió todavía no venció: el turno de guardia recién terminó y el
    // Asistente puede estar cerrándola en este momento.
    const vencimiento = fin.getTime() + minutosDeGracia * MS_POR_MINUTO;
    if (ahora.getTime() < vencimiento) return;

    const minutosPremura = (ahora.getTime() - vencimiento) / MS_POR_MINUTO;
    const intervalo = intervaloParaPremura(umbrales, minutosPremura);

    const veces = (turno_guardia.aviso_sin_cerrar_veces ?? 0) + 1;
    const pasos = pasosDeLaAlarma('guardia sin cerrar', turno_guardia.id);

    // Cada escalón corre aparte (`pasosDeLaAlarma`): la insistencia que rebota en el cupo de correo
    // no puede dejar sin salir el aviso al respaldo, a la administración ni la alarma grave.
    await pasos('la insistencia', async () => {
      if (
        necesitaNotificar({ ultimaNotificacionAt: turno_guardia.aviso_sin_cerrar_at, intervaloMinutos: intervalo, ahora })
        && await anotarElAviso({
          tabla: 'turnos_guardia',
          prestadoraId,
          id: turno_guardia.id,
          columna: 'aviso_sin_cerrar_at',
          anterior: turno_guardia.aviso_sin_cerrar_at,
          cambios: { aviso_sin_cerrar_at: ahora.toISOString(), aviso_sin_cerrar_veces: veces },
        })
      ) {
        await notificarCoordinador({
          evento: 'turno_guardia_sin_cerrar',
          prestadoraId,
          ...mensajeDelSistema('turno_guardia_sin_cerrar', idioma, datosDelTurnoGuardia(turno_guardia, pacientesPorTurnoGuardia, fin, ahora, veces)),
        });

        // Y al Cliente, si la Prestadora lo tiene encendido para este evento. La jornada que
        // quedó abierta le importa a quien está esperando a su Paciente, no solamente a quien
        // coordina. El texto es el suyo y no lleva nada de adentro.
        await notificarClienteSiCorresponde({
          evento: 'turno_guardia_sin_cerrar',
          prestadoraId,
          turnoGuardiaId: turno_guardia.id,
          textos: mensajeDelSistema('turno_guardia_sin_cerrar_cliente', idioma, datosDelTurnoGuardia(turno_guardia, pacientesPorTurnoGuardia, fin, ahora, veces)),
          idioma,
        });
      }
    });

    await pasos('el aviso al respaldo', async () => {
      if (
        backupId && !turno_guardia.aviso_sin_cerrar_backup_at && minutosPremura >= minutosAntesBackup
      ) {
        await notificarCoordinadorBackup({
          alarma: { tabla: 'turnos_guardia', id: turno_guardia.id, columna: 'aviso_sin_cerrar_backup_at' },
          ahora,
          backupId,
          prestadoraId,
          idioma,
          ...mensajeDelSistema('turno_guardia_sin_cerrar_respaldo', idioma, {
            fecha: turno_guardia.fecha,
            horaInicio: turno_guardia.hora_inicio,
            horaFin: turno_guardia.hora_fin,
            minutosDeAtraso: minutosPremura,
          }),
        });
      }
    });

    // Los escalones que amplían quién se entera: la administración desde la primera alarma, en
    // esta misma vuelta, y todos los Coordinadores cuando la alarma lleva el rato configurado. El
    // cuerpo es el mismo que ya salió; lo que cambia es a quién le llega.
    await pasos('la escalada', () => escalarSiCorresponde({
      prestadoraId,
      tipo: TIPOS_DE_ALARMA.TURNO_GUARDIA_SIN_CERRAR,
      referenciaId: turno_guardia.id,
      minutosPremura,
      config,
      idioma,
      ahora,
      yaSalieron: escalonesQueSalieron,
      texto: mensajeDelSistema('turno_guardia_sin_cerrar_respaldo', idioma, {
        fecha: turno_guardia.fecha,
        horaInicio: turno_guardia.hora_inicio,
        horaFin: turno_guardia.hora_fin,
        minutosDeAtraso: minutosPremura,
      }).texto,
    }));

    // El tercer escalón. A esta altura la insistencia al Coordinador y el mensaje a su respaldo
    // ya salieron y no alcanzaron: el turno de guardia lleva horas abierta. Deja de ser un mensaje de
    // operación y pasa a ser una emergencia, que sale una sola vez por su propio evento y a
    // sus propios destinatarios.
    await pasos('la alarma grave', async () => {
      if (
        horasAntesDeEscalar &&
        !turno_guardia.aviso_sin_cerrar_grave_at &&
        minutosPremura >= horasAntesDeEscalar * 60 &&
        await anotarElAviso({
          tabla: 'turnos_guardia',
          prestadoraId,
          id: turno_guardia.id,
          columna: 'aviso_sin_cerrar_grave_at',
          anterior: null,
          cambios: { aviso_sin_cerrar_grave_at: ahora.toISOString() },
        })
      ) {
        await notificarCoordinador({
          evento: 'turno_guardia_sin_cerrar_grave',
          prestadoraId,
          ...mensajeDelSistema('turno_guardia_sin_cerrar_grave', idioma, datosDelTurnoGuardia(turno_guardia, pacientesPorTurnoGuardia, fin, ahora)),
        });

        await notificarClienteSiCorresponde({
          evento: 'turno_guardia_sin_cerrar_grave',
          prestadoraId,
          turnoGuardiaId: turno_guardia.id,
          textos: mensajeDelSistema('turno_guardia_sin_cerrar_grave_cliente', idioma, datosDelTurnoGuardia(turno_guardia, pacientesPorTurnoGuardia, fin, ahora)),
          idioma,
        });
      }
    });
  });
}

// EL AVISO SE ANOTA ANTES DE SALIR, Y SÓLO LO ANOTA UNA VUELTA.
//
// Anotado después, un envío rechazado dejaba la alarma sin marcar y la vuelta siguiente lo volvía a
// mandar: cada cinco minutos, sin fin. Así se agotó una vez el cupo diario de correo con quince
// turnos de guardia de prueba que nadie había cerrado. Anotado antes, el rechazado espera su intervalo como
// cualquier otro aviso, y la insistencia sigue al ritmo que eligió la Prestadora.
//
// Y se anota sólo si sigue como estaba cuando se leyó: si otra vuelta ya lo anotó en el medio, ésta
// no lo manda. Devuelve si quedó anotado por esta vuelta.
export async function anotarElAviso({ tabla, prestadoraId, id, columna, anterior, cambios }) {
  let consulta = supabase.from(tabla).update(cambios).eq('prestadora_id', prestadoraId).eq('id', id);
  consulta = anterior ? consulta.eq(columna, anterior) : consulta.is(columna, null);
  const { data, error } = await consulta.select('id');
  if (error) throw error;
  return (data?.length ?? 0) > 0;
}

// De a una alarma por vez, y la que falla no frena a las que siguen. Un aviso que no sale —el
// despachante de correo rechazando el envío, por ejemplo— lanza adentro de la alarma, que ya quedó
// anotada (`anotarElAviso`) y vuelve a salir cuando le toque; sin esto cortaba la vuelta entera de la
// Prestadora y las alarmas que venían detrás no se revisaban ni escalaban.
export async function unaPorUna(alarmas, clase, revisarUna) {
  for (const alarma of alarmas) {
    try {
      await revisarUna(alarma);
    } catch (err) {
      console.error(`No salió el aviso de ${clase} (${alarma.id}):`, err?.message ?? err);
    }
  }
}

// Y adentro de una alarma, cada escalón por su lado. La insistencia, el aviso al respaldo, la
// escalada y la alarma grave son avisos distintos a gente distinta: si uno no sale —el correo sin
// cupo, por ejemplo—, los que vienen detrás salen igual en esta vuelta. Si el primero que falla
// cortara la alarma entera, una guardia sin cerrar pasaría horas sin escalar ni volverse grave
// mientras la insistencia rebota.
export function pasosDeLaAlarma(clase, id) {
  return async (paso, correr) => {
    try {
      await correr();
    } catch (err) {
      console.error(`No salió ${paso} de ${clase} (${id}):`, err?.message ?? err);
    }
  };
}

// Cuándo terminaba el turno de guardia. La duración sale de `horasEntre()` y no de restar las dos horas
// acá, porque esa resta tiene un caso que no se ve a simple vista: un turno de guardia de 08:00 a 08:00
// dura veinticuatro horas, no cero, y una de 20:00 a 06:00 cruza la medianoche. Esa regla vive
// en un solo lugar (utils/horasDeTurnoGuardia.js, regla 12 de CLAUDE.md §7).
//
// Las horas son las de la casa del Paciente, así que el inicio se lee en la zona de la Prestadora.
function finDelTurnoGuardia(turno_guardia, zona) {
  if (!turno_guardia.fecha || !turno_guardia.hora_inicio || !turno_guardia.hora_fin) return null;
  let inicio;
  try {
    inicio = momentoEnLaZona(turno_guardia.fecha, turno_guardia.hora_inicio, zona);
  } catch {
    return null;
  }
  return new Date(inicio.getTime() + horasEntre(turno_guardia.hora_inicio, turno_guardia.hora_fin, turno_guardia.dias_hasta_el_fin) * MS_POR_HORA);
}

// Si el turno de un incidente ya terminó. Sin fin conocido —un turno de guardia que no se pudo leer— se
// contesta que no: mejor seguir avisando que cerrar un incidente a ciegas.
export function elTurnoGuardiaYaTermino(turno_guardia, ahora) {
  return !!turno_guardia?.fin && ahora >= turno_guardia.fin;
}

// Lo que los dos mensajes de guardia sin cerrar —el de rutina y el que escala— necesitan saber
// para dejar al Coordinador en condiciones de actuar sin entrar al Panel a averiguar nada: a
// quién se atendía, a qué hora terminaba, cuánto hace que venció el plazo y —lo que decide qué
// hacer— si el Asistente marcó su salida. Las palabras las pone el catálogo, en el idioma que
// corresponda; acá van solamente los datos.
function datosDelTurnoGuardia(turno_guardia, pacientesPorTurnoGuardia, fin, ahora, veces) {
  return {
    fecha: turno_guardia.fecha,
    horaInicio: turno_guardia.hora_inicio,
    horaFin: turno_guardia.hora_fin,
    pacientes: (pacientesPorTurnoGuardia.get(turno_guardia.id) ?? []).map((p) => p.nombre),
    asistente: turno_guardia.asistentes?.nombre ?? '',
    minutosDeAtraso: (ahora.getTime() - fin.getTime()) / MS_POR_MINUTO,
    salidaMarcada: !!turno_guardia.checkout_at,
    veces,
  };
}

// A una persona no se le muestra un identificador de guardia. Las alertas tempranas y los
// incidentes de relevo guardan el id del turno de guardia, así que antes de armar los mensajes se leen de
// una sola vez los turnos de guardia de toda la vuelta y se dejan listos los mismos datos que ya llevan
// los mensajes de guardia sin cerrar: la fecha, las horas y los Pacientes.
const TURNO_GUARDIA_QUE_NO_SE_PUDO_LEER = { fecha: '—', horaInicio: '—', horaFin: '—', pacientes: [] };

// La Prestadora es obligatoria y va primero: una lista de identificadores no dice de quién es cada
// uno, y preguntar por ellos sin nombrarla alcanzaría turnos de guardia de otra Organización
// (`celtatech\CLAUDE.md` §5).
export async function datosDeLosTurnosGuardia(prestadoraId, turnoGuardiaIds, zona) {
  const ids = [...new Set((turnoGuardiaIds ?? []).filter(Boolean))];
  const mapa = new Map();
  if (ids.length === 0) return mapa;

  const { data: turnos_guardia, error } = await supabase
    .from('turnos_guardia')
    .select('id, fecha, hora_inicio, hora_fin, dias_hasta_el_fin, paciente_id, servicio_id, asistentes(nombre)')
    .eq('prestadora_id', prestadoraId)
    .in('id', ids);
  if (error) {
    console.error('Error leyendo las guardias de los avisos:', error.message);
    return mapa;
  }

  const coordinadorDeCadaServicio = await quienCoordinaCadaServicio(
    prestadoraId,
    (turnos_guardia ?? []).map((t) => t.servicio_id),
  );

  let pacientesPorTurnoGuardia = new Map();
  try {
    pacientesPorTurnoGuardia = await pacientesDeTurnosGuardia(supabase, prestadoraId, turnos_guardia ?? [], `id, ${FICHA_NOMBRE}`);
  } catch (err) {
    console.error('Error leyendo los Pacientes de las guardias de los avisos:', err.message);
  }

  for (const turno_guardia of turnos_guardia ?? []) {
    let inicio = null;
    try {
      inicio = momentoEnLaZona(turno_guardia.fecha, turno_guardia.hora_inicio, zona);
    } catch {
      inicio = null;
    }
    mapa.set(turno_guardia.id, {
      fecha: turno_guardia.fecha,
      horaInicio: turno_guardia.hora_inicio,
      horaFin: turno_guardia.hora_fin,
      pacientes: (pacientesPorTurnoGuardia.get(turno_guardia.id) ?? []).map((p) => p.nombre),
      asistente: turno_guardia.asistentes?.nombre ?? '',
      inicio,
      fin: finDelTurnoGuardia(turno_guardia, zona),
      coordinadorId: coordinadorDeCadaServicio.get(turno_guardia.servicio_id) ?? null,
    });
  }
  return mapa;
}

// Quién coordina cada Servicio, leído de una sola vez para toda la vuelta: a esa persona le llega el
// aviso al teléfono. Si no se puede leer, la alarma sale igual por WhatsApp y por correo.
async function quienCoordinaCadaServicio(prestadoraId, servicioIds) {
  const ids = [...new Set((servicioIds ?? []).filter(Boolean))];
  const mapa = new Map();
  if (ids.length === 0) return mapa;
  const { data, error } = await supabase
    .from('servicios')
    .select('id, coordinador_id')
    .eq('prestadora_id', prestadoraId)
    .in('id', ids);
  if (error) {
    console.error('Error leyendo quién coordina los Servicios de los avisos:', error.message);
    return mapa;
  }
  for (const servicio of data ?? []) mapa.set(servicio.id, servicio.coordinador_id ?? null);
  return mapa;
}

// El aviso al teléfono de una persona del Panel: el mismo asunto y texto que le llega por los otros
// medios, y al tocarlo se abre Continuidad o la dirección que se pida. Un aparato que no contesta no
// frena el resto de la vuelta. Devuelve si el aviso salió.
export async function avisarAlTelefono({ prestadoraId, usuarioId, asunto, texto, url = URL_DE_CONTINUIDAD }) {
  if (!usuarioId) return false;
  try {
    return await enviarPushUsuarioPanel(prestadoraId, usuarioId, { titulo: asunto, cuerpo: texto, url });
  } catch (e) {
    console.error(`Error mandando el aviso al teléfono (usuario ${usuarioId}):`, e.message);
    return false;
  }
}

async function revisarAlertas(config, ahora, idioma, reglaDeLasTomas) {
  const { prestadora_id: prestadoraId, minutos_antes_backup: minutosAntesBackup, coordinador_backup_id: backupId } = config;

  const { data: alertas, error } = await supabase
    .from('alertas_tempranas_turno_guardia')
    .select('id, turno_guardia_id, fuente, motivo, detectado_at, ultima_notificacion_at, veces_notificado, backup_notificado_at')
    .eq('prestadora_id', prestadoraId)
    .is('resuelto_at', null);

  if (error) {
    console.error(`Error consultando alertas_tempranas_turno_guardia (prestadora ${prestadoraId}):`, error.message);
    return;
  }

  // De cuáles ya se hizo cargo alguien. Ver el comentario de los turnos de guardia sin cerrar.
  const tomadas = await tomadasAhora({
    prestadoraId,
    tipo: TIPOS_DE_ALARMA.ALERTA_TEMPRANA,
    ahora,
    regla: reglaDeLasTomas,
  });

  const escalonesQueSalieron = await escalonesYaAvisados({
    prestadoraId,
    tipo: TIPOS_DE_ALARMA.ALERTA_TEMPRANA,
  });

  const turnos_guardia = await datosDeLosTurnosGuardia(prestadoraId, (alertas ?? []).map((a) => a.turno_guardia_id), config.zona);

  await unaPorUna(alertas ?? [], 'alerta temprana', async (alerta) => {
    const pasos = pasosDeLaAlarma('alerta temprana', alerta.id);
    if (tomadas.has(alerta.id)) return;
    const turno_guardia = turnos_guardia.get(alerta.turno_guardia_id) ?? TURNO_GUARDIA_QUE_NO_SE_PUDO_LEER;
    const minutosPremura = (ahora.getTime() - new Date(alerta.detectado_at).getTime()) / 60_000;
    const numeros = numerosDeLaAlarma(config, { clave: SITUACIONES.POSIBLE_AUSENCIA });
    const intervalo = numeros.intervalo(minutosPremura);

    await pasos('la insistencia', async () => {
      if (
        necesitaNotificar({ ultimaNotificacionAt: alerta.ultima_notificacion_at, intervaloMinutos: intervalo, ahora })
        && await anotarElAviso({
          tabla: 'alertas_tempranas_turno_guardia',
          prestadoraId,
          id: alerta.id,
          columna: 'ultima_notificacion_at',
          anterior: alerta.ultima_notificacion_at,
          cambios: { ultima_notificacion_at: ahora.toISOString(), veces_notificado: (alerta.veces_notificado ?? 0) + 1 },
        })
      ) {
        const mensaje = mensajeDelSistema('alerta_temprana_sin_resolver', idioma, {
          ...turno_guardia,
          origen: mensajeDelSistema('origen_de_alerta', idioma, {
            fuente: alerta.fuente,
            nombre: turno_guardia.asistente,
            pacientes: turno_guardia.pacientes,
          }).texto,
          motivo: alerta.motivo,
          minutos: minutosPremura,
        });
        await notificarCoordinador({ evento: 'alerta_temprana_turno_guardia', prestadoraId, ...mensaje });
        await avisarAlTelefono({ prestadoraId, usuarioId: turno_guardia.coordinadorId, ...mensaje });

        // La salida sin entrada entra por acá: es una alerta temprana de guardia, y al Cliente
        // le llega diciendo que hay algo pendiente, sin el motivo interno ni el origen.
        await notificarClienteSiCorresponde({
          evento: 'alerta_temprana_turno_guardia',
          prestadoraId,
          turnoGuardiaId: alerta.turno_guardia_id,
          textos: mensajeDelSistema('alerta_temprana_turno_guardia_cliente', idioma, turno_guardia),
          idioma,
        });
      }
    });

    await pasos('el aviso al respaldo', async () => {
      if (
        backupId && !alerta.backup_notificado_at && minutosPremura >= minutosAntesBackup
      ) {
        await notificarCoordinadorBackup({
          alarma: { tabla: 'alertas_tempranas_turno_guardia', id: alerta.id, columna: 'backup_notificado_at' },
          ahora,
          backupId,
          prestadoraId,
          idioma,
          ...mensajeDelSistema('alerta_temprana_respaldo', idioma, { ...turno_guardia, minutos: minutosPremura }),
        });
      }
    });

    // Ver el comentario de los turnos de guardia sin cerrar.
    await pasos('la escalada', () => escalarSiCorresponde({
      prestadoraId,
      tipo: TIPOS_DE_ALARMA.ALERTA_TEMPRANA,
      referenciaId: alerta.id,
      minutosPremura,
      config: numeros.escalada,
      idioma,
      ahora,
      yaSalieron: escalonesQueSalieron,
      texto: mensajeDelSistema('alerta_temprana_respaldo', idioma, {
        ...turno_guardia,
        minutos: minutosPremura,
      }).texto,
    }));
  });
}

// La emergencia que nadie atendió insiste al ritmo de su situación, y sin uno propio, al de las
// emergencias. Sube por la misma escalera que las demás alarmas: insiste a quien coordina, la
// administración la recibe en el momento, y a todos los Coordinadores les llega cuando lo decidió la
// Prestadora. El
// mensaje es el mismo que salió cuando el Asistente la avisó, y dice de qué turno de guardia se trata y nada
// más: lo que escribió el Asistente se lee en el Panel.
async function revisarEmergencias(config, ahora, idioma, reglaDeLasTomas) {
  const { prestadora_id: prestadoraId } = config;

  const { data: emergencias, error } = await supabase
    .from('emergencias_turno_guardia')
    .select('id, turno_guardia_id, reportado_at, ultima_notificacion_at, veces_notificado, relevo_de_emergencia, situacion_id')
    .eq('prestadora_id', prestadoraId)
    .is('atendida_at', null);

  if (error) {
    console.error(`Error consultando emergencias_turno_guardia (prestadora ${prestadoraId}):`, error.message);
    return;
  }
  if (!emergencias?.length) return;

  // Ver el comentario de los turnos de guardia sin cerrar.
  const tomadas = await tomadasAhora({
    prestadoraId,
    tipo: TIPOS_DE_ALARMA.EMERGENCIA,
    ahora,
    regla: reglaDeLasTomas,
  });

  const escalonesQueSalieron = await escalonesYaAvisados({
    prestadoraId,
    tipo: TIPOS_DE_ALARMA.EMERGENCIA,
  });

  const clientesAvisados = await clientesYaAvisados(prestadoraId, TIPOS_DE_ALARMA.EMERGENCIA);

  const turnos_guardia = await datosDeLosTurnosGuardia(prestadoraId, emergencias.map((e) => e.turno_guardia_id), config.zona);

  await unaPorUna(emergencias, 'emergencia', async (emergencia) => {
    const pasos = pasosDeLaAlarma('emergencia', emergencia.id);
    const turno_guardia = turnos_guardia.get(emergencia.turno_guardia_id) ?? TURNO_GUARDIA_QUE_NO_SE_PUDO_LEER;
    // El Relevo de emergencia viaja por la misma alarma, con su propio aviso.
    const evento = emergencia.relevo_de_emergencia ? 'relevo_de_emergencia' : 'emergencia_en_turno_guardia';
    const mensaje = mensajeDelSistema(evento, idioma, {
      fecha: turno_guardia.fecha,
      horaInicio: turno_guardia.horaInicio,
      horaFin: turno_guardia.horaFin,
    });
    const minutosPremura = (ahora.getTime() - new Date(emergencia.reportado_at).getTime()) / 60_000;
    const numeros = numerosDeLaAlarma(config, {
      id: emergencia.situacion_id,
      clave: emergencia.relevo_de_emergencia ? SITUACIONES.RELEVO_DE_EMERGENCIA : null,
    });

    // El aviso al Cliente sale aunque alguien haya tomado la alarma: tomarla no es resolverla.
    if (!clientesAvisados.has(emergencia.id) && leTocaSola(numeros.situacion, ACCIONES.CLIENTE, minutosPremura)) {
      await pasos('el aviso al Cliente', () => avisarAlClientePorLaAlarma({
        tipo: TIPOS_DE_ALARMA.EMERGENCIA,
        referenciaId: emergencia.id,
        prestadoraId,
        turnoGuardiaId: emergencia.turno_guardia_id,
        evento,
        textos: mensajeDelSistema(`${evento}_cliente`, idioma, turno_guardia),
      }));
    }

    if (tomadas.has(emergencia.id)) return;
    const intervalo = numeros.intervalo(minutosPremura);

    await pasos('la insistencia', async () => {
      if (
        necesitaNotificar({ ultimaNotificacionAt: emergencia.ultima_notificacion_at, intervaloMinutos: intervalo, ahora })
        && await anotarElAviso({
          tabla: 'emergencias_turno_guardia',
          prestadoraId,
          id: emergencia.id,
          columna: 'ultima_notificacion_at',
          anterior: emergencia.ultima_notificacion_at,
          cambios: { ultima_notificacion_at: ahora.toISOString(), veces_notificado: (emergencia.veces_notificado ?? 0) + 1 },
        })
      ) {
        await notificarCoordinador({ evento, prestadoraId, ...mensaje, sinCorreo: sinCorreoAlInsistir(emergencia.veces_notificado) });
        await avisarAlTelefono({ prestadoraId, usuarioId: turno_guardia.coordinadorId, ...mensaje });
      }
    });

    // Ver el comentario de los turnos de guardia sin cerrar.
    await pasos('la escalada', () => escalarSiCorresponde({
      prestadoraId,
      tipo: TIPOS_DE_ALARMA.EMERGENCIA,
      referenciaId: emergencia.id,
      minutosPremura,
      config: numeros.escalada,
      idioma,
      ahora,
      yaSalieron: escalonesQueSalieron,
      texto: mensaje.texto,
    }));
  });
}

async function revisarIncidentes(config, ahora, idioma, reglaDeLasTomas) {
  const {
    prestadora_id: prestadoraId,
    minutos_antes_backup: minutosAntesBackup,
    coordinador_backup_id: backupId,
  } = config;

  const { data: incidentes, error } = await supabase
    .from('incidentes_relevo')
    .select('id, turno_guardia_entrante_id, turno_guardia_saliente_id, nivel_actual, iniciado_at, ultima_notificacion_at, veces_notificado, backup_notificado_at, cliente_avisado_at, resuelto_at, titular_llego_at, titular_decision')
    .eq('prestadora_id', prestadoraId)
    // Las abiertas, y las que se resolvieron con un reemplazo pero el titular llegó después y quien
    // coordina todavía no decidió cuál de los dos se queda: ésas esperan a una persona igual que una
    // abierta, y escalan igual.
    .or('resuelto_at.is.null,and(titular_llego_at.not.is.null,titular_decision.is.null)');

  if (error) {
    console.error(`Error consultando incidentes_relevo (prestadora ${prestadoraId}):`, error.message);
    return;
  }

  // De cuáles ya se hizo cargo alguien. Ver el comentario de los turnos de guardia sin cerrar.
  const tomadas = await tomadasAhora({
    prestadoraId,
    tipo: TIPOS_DE_ALARMA.INCIDENTE_RELEVO,
    ahora,
    regla: reglaDeLasTomas,
  });

  const escalonesQueSalieron = await escalonesYaAvisados({
    prestadoraId,
    tipo: TIPOS_DE_ALARMA.INCIDENTE_RELEVO,
  });

  const turnos_guardia = await datosDeLosTurnosGuardia(prestadoraId, (incidentes ?? []).map((i) => i.turno_guardia_entrante_id), config.zona);

  await unaPorUna(incidentes ?? [], 'incidente de relevo', async (incidente) => {
    const pasos = pasosDeLaAlarma('incidente de relevo', incidente.id);
    const turno_guardia = turnos_guardia.get(incidente.turno_guardia_entrante_id) ?? TURNO_GUARDIA_QUE_NO_SE_PUDO_LEER;
    const esperaLaDecision = Boolean(incidente.resuelto_at);
    if (esperaLaDecision && (!incidente.titular_llego_at || incidente.titular_decision)) return;

    // Terminado el turno, ya no hay a quién mandar: el incidente se cierra solo como que no fue
    // nadie, y deja de avisar. Va antes de mirar si alguien lo tomó, porque tomarlo no cambia que
    // el turno ya pasó.
    // La que espera la decisión no se cierra sola: el turno de guardia tiene quién lo cubra, y
    // falta que quien coordina diga cuál de los dos se queda.
    // A los Asistentes a los que se les preguntó si podían cubrirlo se les avisa que el pedido se
    // cerró, igual que cuando lo cierra la llegada del titular o la elección de un reemplazo.
    if (!esperaLaDecision && elTurnoGuardiaYaTermino(turno_guardia, ahora)) {
      const { data: cerrado, error: errorCierre } = await supabase
        .from('incidentes_relevo')
        .update({ resuelto_at: ahora.toISOString(), resuelto_por_tipo: 'nadie', resuelto_por_id: null })
        .eq('prestadora_id', prestadoraId)
        .eq('id', incidente.id)
        .is('resuelto_at', null)
        .select('id');
      if (errorCierre) throw errorCierre;
      if (cerrado?.length) await pasos('el aviso de cierre a los consultados', () => avisarCierre(prestadoraId, incidente.id));
      return;
    }

    // El aviso al Cliente sale aunque alguien haya tomado la alarma: tomarla no es resolverla. Con el
    // titular y el reemplazo los dos en el domicilio, al Cliente no le falta nadie: no se le avisa.
    if (!esperaLaDecision) await pasos('el aviso al Cliente', () => avisarAlClienteSiVencioElPlazo({
      tabla: 'incidentes_relevo',
      prestadoraId,
      alarma: incidente,
      turnoGuardiaId: incidente.turno_guardia_entrante_id,
      desde: desdeCuandoNoVino(incidente, turno_guardia),
      minutos: config.minutos_aviso_cliente_no_vino,
      ahora,
      evento: 'incidente_relevo_sin_resolver',
      textos: mensajeDelSistema('incidente_relevo_cliente', idioma, turno_guardia),
    }));

    if (tomadas.has(incidente.id)) return;
    // La que espera la decisión cuenta desde que llegó el titular, no desde que se abrió el pedido.
    const desdeCuando = esperaLaDecision ? incidente.titular_llego_at : incidente.iniciado_at;
    const minutosPremura = (ahora.getTime() - new Date(desdeCuando).getTime()) / 60_000;
    const numeros = numerosDeLaAlarma(config, { clave: claveDelIncidente(incidente) });
    const intervalo = numeros.intervalo(minutosPremura);

    await pasos('la insistencia', async () => {
      if (
        necesitaNotificar({ ultimaNotificacionAt: incidente.ultima_notificacion_at, intervaloMinutos: intervalo, ahora })
        && await anotarElAviso({
          tabla: 'incidentes_relevo',
          prestadoraId,
          id: incidente.id,
          columna: 'ultima_notificacion_at',
          anterior: incidente.ultima_notificacion_at,
          cambios: { ultima_notificacion_at: ahora.toISOString(), veces_notificado: (incidente.veces_notificado ?? 0) + 1 },
        })
      ) {
        const mensaje = mensajeDelSistema(esperaLaDecision ? 'titular_llego_con_reemplazo' : 'incidente_relevo_sin_resolver', idioma, { ...turno_guardia, minutos: minutosPremura });
        await notificarCoordinador({ evento: 'incidente_relevo_sin_resolver', prestadoraId, ...mensaje });
        await avisarAlTelefono({ prestadoraId, usuarioId: turno_guardia.coordinadorId, ...mensaje });
      }
    });

    await pasos('el aviso al respaldo', async () => {
      if (
        backupId && !incidente.backup_notificado_at && minutosPremura >= minutosAntesBackup
      ) {
        await notificarCoordinadorBackup({
          alarma: { tabla: 'incidentes_relevo', id: incidente.id, columna: 'backup_notificado_at' },
          ahora,
          backupId,
          prestadoraId,
          idioma,
          ...mensajeDelSistema(esperaLaDecision ? 'titular_llego_con_reemplazo' : 'incidente_relevo_respaldo', idioma, { ...turno_guardia, minutos: minutosPremura }),
        });
      }
    });

    // Ver el comentario de los turnos de guardia sin cerrar.
    await pasos('la escalada', () => escalarSiCorresponde({
      prestadoraId,
      tipo: TIPOS_DE_ALARMA.INCIDENTE_RELEVO,
      referenciaId: incidente.id,
      minutosPremura,
      config: numeros.escalada,
      idioma,
      ahora,
      yaSalieron: escalonesQueSalieron,
      texto: mensajeDelSistema(esperaLaDecision ? 'titular_llego_con_reemplazo' : 'incidente_relevo_respaldo', idioma, {
        ...turno_guardia,
        minutos: minutosPremura,
      }).texto,
    }));
  });
}

// Desde cuándo cuenta el plazo del Asistente que no vino: desde que se abrió el pedido de relevo,
// pero nunca antes de la hora en que el turno de guardia empezaba. El pedido puede abrirse antes,
// cuando el titular avisa que se demora, y hasta esa hora el Paciente no está solo.
export function desdeCuandoNoVino(incidente, turno_guardia) {
  const abierto = incidente?.iniciado_at ? new Date(incidente.iniciado_at) : null;
  const inicio = turno_guardia?.inicio instanceof Date ? turno_guardia.inicio : null;
  if (!abierto || Number.isNaN(abierto.getTime())) return inicio;
  if (!inicio || Number.isNaN(inicio.getTime())) return abierto;
  return abierto > inicio ? abierto : inicio;
}

// Si ya venció el plazo del aviso al Cliente. Sin plazo cargado no vence nunca: la configuración
// del relevo está sin confirmar y la Prestadora no puede asignar turnos de guardia. El cero vale y
// quiere decir «en el momento».
export function vencioElPlazoDelCliente({ desde, minutos, ahora }) {
  if (minutos === null || minutos === undefined || minutos === '') return false;
  const plazo = Number(minutos);
  if (!Number.isFinite(plazo) || plazo < 0) return false;
  if (!(desde instanceof Date) || Number.isNaN(desde.getTime())) return false;
  return ahora.getTime() >= desde.getTime() + plazo * MS_POR_MINUTO;
}

// El aviso al Cliente de una alarma que nadie resolvió a tiempo. Sale una sola vez por alarma, y
// la Prestadora no lo apaga: vencido su plazo, el Cliente se entera. Se anota antes de mandarlo,
// por la misma razón que los demás avisos (`anotarElAviso`).
async function avisarAlClienteSiVencioElPlazo({ tabla, prestadoraId, alarma, turnoGuardiaId, desde, minutos, ahora, evento, textos }) {
  if (alarma.cliente_avisado_at) return;
  if (!vencioElPlazoDelCliente({ desde, minutos, ahora })) return;
  // A quién avisarle se lee antes de anotar: si la lectura falla, el aviso sigue pendiente y sale en
  // la vuelta siguiente.
  const clienteIds = await clientesDelTurnoGuardia(prestadoraId, turnoGuardiaId);
  const anotado = await anotarElAviso({
    tabla,
    prestadoraId,
    id: alarma.id,
    columna: 'cliente_avisado_at',
    anterior: null,
    cambios: { cliente_avisado_at: ahora.toISOString() },
  });
  if (!anotado) return;
  await avisarAlCliente({ evento, prestadoraId, turnoGuardiaId, textos, clienteIds });
}

// El Asistente que se fue sin que llegara el relevo insiste al Coordinador al ritmo de las
// emergencias, o al que la Prestadora le puso a esa situación, hasta que alguien lo atiende en el
// Panel. Sube a los demás Coordinadores y a la administración como cualquier alarma, y al vencer su
// plazo le avisa al Cliente. El que anotó el relevo al entrar con el código del Cliente no insiste ni avisa al
// Cliente: el relevo ya está en el domicilio, y el Coordinador recibió su aviso al anotarse.
async function revisarEgresos(config, ahora, idioma, reglaDeLasTomas) {
  const { prestadora_id: prestadoraId } = config;

  const { data: egresos, error } = await supabase
    .from('egresos_sin_relevo')
    .select('id, turno_guardia_id, origen, detectado_at, cliente_avisado_at, ultima_notificacion_at, veces_notificado')
    .eq('prestadora_id', prestadoraId)
    .is('atendido_at', null)
    .neq('origen', 'relevo_sin_nadie');

  if (error) {
    console.error(`Error consultando egresos_sin_relevo (prestadora ${prestadoraId}):`, error.message);
    return;
  }
  if (!egresos?.length) return;

  // Ver el comentario de los turnos de guardia sin cerrar.
  const tomadas = await tomadasAhora({
    prestadoraId,
    tipo: TIPOS_DE_ALARMA.EGRESO_SIN_RELEVO,
    ahora,
    regla: reglaDeLasTomas,
  });

  const escalonesQueSalieron = await escalonesYaAvisados({
    prestadoraId,
    tipo: TIPOS_DE_ALARMA.EGRESO_SIN_RELEVO,
  });

  const turnos_guardia = await datosDeLosTurnosGuardia(prestadoraId, egresos.map((e) => e.turno_guardia_id), config.zona);

  await unaPorUna(egresos, 'egreso sin relevo', async (egreso) => {
    const pasos = pasosDeLaAlarma('egreso sin relevo', egreso.id);
    const turno_guardia = turnos_guardia.get(egreso.turno_guardia_id) ?? TURNO_GUARDIA_QUE_NO_SE_PUDO_LEER;

    const minutosPremura = (ahora.getTime() - new Date(egreso.detectado_at).getTime()) / 60_000;
    const numeros = numerosDeLaAlarma(config, { clave: claveDelEgreso(egreso.origen) });

    // Sale al vencer el plazo, o antes si la Prestadora dejó esa acción para que se haga sola. Es un
    // solo aviso: los dos caminos se anotan en la misma columna.
    await pasos('el aviso al Cliente', () => avisarAlClienteSiVencioElPlazo({
      tabla: 'egresos_sin_relevo',
      prestadoraId,
      alarma: egreso,
      turnoGuardiaId: egreso.turno_guardia_id,
      desde: new Date(egreso.detectado_at),
      minutos: leTocaSola(numeros.situacion, ACCIONES.CLIENTE, minutosPremura) ? 0 : config.minutos_aviso_cliente_se_fue,
      ahora,
      evento: 'egreso_sin_relevo',
      textos: mensajeDelSistema('egreso_sin_relevo_cliente', idioma, turno_guardia),
    }));

    if (tomadas.has(egreso.id)) return;
    // Sin un número propio insiste al ritmo de las emergencias también cuando es una urgencia: el
    // Paciente puede estar solo.
    const intervalo = numeros.situacion?.minutos_entre_avisos ?? intervaloDeEmergencia(config, minutosPremura);
    const mensaje = mensajeDelSistema('egreso_sin_relevo', idioma, { ...turno_guardia, origen: egreso.origen });
    await pasos('la insistencia', async () => {
      if (
        necesitaNotificar({ ultimaNotificacionAt: egreso.ultima_notificacion_at, intervaloMinutos: intervalo, ahora })
        && await anotarElAviso({
          tabla: 'egresos_sin_relevo',
          prestadoraId,
          id: egreso.id,
          columna: 'ultima_notificacion_at',
          anterior: egreso.ultima_notificacion_at,
          cambios: { ultima_notificacion_at: ahora.toISOString(), veces_notificado: (egreso.veces_notificado ?? 0) + 1 },
        })
      ) {
        await notificarCoordinador({ evento: 'egreso_sin_relevo', prestadoraId, ...mensaje, sinCorreo: sinCorreoAlInsistir(egreso.veces_notificado) });
        await avisarAlTelefono({ prestadoraId, usuarioId: turno_guardia.coordinadorId, ...mensaje });
      }
    });

    // Ver el comentario de los turnos de guardia sin cerrar.
    await pasos('la escalada', () => escalarSiCorresponde({
      prestadoraId,
      tipo: TIPOS_DE_ALARMA.EGRESO_SIN_RELEVO,
      referenciaId: egreso.id,
      minutosPremura,
      config: numeros.escalada,
      idioma,
      ahora,
      yaSalieron: escalonesQueSalieron,
      texto: mensaje.texto,
    }));
  });
}

// De qué alarmas de esta clase ya se le avisó al Cliente. Sin poder leerlo se devuelve vacío: el
// registro es único por alarma y por acción, así que el aviso igual no sale dos veces.
async function clientesYaAvisados(prestadoraId, tipo) {
  const { data, error } = await supabase
    .from('acciones_de_alarma_ejecutadas')
    .select('referencia_id')
    .eq('prestadora_id', prestadoraId)
    .eq('tipo', tipo)
    .eq('accion', ACCIONES.CLIENTE);
  if (error) {
    console.error(`Error leyendo a qué Clientes se les avisó (prestadora ${prestadoraId}):`, error.message);
    return new Set();
  }
  return new Set((data ?? []).map((fila) => fila.referencia_id));
}

/**
 * El aviso al Cliente de una alarma, una sola vez por alarma. Lo usan la vuelta, cuando la Prestadora
 * dejó la acción para que se haga sola, y Continuidad, cuando la dispara una persona. Se anota antes
 * de mandarlo, por la misma razón que los demás avisos (`anotarElAviso`).
 *
 * @returns {Promise<boolean>} si salió ahora; falso cuando ya había salido.
 */
export async function avisarAlClientePorLaAlarma({ tipo, referenciaId, prestadoraId, turnoGuardiaId, evento, textos, ejecutadaPor = null }) {
  const clienteIds = await clientesDelTurnoGuardia(prestadoraId, turnoGuardiaId);
  const { error } = await supabase
    .from('acciones_de_alarma_ejecutadas')
    .insert({ prestadora_id: prestadoraId, tipo, referencia_id: referenciaId, accion: ACCIONES.CLIENTE, ejecutada_por: ejecutadaPor });
  if (error?.code === '23505') return false;
  if (error) throw new Error(error.message);
  await avisarAlCliente({ evento, prestadoraId, turnoGuardiaId, textos, clienteIds });
  return true;
}

// "Ausente sin relevo previo" es una alerta crítica: a diferencia del respaldo de mensajes de
// rutina (revisarRecordatoriosPush.js), acá va push + WhatsApp a la vez, nunca uno de respaldo
// del otro. Para los eventos que lo admiten, cada Prestadora decide si se le avisa al Cliente.
//
// SIRVE A MÁS DE UN EVENTO. La jornada que quedó abierta y la salida sin entrada le importan al
// Cliente por el mismo motivo que el relevo que no llegó: es su Paciente el que quedó del otro
// lado. Lo que cambia entre un evento y otro es el texto y qué turno de guardia se mira; a quién se le
// avisa, por qué canales y con qué condición se decide una sola vez, acá.
async function notificarClienteSiCorresponde({ evento, prestadoraId, turnoGuardiaId, textos }) {
  const config = await configuracionEvento(evento, prestadoraId);
  if (!(config?.notificar_cliente ?? notificaClientePorDefecto(evento))) return;
  await avisarAlCliente({ evento, prestadoraId, turnoGuardiaId, textos, config });
}

// Los Clientes de los Pacientes de un turno de guardia, sin repetir. Lanza si no los puede leer.
//
// Un turno puede cubrir a más de un Paciente, y cada uno tiene su propio Cliente esperando.
// Se avisa a todos: el Cliente del segundo Paciente se quedó igual de sin cuidado que el del
// primero, y no enterarse es exactamente lo que este mensaje existe para evitar.
export async function clientesDelTurnoGuardia(prestadoraId, turnoGuardiaId) {
  const { data: turno_guardia, error } = await supabase
    .from('turnos_guardia')
    .select('id, paciente_id')
    .eq('prestadora_id', prestadoraId)
    .eq('id', turnoGuardiaId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!turno_guardia) return [];
  const pacientes = await pacientesDeTurnoGuardia(supabase, prestadoraId, turno_guardia, 'id, cliente_id');
  return [...new Set(pacientes.map((p) => p.cliente_id).filter(Boolean))];
}

// El aviso a los Clientes de los Pacientes de un turno de guardia, sin preguntar si la Prestadora
// lo quiere: quien llama ya lo decidió. Llega siempre al teléfono; por WhatsApp, sólo si la
// Prestadora tiene el canal y la plantilla aprobada del evento, porque sin plantilla no hay forma
// de empezar una conversación.
export async function avisarAlCliente({ evento, prestadoraId, turnoGuardiaId, textos, config: configDelEvento, clienteIds: clientesYaLeidos }) {
  if (!textos?.titulo || !textos?.cuerpo) return;
  const config = configDelEvento ?? await configuracionEvento(evento, prestadoraId);

  const clienteIds = clientesYaLeidos ?? await clientesDelTurnoGuardia(prestadoraId, turnoGuardiaId);
  if (clienteIds.length === 0) return;

  // Los identificadores son de Legajo; el teléfono es de la persona y vive en su cuenta.
  // Sin poder leerlo, el aviso sale igual a la aplicación.
  let cuentas = new Map();
  try {
    cuentas = await cuentasDeLasFilas('clientes', clienteIds, 'telefono', prestadoraId);
  } catch (err) {
    console.error(`Error leyendo el teléfono de los Clientes (${evento}, turno_guardia ${turnoGuardiaId}):`, err.message);
  }
  const telefonoPorCliente = new Map([...cuentas].map(([id, datos]) => [id, datos?.telefono ?? null]));

  // El mensaje del Cliente es suyo: dice cuál es el turno de guardia y qué pasó, y nada más. Ni el nivel
  // de escalada, ni los minutos de la cuenta interna, ni ningún identificador. Lo arma quien
  // llama, con el catálogo del evento que corresponda.
  const { titulo, cuerpo } = textos;

  for (const clienteId of clienteIds) {
    await enviarPushCliente(prestadoraId, clienteId, { titulo, cuerpo, url: '/' });

    const telefono = telefonoPorCliente.get(clienteId);
    if (!telefono) continue;
    try {
      // Lo empieza la Prestadora, así que sale por la plantilla del mensaje, con los dos valores
      // del mensaje del Cliente: el título y el cuerpo.
      await avisarPorWhatsapp({ config, prestadoraId, telefono, valores: [titulo, cuerpo] });
    } catch (err) {
      console.error(`Error enviando WhatsApp a Cliente (${evento}, turno_guardia ${turnoGuardiaId}):`, err.message);
    }
  }
}

// El correo no se pide acá: `usuarios` no tiene esa columna —vive en la tabla de cuentas—, y
// pedírsela hacía que la consulta entera fallara con un error de columna desconocida. El código lo
// leía como «ese Coordinador no existe» y salía sin avisar: el escalón al respaldo no llegaba
// nunca, en silencio. Ahora el teléfono sale de `usuarios` y el correo de donde está
// (`correoDeUnaPersona.js`).
//
// La persona se lee antes de anotar el aviso: si la lectura falla, el escalón sigue pendiente y sale
// en la vuelta siguiente. Lo que se anota antes de mandar es el envío (`anotarElAviso`).
async function notificarCoordinadorBackup({ alarma, ahora, backupId, prestadoraId, texto, idioma }) {
  const { data: usuario, error } = await supabase
    .from('usuarios')
    .select('telefono')
    .eq('prestadora_id', prestadoraId)
    .eq('id', backupId)
    .maybeSingle();
  if (error) throw new Error(error.message);

  const anotado = await anotarElAviso({
    ...alarma,
    prestadoraId,
    anterior: null,
    cambios: { [alarma.columna]: ahora.toISOString() },
  });
  if (!anotado) return;
  if (!usuario) {
    console.error(`El Coordinador de respaldo ${backupId} no existe en la Prestadora ${prestadoraId}.`);
    return;
  }

  const textos = mensajeDelSistema('escalada_a_respaldo', idioma);

  // Al teléfono del respaldo, además de los otros medios: es la persona que tiene que reaccionar.
  await avisarAlTelefono({ prestadoraId, usuarioId: backupId, asunto: textos.asunto, texto });

  await notificarCoordinador({
    evento: 'incidente_relevo_sin_resolver',
    prestadoraId,
    ...textos,
    texto,
    telefono: usuario.telefono,
  });

  // Y al correo de esa persona, además. Lo de arriba sale por WhatsApp al número del respaldo, y si
  // ese canal no está andando cae al correo general de la Prestadora, que es el que ya recibió la
  // insistencia: el escalón se quedaría sin llegarle justamente a quien tenía que reaccionar. Que
  // reciba las dos cosas cuando el WhatsApp sí sale es preferible a que no reciba ninguna.
  try {
    const correo = await correoDe({ prestadoraId, usuarioId: backupId });
    if (!correo) return;
    await enviarEmail({ to: correo, asunto: textos.asunto, texto, prestadoraId });
  } catch (e) {
    console.error(`Error avisándole al Coordinador de respaldo (${backupId}):`, e.message);
  }
}

// LA PRESENCIA DEL ASISTENTE DURANTE EL TURNO DE GUARDIA.
//
// Mientras el turno de guardia está en curso, la aplicación del Asistente queda abierta y le manda
// al backend una señal cada minuto (`POST /app-asistentes/turnos-guardia/:id/senal-de-presencia`).
// Cada tantos minutos, los que fija la Prestadora, la señal trae además la ubicación, y de ese
// control queda sólo si el teléfono estaba dentro o fuera del domicilio, y la hora. Las coordenadas
// las borra la base al cerrar el turno de guardia.
//
// Esta vuelta corre cada minuto, de a una Prestadora por vez (`server.js`), y mira tres cosas:
//
//   - La aplicación cerrada: pasaron más minutos sin señal que los que tolera la Prestadora.
//   - El teléfono fuera sin aviso: el último control dio fuera y no hay una Salida con el Paciente
//     abierta. Sólo con el consentimiento del Asistente para la ubicación durante el turno.
//   - La salida excedida: la Salida con el Paciente abierta pasó el tiempo máximo de la Prestadora.
//
// Cada una abre una alarma de presencia, que se resuelve sola cuando la situación termina. Mientras
// nadie la atiende, el Panel suena. Las dos primeras cuentan además como un posible Egreso sin
// relevo: se anota con la función que ya existe, que le manda la alarma al Coordinador y le insiste.
// La salida excedida manda su propia alarma e insiste al ritmo de las emergencias de la Prestadora.
//
// Todo depende del control de la ubicación durante el turno de guardia de la Prestadora, que viene
// encendido de fábrica. Si ella lo apaga, las alarmas abiertas se resuelven y no se abre ninguna.

import { enLaPrestadora } from '../db/connection.js';
import { mensajeDelSistema } from '../i18n/avisos.js';
import { idiomaDeLaPrestadora } from '../i18n/idiomaDeLaPrestadora.js';
import { notificarCoordinador } from './whatsapp.js';
import { zonaDeLaPrestadora } from './relojDeLaPrestadora.js';
import { necesitaNotificar, sinCorreoAlInsistir } from './insistencia.js';
import { intervaloDeEmergencia } from './umbralesPremura.js';
import { tomadasAhora } from './tomasDeAlarma.js';
import { TIPOS_DE_ALARMA } from './alarmasTomadas.js';
import { situacionDe, situacionesDeLaPrestadora, SITUACIONES } from './situacionesDeAlarma.js';
import { anotarEgresoSinRelevo, ORIGENES_DEL_EGRESO } from './egresoSinRelevo.js';
import { anotarElAviso, avisarAlTelefono, datosDeLosTurnosGuardia, unaPorUna } from './revisarNotificacionesCoordinador.js';

const TRABAJO = 'presencia durante el turno de guardia';
const MS_POR_MINUTO = 60_000;

export const CLASES_DE_ALARMA = Object.freeze({
  APLICACION_CERRADA: 'aplicacion_cerrada',
  FUERA_SIN_AVISO: 'fuera_sin_aviso',
  SALIDA_EXCEDIDA: 'salida_excedida',
});

export const EVENTO_DE_LA_PRESENCIA = 'presencia_en_el_turno_guardia';

// Las dos alarmas que pueden ser un Egreso sin relevo, con su origen.
const ORIGEN_DE_LA_CLASE = {
  [CLASES_DE_ALARMA.APLICACION_CERRADA]: ORIGENES_DEL_EGRESO.APLICACION_CERRADA,
  [CLASES_DE_ALARMA.FUERA_SIN_AVISO]: ORIGENES_DEL_EGRESO.UBICACION_FUERA,
};

const MENSAJE_DE_LA_CLASE = {
  [CLASES_DE_ALARMA.APLICACION_CERRADA]: 'presencia_aplicacion_cerrada',
  [CLASES_DE_ALARMA.FUERA_SIN_AVISO]: 'presencia_fuera_sin_aviso',
  [CLASES_DE_ALARMA.SALIDA_EXCEDIDA]: 'salida_con_el_paciente_excedida',
};

const COLUMNAS_DE_LA_PRESTADORA = 'control_de_ubicacion_en_el_turno_guardia, minutos_entre_controles_de_ubicacion, minutos_de_aplicacion_cerrada_tolerados, minutos_maximos_de_salida_con_el_paciente';

function minutosDesde(momento, ahora) {
  if (!momento) return 0;
  return Math.max(0, (ahora.getTime() - new Date(momento).getTime()) / MS_POR_MINUTO);
}

/**
 * Qué alarmas tienen que estar abiertas en un turno de guardia en curso. No lee nada: lo recibe.
 *
 *   turno              `{ checkin_at, ultima_senal_de_la_aplicacion_at }`.
 *   ultimoControl      el último control de ubicación, `{ dentro, controlado_at }`, o null.
 *   salidaAbierta      la Salida con el Paciente abierta, `{ empezada_at }`, o null.
 *   ultimaSalidaTerminadaAt  cuándo terminó la última salida, o null. Un control anterior a eso
 *                      se tomó durante la salida y no dice nada de ahora.
 *   config             las columnas de la Prestadora.
 *   conConsentimiento  si el Asistente aceptó la ubicación durante el turno.
 *
 * Sin señal todavía, cuenta desde la llegada: una aplicación que nunca mandó ninguna está cerrada.
 */
export function estadoDeLaPresencia({ turno, ultimoControl, salidaAbierta, ultimaSalidaTerminadaAt = null, config, conConsentimiento, ahora }) {
  const minutosSinSenal = minutosDesde(turno?.ultima_senal_de_la_aplicacion_at ?? turno?.checkin_at, ahora);
  const tolerados = Number(config?.minutos_de_aplicacion_cerrada_tolerados);
  const maximoDeSalida = Number(config?.minutos_maximos_de_salida_con_el_paciente);
  const minutosDeSalida = salidaAbierta ? minutosDesde(salidaAbierta.empezada_at, ahora) : 0;

  const controlVale = Boolean(ultimoControl)
    && (!ultimaSalidaTerminadaAt || new Date(ultimoControl.controlado_at) > new Date(ultimaSalidaTerminadaAt));

  return {
    [CLASES_DE_ALARMA.APLICACION_CERRADA]: Number.isFinite(tolerados) && tolerados > 0 && minutosSinSenal > tolerados,
    [CLASES_DE_ALARMA.FUERA_SIN_AVISO]: conConsentimiento === true && !salidaAbierta && controlVale && ultimoControl.dentro === false,
    [CLASES_DE_ALARMA.SALIDA_EXCEDIDA]: Boolean(salidaAbierta) && Number.isFinite(maximoDeSalida) && maximoDeSalida > 0 && minutosDeSalida > maximoDeSalida,
    minutosSinSenal: Math.floor(minutosSinSenal),
    minutosDeSalida: Math.floor(minutosDeSalida),
  };
}

/**
 * Los Asistentes, de entre `asistenteIds`, que aceptaron que la Prestadora controle su ubicación
 * durante el turno de guardia: consentimiento otorgado, no retirado, sobre el texto vigente que lo
 * dice. Usa la conexión de quien llama. Ante cualquier falla, nadie: es un control de privacidad y
 * falla cerrado.
 */
export async function aceptaronLaUbicacionEnElTurno(db, prestadoraId, asistenteIds) {
  const ids = [...new Set((asistenteIds ?? []).filter(Boolean))];
  if (!prestadoraId || ids.length === 0) return new Set();
  const { data, error } = await db
    .from('consentimientos_asistente')
    .select('asistente_id, textos_consentimiento!inner(control_de_ubicacion_en_el_turno_guardia, es_borrador, vigente_hasta)')
    .eq('prestadora_id', prestadoraId)
    .eq('clave', 'seguimiento_ubicacion')
    .eq('decision', 'otorgado')
    .is('retirado_at', null)
    .in('asistente_id', ids)
    .eq('textos_consentimiento.control_de_ubicacion_en_el_turno_guardia', true)
    .eq('textos_consentimiento.es_borrador', false)
    .is('textos_consentimiento.vigente_hasta', null);
  if (error) {
    console.error('Error consultando el consentimiento de ubicación durante el turno:', error.message);
    return new Set();
  }
  return new Set((data ?? []).map((c) => c.asistente_id));
}

/**
 * La presencia de los turnos de guardia en curso de una Prestadora: abre, resuelve y avisa.
 */
export async function revisarLaPresencia(prestadoraId, ahora = new Date()) {
  if (!prestadoraId) return;
  await enLaPrestadora(prestadoraId, TRABAJO, (db) => revisarCon(db, prestadoraId, ahora));
}

async function revisarCon(db, prestadoraId, ahora) {
  const { data: prestadora, error: errorPrestadora } = await db
    .from('prestadoras')
    .select(COLUMNAS_DE_LA_PRESTADORA)
    .eq('id', prestadoraId)
    .maybeSingle();
  if (errorPrestadora) throw new Error(errorPrestadora.message);

  const { data: abiertas, error: errorAbiertas } = await db
    .from('alarmas_de_presencia')
    .select('id, turno_guardia_id, clase, abierta_at, atendida_at, ultima_notificacion_at, veces_notificado')
    .eq('prestadora_id', prestadoraId)
    .is('resuelta_at', null);
  if (errorAbiertas) throw new Error(errorAbiertas.message);

  // Apagado: no queda ninguna abierta y no se abre ninguna.
  if (prestadora?.control_de_ubicacion_en_el_turno_guardia !== true) {
    await resolver(db, prestadoraId, abiertas ?? [], ahora);
    return;
  }

  const { data: turnos, error: errorTurnos } = await db
    .from('turnos_guardia')
    .select('id, asistente_id, checkin_at, ultima_senal_de_la_aplicacion_at')
    .eq('prestadora_id', prestadoraId)
    .eq('estado', 'activa')
    .not('checkin_at', 'is', null)
    .is('checkout_at', null);
  if (errorTurnos) throw new Error(errorTurnos.message);

  const enCurso = new Map((turnos ?? []).map((t) => [t.id, t]));
  // La de un turno de guardia que ya no está en curso se resuelve, aunque el cierre lo haga la base.
  await resolver(db, prestadoraId, (abiertas ?? []).filter((a) => !enCurso.has(a.turno_guardia_id)), ahora);
  if (enCurso.size === 0) return;

  const ids = [...enCurso.keys()];
  const desde = new Date(Math.min(...[...enCurso.values()].map((t) => new Date(t.checkin_at).getTime()))).toISOString();

  const [{ data: controles, error: errorControles }, { data: salidas, error: errorSalidas }, conConsentimiento] = await Promise.all([
    db.from('controles_de_ubicacion_del_turno_guardia')
      .select('turno_guardia_id, dentro, controlado_at')
      .eq('prestadora_id', prestadoraId)
      .in('turno_guardia_id', ids)
      .gte('controlado_at', desde)
      .order('controlado_at', { ascending: false }),
    db.from('salidas_con_el_paciente')
      .select('id, turno_guardia_id, empezada_at, terminada_at')
      .eq('prestadora_id', prestadoraId)
      .in('turno_guardia_id', ids),
    aceptaronLaUbicacionEnElTurno(db, prestadoraId, [...enCurso.values()].map((t) => t.asistente_id)),
  ]);
  if (errorControles) throw new Error(errorControles.message);
  if (errorSalidas) throw new Error(errorSalidas.message);

  const ultimoControl = new Map();
  for (const c of controles ?? []) if (!ultimoControl.has(c.turno_guardia_id)) ultimoControl.set(c.turno_guardia_id, c);
  const salidaAbierta = new Map();
  const ultimaTerminada = new Map();
  for (const s of salidas ?? []) {
    if (!s.terminada_at) salidaAbierta.set(s.turno_guardia_id, s);
    else if (!ultimaTerminada.has(s.turno_guardia_id) || new Date(s.terminada_at) > new Date(ultimaTerminada.get(s.turno_guardia_id))) {
      ultimaTerminada.set(s.turno_guardia_id, s.terminada_at);
    }
  }

  const abiertaDe = new Map((abiertas ?? []).map((a) => [`${a.turno_guardia_id}:${a.clase}`, a]));
  // De cuáles ya se hizo cargo alguien: una alarma tomada no insiste mientras dura la toma.
  const tomadas = await tomadasAhora({ prestadoraId, tipo: TIPOS_DE_ALARMA.ALARMA_DE_PRESENCIA, ahora });
  const aResolver = [];
  const nuevas = [];
  const paraInsistir = [];
  const minutosDe = new Map();

  for (const turno of enCurso.values()) {
    const estado = estadoDeLaPresencia({
      turno,
      ultimoControl: ultimoControl.get(turno.id) ?? null,
      salidaAbierta: salidaAbierta.get(turno.id) ?? null,
      ultimaSalidaTerminadaAt: ultimaTerminada.get(turno.id) ?? null,
      config: prestadora,
      conConsentimiento: conConsentimiento.has(turno.asistente_id),
      ahora,
    });
    minutosDe.set(turno.id, estado);
    for (const clase of Object.values(CLASES_DE_ALARMA)) {
      const abierta = abiertaDe.get(`${turno.id}:${clase}`);
      if (estado[clase] && !abierta) nuevas.push({ turno_guardia_id: turno.id, clase });
      else if (!estado[clase] && abierta) aResolver.push(abierta);
      else if (estado[clase] && abierta && clase === CLASES_DE_ALARMA.SALIDA_EXCEDIDA && !tomadas.has(abierta.id)) paraInsistir.push(abierta);
    }
  }

  await resolver(db, prestadoraId, aResolver, ahora);

  const abiertasAhora = [];
  for (const nueva of nuevas) {
    const { data, error } = await db
      .from('alarmas_de_presencia')
      .insert({ prestadora_id: prestadoraId, ...nueva, abierta_at: ahora.toISOString() })
      .select('id, turno_guardia_id, clase, abierta_at, atendida_at, ultima_notificacion_at, veces_notificado');
    // Otra vuelta encimada ya la abrió: avisa ésa.
    if (error) {
      if (error.code !== '23505') console.error(`${TRABAJO}: no se pudo abrir la alarma ${nueva.clase}:`, error.message);
      continue;
    }
    if (data?.[0]) abiertasAhora.push(data[0]);
  }

  if (abiertasAhora.length === 0 && paraInsistir.length === 0) return;

  const [idioma, zona, { data: escalada }, situaciones] = await Promise.all([
    idiomaDeLaPrestadora(db, prestadoraId),
    zonaDeLaPrestadora(db, prestadoraId),
    db.from('configuracion_escalada_coordinador')
      .select('minutos_insistencia_emergencia, umbrales_premura')
      .eq('prestadora_id', prestadoraId)
      .maybeSingle(),
    situacionesDeLaPrestadora(prestadoraId),
  ]);
  const datos = await datosDeLosTurnosGuardia(prestadoraId, [...abiertasAhora, ...paraInsistir].map((a) => a.turno_guardia_id), zona);
  const contexto = { prestadoraId, idioma, datos, minutosDe, config: prestadora, escalada, situaciones, ahora };

  await unaPorUna(abiertasAhora, 'alarma de presencia', (alarma) => alarmaNueva(alarma, contexto));
  await unaPorUna(paraInsistir, 'salida con el Paciente excedida', (alarma) => insistir(alarma, contexto));
}

async function resolver(db, prestadoraId, alarmas, ahora) {
  const ids = alarmas.map((a) => a.id);
  if (ids.length === 0) return;
  const { error } = await db
    .from('alarmas_de_presencia')
    .update({ resuelta_at: ahora.toISOString() })
    .eq('prestadora_id', prestadoraId)
    .in('id', ids)
    .is('resuelta_at', null);
  if (error) console.error(`${TRABAJO}: no se pudieron resolver las alarmas:`, error.message);
}

// La alarma recién abierta. Si puede ser un Egreso sin relevo, se anota: la alarma al Coordinador
// la manda esa anotación y la insistencia la lleva la vuelta del Egreso. Si el turno de guardia ya
// tenía uno anotado por otro camino, o la base no lo dejó anotar, sale la alarma propia.
async function alarmaNueva(alarma, contexto) {
  const origen = ORIGEN_DE_LA_CLASE[alarma.clase];
  if (origen) {
    try {
      const egreso = await anotarEgresoSinRelevo({
        prestadoraId: contexto.prestadoraId,
        turnoGuardiaId: alarma.turno_guardia_id,
        origen,
        detectadoAt: contexto.ahora,
        avisar: true,
      });
      if (egreso.nuevo) {
        await anotarElAviso({
          tabla: 'alarmas_de_presencia',
          prestadoraId: contexto.prestadoraId,
          id: alarma.id,
          columna: 'ultima_notificacion_at',
          anterior: null,
          cambios: { ultima_notificacion_at: contexto.ahora.toISOString(), veces_notificado: 1 },
        });
        return;
      }
    } catch (err) {
      console.error(`${TRABAJO}: no se pudo anotar el Egreso sin relevo (${alarma.turno_guardia_id}):`, err?.message ?? err);
    }
  }
  await avisar(alarma, contexto);
}

async function insistir(alarma, contexto) {
  const intervalo = situacionDe(contexto.situaciones, { clave: SITUACIONES.ASISTENTE_FUERA })?.minutos_entre_avisos
    ?? intervaloDeEmergencia(contexto.escalada, minutosDesde(alarma.abierta_at, contexto.ahora));
  if (!necesitaNotificar({ ultimaNotificacionAt: alarma.ultima_notificacion_at, intervaloMinutos: intervalo, ahora: contexto.ahora })) return;
  await avisar(alarma, contexto);
}

// Se anota antes de avisar: dos vueltas encimadas no mandan la misma alarma dos veces.
async function avisar(alarma, { prestadoraId, idioma, datos, minutosDe, ahora }) {
  const anotado = await anotarElAviso({
    tabla: 'alarmas_de_presencia',
    prestadoraId,
    id: alarma.id,
    columna: 'ultima_notificacion_at',
    anterior: alarma.ultima_notificacion_at ?? null,
    cambios: { ultima_notificacion_at: ahora.toISOString(), veces_notificado: (alarma.veces_notificado ?? 0) + 1 },
  });
  if (!anotado) return;

  const turno = datos.get(alarma.turno_guardia_id) ?? {};
  const estado = minutosDe.get(alarma.turno_guardia_id) ?? {};
  const minutos = alarma.clase === CLASES_DE_ALARMA.SALIDA_EXCEDIDA ? estado.minutosDeSalida : estado.minutosSinSenal;
  const mensaje = mensajeDelSistema(MENSAJE_DE_LA_CLASE[alarma.clase], idioma, { ...turno, minutos }, prestadoraId);
  await notificarCoordinador({ evento: EVENTO_DE_LA_PRESENCIA, prestadoraId, ...mensaje, sinCorreo: sinCorreoAlInsistir(alarma.veces_notificado) });
  await avisarAlTelefono({ prestadoraId, usuarioId: turno.coordinadorId, ...mensaje });
}

/**
 * La configuración de la presencia de una Prestadora, leída con su trabajo: el Asistente no ve la
 * fila de la Prestadora. Ante cualquier falla, el control queda apagado para el teléfono, que es lo
 * que menos le pide; la revisión de cada minuto lee la suya aparte.
 */
export async function configuracionDeLaPresencia(prestadoraId) {
  if (!prestadoraId) return null;
  try {
    return await enLaPrestadora(prestadoraId, TRABAJO, async (db) => {
      const { data, error } = await db
        .from('prestadoras')
        .select(COLUMNAS_DE_LA_PRESTADORA)
        .eq('id', prestadoraId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data ?? null;
    });
  } catch (err) {
    console.error(`${TRABAJO}: no se pudo leer la configuración:`, err?.message ?? err);
    return null;
  }
}

/**
 * Resuelve la alarma abierta de una clase en un turno de guardia, cuando el Asistente hizo lo que
 * la cerraba: avisar la salida, o volver. Una falla no traba al Asistente; la vuelta de cada minuto
 * la resuelve después.
 */
export async function resolverLaAlarmaDelTurno(prestadoraId, turnoGuardiaId, clase, ahora = new Date()) {
  if (!prestadoraId || !turnoGuardiaId || !clase) return;
  try {
    await enLaPrestadora(prestadoraId, TRABAJO, async (db) => {
      const { error } = await db
        .from('alarmas_de_presencia')
        .update({ resuelta_at: ahora.toISOString() })
        .eq('prestadora_id', prestadoraId)
        .eq('turno_guardia_id', turnoGuardiaId)
        .eq('clase', clase)
        .is('resuelta_at', null);
      if (error) throw new Error(error.message);
    });
  } catch (err) {
    console.error(`${TRABAJO}: no se pudo resolver la alarma ${clase} (${turnoGuardiaId}):`, err?.message ?? err);
  }
}

/**
 * La señal de la aplicación abierta y, si viene, el control de ubicación. Con el trabajo de la
 * Prestadora, porque el Asistente no escribe ninguna de las dos. El control se guarda sólo con el
 * control encendido, con consentimiento y con el resultado de la comparación: sin domicilio con
 * coordenadas no hay dentro ni fuera. Devuelve si guardó el control.
 */
export async function anotarLaSenal({ prestadoraId, turnoGuardiaId, dentro = null, lat = null, lng = null, conConsentimiento = false, ahora = new Date() }) {
  return enLaPrestadora(prestadoraId, TRABAJO, async (db) => {
    const momento = ahora.toISOString();
    const { error: errorSenal } = await db
      .from('turnos_guardia')
      .update({ ultima_senal_de_la_aplicacion_at: momento })
      .eq('id', turnoGuardiaId)
      .eq('prestadora_id', prestadoraId)
      .is('checkout_at', null);
    if (errorSenal) throw new Error(errorSenal.message);

    if (dentro === null || !conConsentimiento) return false;
    const { data: prestadora, error: errorPrestadora } = await db
      .from('prestadoras')
      .select('control_de_ubicacion_en_el_turno_guardia')
      .eq('id', prestadoraId)
      .maybeSingle();
    if (errorPrestadora) throw new Error(errorPrestadora.message);
    if (prestadora?.control_de_ubicacion_en_el_turno_guardia !== true) return false;

    const { error } = await db
      .from('controles_de_ubicacion_del_turno_guardia')
      .insert({ prestadora_id: prestadoraId, turno_guardia_id: turnoGuardiaId, dentro, controlado_at: momento, lat, lng });
    if (error) throw new Error(error.message);
    return true;
  });
}

import { randomUUID } from 'node:crypto';
import { enLaPrestadora, clienteDelPedido } from '../db/connection.js';
import { enviarPushAsistente } from './push.js';
import { avisarPorWhatsapp, notificarCoordinador } from './whatsapp.js';
import { configuracionEvento } from './email.js';
import { avisarAlTelefono } from './revisarNotificacionesCoordinador.js';
import { avisarCambioDeAsistente } from './avisoCambioDeAsistente.js';
import { idiomaDeLaPrestadora } from '../i18n/idiomaDeLaPrestadora.js';
import { mensajeDelSistema } from '../i18n/avisos.js';
import { fechaParaLeer, sumarDias } from './fechas.js';
import { idsDePacientesDeTurnoGuardia } from './pacientesDeTurnoGuardia.js';
import { diasDeLaGuardiaMasLarga } from './guardiaMasLarga.js';
import { pesosYTopesDe } from './perfilesDeCandidatos.js';
import { candidatosParaTurnoGuardia, claveDePacientes, ESTADO_ACTIVO, MOTIVO } from './candidatos.js';
import { ErrorConMotivo } from './errorConMotivo.js';
import { errorDeDocumentos } from './erroresDeDocumentos.js';
import { SUSPENSION_POR_DOCUMENTOS, ultimoDiaDelTurnoGuardia } from './ausenciaQueTapa.js';
import { esRechazoPorTareaProhibida, motivoDeModalidadDelError, MOTIVO_TAREA_PROHIBIDA } from './modalidades.js';
import { tomaVigente, TIPOS_DE_ALARMA } from './alarmasTomadas.js';
import { reglaDeLaToma } from './tomasDeAlarma.js';
import { esAdminOSuperior } from './roles.js';
import { quienPuedeResolverElRelevo, RESOLVER_EL_RELEVO } from './quienResuelveElRelevo.js';
import { algunaBusquedaArrancaSola, configDeLaBusqueda, leerSituaciones } from './situacionesDeAlarma.js';

/*
 * La convocatoria de relevos cuando el relevo no llega.
 * =====================================================
 *
 * Un Asistente faltó y quedó abierto un pedido de relevo. Este archivo hace cuatro cosas:
 *
 * 1. ARMA LA LISTA. Todo el Padrón, ordenado por los grupos que la Prestadora eligió en
 *    `orden_de_llamado` —personal de emergencia, franqueros, el resto del Padrón— y, adentro de
 *    cada grupo, con la misma cuenta que sugiere Asistentes al asignar un turno de guardia. Armarla
 *    no le escribe a nadie.
 *
 * 2. CONVOCA. Le pregunta a quien el Coordinador marcó, o, con la convocatoria automática
 *    encendida, a quien sigue en la lista: de a uno, esperando los minutos configurados, o a todos
 *    juntos. La automática nunca le vuelve a preguntar a alguien que ya fue consultado.
 *
 * 3. RESUELVE. El turno de guardia va a una sola persona: el relevo que eligió el Coordinador, o el
 *    titular, si llegó o si el Coordinador lo mantiene.
 *
 * 4. AVISA EL CIERRE. Cuando el pedido se resuelve, se les avisa a todos los consultados, hayan
 *    contestado o no.
 *
 * EL AVISO AL ASISTENTE NUNCA LLEVA AL PACIENTE. Lleva la fecha, el horario y la zona. Quien todavía
 * no aceptó no tiene por qué saber a quién va a cuidar.
 *
 * QUÉ CONEXIÓN SE USA. Lo que decide quién puede actuar —el pedido, el turno de guardia, la
 * reasignación— va con la sesión de quien pide, y la base lo hace cumplir. Lo que la sesión no
 * puede escribir —las consultas, las marcas de cierre— va con el trabajo de esa Prestadora, de a
 * una por vez.
 */

const TRABAJO = 'convocatoria de relevo';
const EVENTO = 'incidente_relevo_sin_resolver';

/** Cada grupo de la lista y con qué rol queda anotada la consulta. */
export const ROL_DEL_GRUPO = { emergencia: 'emergencia', franquero: 'franquero', padron: 'suplente' };
export const GRUPO_DEL_ROL = { emergencia: 'emergencia', franquero: 'franquero', suplente: 'padron' };

/** Las vueltas que da la convocatoria automática en una sola revisión, como tope. */
const VUELTAS_MAXIMAS = 25;

const COLUMNAS_DEL_TURNO = 'id, prestadora_id, asistente_id, paciente_id, servicio_id, serie_id, estado, fecha, hora_inicio, hora_fin, dias_hasta_el_fin, canal_modalidad';
const COLUMNAS_DEL_INCIDENTE = 'id, prestadora_id, turno_guardia_entrante_id, turno_guardia_saliente_id, iniciado_at, resuelto_at, convocatoria_sin_nadie_at';
const COLUMNAS_DE_LA_CONSULTA = 'id, incidente_id, asistente_id, rol, origen, lugar_en_la_lista, consultado_at, respuesta, minutos_que_indica, minutos_por_gps, respondido_at, plazo_vence_at, descartada_at, avisado_del_cierre_at';
const COLUMNAS_DE_LA_CONFIGURACION = 'fase_automatica_activa, minutos_antes_fase_automatica, convocatoria_modo, convocatoria_minutos_por_persona, convocatoria_arranque, orden_de_llamado';

const ERROR_GENERAL = () => new Error('La convocatoria de relevo no pudo completarse.');

function hora(valor) {
  return String(valor ?? '').slice(0, 5);
}

/* ============================================================================================
 * LO QUE SE CALCULA SIN TOCAR LA BASE
 * ========================================================================================== */

/**
 * En qué grupo de la lista cae un Asistente: el primero del orden de la Prestadora que lo nombra.
 * El personal de emergencia y los franqueros salen de `personal_emergencia`; el Padrón alcanza a
 * todos.
 *
 * @param {Map<string, Set<string>>} tiposPorAsistente
 * @param {string[]} orden
 */
export function grupoDe(asistenteId, tiposPorAsistente, orden) {
  const tipos = tiposPorAsistente?.get(asistenteId) ?? new Set();
  for (const grupo of orden ?? []) {
    if (grupo === 'padron') return 'padron';
    if ((grupo === 'emergencia' || grupo === 'franquero') && tipos.has(grupo)) return grupo;
  }
  if (tipos.has('emergencia')) return 'emergencia';
  if (tipos.has('franquero')) return 'franquero';
  return 'padron';
}

/**
 * La lista para mostrar y para convocar: sin el titular, por grupo en el orden de la Prestadora y,
 * adentro de cada grupo, en el orden que dejó la cuenta de candidatos.
 */
export function listaDeCandidatos({ evaluados, tiposPorAsistente, orden, titularId }) {
  const posicion = (grupo) => {
    const i = (orden ?? []).indexOf(grupo);
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  const lista = (evaluados ?? [])
    .filter((e) => e?.asistente?.id && e.asistente.id !== titularId)
    .map((e, indice) => ({
      asistenteId: e.asistente.id,
      nombre: e.asistente.nombre ?? null,
      grupo: grupoDe(e.asistente.id, tiposPorAsistente, orden),
      ponderacion: Number.isFinite(e.puntaje) ? e.puntaje : null,
      aFavor: e.aFavor ?? [],
      enContra: e.enContra ?? [],
      bloqueado: Boolean(e.bloqueado),
      desaconsejado: Boolean(e.desaconsejado),
      disponible: e.asistente.disponible !== false,
      indice,
    }));
  lista.sort((a, b) => posicion(a.grupo) - posicion(b.grupo) || a.indice - b.indice);
  return lista.map(({ indice, ...resto }) => resto);
}

/** Si a una consulta se le venció el plazo sin respuesta. */
function vencida(consulta, ahora) {
  return !consulta.respuesta && consulta.plazo_vence_at && new Date(consulta.plazo_vence_at).getTime() <= ahora.getTime();
}

/** Si una consulta todavía espera respuesta. */
function pendiente(consulta, ahora) {
  return !consulta.respuesta && !consulta.descartada_at && !vencida(consulta, ahora);
}

/**
 * Qué le toca hacer a la convocatoria automática con este pedido, ahora.
 *
 * - `nada`: apagada, sin configurar, resuelto, o todavía no le toca arrancar.
 * - `detenida`: alguien dijo que sí y nadie descartó esa respuesta; decide el Coordinador.
 * - `esperar`: de a uno, y la persona consultada todavía está en su plazo.
 * - `preguntar`: a quién o a quiénes preguntar, con su lugar en la lista y su plazo.
 * - `sin_nadie`: se terminó la lista y nadie dijo que sí; hay que avisarle al Coordinador una vez.
 * - `necesita_candidatos`: para decidir hace falta la lista.
 */
export function proximoPaso({ config, incidente, consultas = [], candidatos = null, ahora = new Date() }) {
  const nada = { tipo: 'nada' };
  if (!config?.fase_automatica_activa) return nada;
  if (!incidente || incidente.resuelto_at) return nada;

  const hayDisponible = consultas.some((c) => c.respuesta === 'disponible' && !c.descartada_at);
  if (hayDisponible) return { tipo: 'detenida' };

  const automaticas = consultas.filter((c) => c.origen === 'automatica');
  if (config.convocatoria_arranque === 'si_no_actua' && automaticas.length === 0) {
    if (consultas.some((c) => c.origen !== 'automatica')) return nada;
    const minutos = Number(config.minutos_antes_fase_automatica ?? 0);
    const desde = new Date(incidente.iniciado_at).getTime() + (Number.isFinite(minutos) ? minutos : 0) * 60000;
    if (!Number.isFinite(desde) || ahora.getTime() < desde) return nada;
  }

  const deAUno = config.convocatoria_modo === 'de_a_uno';
  if (deAUno && automaticas.some((c) => pendiente(c, ahora))) return { tipo: 'esperar' };

  if (!candidatos) return { tipo: 'necesita_candidatos' };

  const orden = config.orden_de_llamado ?? [];
  const yaConsultados = new Set(consultas.map((c) => c.asistente_id));
  const llamables = [];
  candidatos.forEach((c, indice) => {
    if (!orden.includes(c.grupo)) return;
    if (c.bloqueado || c.desaconsejado || c.disponible === false) return;
    if (yaConsultados.has(c.asistenteId)) return;
    llamables.push({ asistenteId: c.asistenteId, rol: ROL_DEL_GRUPO[c.grupo], lugar: indice + 1 });
  });

  const sinNadie = () => (incidente.convocatoria_sin_nadie_at ? nada : { tipo: 'sin_nadie' });

  if (deAUno) {
    if (llamables.length === 0) return sinNadie();
    const minutos = Number(config.convocatoria_minutos_por_persona);
    const plazo = Number.isFinite(minutos) && minutos > 0 ? new Date(ahora.getTime() + minutos * 60000).toISOString() : null;
    return { tipo: 'preguntar', a: [{ ...llamables[0], plazoVence: plazo }] };
  }

  if (llamables.length > 0) return { tipo: 'preguntar', a: llamables.map((l) => ({ ...l, plazoVence: null })) };
  if (consultas.some((c) => pendiente(c, ahora))) return { tipo: 'esperar' };
  return sinNadie();
}

/* ============================================================================================
 * LECTURAS
 * ========================================================================================== */

async function todasLasFilas(armar) {
  const PAGINA = 1000;
  const filas = [];
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await armar(desde, desde + PAGINA - 1);
    if (error) throw error;
    filas.push(...(data ?? []));
    if ((data ?? []).length < PAGINA) return filas;
  }
}

/**
 * El nombre de la zona del turno de guardia, para el aviso al Asistente. Es la zona de cobertura
 * activa que contiene la localidad del domicilio del día; si ninguna la contiene, el nombre de la
 * localidad. Del domicilio no sale nada más. Ante cualquier error, `null`: el aviso sale sin zona.
 */
export async function zonaDelTurnoGuardia(db, prestadoraId, turno) {
  try {
    const pacienteIds = await idsDePacientesDeTurnoGuardia(db, prestadoraId, turno);
    if (!pacienteIds?.length) return null;
    const { data: domicilios, error } = await db.rpc('domicilios_de_pacientes_en', { p_pacientes: pacienteIds, p_fecha: turno.fecha });
    if (error) throw error;
    const lugarIds = [...new Set((domicilios ?? []).map((d) => d.lugar_id).filter(Boolean))];
    const localidades = [...new Set((domicilios ?? []).map((d) => d.lugar).filter(Boolean))];

    if (lugarIds.length) {
      const { data: enlaces, error: errorEnlaces } = await db
        .from('zona_lugares')
        .select('zona_id, lugar_id')
        .eq('prestadora_id', prestadoraId)
        .in('lugar_id', lugarIds);
      if (errorEnlaces) throw errorEnlaces;
      const zonaIds = [...new Set((enlaces ?? []).map((e) => e.zona_id).filter(Boolean))];
      if (zonaIds.length) {
        const { data: zonas, error: errorZonas } = await db
          .from('zonas_cobertura')
          .select('id, nombre, orden')
          .eq('prestadora_id', prestadoraId)
          .eq('activa', true)
          .in('id', zonaIds)
          .order('orden');
        if (errorZonas) throw errorZonas;
        const nombres = [...new Set((zonas ?? []).map((z) => z.nombre).filter(Boolean))];
        if (nombres.length) return nombres[0];
      }
    }
    return localidades[0] ?? null;
  } catch (err) {
    console.error(`Error buscando la zona del turno de guardia ${turno?.id}:`, err?.message);
    return null;
  }
}

/** El orden de llamado que sugiere el sistema mientras la Prestadora no confirmó el suyo. */
export const ORDEN_SUGERIDO = Object.freeze(['emergencia', 'franquero', 'padron']);

/** El orden de grupos de la lista: el que confirmó la Prestadora o, si no hay, la sugerencia. */
export function ordenDeLlamado(config) {
  return config?.orden_de_llamado?.length ? config.orden_de_llamado : [...ORDEN_SUGERIDO];
}

/**
 * El momento de la alarma: cuándo se abrió el pedido de relevo. La Ponderación se calcula a ese
 * momento, así la lista es la misma la mire quien la mire y a la hora que sea.
 */
export function momentoDeLaAlarma(incidente) {
  const momento = incidente?.iniciado_at ? new Date(incidente.iniciado_at) : null;
  return momento && Number.isFinite(momento.getTime()) ? momento : new Date();
}

/**
 * La lista del relevo, una sola para el Coordinador y para la convocatoria automática: por grupo en
 * el orden de llamado y, adentro de cada grupo, por la Ponderación en el momento de la alarma.
 *
 * `db` es la conexión del trabajo de la Prestadora. `dbSesion`, si viene, es la de la persona del
 * Panel; sin ella, los criterios del Servicio y las distancias se le piden a la base con la conexión
 * del trabajo, igual que se le piden con la sesión.
 */
export async function listaDelRelevo(db, prestadoraId, turno, { config, incidente, dbSesion = null } = {}) {
  return candidatosDelRelevo(db, prestadoraId, turno, {
    orden: ordenDeLlamado(config),
    ahora: momentoDeLaAlarma(incidente),
    dbCriterios: dbSesion ?? db,
  });
}

/**
 * La lista de candidatos de un turno de guardia cuyo titular faltó o se demora, armada con la misma
 * cuenta que sugiere Asistentes al asignar. El titular queda afuera de la lista. Se usa por
 * `listaDelRelevo`, que fija el orden y el momento.
 *
 * `db` lee el Padrón entero con la conexión del trabajo de la Prestadora. `dbCriterios` es la
 * conexión con la que se piden los criterios del Servicio y las distancias. Si la base no los
 * contesta, esos dos no opinan y el resto de la cuenta sigue igual.
 *
 * Los documentos que bloquean se le piden a la misma función con la que la base acepta o rechaza al
 * relevo, por el día en que termina el turno de guardia. Sin esa respuesta no hay lista: se
 * consultaría a quien después no se puede elegir. Cada candidato lleva los suyos.
 */
export async function candidatosDelRelevo(db, prestadoraId, turno, { orden = [], dbCriterios = null, ahora = new Date() } = {}) {
  const pacienteIds = await idsDePacientesDeTurnoGuardia(db, prestadoraId, turno);
  const diasMasLarga = await diasDeLaGuardiaMasLarga(db, prestadoraId);
  const desde = sumarDias(turno.fecha, -(8 + (Number(diasMasLarga) || 0)));
  const hasta = sumarDias(turno.fecha, 7);

  const [asistentes, agenda, ausencias, documentos, continuidad, configuracion, personal] = await Promise.all([
    todasLasFilas((d, h) => db
      .from('asistentes')
      .select('id, nombre, estado, cuenta_desactivada, disponible, horas_semanales, canales, disponibilidad')
      .eq('prestadora_id', prestadoraId)
      .eq('estado', ESTADO_ACTIVO)
      .eq('cuenta_desactivada', false)
      .order('nombre')
      .order('id')
      .range(d, h)),
    todasLasFilas((d, h) => db
      .from('turnos_guardia')
      .select('id, asistente_id, paciente_id, serie_id, estado, fecha, hora_inicio, hora_fin, dias_hasta_el_fin')
      .eq('prestadora_id', prestadoraId)
      .neq('estado', 'cancelada')
      .gte('fecha', desde)
      .lte('fecha', hasta)
      .order('id')
      .range(d, h)),
    todasLasFilas((d, h) => db
      .from('ausencias')
      .select('id, asistente_id, fecha_inicio, fecha_fin, fecha_vuelta_real')
      .eq('prestadora_id', prestadoraId)
      .neq('tipo', SUSPENSION_POR_DOCUMENTOS)
      .lte('fecha_inicio', hasta)
      .or(`fecha_fin.gte.${desde},fecha_fin.is.null,fecha_vuelta_real.is.null`)
      .order('id')
      .range(d, h)),
    todasLasFilas((d, h) => db
      .from('documentos_asistente')
      .select('id, asistente_id, fecha_vencimiento')
      .eq('prestadora_id', prestadoraId)
      .not('fecha_vencimiento', 'is', null)
      .order('id')
      .range(d, h)),
    (async () => {
      if (!pacienteIds.length) return new Map();
      const { data, error } = await db.rpc('asistentes_que_atendieron_a_pacientes', { p_pacientes: pacienteIds });
      if (error) {
        console.error('Error leyendo la continuidad para el relevo:', error.message);
        return new Map();
      }
      return new Map([[claveDePacientes(pacienteIds), new Map((data ?? []).map((f) => [f.asistente_id, f.cantidad]))]]);
    })(),
    (async () => {
      const { data, error } = await db
        .from('configuracion_calculo_candidatos')
        .select('perfil, pesos, topes')
        .eq('prestadora_id', prestadoraId)
        .maybeSingle();
      if (error) {
        console.error('Error leyendo la configuracion de candidatos para el relevo:', error.message);
        return null;
      }
      return data ?? null;
    })(),
    (async () => {
      const { data, error } = await db
        .from('personal_emergencia')
        .select('asistente_id, tipo')
        .eq('prestadora_id', prestadoraId)
        .eq('activo', true);
      if (error) throw error;
      return data ?? [];
    })(),
  ]);

  const { pesos, topes } = pesosYTopesDe(configuracion);
  let criterios = new Map();
  let distancias = {};
  if (dbCriterios && asistentes.length) {
    const ids = asistentes.map((a) => a.id);
    const meses = Math.round(Number(topes?.meses_de_antecedentes));
    const [respuestaCriterios, respuestaDistancias] = await Promise.all([
      turno.servicio_id
        ? dbCriterios.rpc('criterios_de_candidatas', {
          p_servicio: turno.servicio_id,
          p_asistentes: ids,
          p_turno_guardia: turno.id,
          p_meses_de_antecedentes: Number.isFinite(meses) ? meses : null,
        })
        : Promise.resolve({ data: [] }),
      pacienteIds.length
        ? dbCriterios.rpc('distancias_de_asistentes_a_pacientes', { p_asistentes: ids, p_pacientes: pacienteIds, p_fecha: turno.fecha })
        : Promise.resolve({ data: [] }),
    ]);
    if (respuestaCriterios.error) console.error('Error leyendo los criterios para el relevo:', respuestaCriterios.error.message);
    else if (turno.servicio_id) criterios = new Map([[turno.servicio_id, new Map((respuestaCriterios.data ?? []).map((f) => [f.asistente_id, f]))]]);
    if (respuestaDistancias.error) console.error('Error leyendo las distancias para el relevo:', respuestaDistancias.error.message);
    else {
      for (const fila of respuestaDistancias.data ?? []) {
        const metros = Number(fila?.metros);
        if (fila?.asistente_id && Number.isFinite(metros)) distancias[fila.asistente_id] = metros;
      }
    }
  }

  let documentosQueBloquean = new Map();
  if (asistentes.length) {
    const { data, error } = await db.rpc('documentos_que_bloquean_a_los_asistentes', {
      p_asistentes: asistentes.map((a) => a.id),
      p_dia: ultimoDiaDelTurnoGuardia(turno),
      p_paciente: turno.paciente_id ?? null,
      p_servicio: turno.servicio_id ?? null,
    });
    if (error) throw error;
    documentosQueBloquean = new Map((data ?? []).map((f) => [f.asistente_id, f.documentos ?? []]));
  }

  const hueco = {
    id: turno.id,
    fecha: turno.fecha,
    hora_inicio: turno.hora_inicio,
    hora_fin: turno.hora_fin,
    dias_hasta_el_fin: turno.dias_hasta_el_fin,
    paciente_ids: pacienteIds,
    canal_modalidad: turno.canal_modalidad,
    servicio_id: turno.servicio_id,
  };
  const evaluados = candidatosParaTurnoGuardia(
    hueco,
    { asistentes, turnos_guardia: agenda, continuidad, ausencias, documentos, documentosQueBloquean, distancias, criterios, ahora },
    { pesos, topes },
  );

  const tiposPorAsistente = new Map();
  for (const fila of personal) {
    if (!tiposPorAsistente.has(fila.asistente_id)) tiposPorAsistente.set(fila.asistente_id, new Set());
    tiposPorAsistente.get(fila.asistente_id).add(fila.tipo);
  }
  return listaDeCandidatos({ evaluados, tiposPorAsistente, orden, titularId: turno.asistente_id })
    .map((c) => {
      // Al buscar un reemplazo nadie puede dar la excepción de los documentos: el que no los tiene no
      // puede tomar el turno.
      const documentosDelAsistente = documentosQueBloquean.get(c.asistenteId) ?? [];
      return {
        ...c,
        bloqueado: c.bloqueado || documentosDelAsistente.length > 0,
        documentosQueBloquean: documentosDelAsistente,
      };
    });
}

async function configuracionDe(db, prestadoraId) {
  const { data, error } = await db
    .from('configuracion_escalada_coordinador')
    .select(COLUMNAS_DE_LA_CONFIGURACION)
    .eq('prestadora_id', prestadoraId)
    .maybeSingle();
  if (error) throw error;
  return data ?? null;
}

async function incidenteDe(db, prestadoraId, incidenteId) {
  const { data, error } = await db
    .from('incidentes_relevo')
    .select(COLUMNAS_DEL_INCIDENTE)
    .eq('prestadora_id', prestadoraId)
    .eq('id', incidenteId)
    .maybeSingle();
  if (error) throw error;
  return data ?? null;
}

async function consultasDe(db, prestadoraId, incidenteId) {
  const { data, error } = await db
    .from('consultas_de_relevo')
    .select(COLUMNAS_DE_LA_CONSULTA)
    .eq('prestadora_id', prestadoraId)
    .eq('incidente_id', incidenteId)
    .order('consultado_at');
  if (error) throw error;
  return data ?? [];
}

/* ============================================================================================
 * AVISOS
 * ========================================================================================== */

async function textoDelTurno(db, prestadoraId, turno, idioma) {
  return {
    fecha: fechaParaLeer(turno.fecha, idioma),
    horaInicio: hora(turno.hora_inicio),
    horaFin: hora(turno.hora_fin),
  };
}

/** Un aviso al teléfono del Asistente; si no tiene la aplicación, por WhatsApp. */
async function avisarAlAsistente(db, { prestadoraId, asistenteId, titulo, cuerpo, url, config }) {
  try {
    if (await enviarPushAsistente(prestadoraId, asistenteId, { titulo, cuerpo, url })) return true;
  } catch (err) {
    console.error(`Error avisando al teléfono del asistente ${asistenteId}:`, err?.message);
  }
  const { data: asistente, error } = await db
    .from('asistentes')
    .select('telefono')
    .eq('prestadora_id', prestadoraId)
    .eq('id', asistenteId)
    .maybeSingle();
  if (error) {
    console.error(`Error leyendo el teléfono del asistente ${asistenteId}:`, error.message);
    return false;
  }
  if (!asistente?.telefono) return false;
  try {
    return await avisarPorWhatsapp({ config, prestadoraId, telefono: asistente.telefono, valores: [titulo, cuerpo] });
  } catch (err) {
    console.error(`Error avisando por WhatsApp al asistente ${asistenteId}:`, err?.message);
    return false;
  }
}

/**
 * Le pregunta a cada Asistente nombrado. La consulta se anota antes del aviso, para que el aviso
 * lleve a esa consulta y para que dos revisiones a la vez no pregunten dos veces lo mismo.
 * A quien no se pudo avisar se le da el plazo por vencido: la convocatoria sigue con el próximo.
 *
 * @returns {Promise<string[]>} los Asistentes consultados recién ahora
 */
async function preguntar(db, { prestadoraId, incidente, turno, a, origen }) {
  const filas = a.map((x) => ({
    id: randomUUID(),
    prestadora_id: prestadoraId,
    incidente_id: incidente.id,
    asistente_id: x.asistenteId,
    rol: x.rol,
    origen,
    lugar_en_la_lista: x.lugar ?? null,
    plazo_vence_at: x.plazoVence ?? null,
  }));
  if (!filas.length) return [];
  const { data: anotadas, error } = await db
    .from('consultas_de_relevo')
    .upsert(filas, { onConflict: 'incidente_id,asistente_id', ignoreDuplicates: true })
    .select('id, asistente_id');
  if (error) throw error;
  if (!anotadas?.length) return [];

  const idioma = await idiomaDeLaPrestadora(db, prestadoraId);
  const zona = await zonaDelTurnoGuardia(db, prestadoraId, turno);
  const datos = { ...(await textoDelTurno(db, prestadoraId, turno, idioma)), zona };
  const mensaje = mensajeDelSistema('consulta_de_relevo', idioma, datos, prestadoraId);
  const cuerpo = zona ? mensaje.cuerpo : mensaje.cuerpoSinZona;
  const config = await configuracionEvento(EVENTO, prestadoraId);

  const sinAviso = [];
  for (const consulta of anotadas) {
    const salio = await avisarAlAsistente(db, {
      prestadoraId,
      asistenteId: consulta.asistente_id,
      titulo: mensaje.titulo,
      cuerpo,
      url: `/relevo/${consulta.id}`,
      config,
    });
    if (!salio) sinAviso.push(consulta.id);
  }
  if (sinAviso.length) {
    const { error: errorPlazo } = await db
      .from('consultas_de_relevo')
      .update({ plazo_vence_at: new Date().toISOString() })
      .eq('prestadora_id', prestadoraId)
      .in('id', sinAviso)
      .is('respuesta', null);
    if (errorPlazo) console.error('Error vencido el plazo de una consulta sin aviso:', errorPlazo.message);
  }
  return anotadas.map((c) => c.asistente_id);
}

/** A quien coordina el Servicio y al canal de la Prestadora para los pedidos de relevo. */
async function avisarCoordinadores(db, prestadoraId, turno, { asunto, texto }) {
  try {
    await notificarCoordinador({ evento: EVENTO, prestadoraId, asunto, texto });
  } catch (err) {
    console.error('Error avisando al Coordinador del relevo:', err?.message);
  }
  if (!turno?.servicio_id) return;
  const { data: servicio, error } = await db
    .from('servicios')
    .select('coordinador_id')
    .eq('prestadora_id', prestadoraId)
    .eq('id', turno.servicio_id)
    .maybeSingle();
  if (error) {
    console.error('Error leyendo el Coordinador del Servicio para el relevo:', error.message);
    return;
  }
  if (servicio?.coordinador_id) await avisarAlTelefono({ prestadoraId, usuarioId: servicio.coordinador_id, asunto, texto });
}

/**
 * Les avisa a todos los consultados que todavía no lo sabían que el pedido se cerró. A los de
 * `excepto` no se les manda este aviso —ya recibieron otro—, pero quedan marcados igual.
 *
 * Cada consulta se marca antes de avisar, y se avisa sólo a las que marcó esta llamada: si dos
 * cierres corren a la vez, nadie recibe el aviso dos veces. El mensaje se arma antes de marcar,
 * para que una falla ahí no deje marcado a quien no se le avisó.
 */
export async function avisarCierre(prestadoraId, incidenteId, { excepto = [] } = {}) {
  return enLaPrestadora(prestadoraId, TRABAJO, async (db) => {
    const { data: sinAvisar, error } = await db
      .from('consultas_de_relevo')
      .select('id')
      .eq('prestadora_id', prestadoraId)
      .eq('incidente_id', incidenteId)
      .is('avisado_del_cierre_at', null);
    if (error) throw error;
    if (!sinAvisar?.length) return 0;

    const idioma = await idiomaDeLaPrestadora(db, prestadoraId);
    const mensaje = mensajeDelSistema('relevo_cerrado', idioma, {}, prestadoraId);
    const config = await configuracionEvento(EVENTO, prestadoraId);
    const { data: marcadas, error: errorMarca } = await db
      .from('consultas_de_relevo')
      .update({ avisado_del_cierre_at: new Date().toISOString() })
      .eq('prestadora_id', prestadoraId)
      .in('id', sinAvisar.map((c) => c.id))
      .is('avisado_del_cierre_at', null)
      .select('id, asistente_id');
    if (errorMarca) throw errorMarca;
    for (const consulta of marcadas ?? []) {
      if (excepto.includes(consulta.asistente_id)) continue;
      await avisarAlAsistente(db, {
        prestadoraId,
        asistenteId: consulta.asistente_id,
        titulo: mensaje.titulo,
        cuerpo: mensaje.cuerpo,
        url: `/relevo/${consulta.id}`,
        config,
      });
    }
    return marcadas?.length ?? 0;
  });
}

/* ============================================================================================
 * LA CONVOCATORIA AUTOMÁTICA
 * ========================================================================================== */

/**
 * Hace avanzar la convocatoria automática de un pedido hasta que no quede nada por hacer ahora.
 * Se llama en cada revisión programada, cuando alguien contesta y cuando el Coordinador descarta
 * una respuesta.
 *
 * El pedido y sus consultas se vuelven a leer en cada vuelta y después de armar la lista, que
 * demora: a nadie se le pregunta por un pedido que ya se resolvió en el medio.
 */
export async function avanzarConvocatoria(prestadoraId, incidenteId, { ahora = () => new Date() } = {}) {
  return enLaPrestadora(prestadoraId, TRABAJO, async (db) => {
    let incidente = await incidenteDe(db, prestadoraId, incidenteId);
    if (!incidente || incidente.resuelto_at) return 'nada';

    const config = configDeLaBusqueda(await configuracionDe(db, prestadoraId), await leerSituaciones(db, prestadoraId), incidente);
    if (!config?.fase_automatica_activa) return 'nada';

    const { data: turno, error: errorTurno } = await db
      .from('turnos_guardia')
      .select(COLUMNAS_DEL_TURNO)
      .eq('prestadora_id', prestadoraId)
      .eq('id', incidente.turno_guardia_entrante_id)
      .maybeSingle();
    if (errorTurno) throw errorTurno;
    if (!turno) return 'nada';

    let candidatos = null;
    let ultimo = 'nada';
    for (let vuelta = 0; vuelta < VUELTAS_MAXIMAS; vuelta += 1) {
      if (candidatos) incidente = await incidenteDe(db, prestadoraId, incidenteId);
      if (!incidente || incidente.resuelto_at) return 'nada';
      const consultas = await consultasDe(db, prestadoraId, incidente.id);
      const paso = proximoPaso({ config, incidente, consultas, candidatos, ahora: ahora() });
      if (paso.tipo === 'necesita_candidatos') {
        candidatos = await listaDelRelevo(db, prestadoraId, turno, { config, incidente });
        continue;
      }
      ultimo = paso.tipo;

      if (paso.tipo === 'preguntar') {
        const consultados = await preguntar(db, { prestadoraId, incidente, turno, a: paso.a, origen: 'automatica' });
        if (!consultados.length) return ultimo;
        continue;
      }

      if (paso.tipo === 'sin_nadie') {
        const { data: marcado, error: errorMarca } = await db
          .from('incidentes_relevo')
          .update({ convocatoria_sin_nadie_at: ahora().toISOString() })
          .eq('prestadora_id', prestadoraId)
          .eq('id', incidente.id)
          .is('convocatoria_sin_nadie_at', null)
          .is('resuelto_at', null)
          .select('id');
        if (errorMarca) throw errorMarca;
        if (marcado?.length) {
          const idioma = await idiomaDeLaPrestadora(db, prestadoraId);
          const mensaje = mensajeDelSistema('relevo_sin_nadie', idioma, await textoDelTurno(db, prestadoraId, turno, idioma), prestadoraId);
          await avisarCoordinadores(db, prestadoraId, turno, mensaje);
        }
      }
      return ultimo;
    }
    console.error(`La convocatoria del pedido de relevo ${incidente.id} llegó al tope de vueltas.`);
    return ultimo;
  });
}

/** La revisión programada: cada pedido abierto de la Prestadora, uno por uno. */
export async function revisarConvocatoriasDeRelevo(prestadoraId) {
  const abiertos = await enLaPrestadora(prestadoraId, TRABAJO, async (db) => {
    const config = await configuracionDe(db, prestadoraId);
    if (!algunaBusquedaArrancaSola(config, await leerSituaciones(db, prestadoraId))) return [];
    const { data, error } = await db
      .from('incidentes_relevo')
      .select('id')
      .eq('prestadora_id', prestadoraId)
      .is('resuelto_at', null);
    if (error) throw error;
    return data ?? [];
  });
  for (const { id } of abiertos) {
    try {
      await avanzarConvocatoria(prestadoraId, id);
    } catch (err) {
      console.error(`Error en la convocatoria del pedido de relevo ${id}:`, err?.message);
    }
  }
}

/**
 * Lo que pasa cuando un Asistente contesta. Si la convocatoria automática gobierna y dijo que sí, se
 * le avisa a quien coordina; después la convocatoria sigue, o se detiene.
 */
export async function alContestar({ prestadoraId, consultaId, incidenteId, respuesta }) {
  if (respuesta === 'disponible') {
    await enLaPrestadora(prestadoraId, TRABAJO, async (db) => {
      const { data: consulta, error } = await db
        .from('consultas_de_relevo')
        .select('id, asistente_id, minutos_que_indica, incidente_id')
        .eq('prestadora_id', prestadoraId)
        .eq('id', consultaId)
        .maybeSingle();
      if (error) throw error;
      const incidente = await incidenteDe(db, prestadoraId, incidenteId);
      if (!consulta || !incidente || incidente.resuelto_at) return;
      const config = configDeLaBusqueda(await configuracionDe(db, prestadoraId), await leerSituaciones(db, prestadoraId), incidente);
      if (!config?.fase_automatica_activa) return;
      const [{ data: turno, error: errorTurno }, { data: asistente, error: errorAsistente }] = await Promise.all([
        db.from('turnos_guardia').select(COLUMNAS_DEL_TURNO).eq('prestadora_id', prestadoraId).eq('id', incidente.turno_guardia_entrante_id).maybeSingle(),
        db.from('asistentes').select('nombre').eq('prestadora_id', prestadoraId).eq('id', consulta.asistente_id).maybeSingle(),
      ]);
      if (errorTurno) throw errorTurno;
      if (errorAsistente) throw errorAsistente;
      if (!turno) return;
      const idioma = await idiomaDeLaPrestadora(db, prestadoraId);
      const mensaje = mensajeDelSistema('relevo_disponible', idioma, {
        ...(await textoDelTurno(db, prestadoraId, turno, idioma)),
        nombre: asistente?.nombre ?? '',
        minutos: consulta.minutos_que_indica ?? '',
      }, prestadoraId);
      await avisarCoordinadores(db, prestadoraId, turno, mensaje);
    });
  }
  await avanzarConvocatoria(prestadoraId, incidenteId);
}

/* ============================================================================================
 * LO QUE HACE EL COORDINADOR DESDE EL PANEL
 * ========================================================================================== */

/** El pedido y su turno de guardia, como los deja ver la sesión. Sin acceso, no existe. */
async function incidenteYTurno(db, prestadoraId, incidenteId) {
  const { data: incidente, error } = await db
    .from('incidentes_relevo')
    .select(COLUMNAS_DEL_INCIDENTE)
    .eq('prestadora_id', prestadoraId)
    .eq('id', incidenteId)
    .maybeSingle();
  if (error) throw ERROR_GENERAL();
  if (!incidente) throw new ErrorConMotivo('no_encontrado', 'Pedido de relevo inexistente o sin acceso.');
  const { data: turno, error: errorTurno } = await db
    .from('turnos_guardia')
    .select(COLUMNAS_DEL_TURNO)
    .eq('prestadora_id', prestadoraId)
    .eq('id', incidente.turno_guardia_entrante_id)
    .maybeSingle();
  if (errorTurno) throw ERROR_GENERAL();
  if (!turno) throw new ErrorConMotivo('no_encontrado', 'Turno de guardia del pedido inexistente o sin acceso.');
  return { incidente, turno };
}

function serviciosDe(data) {
  return (data ?? []).map((x) => (typeof x === 'string' ? x : x?.servicio_id ?? x?.servicios_que_coordino ?? x?.id)).filter(Boolean);
}

/**
 * La misma regla que «Resolver» en Continuidad, que sale de un solo lugar: quienResuelveElRelevo.js.
 * Acá sólo se leen la toma vigente de la alarma y los Servicios que coordina quien pide.
 */
export async function puedeActuar(req, db, incidente, turno) {
  const usuario = req.usuarioPanel;
  const prestadoraId = usuario?.prestadoraId;
  if (!usuario?.id || !prestadoraId) throw new ErrorConMotivo('sin_permiso', 'Sin sesión del Panel.');

  const regla = await reglaDeLaToma(prestadoraId);
  const { data: tomas, error } = await enLaPrestadora(prestadoraId, TRABAJO, (dbP) => dbP
    .from('alarmas_tomadas')
    .select('referencia_id, tomada_por, tomada_at, vence_at, soltada_at')
    .eq('prestadora_id', prestadoraId)
    .eq('tipo', TIPOS_DE_ALARMA.INCIDENTE_RELEVO)
    .eq('referencia_id', incidente.id));
  if (error) throw ERROR_GENERAL();
  const ahora = new Date();
  const toma = (tomas ?? []).find((t) => tomaVigente(t, ahora, regla)) ?? null;

  // Los Servicios que coordina se leen sólo cuando cambian la respuesta.
  let serviciosQueCoordino = [];
  const haceFaltaLeerlos = turno.servicio_id && !esAdminOSuperior(usuario.rol)
    && !(toma && toma.tomada_por !== usuario.id);
  if (haceFaltaLeerlos) {
    const { data, error: errorServicios } = await db.rpc('servicios_que_coordino');
    if (errorServicios) throw ERROR_GENERAL();
    serviciosQueCoordino = serviciosDe(data);
  }

  const respuesta = quienPuedeResolverElRelevo({
    usuarioId: usuario.id,
    rol: usuario.rol,
    servicioId: turno.servicio_id,
    serviciosQueCoordino,
    toma,
  });
  if (respuesta === RESOLVER_EL_RELEVO.PUEDE) return;
  if (respuesta === RESOLVER_EL_RELEVO.TOMADA_POR_OTRA_PERSONA) {
    throw new ErrorConMotivo('alarma_tomada_por_otra_persona', 'Otra persona está atendiendo este pedido.');
  }
  throw new ErrorConMotivo('sin_permiso', 'Sin permiso para actuar sobre este pedido de relevo.');
}

function consultaParaElPanel(c) {
  return {
    id: c.id,
    asistenteId: c.asistente_id,
    origen: c.origen,
    respuesta: c.respuesta,
    minutos_que_indica: c.minutos_que_indica,
    minutos_por_gps: c.minutos_por_gps,
    plazo_vence_at: c.plazo_vence_at,
    descartada_at: c.descartada_at,
  };
}

/** Lo que ve el Coordinador: la lista, los consultados y cómo está la convocatoria automática. */
export async function verDelIncidente(req, incidenteId) {
  const prestadoraId = req.usuarioPanel?.prestadoraId;
  const db = clienteDelPedido(req);
  const { incidente, turno } = await incidenteYTurno(db, prestadoraId, incidenteId);

  try {
    return await enLaPrestadora(prestadoraId, TRABAJO, async (dbP) => {
      const [general, situaciones, consultas] = await Promise.all([
        configuracionDe(dbP, prestadoraId),
        leerSituaciones(dbP, prestadoraId),
        consultasDe(dbP, prestadoraId, incidente.id),
      ]);
      const config = configDeLaBusqueda(general, situaciones, incidente);
      const lista = await listaDelRelevo(dbP, prestadoraId, turno, { config, incidente, dbSesion: db });

      // Quien fue consultado y hoy no está en la lista —dejó el Padrón, es el titular— igual se
      // nombra, para que su respuesta no quede sin nombre.
      const enLaLista = new Set(lista.map((c) => c.asistenteId));
      const faltan = [...new Set(consultas.map((c) => c.asistente_id).filter((id) => !enLaLista.has(id)))];
      let agregados = [];
      if (faltan.length) {
        const { data, error } = await dbP.from('asistentes').select('id, nombre').eq('prestadora_id', prestadoraId).in('id', faltan);
        if (error) throw error;
        const rolDe = new Map(consultas.map((c) => [c.asistente_id, c.rol]));
        agregados = (data ?? []).map((a) => ({
          asistenteId: a.id,
          nombre: a.nombre ?? null,
          grupo: GRUPO_DEL_ROL[rolDe.get(a.id)] ?? 'padron',
          ponderacion: null,
          aFavor: [],
          enContra: [],
          bloqueado: false,
          desaconsejado: false,
        }));
      }

      return {
        candidatos: [
          ...lista.map(({ asistenteId, nombre, grupo, ponderacion, aFavor, enContra, bloqueado, desaconsejado }) => ({
            asistenteId, nombre, grupo, ponderacion, aFavor, enContra, bloqueado, desaconsejado,
          })),
          ...agregados,
        ],
        consultas: consultas.map(consultaParaElPanel),
        automatica: {
          activa: Boolean(config?.fase_automatica_activa),
          modo: config?.convocatoria_modo ?? null,
          arranque: config?.convocatoria_arranque ?? null,
        },
      };
    });
  } catch (err) {
    if (err instanceof ErrorConMotivo) throw err;
    console.error(`Error armando la convocatoria del pedido de relevo ${incidenteId}:`, err?.message);
    throw ERROR_GENERAL();
  }
}

/**
 * El rechazo de convocar a quien la base no dejaría elegir, con el mismo motivo que daría al
 * elegirlo. `motivos` lleva lo que la lista ya dice en contra de cada uno.
 */
function errorPorBloqueados(bloqueados) {
  const [primero] = bloqueados;
  const claves = new Set(primero.enContra.map((m) => m.clave));
  let error;
  if (primero.documentosQueBloquean.length) {
    error = new ErrorConMotivo('documentos_bloquean', 'Al Asistente le faltan documentos para este turno de guardia.');
    error.documentos = primero.documentosQueBloquean;
  } else if (claves.has(MOTIVO.TAREA_PROHIBIDA)) {
    error = new ErrorConMotivo(MOTIVO_TAREA_PROHIBIDA, 'El Asistente tiene prohibida una tarea de este turno de guardia.');
  } else if (claves.has(MOTIVO.MODALIDAD_DIRECTA) || claves.has(MOTIVO.MODALIDAD_INTERMEDIACION)) {
    error = new ErrorConMotivo('modalidad_bloquea', 'El Asistente no trabaja en la modalidad de este turno de guardia.');
  } else {
    error = new ErrorConMotivo('dato_invalido', 'El Asistente no puede tomar este turno de guardia.');
  }
  error.motivos = bloqueados.map((c) => ({ asistenteId: c.asistenteId, enContra: c.enContra }));
  return error;
}

/** El Coordinador convoca a los Asistentes que marcó. */
export async function convocar(req, incidenteId, asistenteIds) {
  const prestadoraId = req.usuarioPanel?.prestadoraId;
  if (!Array.isArray(asistenteIds) || asistenteIds.length === 0) throw new ErrorConMotivo('faltan_datos', 'Faltan los Asistentes a convocar.');
  const db = clienteDelPedido(req);
  const { incidente, turno } = await incidenteYTurno(db, prestadoraId, incidenteId);
  if (incidente.resuelto_at) throw new ErrorConMotivo('ya_resuelta', 'El pedido de relevo ya se resolvió.');
  await puedeActuar(req, db, incidente, turno);

  const pedidos = [...new Set(asistenteIds)];
  if (pedidos.includes(turno.asistente_id)) throw new ErrorConMotivo('dato_invalido', 'El titular no se convoca como relevo.');

  try {
    return await enLaPrestadora(prestadoraId, TRABAJO, async (dbP) => {
      // La misma lista que ve quien coordina: el Padrón activo, con quién no puede tomar el turno.
      const config = await configuracionDe(dbP, prestadoraId);
      const lista = await listaDelRelevo(dbP, prestadoraId, turno, { config, incidente, dbSesion: db });
      const porAsistente = new Map(lista.map((c) => [c.asistenteId, c]));
      if (pedidos.some((id) => !porAsistente.has(id))) throw new ErrorConMotivo('dato_invalido', 'Algún Asistente no es del Padrón.');
      const bloqueados = pedidos.map((id) => porAsistente.get(id)).filter((c) => c.bloqueado);
      if (bloqueados.length) throw errorPorBloqueados(bloqueados);

      const consultados = await preguntar(dbP, {
        prestadoraId,
        incidente,
        turno,
        a: pedidos.map((asistenteId) => ({ asistenteId, rol: ROL_DEL_GRUPO[porAsistente.get(asistenteId).grupo] })),
        origen: 'coordinador',
      });
      // Hay a quién esperar otra vez: si esa gente tampoco puede, el Coordinador se vuelve a enterar
      // de que la lista quedó sin nadie.
      if (consultados.length) {
        const { error: errorMarca } = await dbP
          .from('incidentes_relevo')
          .update({ convocatoria_sin_nadie_at: null })
          .eq('prestadora_id', prestadoraId)
          .eq('id', incidente.id)
          .is('resuelto_at', null)
          .not('convocatoria_sin_nadie_at', 'is', null);
        if (errorMarca) throw errorMarca;
      }
      return { convocados: consultados };
    });
  } catch (err) {
    if (err instanceof ErrorConMotivo) throw err;
    console.error(`Error convocando para el pedido de relevo ${incidenteId}:`, err?.message);
    throw ERROR_GENERAL();
  }
}

/** El Coordinador descarta una respuesta que decía que sí. La convocatoria automática sigue. */
export async function descartar(req, incidenteId, consultaId) {
  const prestadoraId = req.usuarioPanel?.prestadoraId;
  const db = clienteDelPedido(req);
  const { incidente, turno } = await incidenteYTurno(db, prestadoraId, incidenteId);
  if (incidente.resuelto_at) throw new ErrorConMotivo('ya_resuelta', 'El pedido de relevo ya se resolvió.');
  await puedeActuar(req, db, incidente, turno);

  try {
    await enLaPrestadora(prestadoraId, TRABAJO, async (dbP) => {
      const ahora = new Date().toISOString();
      const { data: descartadas, error } = await dbP
        .from('consultas_de_relevo')
        .update({ descartada_at: ahora, descartada_por: req.usuarioPanel.id, avisado_del_cierre_at: ahora })
        .eq('prestadora_id', prestadoraId)
        .eq('incidente_id', incidente.id)
        .eq('id', consultaId)
        .eq('respuesta', 'disponible')
        .is('descartada_at', null)
        .select('id, asistente_id');
      if (error) throw error;
      if (!descartadas?.length) throw new ErrorConMotivo('no_encontrado', 'Respuesta inexistente o ya descartada.');

      const idioma = await idiomaDeLaPrestadora(dbP, prestadoraId);
      const mensaje = mensajeDelSistema('relevo_cerrado', idioma, {}, prestadoraId);
      const config = await configuracionEvento(EVENTO, prestadoraId);
      await avisarAlAsistente(dbP, {
        prestadoraId,
        asistenteId: descartadas[0].asistente_id,
        titulo: mensaje.titulo,
        cuerpo: mensaje.cuerpo,
        url: `/relevo/${descartadas[0].id}`,
        config,
      });
    });
  } catch (err) {
    if (err instanceof ErrorConMotivo) throw err;
    console.error(`Error descartando una respuesta del pedido de relevo ${incidenteId}:`, err?.message);
    throw ERROR_GENERAL();
  }

  try {
    await avanzarConvocatoria(prestadoraId, incidente.id);
  } catch (err) {
    console.error(`Error siguiendo la convocatoria del pedido de relevo ${incidente.id}:`, err?.message);
  }
  return { ok: true };
}

/** Qué le contesta la base a la elección, dicho con un motivo y sin el texto crudo. */
function errorDeLaEleccion(error) {
  const texto = `${error?.message ?? ''} ${error?.details ?? ''} ${error?.hint ?? ''}`;
  const deDocumentos = errorDeDocumentos(error);
  if (deDocumentos) return deDocumentos;
  if (esRechazoPorTareaProhibida(error)) return new ErrorConMotivo(MOTIVO_TAREA_PROHIBIDA, texto);
  if (motivoDeModalidadDelError(error)?.motivo === 'bloquea') return new ErrorConMotivo('modalidad_bloquea', texto);
  if (texto.includes('reasignacion_sin_sesion') || texto.includes('reasignacion_sin_turno_guardia')) {
    return new ErrorConMotivo('no_encontrado', 'Turno de guardia inexistente o sin acceso.');
  }
  if (texto.includes('reasignacion_incompleta')) return new ErrorConMotivo('faltan_datos', 'Faltan datos para reasignar.');
  if (texto.includes('relevo_ya_resuelto')) return new ErrorConMotivo('ya_resuelta', 'El pedido de relevo ya se resolvió.');
  if (texto.includes('relevo_sin_respuesta_disponible')) {
    return new ErrorConMotivo('dato_invalido', 'Ese Asistente no dijo que sí, o su respuesta se descartó.');
  }
  if (texto.includes('turno_guardia_empezado_no_cambia_de_asistente')) return new ErrorConMotivo('ya_resuelta', 'El turno de guardia ya no cambia de Asistente.');
  if (texto.includes('asistente_en_otro_turno_guardia')) return new ErrorConMotivo('dato_invalido', 'El Asistente tiene otro turno de guardia a esa hora.');
  if (texto.includes('alarma_tomada_por_otra_persona')) return new ErrorConMotivo('alarma_tomada_por_otra_persona', 'Otra persona está atendiendo este pedido.');
  if (texto.includes('relevo_sin_configurar')) return new ErrorConMotivo('relevo_sin_configurar', 'A la sección de reemplazos le falta un dato obligatorio.');
  console.error('Error eligiendo el relevo:', error?.message);
  return ERROR_GENERAL();
}

/** Un aviso que no salió no deshace la elección: queda en el registro del servidor y se sigue. */
async function sinRomper(queAviso, incidenteId, fn) {
  try {
    await fn();
  } catch (err) {
    console.error(`Error en ${queAviso} del pedido de relevo ${incidenteId}:`, err?.message);
  }
}

/**
 * El Coordinador resuelve el pedido: elige al relevo que dijo que sí, o mantiene al titular.
 *
 * La elección es una sola operación de la base: el turno de guardia cambia de Asistente con su
 * registro y su motivo, y el pedido se cierra, o no pasa nada. Vale con el titular ausente o
 * demorado, mientras no haya marcado la llegada. Los avisos van después, cada uno por su lado: si
 * uno no sale, la elección ya quedó hecha y los demás avisos salen igual.
 */
export async function elegir(req, incidenteId, body = {}) {
  const prestadoraId = req.usuarioPanel?.prestadoraId;
  const db = clienteDelPedido(req);
  const { incidente, turno } = await incidenteYTurno(db, prestadoraId, incidenteId);
  if (incidente.resuelto_at) throw new ErrorConMotivo('ya_resuelta', 'El pedido de relevo ya se resolvió.');
  await puedeActuar(req, db, incidente, turno);

  if (body?.titular === true) {
    const { error } = await db.rpc('elegir_el_relevo', { p_incidente: incidente.id, p_mantener_titular: true });
    if (error) throw errorDeLaEleccion(error);
    await sinRomper('el aviso de cierre', incidente.id, () => avisarCierre(prestadoraId, incidente.id));
    return { ok: true };
  }

  const asistenteId = body?.asistenteId;
  if (typeof asistenteId !== 'string' || !asistenteId) throw new ErrorConMotivo('faltan_datos', 'Falta el relevo elegido.');

  let idioma;
  let datosDelTurno;
  let mensajeElegido;
  try {
    idioma = await enLaPrestadora(prestadoraId, TRABAJO, (dbP) => idiomaDeLaPrestadora(dbP, prestadoraId));
    datosDelTurno = await textoDelTurno(null, prestadoraId, turno, idioma);
    mensajeElegido = mensajeDelSistema('relevo_elegido', idioma, datosDelTurno, prestadoraId);
  } catch (err) {
    console.error(`Error armando el motivo de la elección del pedido de relevo ${incidente.id}:`, err?.message);
    throw ERROR_GENERAL();
  }

  const { data: anterior, error } = await db.rpc('elegir_el_relevo', {
    p_incidente: incidente.id,
    p_asistente: asistenteId,
    p_motivo: mensajeElegido.motivo,
  });
  if (error) throw errorDeLaEleccion(error);
  const titularId = (typeof anterior === 'string' && anterior) || turno.asistente_id || null;

  await sinRomper('el aviso del cambio de Asistente', incidente.id, () => avisarCambioDeAsistente({
    turnos_guardia: [{ id: turno.id, paciente_id: turno.paciente_id, fecha: turno.fecha, hora_inicio: turno.hora_inicio, hora_fin: turno.hora_fin }],
    prestadoraId,
    asistenteNuevoId: asistenteId,
    asistenteAnteriorId: titularId,
  }));

  await sinRomper('el aviso al elegido', incidente.id, () => enLaPrestadora(prestadoraId, TRABAJO, async (dbP) => {
    const { data: consulta, error: errorConsulta } = await dbP
      .from('consultas_de_relevo')
      .select('id')
      .eq('prestadora_id', prestadoraId)
      .eq('incidente_id', incidente.id)
      .eq('asistente_id', asistenteId)
      .maybeSingle();
    if (errorConsulta) throw errorConsulta;
    const config = await configuracionEvento(EVENTO, prestadoraId);
    await avisarAlAsistente(dbP, {
      prestadoraId,
      asistenteId,
      titulo: mensajeElegido.titulo,
      cuerpo: mensajeElegido.cuerpo,
      url: consulta?.id ? `/relevo/${consulta.id}` : '/',
      config,
    });
  }));

  if (titularId && titularId !== asistenteId) {
    await sinRomper('el aviso al titular', incidente.id, () => enLaPrestadora(prestadoraId, TRABAJO, async (dbP) => {
      const mensajeTitular = mensajeDelSistema('titular_no_vaya', idioma, datosDelTurno, prestadoraId);
      const config = await configuracionEvento(EVENTO, prestadoraId);
      await avisarAlAsistente(dbP, {
        prestadoraId,
        asistenteId: titularId,
        titulo: mensajeTitular.titulo,
        cuerpo: mensajeTitular.cuerpo,
        url: '/',
        config,
      });
    }));
  }

  await sinRomper('el aviso de cierre', incidente.id, () => avisarCierre(prestadoraId, incidente.id, { excepto: [asistenteId] }));
  return { ok: true };
}

/* ============================================================================================
 * EL TITULAR LLEGÓ CON EL TURNO DE GUARDIA YA REASIGNADO
 * ========================================================================================== */

/** Lo que hace falta del pedido para saber quién es el titular y quién el reemplazo. */
const COLUMNAS_DEL_TITULAR_QUE_LLEGA = 'id, prestadora_id, turno_guardia_entrante_id, resuelto_at, titular_asistente_id, elegido_asistente_id, titular_llego_at, titular_decision';

/** Qué le contesta la base a la decisión del Coordinador, dicho con un motivo y sin el texto crudo. */
function errorDeLaDecision(error) {
  const texto = `${error?.message ?? ''} ${error?.details ?? ''} ${error?.hint ?? ''}`;
  if (texto.includes('alarma_tomada_por_otra_persona')) return new ErrorConMotivo('alarma_tomada_por_otra_persona', 'Otra persona está atendiendo este pedido.');
  if (texto.includes('sin_permiso')) return new ErrorConMotivo('sin_permiso', 'Sin permiso para decidir sobre este pedido de relevo.');
  if (texto.includes('falta_un_dato')) return new ErrorConMotivo('faltan_datos', 'Falta decidir quién se queda.');
  if (texto.includes('relevo_ya_resuelto')) return new ErrorConMotivo('ya_resuelta', 'El pedido de relevo ya se resolvió.');
  if (texto.includes('turno_guardia_empezado_no_cambia_de_asistente')) return new ErrorConMotivo('ya_resuelta', 'El turno de guardia ya no cambia de Asistente.');
  if (texto.includes('turno_guardia_ya_cerrado') || texto.includes('turno_guardia_ya_terminado')) {
    return new ErrorConMotivo('turno_guardia_ya_cerrado', 'El turno de guardia ya terminó.');
  }
  if (texto.includes('motivo_de_salida_inexistente')) return new ErrorConMotivo('relevo_sin_configurar', 'Falta el motivo de cierre «relevado por el titular».');
  if (texto.includes('no_encontrado')) return new ErrorConMotivo('no_encontrado', 'Pedido de relevo inexistente o sin acceso.');
  console.error('Error decidiendo quién se queda en el turno de guardia:', error?.message);
  return ERROR_GENERAL();
}

/** Un aviso a un Asistente con un mensaje del sistema, con la conexión del trabajo de la Prestadora. */
async function avisarConMensaje(prestadoraId, asistenteId, clave, datos, url = '/') {
  await enLaPrestadora(prestadoraId, TRABAJO, async (dbP) => {
    const idioma = await idiomaDeLaPrestadora(dbP, prestadoraId);
    const mensaje = mensajeDelSistema(clave, idioma, datos ? await datos(idioma, dbP) : {}, prestadoraId);
    const config = await configuracionEvento(EVENTO, prestadoraId);
    await avisarAlAsistente(dbP, { prestadoraId, asistenteId, titulo: mensaje.titulo, cuerpo: mensaje.cuerpo, url, config });
  });
}

/**
 * El Coordinador decide quién se queda cuando el titular llegó con el turno de guardia ya
 * asignado a un reemplazo y la base no pudo resolverlo sola.
 *
 * La decisión es una sola operación de la base. Si se queda el reemplazo, al titular se le avisa
 * que no se presente. Si se queda el titular y el reemplazo todavía no había llegado, el turno
 * vuelve al titular y al reemplazo se le avisa que ya no hace falta. Si el reemplazo ya estaba
 * trabajando, su turno se cierra y el titular sigue en uno nuevo: se les avisa a los dos.
 */
export async function decidirQuienSeQueda(req, incidenteId, seQueda) {
  if (seQueda === undefined || seQueda === null || seQueda === '') {
    throw new ErrorConMotivo('faltan_datos', 'Falta decidir quién se queda.');
  }
  if (seQueda !== 'titular' && seQueda !== 'reemplazo') {
    throw new ErrorConMotivo('dato_invalido', 'Quién se queda es el titular o el reemplazo.');
  }
  const prestadoraId = req.usuarioPanel?.prestadoraId;
  const db = clienteDelPedido(req);
  const { turno } = await incidenteYTurno(db, prestadoraId, incidenteId);

  const { data: incidente, error: errorIncidente } = await db
    .from('incidentes_relevo')
    .select(COLUMNAS_DEL_TITULAR_QUE_LLEGA)
    .eq('prestadora_id', prestadoraId)
    .eq('id', incidenteId)
    .maybeSingle();
  if (errorIncidente) throw ERROR_GENERAL();
  if (!incidente) throw new ErrorConMotivo('no_encontrado', 'Pedido de relevo inexistente o sin acceso.');
  if (!incidente.titular_llego_at || incidente.titular_decision) {
    throw new ErrorConMotivo('ya_resuelta', 'El pedido de relevo ya se resolvió.');
  }
  await puedeActuar(req, db, incidente, turno);

  const { data: resultado, error } = await db.rpc('decidir_quien_se_queda', { p_incidente: incidente.id, p_se_queda: seQueda });
  if (error) throw errorDeLaDecision(error);

  const titularId = incidente.titular_asistente_id ?? null;
  const reemplazoId = incidente.elegido_asistente_id ?? null;
  const delTurno = (t) => async (idioma) => textoDelTurno(null, prestadoraId, t, idioma);

  if (resultado?.se_queda === 'reemplazo') {
    if (titularId) {
      await sinRomper('el aviso al titular', incidente.id, () => avisarConMensaje(prestadoraId, titularId, 'titular_no_vaya', delTurno(turno)));
    }
    return { ok: true, se_queda: 'reemplazo' };
  }

  if (reemplazoId) {
    const clave = resultado?.reemplazo_cancelado === false ? 'reemplazo_relevado' : 'reemplazo_cancelado';
    await sinRomper('el aviso al reemplazo', incidente.id, () => avisarConMensaje(prestadoraId, reemplazoId, clave, delTurno(turno)));
  }

  if (resultado?.reemplazo_cancelado === false && titularId) {
    // El turno de guardia se partió: el titular sigue en uno nuevo, desde ahora hasta la hora de fin.
    const nuevoId = resultado.turno_guardia_nuevo_id ?? null;
    await sinRomper('el aviso al titular', incidente.id, () => avisarConMensaje(prestadoraId, titularId, 'relevo_elegido', async (idioma, dbP) => {
      let nuevo = null;
      if (nuevoId) {
        const { data, error: errorNuevo } = await dbP.from('turnos_guardia').select(COLUMNAS_DEL_TURNO).eq('prestadora_id', prestadoraId).eq('id', nuevoId).maybeSingle();
        if (errorNuevo) throw errorNuevo;
        nuevo = data ?? null;
      }
      return textoDelTurno(null, prestadoraId, nuevo ?? turno, idioma);
    }));
    return { ok: true, se_queda: 'titular', reemplazo_cancelado: false, turno_guardia_nuevo_id: nuevoId };
  }

  return { ok: true, se_queda: 'titular', reemplazo_cancelado: true };
}

/**
 * El turno de guardia reasignado de un titular que todavía puede llegar: el pedido de relevo
 * se resolvió con un reemplazo, el titular no fue dado por resuelto todavía y el turno no se
 * cerró. Con la sesión del Asistente no se ve —el turno ya es del reemplazo—, así que se lee con
 * la conexión del trabajo de su Prestadora y sólo para él.
 *
 * @returns {Promise<Array<{ incidenteId: string, turnoGuardiaId: string, reemplazoId: string, titularLlegoAt: string|null, iniciadoAt: string|null }>>}
 */
export async function turnosReasignadosDelTitular(prestadoraId, asistenteId, { turnoGuardiaId = null } = {}) {
  if (!prestadoraId || !asistenteId) return [];
  return enLaPrestadora(prestadoraId, 'turno de guardia reasignado del titular', async (dbP) => {
    let consulta = dbP
      .from('incidentes_relevo')
      .select('id, turno_guardia_entrante_id, elegido_asistente_id, titular_llego_at, titular_decision, resuelto_at, iniciado_at')
      .eq('prestadora_id', prestadoraId)
      .eq('titular_asistente_id', asistenteId)
      .is('titular_decision', null);
    if (turnoGuardiaId) consulta = consulta.eq('turno_guardia_entrante_id', turnoGuardiaId);
    const { data: incidentes, error } = await consulta;
    if (error) throw error;
    const reasignados = (incidentes ?? []).filter((i) => i.resuelto_at && i.elegido_asistente_id && i.elegido_asistente_id !== asistenteId && !i.titular_decision);
    if (!reasignados.length) return [];
    const { data: turnos, error: errorTurnos } = await dbP
      .from('turnos_guardia')
      .select('id, estado, checkout_at')
      .eq('prestadora_id', prestadoraId)
      .in('id', reasignados.map((i) => i.turno_guardia_entrante_id));
    if (errorTurnos) throw errorTurnos;
    const abiertos = new Set((turnos ?? []).filter((t) => (t.estado === 'programada' || t.estado === 'activa') && !t.checkout_at).map((t) => t.id));
    return reasignados
      .filter((i) => abiertos.has(i.turno_guardia_entrante_id))
      .map((i) => ({ incidenteId: i.id, turnoGuardiaId: i.turno_guardia_entrante_id, reemplazoId: i.elegido_asistente_id, titularLlegoAt: i.titular_llego_at ?? null, iniciadoAt: i.iniciado_at ?? null }));
  });
}

/** Qué le contesta la base a la llegada del titular, dicho con un motivo y sin el texto crudo. */
function errorDeLaLlegadaDelTitular(error) {
  const texto = `${error?.message ?? ''} ${error?.details ?? ''} ${error?.hint ?? ''}`;
  if (texto.includes('sin_permiso')) return new ErrorConMotivo('sin_permiso', 'Sin permiso para marcar la llegada en este turno de guardia.');
  if (texto.includes('no_encontrado')) return new ErrorConMotivo('no_encontrado', 'Turno de guardia inexistente o ya cerrado.');
  console.error('Error marcando la llegada del titular al turno de guardia reasignado:', error?.message);
  return ERROR_GENERAL();
}

export const RESULTADOS_DEL_TITULAR = Object.freeze({
  TURNO_DEVUELTO: 'turno_devuelto',
  REEMPLAZO_YA_LLEGO: 'reemplazo_ya_llego',
  DECIDE_EL_COORDINADOR: 'decide_el_coordinador',
});

/**
 * El titular marcó la llegada en el turno de guardia que ya se le había dado a un reemplazo. La
 * base decide qué pasa —con la sesión del titular— y acá salen los avisos de cada caso:
 *
 * - El turno vuelve al titular: al reemplazo se le avisa que ya no hace falta.
 * - El reemplazo ya está trabajando: al titular se le contesta que no se presente.
 * - La base no puede decidir sola: se le avisa a quien coordina, que decide desde el Panel.
 */
export async function llegaElTitular(req, { turnoGuardiaId, lat, lng, reasignado }) {
  const prestadoraId = req.usuarioAsistente?.prestadoraId;
  const db = clienteDelPedido(req);
  const { data: resultado, error } = await db.rpc('el_titular_llega_al_turno_reasignado', { p_turno: turnoGuardiaId, p_lat: lat, p_lng: lng });
  if (error) throw errorDeLaLlegadaDelTitular(error);

  const incidenteId = reasignado?.incidenteId ?? null;
  const leerElTurno = (dbP) => dbP
    .from('turnos_guardia')
    .select(COLUMNAS_DEL_TURNO)
    .eq('prestadora_id', prestadoraId)
    .eq('id', turnoGuardiaId)
    .maybeSingle()
    .then(({ data }) => data ?? null);

  if (resultado === RESULTADOS_DEL_TITULAR.TURNO_DEVUELTO) {
    if (reasignado?.reemplazoId) {
      await sinRomper('el aviso al reemplazo', incidenteId, () => avisarConMensaje(prestadoraId, reasignado.reemplazoId, 'reemplazo_cancelado', async (idioma, dbP) => {
        const turno = await leerElTurno(dbP);
        return turno ? textoDelTurno(dbP, prestadoraId, turno, idioma) : {};
      }));
    }
    return { resultado };
  }

  if (resultado === RESULTADOS_DEL_TITULAR.REEMPLAZO_YA_LLEGO) {
    return { resultado };
  }

  if (resultado === RESULTADOS_DEL_TITULAR.DECIDE_EL_COORDINADOR) {
    // Sólo la primera llegada avisa: si el titular vuelve a marcar, la alarma ya está sonando.
    if (!reasignado?.titularLlegoAt) {
      await sinRomper('el aviso a quien coordina', incidenteId, () => enLaPrestadora(prestadoraId, TRABAJO, async (dbP) => {
        const turno = await leerElTurno(dbP);
        if (!turno) return;
        const idioma = await idiomaDeLaPrestadora(dbP, prestadoraId);
        const mensaje = mensajeDelSistema('titular_llego_con_reemplazo', idioma, await textoDelTurno(dbP, prestadoraId, turno, idioma), prestadoraId);
        await avisarCoordinadores(dbP, prestadoraId, turno, mensaje);
      }));
    }
    return { resultado };
  }

  console.error(`Resultado desconocido de la llegada del titular al turno de guardia ${turnoGuardiaId}:`, resultado);
  throw ERROR_GENERAL();
}

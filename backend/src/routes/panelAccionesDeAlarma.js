import { Router } from 'express';
import { requiereRolPanel } from '../middleware/requiereRolPanel.js';
import { exigirOrganizacionActiva } from '../middleware/alcancePrestadora.js';
import { exigirFuncion } from '../middleware/exigirFuncion.js';
import { claveDeFuncion } from '../config/codigoEnCeltaTech.js';
import { clienteDelPedido, enLaPrestadora } from '../db/connection.js';
import { idiomaDeLaPrestadora } from '../i18n/idiomaDeLaPrestadora.js';
import { mensajeDelSistema } from '../i18n/avisos.js';
import { TIPOS_DE_ALARMA, tomaVigente } from '../utils/alarmasTomadas.js';
import { escalarSiCorresponde, escalonesYaAvisados, minutosDesde } from '../utils/avisosDeEscalon.js';
import { ErrorConMotivo, responderError } from '../utils/errorConMotivo.js';
import { horasHastaElTurnoGuardia } from '../utils/incidenteTurnoGuardiaSinCubrir.js';
import { ESCALONES } from '../utils/ordenDeLaEscalada.js';
import { ACCION_MODIFICACION_CRITICA, registrarActividad } from '../utils/registroDeActividad.js';
import { zonaDeLaPrestadora } from '../utils/relojDeLaPrestadora.js';
import { telefonosDeEmergencia } from '../utils/respuestaAutomaticaWhatsapp.js';
import { armarElRecordatorio } from '../utils/revisarIncidentesTurnoGuardiaSinCubrir.js';
import { anotarElAviso, avisarAlCliente, avisarAlClientePorLaAlarma, clientesDelTurnoGuardia, datosDeLosTurnosGuardia } from '../utils/revisarNotificacionesCoordinador.js';
import { ACCIONES, MODOS, SITUACIONES, accionDe, accionesQueAdmite, claveDelEgreso, claveDelIncidente, leerSituaciones, situacionDe } from '../utils/situacionesDeAlarma.js';
import { reglaDeLaToma } from '../utils/tomasDeAlarma.js';

/* Las acciones de una alarma abierta que dispara una persona, desde Continuidad.
   ============================================================================

   QUÉ ACCIONES HAY lo decidió la Prestadora en sus listas de emergencias y urgencias. Las que se
   hacen solas las hace la vuelta de las alarmas; acá están las que esperan a alguien: avisarle al
   Cliente, avisarles a los demás Coordinadores y llamar por teléfono, que siempre la hace una
   persona. Buscar un reemplazo tiene sus propios controles en Continuidad.

   QUÉ ALARMAS VE CADA UNO LO DICE LA BASE: se leen con la sesión de quien pide. Recién después, y
   sólo para esa alarma, el envío va con el trabajo de la Prestadora. */

export const panelAccionesDeAlarmaRouter = Router();
panelAccionesDeAlarmaRouter.use(requiereRolPanel, exigirOrganizacionActiva, exigirFuncion(claveDeFuncion('directa.habilitado')));

const TRABAJO = 'acción de una alarma disparada desde el Panel';

const ALARMAS = {
  [TIPOS_DE_ALARMA.ALERTA_TEMPRANA]: {
    tabla: 'alertas_tempranas_turno_guardia',
    columnas: 'id, turno_guardia_id, detectado_at',
    cierre: 'resuelto_at',
    desde: 'detectado_at',
    cual: () => ({ clave: SITUACIONES.POSIBLE_AUSENCIA }),
    mensaje: () => 'alerta_temprana_respaldo',
  },
  [TIPOS_DE_ALARMA.INCIDENTE_RELEVO]: {
    tabla: 'incidentes_relevo',
    columnas: 'id, turno_guardia_id:turno_guardia_entrante_id, turno_guardia_saliente_id, iniciado_at',
    cierre: 'resuelto_at',
    desde: 'iniciado_at',
    cual: (fila) => ({ clave: claveDelIncidente(fila) }),
    mensaje: () => 'incidente_relevo_respaldo',
  },
  [TIPOS_DE_ALARMA.TURNO_GUARDIA_SIN_CUBRIR]: {
    tabla: 'incidentes_turno_guardia_sin_cubrir',
    columnas: 'id, turno_guardia_id, abierto_at',
    cierre: 'resuelto_at',
    desde: 'abierto_at',
    cual: () => ({ clave: SITUACIONES.TURNO_PROXIMO }),
  },
  [TIPOS_DE_ALARMA.EMERGENCIA]: {
    tabla: 'emergencias_turno_guardia',
    columnas: 'id, turno_guardia_id, reportado_at, relevo_de_emergencia, situacion_id',
    cierre: 'atendida_at',
    desde: 'reportado_at',
    cual: (fila) => ({ id: fila.situacion_id, clave: fila.relevo_de_emergencia ? SITUACIONES.RELEVO_DE_EMERGENCIA : null }),
    mensaje: (fila) => (fila.relevo_de_emergencia ? 'relevo_de_emergencia' : 'emergencia_en_turno_guardia'),
  },
  [TIPOS_DE_ALARMA.EGRESO_SIN_RELEVO]: {
    tabla: 'egresos_sin_relevo',
    columnas: 'id, turno_guardia_id, detectado_at, origen, cliente_avisado_at',
    cierre: 'atendido_at',
    desde: 'detectado_at',
    cual: (fila) => ({ clave: claveDelEgreso(fila.origen) }),
    mensaje: () => 'egreso_sin_relevo',
  },
};

/** Las acciones de una situación que esperan a una persona. Buscar un reemplazo no viene acá. */
function accionesDeUnaPersona(situacion) {
  if (!situacion) return [];
  return accionesQueAdmite(situacion)
    .filter((accion) => accion !== ACCIONES.REEMPLAZO)
    .filter((accion) => accionDe(situacion, accion)?.modo === MODOS.PERSONA);
}

const prestadoraDe = (req) => {
  const prestadoraId = req.usuarioPanel?.prestadoraId;
  if (!prestadoraId) throw new ErrorConMotivo('sin_permiso', 'sin Prestadora en la sesión');
  return prestadoraId;
};

/** Los teléfonos de los servicios de emergencia. Si no se pueden leer, las acciones se muestran igual. */
async function telefonosSiSePueden(prestadoraId) {
  try {
    return await telefonosDeEmergencia(prestadoraId);
  } catch (e) {
    console.error('Error leyendo los teléfonos de emergencia para las alarmas del Panel:', e.message);
    return {};
  }
}

panelAccionesDeAlarmaRouter.get('/acciones', async (req, res) => {
  try {
    const prestadoraId = prestadoraDe(req);
    const db = clienteDelPedido(req);
    const situaciones = await leerSituaciones(db, prestadoraId);

    const porTipo = await Promise.all(Object.entries(ALARMAS).map(async ([tipo, alarma]) => {
      const { data, error } = await db.from(alarma.tabla).select(alarma.columnas).eq('prestadora_id', prestadoraId).is(alarma.cierre, null);
      if (error) throw error;
      return (data ?? []).map((fila) => ({ tipo, fila, situacion: situacionDe(situaciones, alarma.cual(fila)) }));
    }));
    const abiertas = porTipo.flat().filter((a) => a.situacion);

    const [hechas, telefonos] = await Promise.all([
      loQueYaSeHizo(prestadoraId, abiertas),
      abiertas.some((a) => a.situacion.servicio_de_emergencia) ? telefonosSiSePueden(prestadoraId) : {},
    ]);

    const alarmas = {};
    for (const { tipo, fila, situacion } of abiertas) {
      const servicio = situacion.servicio_de_emergencia;
      const telefono = servicio ? telefonos?.[servicio] ?? null : null;
      alarmas[`${tipo}:${fila.id}`] = {
        situacion: { clave: situacion.clave, nombre: situacion.nombre },
        llamar: telefono ? { servicio, telefono } : null,
        acciones: accionesDeUnaPersona(situacion).map((accion) => ({
          accion,
          hecha: hechas.has(`${tipo}:${fila.id}:${accion}`) || (accion === ACCIONES.CLIENTE && Boolean(fila.cliente_avisado_at)),
        })),
      };
    }
    res.json({ alarmas });
  } catch (e) {
    responderError(res, e);
  }
});

/** De las alarmas que esta persona ve, qué acciones ya salieron. */
async function loQueYaSeHizo(prestadoraId, abiertas) {
  const hechas = new Set();
  const ids = abiertas.filter((a) => accionesDeUnaPersona(a.situacion).length).map((a) => a.fila.id);
  if (!ids.length) return hechas;
  await enLaPrestadora(prestadoraId, TRABAJO, async (db) => {
    const [ejecutadas, escalones] = await Promise.all([
      db.from('acciones_de_alarma_ejecutadas').select('tipo, referencia_id, accion').eq('prestadora_id', prestadoraId).in('referencia_id', ids),
      db.from('escalones_de_alarma_avisados').select('tipo, referencia_id').eq('prestadora_id', prestadoraId)
        .eq('escalon', ESCALONES.TODOS_LOS_COORDINADORES).in('referencia_id', ids),
    ]);
    if (ejecutadas.error) throw ejecutadas.error;
    if (escalones.error) throw escalones.error;
    for (const f of ejecutadas.data ?? []) hechas.add(`${f.tipo}:${f.referencia_id}:${f.accion}`);
    for (const f of escalones.data ?? []) hechas.add(`${f.tipo}:${f.referencia_id}:${ACCIONES.DEMAS_COORDINADORES}`);
  });
  return hechas;
}

panelAccionesDeAlarmaRouter.post('/:tipo/:id/acciones/:accion', async (req, res) => {
  try {
    const { tipo, id, accion } = req.params;
    const alarma = Object.hasOwn(ALARMAS, tipo) ? ALARMAS[tipo] : null;
    if (!alarma) throw new ErrorConMotivo('dato_invalido', 'clase de alarma desconocida');
    const prestadoraId = prestadoraDe(req);
    const db = clienteDelPedido(req);

    // La que no existe, la que ya se cerró y la que la base no deja ver contestan lo mismo.
    const { data: fila, error } = await db
      .from(alarma.tabla)
      .select(alarma.columnas)
      .eq('prestadora_id', prestadoraId)
      .eq('id', id)
      .is(alarma.cierre, null)
      .maybeSingle();
    if (error) throw error;
    if (!fila) throw new ErrorConMotivo('no_encontrado');

    const situacion = situacionDe(await leerSituaciones(db, prestadoraId), alarma.cual(fila));
    if (!accionesDeUnaPersona(situacion).includes(accion)) {
      throw new ErrorConMotivo('dato_invalido', 'la situación no tiene esa acción para una persona');
    }

    const regla = await reglaDeLaToma(prestadoraId);
    const salio = await enLaPrestadora(prestadoraId, TRABAJO, async (dbP) => {
      await rechazarSiLaTomoOtraPersona(dbP, { prestadoraId, tipo, id, regla, usuarioId: req.usuarioPanel.id });
      const hacer = accion === ACCIONES.CLIENTE ? avisarleAlCliente : avisarlesALosDemas;
      return hacer({ dbP, prestadoraId, tipo, alarma, fila, usuarioId: req.usuarioPanel.id });
    });

    if (salio) {
      await registrarActividad(req.usuarioPanel, ACCION_MODIFICACION_CRITICA, {
        tablaAfectada: alarma.tabla,
        registroId: id,
        camposCambiados: [accion],
      });
    }
    res.json({ ok: true, yaEstaba: !salio });
  } catch (e) {
    responderError(res, e);
  }
});

async function rechazarSiLaTomoOtraPersona(dbP, { prestadoraId, tipo, id, regla, usuarioId }) {
  const { data, error } = await dbP
    .from('alarmas_tomadas')
    .select('tomada_por, tomada_at, vence_at, soltada_at')
    .eq('prestadora_id', prestadoraId)
    .eq('tipo', tipo)
    .eq('referencia_id', id);
  if (error) throw error;
  const ahora = new Date();
  const toma = (data ?? []).find((t) => tomaVigente(t, ahora, regla));
  if (toma && toma.tomada_por !== usuarioId) throw new ErrorConMotivo('alarma_tomada_por_otra_persona');
}

async function datosDelTurno(dbP, prestadoraId, turnoGuardiaId) {
  const [idioma, zona] = await Promise.all([idiomaDeLaPrestadora(dbP, prestadoraId), zonaDeLaPrestadora(dbP, prestadoraId)]);
  const turno = (await datosDeLosTurnosGuardia(prestadoraId, [turnoGuardiaId], zona)).get(turnoGuardiaId);
  // Sin el turno de guardia el mensaje saldría sin decir de cuál habla.
  if (!turno) throw new Error(`no se pudo leer el turno de guardia ${turnoGuardiaId}`);
  return { idioma, zona, turno };
}

async function avisarleAlCliente({ dbP, prestadoraId, tipo, alarma, fila, usuarioId }) {
  const { idioma, turno } = await datosDelTurno(dbP, prestadoraId, fila.turno_guardia_id);
  const evento = alarma.mensaje(fila);
  const textos = mensajeDelSistema(`${evento}_cliente`, idioma, turno);

  // El Egreso sin relevo ya anota en su propia fila si se le avisó al Cliente, y la vuelta mira esa
  // misma columna: con un solo registro no salen dos avisos.
  if (tipo === TIPOS_DE_ALARMA.EGRESO_SIN_RELEVO) {
    const clienteIds = await clientesDelTurnoGuardia(prestadoraId, fila.turno_guardia_id);
    const anotado = await anotarElAviso({
      tabla: alarma.tabla,
      prestadoraId,
      id: fila.id,
      columna: 'cliente_avisado_at',
      anterior: null,
      cambios: { cliente_avisado_at: new Date().toISOString() },
    });
    if (!anotado) return false;
    await avisarAlCliente({ evento, prestadoraId, turnoGuardiaId: fila.turno_guardia_id, textos, clienteIds });
    return true;
  }

  return avisarAlClientePorLaAlarma({
    tipo, referenciaId: fila.id, prestadoraId, turnoGuardiaId: fila.turno_guardia_id, evento, textos, ejecutadaPor: usuarioId,
  });
}

async function avisarlesALosDemas({ dbP, prestadoraId, tipo, alarma, fila }) {
  const ahora = new Date();
  const { idioma, zona, turno } = await datosDelTurno(dbP, prestadoraId, fila.turno_guardia_id);
  const yaSalieron = await escalonesYaAvisados({ prestadoraId, tipo });
  if (!yaSalieron) throw new Error('no se pudo leer a quiénes se les avisó');
  if (yaSalieron.get(fila.id)?.has(ESCALONES.TODOS_LOS_COORDINADORES)) return false;

  const minutosPremura = minutosDesde(fila[alarma.desde], ahora);
  const texto = alarma.mensaje
    ? mensajeDelSistema(alarma.mensaje(fila), idioma, { ...turno, minutos: minutosPremura, origen: fila.origen }).texto
    : await textoDelTurnoSinCubrir({ dbP, prestadoraId, fila, idioma, zona, ahora });
  const salieron = await escalarSiCorresponde({
    prestadoraId,
    tipo,
    referenciaId: fila.id,
    minutosPremura,
    // En el minuto cero: lo pidió una persona ahora.
    config: { minutos_antes_todos_los_coordinadores: 0 },
    idioma,
    texto,
    yaSalieron,
    ahora,
  });
  if (!salieron.includes(ESCALONES.TODOS_LOS_COORDINADORES)) throw new Error('el aviso a los demás Coordinadores no salió');
  return true;
}

async function textoDelTurnoSinCubrir({ dbP, prestadoraId, fila, idioma, zona, ahora }) {
  const { data: turno_guardia, error } = await dbP
    .from('turnos_guardia')
    .select('id, servicio_id, asistente_id, paciente_id, fecha, hora_inicio, hora_fin, estado')
    .eq('prestadora_id', prestadoraId)
    .eq('id', fila.turno_guardia_id)
    .single();
  if (error) throw error;
  const { mensaje } = await armarElRecordatorio({
    turno_guardia, prestadoraId, idioma, horas: horasHastaElTurnoGuardia(turno_guardia, ahora, zona), veces: 1, ahora, zona,
  });
  return mensaje.texto;
}

import { Router } from 'express';
import { requiereRolPanel } from '../middleware/requiereRolPanel.js';
import { exigirOrganizacionActiva } from '../middleware/alcancePrestadora.js';
import { exigirAdministracion } from '../middleware/exigirAdministracion.js';
import { clienteDelPedido } from '../db/connection.js';
import { ErrorConMotivo, responderError } from '../utils/errorConMotivo.js';
import { prestadoraVisibleOContestar } from '../utils/prestadoraVisible.js';
import { ACCION_BORRADO_DE_DATOS, ACCION_MODIFICACION_CRITICA, registrarActividad } from '../utils/registroDeActividad.js';
import { MINUTOS_INSISTENCIA_EMERGENCIA } from '../utils/umbralesPremura.js';
import { ACCIONES, CLASES, MODOS, accionesQueAdmite, algunaBusquedaArrancaSola, leerSituaciones } from '../utils/situacionesDeAlarma.js';

/* Las dos listas de cada Prestadora, las emergencias y las urgencias, del lado de la configuración.
   ==========================================================================================

   SÓLO LA ADMINISTRACIÓN. Un Coordinador trabaja con estas listas y no las cambia; la base también
   se lo impide.

   LAS DE FÁBRICA NO SE BORRAN. Las que tienen clave las conoce el sistema, que las usa para saber de
   qué situación es cada alarma: se desactivan, cambian de lista y cambian de tiempos, y su nombre
   sale de las frases del sistema. Las que agregó la Prestadora sí se borran, salvo la que ya está
   citada en una emergencia: ésa se desactiva, para que la emergencia no pierda qué fue. */

export const panelSituacionesDeAlarmaRouter = Router();

panelSituacionesDeAlarmaRouter.use(
  requiereRolPanel,
  exigirAdministracion('Solo la administración puede cambiar las emergencias y urgencias'),
  exigirOrganizacionActiva,
);

const MINUTOS_DE_UN_DIA = 24 * 60;
const LARGO_DEL_NOMBRE = 120;
const SERVICIOS = ['salud', 'bomberos', 'policia'];
const CODIGO_CITADA = '23503';

const esEntero = (valor, minimo, maximo) => Number.isInteger(valor) && valor >= minimo && valor <= maximo;
const esClase = (valor) => Object.values(CLASES).includes(valor);
const nombreLimpio = (valor) => (typeof valor === 'string' ? valor.trim().slice(0, LARGO_DEL_NOMBRE) : '');
const ritmoValido = (minutos, clase) => (clase === CLASES.EMERGENCIA
  ? esEntero(minutos, MINUTOS_INSISTENCIA_EMERGENCIA.minimo, MINUTOS_INSISTENCIA_EMERGENCIA.maximo)
  : esEntero(minutos, 1, MINUTOS_DE_UN_DIA));

const datoInvalido = (detalle) => new ErrorConMotivo('dato_invalido', detalle);

function anotar(req, tabla, id, campos, accion = ACCION_MODIFICACION_CRITICA) {
  return registrarActividad(req.usuarioPanel, accion, { tablaAfectada: tabla, registroId: id, camposCambiados: campos });
}

async function situacionDelPedido(db, prestadoraId, id) {
  const { data, error } = await db
    .from('situaciones_de_alarma')
    .select('id, clave, clase, la_elige_el_asistente, minutos_entre_avisos')
    .eq('prestadora_id', prestadoraId)
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new ErrorConMotivo('no_encontrado');
  return data;
}

/** Envuelve una ruta: resuelve la Prestadora y contesta cualquier error con su motivo. */
function conPrestadora(manejar) {
  return async (req, res) => {
    const db = clienteDelPedido(req);
    const prestadoraId = await prestadoraVisibleOContestar(db, res);
    if (!prestadoraId) return;
    try {
      await manejar({ req, res, db, prestadoraId });
    } catch (e) {
      responderError(res, e);
    }
  };
}

panelSituacionesDeAlarmaRouter.get('/', conPrestadora(async ({ res, db, prestadoraId }) => {
  const [situaciones, { data: config, error }] = await Promise.all([
    leerSituaciones(db, prestadoraId),
    db.from('configuracion_escalada_coordinador')
      .select('cualquier_coordinador_en_emergencia, minutos_cualquier_coordinador_en_emergencia, minutos_antes_todos_los_coordinadores, minutos_insistencia_emergencia')
      .eq('prestadora_id', prestadoraId)
      .maybeSingle(),
  ]);
  if (error) throw error;
  res.json({
    situaciones: situaciones.map((s) => ({ ...s, admite: accionesQueAdmite(s) })),
    cualquier_coordinador: {
      activo: config?.cualquier_coordinador_en_emergencia ?? true,
      minutos: config?.minutos_cualquier_coordinador_en_emergencia ?? null,
    },
    generales: {
      minutos_antes_todos_los_coordinadores: config?.minutos_antes_todos_los_coordinadores ?? null,
      minutos_insistencia_emergencia: config?.minutos_insistencia_emergencia ?? null,
    },
  });
}));

panelSituacionesDeAlarmaRouter.post('/', conPrestadora(async ({ req, res, db, prestadoraId }) => {
  const nombre = nombreLimpio(req.body?.nombre);
  if (!nombre) throw new ErrorConMotivo('faltan_datos', 'situación sin nombre');
  const clase = req.body?.clase;
  if (!esClase(clase)) throw datoInvalido('clase de situación desconocida');

  const enLaLista = (await leerSituaciones(db, prestadoraId)).filter((s) => s.clase === clase);
  const orden = Math.max(0, ...enLaLista.map((s) => s.orden ?? 0)) + 10;
  const { data, error } = await db
    .from('situaciones_de_alarma')
    .insert({ prestadora_id: prestadoraId, nombre, clase, la_elige_el_asistente: true, orden })
    .select('id')
    .single();
  if (error) throw error;
  if (clase === CLASES.URGENCIA) await avisarALosDemasPorDefecto(db, prestadoraId, data.id);
  await anotar(req, 'situaciones_de_alarma', data.id, ['nombre', 'clase']);
  res.json({ ok: true, id: data.id });
}));

// En una emergencia, cuándo se enteran los demás Coordinadores es una sola opción para todas; en una
// urgencia es una acción de la situación. La que entra a las urgencias la trae encendida, como las de
// fábrica: sin ella, una alarma que nadie atiende no subiría a nadie más.
async function avisarALosDemasPorDefecto(db, prestadoraId, situacionId) {
  const { error } = await db.from('acciones_de_situacion').upsert(
    { prestadora_id: prestadoraId, situacion_id: situacionId, accion: ACCIONES.DEMAS_COORDINADORES, modo: MODOS.SOLA },
    { onConflict: 'situacion_id,accion', ignoreDuplicates: true },
  );
  if (error) throw error;
}

panelSituacionesDeAlarmaRouter.patch('/cualquier-coordinador', conPrestadora(async ({ req, res, db, prestadoraId }) => {
  const { activo, minutos } = req.body ?? {};
  const cambios = {};
  if (activo !== undefined) {
    if (typeof activo !== 'boolean') throw datoInvalido('la opción es sí o no');
    cambios.cualquier_coordinador_en_emergencia = activo;
  }
  if (minutos !== undefined) {
    if (!esEntero(minutos, 0, MINUTOS_DE_UN_DIA)) throw datoInvalido('minutos fuera de rango');
    cambios.minutos_cualquier_coordinador_en_emergencia = minutos;
  }
  if (!Object.keys(cambios).length) throw new ErrorConMotivo('faltan_datos');
  const { error } = await db
    .from('configuracion_escalada_coordinador')
    .upsert({ prestadora_id: prestadoraId, ...cambios, updated_at: new Date().toISOString() }, { onConflict: 'prestadora_id' });
  if (error) throw error;
  await anotar(req, 'configuracion_escalada_coordinador', prestadoraId, Object.keys(cambios));
  res.json({ ok: true });
}));

panelSituacionesDeAlarmaRouter.patch('/:id', conPrestadora(async ({ req, res, db, prestadoraId }) => {
  const situacion = await situacionDelPedido(db, prestadoraId, req.params.id);
  const cuerpo = req.body ?? {};
  const cambios = {};

  if (cuerpo.nombre !== undefined) {
    if (situacion.clave) throw datoInvalido('una situación de fábrica no cambia de nombre');
    cambios.nombre = nombreLimpio(cuerpo.nombre);
    if (!cambios.nombre) throw new ErrorConMotivo('faltan_datos', 'situación sin nombre');
  }
  if (cuerpo.clase !== undefined) {
    if (!esClase(cuerpo.clase)) throw datoInvalido('clase de situación desconocida');
    cambios.clase = cuerpo.clase;
  }
  for (const campo of ['activo', 'pide_detalle']) {
    if (cuerpo[campo] === undefined) continue;
    if (typeof cuerpo[campo] !== 'boolean') throw datoInvalido(`${campo} es sí o no`);
    cambios[campo] = cuerpo[campo];
  }
  if (cuerpo.servicio_de_emergencia !== undefined) {
    if (cuerpo.servicio_de_emergencia !== null && !SERVICIOS.includes(cuerpo.servicio_de_emergencia)) {
      throw datoInvalido('servicio de emergencia desconocido');
    }
    cambios.servicio_de_emergencia = cuerpo.servicio_de_emergencia;
  }
  const clase = cambios.clase ?? situacion.clase;
  if (cuerpo.minutos_entre_avisos !== undefined) {
    if (cuerpo.minutos_entre_avisos !== null && !ritmoValido(cuerpo.minutos_entre_avisos, clase)) {
      throw datoInvalido('minutos entre avisos fuera de rango');
    }
    cambios.minutos_entre_avisos = cuerpo.minutos_entre_avisos;
  } else if (cambios.clase && situacion.minutos_entre_avisos != null && !ritmoValido(situacion.minutos_entre_avisos, clase)) {
    // Una emergencia insiste más seguido que una urgencia: el ritmo que no le sirve se suelta y rige
    // el general de las emergencias.
    cambios.minutos_entre_avisos = null;
  }
  if (!Object.keys(cambios).length) throw new ErrorConMotivo('faltan_datos');

  if (cambios.clase === CLASES.URGENCIA && situacion.clase !== CLASES.URGENCIA) {
    await avisarALosDemasPorDefecto(db, prestadoraId, situacion.id);
  }
  const { data, error } = await db
    .from('situaciones_de_alarma')
    .update({ ...cambios, updated_at: new Date().toISOString() })
    .eq('prestadora_id', prestadoraId)
    .eq('id', situacion.id)
    .select('id');
  if (error) throw error;
  if (!data?.length) throw new ErrorConMotivo('no_encontrado');
  if (cambios.activo !== undefined) await ponerAlDiaLaBusquedaAutomatica(db, prestadoraId);
  await anotar(req, 'situaciones_de_alarma', situacion.id, Object.keys(cambios));
  res.json({ ok: true });
}));

panelSituacionesDeAlarmaRouter.delete('/:id', conPrestadora(async ({ req, res, db, prestadoraId }) => {
  const situacion = await situacionDelPedido(db, prestadoraId, req.params.id);
  if (situacion.clave) throw datoInvalido('una situación de fábrica no se borra');

  const { data, error } = await db
    .from('situaciones_de_alarma')
    .delete()
    .eq('prestadora_id', prestadoraId)
    .eq('id', situacion.id)
    .select('id');
  if (error?.code === CODIGO_CITADA) {
    const { error: errorAlDesactivar } = await db
      .from('situaciones_de_alarma')
      .update({ activo: false, updated_at: new Date().toISOString() })
      .eq('prestadora_id', prestadoraId)
      .eq('id', situacion.id);
    if (errorAlDesactivar) throw errorAlDesactivar;
    await anotar(req, 'situaciones_de_alarma', situacion.id, ['activo']);
    return res.json({ ok: true, desactivada: true });
  }
  if (error) throw error;
  if (!data?.length) throw new ErrorConMotivo('no_encontrado');
  await anotar(req, 'situaciones_de_alarma', situacion.id, ['nombre'], ACCION_BORRADO_DE_DATOS);
  res.json({ ok: true, desactivada: false });
}));

panelSituacionesDeAlarmaRouter.put('/:id/acciones/:accion', conPrestadora(async ({ req, res, db, prestadoraId }) => {
  const situacion = await situacionDelPedido(db, prestadoraId, req.params.id);
  const { accion } = req.params;
  if (!accionesQueAdmite(situacion).includes(accion)) throw datoInvalido('la situación no admite esa acción');

  const modo = req.body?.modo ?? null;
  const minutos = req.body?.minutos ?? null;
  if (modo !== null && !Object.values(MODOS).includes(modo)) throw datoInvalido('modo de la acción desconocido');
  if (minutos !== null && !esEntero(minutos, 0, MINUTOS_DE_UN_DIA)) throw datoInvalido('minutos fuera de rango');

  const { error } = modo === null
    ? await db.from('acciones_de_situacion').delete()
      .eq('prestadora_id', prestadoraId).eq('situacion_id', situacion.id).eq('accion', accion)
    : await db.from('acciones_de_situacion').upsert({
      prestadora_id: prestadoraId,
      situacion_id: situacion.id,
      accion,
      modo,
      minutos: modo === MODOS.SOLA ? minutos : null,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'situacion_id,accion' });
  if (error) throw error;
  if (accion === ACCIONES.REEMPLAZO) await ponerAlDiaLaBusquedaAutomatica(db, prestadoraId);
  await anotar(req, 'acciones_de_situacion', situacion.id, [accion]);
  res.json({ ok: true });
}));

/* Si la búsqueda de reemplazo arranca sola lo decide cada situación. La configuración del relevo guarda
   además si hay alguna que arranque sola, porque de eso depende qué otros datos le faltan para estar
   completa. Se calcula acá y no lo escribe nadie más. */
async function ponerAlDiaLaBusquedaAutomatica(db, prestadoraId) {
  const [situaciones, { data: config, error }] = await Promise.all([
    leerSituaciones(db, prestadoraId),
    db.from('configuracion_escalada_coordinador')
      .select('fase_automatica_activa, convocatoria_arranque')
      .eq('prestadora_id', prestadoraId)
      .maybeSingle(),
  ]);
  if (error) throw error;
  const activa = Boolean(algunaBusquedaArrancaSola({ ...config, fase_automatica_activa: false }, situaciones));
  const cambios = {};
  if (activa !== Boolean(config?.fase_automatica_activa)) cambios.fase_automatica_activa = activa;
  // Sin haber elegido cuándo arranca, arranca desde el comienzo: encenderla no deja la configuración
  // del relevo incompleta, que frenaría la asignación de turnos de guardia.
  if (activa && !config?.convocatoria_arranque) cambios.convocatoria_arranque = 'siempre';
  if (!Object.keys(cambios).length) return;
  const { error: errorAlGuardar } = await db
    .from('configuracion_escalada_coordinador')
    .upsert({ prestadora_id: prestadoraId, ...cambios, updated_at: new Date().toISOString() }, { onConflict: 'prestadora_id' });
  if (errorAlGuardar) throw errorAlGuardar;
}

import { Router } from 'express';
import { requiereRolPanel } from '../middleware/requiereRolPanel.js';
import { clienteDelPedido } from '../db/connection.js';
import { requierePermiso } from '../utils/permisos.js';
import { horasEntre, horasImputadasAlPaciente } from '../utils/horasDeTurnoGuardia.js';
import { ErrorConMotivo, responderError } from '../utils/errorConMotivo.js';
import { anotarConsultaAHce, origenDelPedido } from '../utils/registroDeConsultas.js';
import { FICHA_NOMBRE, conSuFicha } from '../utils/fichaDelPaciente.js';
import { horasAInformarOCobrar, QUE_SE_ELIGE } from '../utils/eleccionesDeHoras.js';
import { zonaDeLaPrestadora } from '../utils/relojDeLaPrestadora.js';
import { exigirFuncion } from '../middleware/exigirFuncion.js';
import { claveDeFuncion } from '../config/codigoEnCeltaTech.js';

export const panelInformesObraSocialRouter = Router();

// Los informes para la obra social son una función contratada: sin ella, todas estas rutas se
// niegan, también las que listan o muestran informes ya emitidos.
const conInformes = exigirFuncion(claveDeFuncion('directa.informes_para_obra_social'));

// CON LA CREDENCIAL DE QUIEN PIDE. Todo entra a la base con `clienteDelPedido(req)`: la base sabe
// quién pide y le contesta sólo lo de su Prestadora, así que ninguna consulta lleva el filtro de la
// Prestadora de la sesión. Lo que la base le deja ver a cada uno es lo que ve el informe: el
// Coordinador, los turnos de su zona; nadie, el Paciente que espera conformidad; y el informe de un
// Paciente con historia clínica restringida, sólo quien lo atiende.
//
// Un informe es información de salud de un Paciente: cada vez que se arma o se entrega uno, queda
// anotado quién lo vio (`utils/registroDeConsultas.js`), antes de responder, con la credencial de
// quien pide. Si no se pudo anotar, no se entrega.

const TIPOS_INFORME = ['planilla_asistencia', 'resumen_mensual'];

/**
 * A cuántos Pacientes cubrió cada uno de estos turnos.
 *
 * Devuelve un mapa `id de turno_guardia → cantidad`. Hace falta para repartir las horas: un turno
 * que cubrió a dos personas no le imputa las horas enteras a cada una (ver
 * `utils/horasDeTurnoGuardia.js`).
 */
async function cuantosPacientesPorTurnoGuardia(db, turnoGuardiaIds) {
  if (turnoGuardiaIds.length === 0) return {};

  const { data, error } = await db
    .from('turno_guardia_pacientes')
    .select('turno_guardia_id')
    .in('turno_guardia_id', turnoGuardiaIds);
  if (error) throw new Error(error.message);

  const cantidad = {};
  for (const fila of data || []) {
    cantidad[fila.turno_guardia_id] = (cantidad[fila.turno_guardia_id] || 0) + 1;
  }
  return cantidad;
}

// Recalcula el contenido del informe server-side siempre (preview y validación usan esta
// misma función) — nunca se confía en un "contenido" que mande el frontend, coherente con
// que el snapshot final debe reflejar la base de datos real al momento de validar.
async function construirContenido(db, { pacienteId, tipo, periodoDesde, periodoHasta }) {
  const { data: paciente, error: errorPaciente } = await db
    .from('pacientes')
    .select(`id, prestadora_id, obra_social_persona_id, numero_afiliado, cliente_id, ${FICHA_NOMBRE}`)
    .eq('id', pacienteId)
    .maybeSingle();
  if (errorPaciente) throw new Error(errorPaciente.message);
  // Con motivo, y no con la frase suelta que estaba antes. Además la frase contaba de más:
  // decía «en esta Prestadora», o sea que distinguía «no existe» de «existe pero es de otra».
  // El motivo contesta lo mismo en los dos casos, y en el de que la base no se lo deja ver.
  if (!paciente) throw new ErrorConMotivo('paciente_no_encontrado', `paciente ${pacienteId}`);

  // Cómo se llama la obra social no está copiado en el Paciente: el Paciente guarda cuál persona
  // de Contactos es, y el nombre se busca acá, al armar el informe. Si el Paciente no tiene
  // ninguna, no hay nada que buscar y el informe sale con el renglón vacío, como antes.
  let obraSocialNombre = null;
  if (paciente.obra_social_persona_id) {
    const { data: persona, error: errorPersona } = await db
      .from('personas')
      .select('nombre_visible')
      .eq('id', paciente.obra_social_persona_id)
      .maybeSingle();
    if (errorPersona) throw new Error(errorPersona.message);
    obraSocialNombre = persona?.nombre_visible ?? null;
  }

  // Los turnos de guardia de este Paciente salen de la lista de Pacientes de cada turno de guardia, no de la
  // columna vieja `turnos_guardia.paciente_id`: esa columna guarda UNO solo, así que en un turno de guardia
  // compartida el informe del otro Paciente salía vacío aunque lo hubieran atendido.
  const { data: enLista, error: errorLista } = await db
    .from('turno_guardia_pacientes')
    .select('turno_guardia_id')
    .eq('paciente_id', pacienteId);
  if (errorLista) throw new Error(errorLista.message);

  const idsDeSusTurnosGuardia = [...new Set((enLista || []).map((f) => f.turno_guardia_id))];

  let turnos_guardia = [];
  if (idsDeSusTurnosGuardia.length > 0) {
    const { data, error: errorTurnosGuardia } = await db
      .from('turnos_guardia')
      .select('id, fecha, hora_inicio, hora_fin, dias_hasta_el_fin, modalidad, estado, asistente_id, checkin_at, checkout_at')
      .in('id', idsDeSusTurnosGuardia)
      .gte('fecha', periodoDesde)
      .lte('fecha', periodoHasta)
      .order('fecha', { ascending: true });
    if (errorTurnosGuardia) throw new Error(errorTurnosGuardia.message);
    turnos_guardia = data || [];
  }

  const pacientesPorTurnoGuardia = await cuantosPacientesPorTurnoGuardia(db, turnos_guardia.map((g) => g.id));

  // Qué horas se le informan a la obra social: cada turno de guardia usa la elección que regía su
  // día, así un informe rehecho da el mismo número. Sin ninguna rige la de fábrica, las cubiertas.
  // La elección mide sólo el turno de guardia que se prestó; el resto va por su horario programado.
  let elecciones = [];
  let zona = null;
  if (turnos_guardia.length > 0) {
    const { data, error: errorElecciones } = await db
      .from('elecciones_de_horas')
      .select('que_se_elige, opcion, minutos_tolerancia, rige_desde')
      .eq('que_se_elige', QUE_SE_ELIGE.INFORME_OBRA_SOCIAL);
    if (errorElecciones) throw new Error(errorElecciones.message);
    elecciones = data || [];
    zona = await zonaDeLaPrestadora(db, paciente.prestadora_id);
  }

  // .filter(Boolean) porque un turno de guardia puede estar sin cubrir: sin este filtro el NULL
  // llega al .in('id', …) contra una columna uuid y la consulta revienta con un 500.
  const asistenteIds = [...new Set(turnos_guardia.map((g) => g.asistente_id).filter(Boolean))];
  // `turnos_guardia.asistente_id` es el Legajo, y el nombre se lee del Legajo: la cuenta de la persona
  // no la ve nadie más que ella.
  const nombresAsistente = {};
  if (asistenteIds.length > 0) {
    const { data: asistentes, error: errorAsistentes } = await db
      .from('asistentes')
      .select('id, nombre')
      .in('id', asistenteIds);
    if (errorAsistentes) throw new Error(errorAsistentes.message);
    for (const a of asistentes || []) nombresAsistente[a.id] = a.nombre ?? '';
  }

  // Cada renglón lleva escrito a cuánta gente cubrió ese turno y cuántas horas le tocan a
  // este Paciente. Se muestran las dos cosas juntas a propósito: si el informe dijera
  // "cuatro horas" en un turno de ocho sin explicar por qué, parecería un error de carga.
  const turnosGuardiaDetalle = turnos_guardia.map((g) => {
    const cuantos = pacientesPorTurnoGuardia[g.id] || 1;
    const programadas = horasEntre(g.hora_inicio, g.hora_fin, g.dias_hasta_el_fin);
    const informe = g.estado === 'completada'
      ? horasAInformarOCobrar({ ...g, fecha: String(g.fecha).slice(0, 10) }, zona, elecciones, QUE_SE_ELIGE.INFORME_OBRA_SOCIAL)
      : { horas: programadas, horas_no_cubiertas: 0 };
    return {
      fecha: g.fecha,
      hora_inicio: g.hora_inicio,
      hora_fin: g.hora_fin,
      modalidad: g.modalidad,
      estado: g.estado,
      asistente_nombre: nombresAsistente[g.asistente_id] || null,
      pacientes_en_el_turno_guardia: cuantos,
      horas_imputadas: horasImputadasAlPaciente(informe.horas, cuantos),
      horas_no_cubiertas: horasImputadasAlPaciente(informe.horas_no_cubiertas, cuantos),
    };
  });

  // Totales por modalidad: se agrupa por el valor real usado en cada turno de guardia, sin catálogo
  // cerrado de códigos (ver plan aprobado — el PRD original de "Planillas IOMA" asumía una
  // codificación S4/S6/F4/F6 que nunca llegó a existir en el modelo de datos). Solo cuentan
  // los turnos de guardia efectivamente prestadas ('completada'), no las programadas/canceladas.
  //
  // Las horas que se suman son las IMPUTADAS a este Paciente, no las que duró el turno: un
  // turno de ocho horas para dos Pacientes aporta cuatro horas al informe de cada uno. Si se
  // sumaran las ocho a los dos, la obra social vería dieciséis horas de cuidado donde hubo
  // ocho de trabajo, o sea le estaríamos cobrando dos veces la misma hora.
  const totalesPorModalidad = {};
  for (const g of turnosGuardiaDetalle) {
    if (g.estado !== 'completada') continue;
    if (!totalesPorModalidad[g.modalidad]) totalesPorModalidad[g.modalidad] = { cantidad_turnos_guardia: 0, horas_totales: 0, horas_no_cubiertas: 0 };
    totalesPorModalidad[g.modalidad].cantidad_turnos_guardia += 1;
    totalesPorModalidad[g.modalidad].horas_totales += g.horas_imputadas;
    totalesPorModalidad[g.modalidad].horas_no_cubiertas += g.horas_no_cubiertas;
  }

  return {
    paciente: { nombre: conSuFicha(paciente).nombre, obra_social: obraSocialNombre, numero_afiliado: paciente.numero_afiliado },
    cliente_id: paciente.cliente_id,
    prestadora_id: paciente.prestadora_id,
    tipo,
    periodo_desde: periodoDesde,
    periodo_hasta: periodoHasta,
    turnos_guardia: turnosGuardiaDetalle,
    totales_por_modalidad: totalesPorModalidad,
  };
}

panelInformesObraSocialRouter.get('/preview', requiereRolPanel, conInformes, async (req, res) => {
  const { paciente_id: pacienteId, tipo, periodo_desde: periodoDesde, periodo_hasta: periodoHasta } = req.query;
  if (!pacienteId || !TIPOS_INFORME.includes(tipo) || !periodoDesde || !periodoHasta) {
    return res.status(400).json({ error: 'Faltan parámetros (paciente_id, tipo, periodo_desde, periodo_hasta)' });
  }
  try {
    const db = clienteDelPedido(req);
    const { prestadora_id: _prestadora, ...contenido } = await construirContenido(db, { pacienteId, tipo, periodoDesde, periodoHasta });
    await anotarConsultaAHce(
      req.usuarioPanel,
      { pacienteId, categorias: ['pacientes', 'turnos_guardia'], origen: origenDelPedido(req) },
      { cliente: db },
    );
    res.json({ contenido });
  } catch (error) {
    responderError(res, error, 400);
  }
});

panelInformesObraSocialRouter.post('/', requiereRolPanel, conInformes, requierePermiso('validar_informe_obra_social'), async (req, res) => {
  const { paciente_id: pacienteId, tipo, periodo_desde: periodoDesde, periodo_hasta: periodoHasta } = req.body;
  if (!pacienteId || !TIPOS_INFORME.includes(tipo) || !periodoDesde || !periodoHasta) {
    return res.status(400).json({ error: 'Faltan parámetros (paciente_id, tipo, periodo_desde, periodo_hasta)' });
  }

  try {
    const db = clienteDelPedido(req);
    // El informe nace con la Prestadora del Paciente que la base le dejó ver a quien pide.
    const { prestadora_id: prestadoraId, ...contenido } = await construirContenido(db, { pacienteId, tipo, periodoDesde, periodoHasta });
    await anotarConsultaAHce(
      req.usuarioPanel,
      { pacienteId, categorias: ['pacientes', 'turnos_guardia'], origen: origenDelPedido(req) },
      { cliente: db },
    );

    const { data: informe, error: errorInsert } = await db
      .from('informes_obra_social')
      .insert({
        prestadora_id: prestadoraId,
        paciente_id: pacienteId,
        cliente_id: contenido.cliente_id,
        tipo,
        periodo_desde: periodoDesde,
        periodo_hasta: periodoHasta,
        contenido,
        generado_por: req.usuarioPanel.id,
        validado_por: req.usuarioPanel.id,
      })
      .select()
      .single();
    if (errorInsert) throw new Error(errorInsert.message);

    res.json(informe);
  } catch (error) {
    responderError(res, error, 400);
  }
});

panelInformesObraSocialRouter.get('/', requiereRolPanel, conInformes, async (req, res) => {
  const { paciente_id: pacienteId, desde, hasta } = req.query;
  let query = clienteDelPedido(req)
    .from('informes_obra_social')
    .select('id, paciente_id, tipo, periodo_desde, periodo_hasta, estado, validado_en, created_at')
    .order('periodo_desde', { ascending: false });
  if (pacienteId) query = query.eq('paciente_id', pacienteId);
  if (desde) query = query.gte('periodo_desde', desde);
  if (hasta) query = query.lte('periodo_hasta', hasta);

  const { data, error } = await query;
  if (error) return responderError(res, error);
  res.json(data);
});

panelInformesObraSocialRouter.get('/:id', requiereRolPanel, conInformes, async (req, res) => {
  const db = clienteDelPedido(req);
  const { data, error } = await db
    .from('informes_obra_social')
    .select('*')
    .eq('id', req.params.id)
    .maybeSingle();
  if (error) return responderError(res, error);
  if (!data) return res.status(404).json({ error: 'Informe no encontrado' });
  // Quién lo leyó quedó anotado en la base, en la misma lectura.
  res.json(data);
});

panelInformesObraSocialRouter.post('/:id/anular', requiereRolPanel, conInformes, requierePermiso('validar_informe_obra_social'), async (req, res) => {
  const { motivo } = req.body;
  if (!motivo || !motivo.trim()) {
    return res.status(400).json({ error: 'El motivo de anulación es obligatorio' });
  }

  const db = clienteDelPedido(req);
  const { data: informe } = await db
    .from('informes_obra_social')
    .select('id, estado, paciente_id')
    .eq('id', req.params.id)
    .maybeSingle();
  if (!informe) return res.status(404).json({ error: 'Informe no encontrado' });
  if (informe.estado === 'anulado') {
    return res.status(400).json({ error: 'Este informe ya está anulado' });
  }

  // Lo que se devuelve es el informe entero: la base anota la lectura y la modificación.
  const { data, error } = await db
    .from('informes_obra_social')
    .update({
      estado: 'anulado',
      motivo_anulacion: motivo,
      anulado_por: req.usuarioPanel.id,
      anulado_en: new Date().toISOString(),
    })
    .eq('id', informe.id)
    .select()
    .single();
  if (error) return responderError(res, error);
  res.json(data);
});

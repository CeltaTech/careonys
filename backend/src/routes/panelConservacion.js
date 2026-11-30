import { Router } from 'express';
import { requiereRolPanel } from '../middleware/requiereRolPanel.js';
import { exigirOrganizacionActiva } from '../middleware/alcancePrestadora.js';
import { exigirAdministracion } from '../middleware/exigirAdministracion.js';
import { clienteDelPedido } from '../db/connection.js';
import { ErrorConMotivo, responderError } from '../utils/errorConMotivo.js';
import { borrarArchivosDeHistorias, reintentarArchivosDeHistorias } from '../utils/archivosDeHistoriasBorradas.js';

// LA CONSERVACIÓN DE LAS HISTORIAS CLÍNICAS, vista desde el Panel. La maneja sólo la administración
// de la Prestadora:
//   - las historias con el plazo de conservación cumplido, cada una con la regla que lo fija;
//   - borrar una, de a una por vez;
//   - congelar la historia de un Paciente mientras dura un reclamo, y levantar el congelamiento.
//
// Ninguna decisión se toma acá. Qué historia venció, cuál está congelada y quién puede borrar lo
// decide la base, con la regla del país de la Prestadora. Todo va con la credencial de quien pide.

export const panelConservacionRouter = Router();

const soloAdministracion = exigirAdministracion('Solo la administración gestiona la conservación de los datos');
const deLaAdministracion = [requiereRolPanel, exigirOrganizacionActiva, soloAdministracion];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

// Los motivos propios de esta ruta: los dos en que el pedido está bien armado y choca con el estado
// de la historia, y el congelamiento que ya no está. Los demás los resuelve el catálogo común.
const ESTADO_DE_LOS_MOTIVOS_PROPIOS = { historia_no_vencida: 409, historia_congelada: 409, congelamiento_no_encontrado: 404 };

const MOTIVOS_POR_MENSAJE = new Set([
  'historia_no_vencida', 'historia_congelada', 'faltan_datos', 'fecha_invalida', 'sin_permiso',
]);

/** El error de la base, dicho con un motivo que la pantalla traduce. */
function motivoDeLaBase(error, noEncontrado = 'paciente_no_encontrado') {
  if (MOTIVOS_POR_MENSAJE.has(error?.message)) return new ErrorConMotivo(error.message, error.message);
  if (error?.code === '42501') return new ErrorConMotivo('sin_permiso', error.message);
  if (error?.code === 'P0002') return new ErrorConMotivo(noEncontrado, error.message);
  if (error?.code === '23514' || error?.code === '22023') return new ErrorConMotivo('fecha_invalida', error.message);
  return new Error(error?.message ?? 'error de la base');
}

function responder(res, err) {
  responderError(res, err, ESTADO_DE_LOS_MOTIVOS_PROPIOS[err?.motivo] ?? 500);
}

// Las historias vencidas, la que venció primero arriba. Antes, vuelve a probar con los archivos que
// hayan quedado de un borrado anterior.
panelConservacionRouter.get('/vencidas', ...deLaAdministracion, async (req, res) => {
  try {
    const db = clienteDelPedido(req);
    await reintentarArchivosDeHistorias(db, req.usuarioPanel.prestadoraId);
    const { data, error } = await db.rpc('historias_clinicas_vencidas');
    if (error) throw motivoDeLaBase(error);
    res.json(data ?? []);
  } catch (err) {
    responder(res, err);
  }
});

// Borrar la historia clínica de un Paciente. La base comprueba que esté vencida y no congelada,
// borra y lo anota; después se sacan sus archivos de los depósitos.
panelConservacionRouter.delete('/historias/:pacienteId', ...deLaAdministracion, async (req, res) => {
  try {
    if (!UUID.test(req.params.pacienteId)) throw new ErrorConMotivo('paciente_no_encontrado');
    const db = clienteDelPedido(req);
    const { data, error } = await db.rpc('borrar_historia_clinica', { p_paciente: req.params.pacienteId });
    if (error) throw motivoDeLaBase(error);
    const archivosPendientes = await borrarArchivosDeHistorias(db, data ?? []);
    res.json({ borrada: true, archivos_pendientes: archivosPendientes });
  } catch (err) {
    responder(res, err);
  }
});

// Los congelamientos vigentes de la Prestadora.
panelConservacionRouter.get('/congelamientos', ...deLaAdministracion, async (req, res) => {
  try {
    const { data, error } = await clienteDelPedido(req).rpc('congelamientos_vigentes');
    if (error) throw motivoDeLaBase(error);
    res.json(data ?? []);
  } catch (err) {
    responder(res, err);
  }
});

// Congelar la historia de un Paciente por un reclamo, hasta una fecha. El tope de diez años lo
// controla la base.
panelConservacionRouter.post('/congelamientos', ...deLaAdministracion, async (req, res) => {
  try {
    const { paciente_id: pacienteId, motivo, hasta } = req.body ?? {};
    if (!UUID.test(String(pacienteId ?? '')) || typeof motivo !== 'string' || !motivo.trim()) {
      throw new ErrorConMotivo('faltan_datos');
    }
    if (typeof hasta !== 'string' || !FECHA.test(hasta) || Number.isNaN(Date.parse(hasta))) {
      throw new ErrorConMotivo('fecha_invalida');
    }
    const { data, error } = await clienteDelPedido(req).rpc('congelar_por_reclamo', {
      p_paciente: pacienteId, p_motivo: motivo.trim(), p_hasta: hasta,
    });
    if (error) throw motivoDeLaBase(error);
    res.status(201).json({ id: data });
  } catch (err) {
    responder(res, err);
  }
});

// Levantar un congelamiento. Quién y cuándo los anota la base.
panelConservacionRouter.post('/congelamientos/:id/levantar', ...deLaAdministracion, async (req, res) => {
  try {
    if (!UUID.test(req.params.id)) throw new ErrorConMotivo('congelamiento_no_encontrado');
    const { error } = await clienteDelPedido(req).rpc('levantar_congelamiento', { p_id: req.params.id });
    if (error) throw motivoDeLaBase(error, 'congelamiento_no_encontrado');
    res.json({ levantado: true });
  } catch (err) {
    responder(res, err);
  }
});

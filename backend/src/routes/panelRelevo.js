// La convocatoria de relevos desde Continuidad: la lista de candidatos de un pedido de relevo, a
// quién convocar, descartar una respuesta y elegir a quién queda el turno de guardia.
//
// Lo que se hace vive en `utils/convocatoriaDeRelevo.js`. Acá sólo se reciben los pedidos, se
// revisan los identificadores y se contesta con un motivo que la pantalla traduce, nunca con el
// texto de la base.

import { Router } from 'express';
import { requiereRolPanel } from '../middleware/requiereRolPanel.js';
import { exigirOrganizacionActiva } from '../middleware/alcancePrestadora.js';
import { exigirFuncion } from '../middleware/exigirFuncion.js';
import { claveDeFuncion } from '../config/codigoEnCeltaTech.js';
import { ErrorConMotivo, responderError } from '../utils/errorConMotivo.js';
import { convocar, descartar, elegir, verDelIncidente, decidirQuienSeQueda } from '../utils/convocatoriaDeRelevo.js';

export const panelRelevoRouter = Router();

panelRelevoRouter.use(requiereRolPanel);
panelRelevoRouter.use(exigirOrganizacionActiva);
// Ver y resolver un pedido de relevo es de la prestación directa: el Panel lo abre también al
// marcar ausente un turno de guardia, y el Coordinador tiene que poder cerrarlo aunque la
// Prestadora no tenga el relevo automático. Convocar Asistentes y descartarlos sí es de esa función.
panelRelevoRouter.use(exigirFuncion(claveDeFuncion('directa.habilitado')));
const soloConElRelevoAutomatico = exigirFuncion(claveDeFuncion('directa.relevo_automatico'));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function idsValidos(...ids) {
  if (ids.some((id) => !UUID.test(String(id ?? '')))) {
    throw new ErrorConMotivo('no_encontrado', 'Identificador mal formado.');
  }
}

panelRelevoRouter.get('/:incidenteId', async (req, res) => {
  try {
    idsValidos(req.params.incidenteId);
    res.json(await verDelIncidente(req, req.params.incidenteId));
  } catch (error) {
    responderError(res, error);
  }
});

panelRelevoRouter.post('/:incidenteId/convocar', soloConElRelevoAutomatico, async (req, res) => {
  try {
    idsValidos(req.params.incidenteId);
    const asistenteIds = req.body?.asistenteIds;
    if (!Array.isArray(asistenteIds) || asistenteIds.length === 0) {
      throw new ErrorConMotivo('faltan_datos', 'Faltan los Asistentes a convocar.');
    }
    if (asistenteIds.length > 500 || asistenteIds.some((id) => !UUID.test(String(id ?? '')))) {
      throw new ErrorConMotivo('dato_invalido', 'Asistentes mal formados.');
    }
    res.json(await convocar(req, req.params.incidenteId, asistenteIds));
  } catch (error) {
    responderError(res, error);
  }
});

panelRelevoRouter.post('/:incidenteId/consultas/:consultaId/descartar', soloConElRelevoAutomatico, async (req, res) => {
  try {
    idsValidos(req.params.incidenteId, req.params.consultaId);
    res.json(await descartar(req, req.params.incidenteId, req.params.consultaId));
  } catch (error) {
    responderError(res, error);
  }
});

panelRelevoRouter.post('/:incidenteId/elegir', async (req, res) => {
  try {
    idsValidos(req.params.incidenteId);
    const body = req.body ?? {};
    if (body.titular !== true) {
      if (!body.asistenteId) throw new ErrorConMotivo('faltan_datos', 'Falta el relevo elegido.');
      if (!UUID.test(String(body.asistenteId))) throw new ErrorConMotivo('dato_invalido', 'Relevo mal formado.');
    }
    res.json(await elegir(req, req.params.incidenteId, body.titular === true ? { titular: true } : { asistenteId: body.asistenteId }));
  } catch (error) {
    responderError(res, error);
  }
});

// El titular llegó con el turno de guardia ya dado a un reemplazo, y quien coordina decide quién se queda.
panelRelevoRouter.post('/:incidenteId/decidir', async (req, res) => {
  try {
    idsValidos(req.params.incidenteId);
    res.json(await decidirQuienSeQueda(req, req.params.incidenteId, req.body?.se_queda));
  } catch (error) {
    responderError(res, error);
  }
});

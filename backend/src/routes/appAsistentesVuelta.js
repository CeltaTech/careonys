import { Router } from 'express';
import { requiereRolAsistente } from '../middleware/requiereRolAsistente.js';
import { exigirFuncion, funcionHabilitada } from '../middleware/exigirFuncion.js';
import { claveDeFuncion } from '../config/codigoEnCeltaTech.js';
import { clienteDelPedido } from '../db/connection.js';
import { ErrorConMotivo, responderError } from '../utils/errorConMotivo.js';

// ============================================================================
// El Asistente que está de vacaciones o de franco confirma que vuelve, si su Prestadora lo pide.
//
// Todo va con la credencial del Asistente. Qué ausencia tiene por confirmar y qué día vuelve lo contesta la
// base (`mi_vuelta_de_vacaciones`, `confirmar_mi_vuelta`), que sólo mira las de quien pide. Si no
// confirma a tiempo, el mensaje para que lo llamen sale de `utils/revisarAusenciasAvisadas.js`.
// ============================================================================

export const appAsistentesVueltaRouter = Router();

const AUSENCIAS = claveDeFuncion('directa.ausencias');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Sin la función contratada no hay vuelta que confirmar. Contesta vacío y no un rechazo: lo
// pide la primera sección de la aplicación, que es igual para todos.
appAsistentesVueltaRouter.get('/', requiereRolAsistente, async (req, res) => {
  try {
    if (!(await funcionHabilitada(req, AUSENCIAS))) return res.json({ vuelta: null });
    const { data, error } = await clienteDelPedido(req).rpc('mi_vuelta_de_vacaciones');
    if (error) throw error;
    return res.json({ vuelta: data?.[0] ?? null });
  } catch (error) {
    return responderError(res, error);
  }
});

appAsistentesVueltaRouter.post('/:ausenciaId', requiereRolAsistente, exigirFuncion(AUSENCIAS), async (req, res) => {
  try {
    if (!UUID.test(req.params.ausenciaId)) throw new ErrorConMotivo('no_encontrado', 'número de ausencia mal escrito');
    const { data, error } = await clienteDelPedido(req).rpc('confirmar_mi_vuelta', { p_ausencia: req.params.ausenciaId });
    if (error?.message?.includes('no_encontrado')) {
      throw new ErrorConMotivo('no_encontrado', 'las vacaciones no son suyas o todavía no empezaron');
    }
    if (error) throw error;
    return res.json({ vuelve_el: data });
  } catch (error) {
    return responderError(res, error);
  }
});

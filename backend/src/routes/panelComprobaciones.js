import { Router } from 'express';
import { requiereRolPanel } from '../middleware/requiereRolPanel.js';
import { exigirOrganizacionActiva } from '../middleware/alcancePrestadora.js';
import { exigirFuncion } from '../middleware/exigirFuncion.js';
import { claveDeFuncion } from '../config/codigoEnCeltaTech.js';
import { topeDePedidos } from '../middleware/topeDePedidos.js';
import { responderError } from '../utils/errorConMotivo.js';
import { clienteDelPedido } from '../db/connection.js';
import {
  pedidosEsperandoAutorizacion,
  autorizarIngreso,
} from '../utils/comprobacionDePresencia.js';

export const panelComprobacionesRouter = Router();

/* El pase de guardia visto desde la Prestadora (pendiente #113).
 *
 * El Asistente está parado en la puerta, no puede leer el código QR, pidió autorización y llamó a
 * quien coordina. Quien coordina encuentra su turno de guardia en Turnos de guardia, hace las verificaciones que
 * acostumbre y autoriza el ingreso, que vale lo mismo que el código QR. Si nadie atiende, rigen
 * los protocolos que la Prestadora ya tenga para eso: el sistema no abre ninguna revisión
 * posterior.
 *
 * LA PRESTADORA LA PONE EL BACKEND, NUNCA EL PEDIDO. Las dos rutas resuelven la Organización con
 * `req.usuarioPanel.prestadoraId`, que ya trae la del permiso de acceso si hay uno abierto. Un
 * identificador de otra Prestadora no se distingue de uno que no existe: las dos cosas contestan
 * `no_encontrado`.
 *
 * QUIÉN AUTORIZA. El Coordinador de ese Servicio o la administración. Las dos rutas leen primero
 * con la sesión de quien pide, y la protección por fila de la base decide qué pedidos ve: un
 * Coordinador no ve ni autoriza los de un Servicio que no coordina. Recién después la autorización
 * se registra con el trabajo de la Prestadora, a nombre de quien autorizó.
 */

// Las dos rutas son de la prestación directa: los pedidos de ingreso que el Panel autoriza.
const conPrestacionDirecta = exigirFuncion(claveDeFuncion('directa.habilitado'));

/** Los pedidos de autorización que están esperando a quien coordina. */
panelComprobacionesRouter.get('/pedidos', requiereRolPanel, exigirOrganizacionActiva, conPrestacionDirecta, async (req, res) => {
  try {
    res.json(await pedidosEsperandoAutorizacion(req.usuarioPanel.prestadoraId, clienteDelPedido(req)));
  } catch (e) {
    responderError(res, e);
  }
});

/* Autoriza el ingreso de ese pedido. La llegada queda comprobada, con quién la autorizó y a qué
 * hora, y si hay un Asistente que se va, su salida queda autorizada en el mismo acto. La
 * autorización de una salida lleva la hora de salida que puso quien registra (`horaDeSalida`).
 *
 * LLEVA TOPE DE PEDIDOS POR MINUTO, como toda ruta que cambia el estado de un turno de guardia desde
 * afuera del domicilio. */
panelComprobacionesRouter.post('/:id/autorizar', requiereRolPanel, exigirOrganizacionActiva, conPrestacionDirecta, topeDePedidos({ nombre: 'comprobacion_autorizar_ingreso' }), async (req, res) => {
  try {
    res.json(
      await autorizarIngreso({
        comprobacionId: req.params.id,
        prestadoraId: req.usuarioPanel.prestadoraId,
        autorizadaPor: req.usuarioPanel.id,
        dbDeQuienPide: clienteDelPedido(req),
        horaDeSalida: req.body?.horaDeSalida ?? null,
      }),
    );
  } catch (e) {
    responderError(res, e);
  }
});

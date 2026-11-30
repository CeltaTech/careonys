import { Router } from 'express';
import { requiereRolPanel } from '../middleware/requiereRolPanel.js';
import { exigirOrganizacionActiva } from '../middleware/alcancePrestadora.js';
import { clienteDelPedido, enLaPrestadora } from '../db/connection.js';
import { ErrorConMotivo, responderError } from '../utils/errorConMotivo.js';
import { clavePublicaDeAvisos } from '../utils/push.js';

export const panelAvisosAlTelefonoRouter = Router();

/* El aviso al teléfono de la persona del Panel.
 *
 * QUÉ RESUELVE. Las alarmas del Paciente que puede quedar solo —el relevo que no llega, el turno sin
 * cubrir, cada escalón que sube— le llegaban a quien coordina por WhatsApp y por correo. Con esto le
 * llegan además como aviso al teléfono, aunque no tenga el Panel abierto.
 *
 * LOS MISMOS DOS CONTROLES QUE CUALQUIER RUTA DEL PANEL. La persona y la Prestadora salen de la
 * sesión verificada (`req.usuarioPanel`), nunca de un valor que venga en el pedido: quien manda la
 * suscripción no puede anotarla a nombre de otro ni en otra Prestadora.
 *
 * NO HACE FALTA SER ADMINISTRACIÓN. Las alarmas le llegan a quien coordina, a su respaldo y a la
 * administración: cada uno anota su propio teléfono. */
panelAvisosAlTelefonoRouter.use(requiereRolPanel, exigirOrganizacionActiva);

// La clave pública con la que el navegador pide la suscripción. No es secreta: el navegador la
// necesita y viaja a cada aparato. Sin clave configurada se contesta nula, y el Panel no ofrece el
// aviso al teléfono.
panelAvisosAlTelefonoRouter.get('/clave-publica', (req, res) => {
  res.json({ clave_publica: clavePublicaDeAvisos() });
});

function suscripcionCompleta(cuerpo) {
  const { endpoint, keys } = cuerpo || {};
  return typeof endpoint === 'string' && endpoint.length > 0
    && typeof keys?.p256dh === 'string' && keys.p256dh.length > 0
    && typeof keys?.auth === 'string' && keys.auth.length > 0;
}

panelAvisosAlTelefonoRouter.post('/suscripcion', async (req, res) => {
  if (!suscripcionCompleta(req.body)) {
    return responderError(res, new ErrorConMotivo('faltan_datos', 'suscripción al aviso incompleta'));
  }
  const { endpoint, keys } = req.body;
  const { id: usuarioId, prestadoraId } = req.usuarioPanel;
  const userAgent = req.headers['user-agent'] || null;

  // Con el trabajo de esa Prestadora y no con la sesión de la persona, por lo mismo que la
  // suscripción del Asistente: hay que ver la anotación que el aparato ya tenga, aunque sea de otra
  // persona del Panel, para poder pisarla y dejar el rastro. La base lo deja sólo adentro de esa
  // Prestadora.
  try {
    await enLaPrestadora(prestadoraId, 'guardar el aviso al teléfono del Panel', async (db) => {
      const { data: anterior, error: errorAnterior } = await db
        .from('push_subscriptions')
        .select('id, usuario_id')
        .eq('prestadora_id', prestadoraId)
        .eq('endpoint', endpoint)
        .maybeSingle();
      if (errorAnterior) throw errorAnterior;

      // Se manda sólo la columna de la persona del Panel, nunca las otras en nulo: un aparato que
      // ya está anotado a nombre de un Asistente o de un Cliente choca contra la restricción de una
      // sola audiencia por fila y no cambia de mano.
      const { data: guardada, error } = await db
        .from('push_subscriptions')
        .upsert({
          prestadora_id: prestadoraId,
          usuario_id: usuarioId,
          endpoint,
          p256dh: keys.p256dh,
          auth: keys.auth,
          user_agent: userAgent,
        }, { onConflict: 'prestadora_id,endpoint' })
        .select('id')
        .single();
      if (error) throw error;

      const duenoAnterior = anterior?.usuario_id ?? null;
      if (duenoAnterior && duenoAnterior !== usuarioId) {
        const { error: errorRastro } = await db.from('auditoria_cambio_dueno_push').insert({
          suscripcion_id: guardada.id,
          prestadora_id: prestadoraId,
          usuario_anterior: duenoAnterior,
          usuario_nuevo: usuarioId,
          rol_anterior: 'usuario_panel',
          rol_nuevo: 'usuario_panel',
          user_agent: userAgent,
        });
        // La suscripción ya quedó guardada: a quien acaba de suscribirse no se le devuelve un error
        // por la anotación. Queda en el registro del servidor, sólo con identificadores.
        if (errorRastro) {
          console.error('No se pudo anotar el cambio de dueño del aviso al teléfono', guardada.id, errorRastro.message);
        }
      }
    });
  } catch (error) {
    return responderError(res, error);
  }

  res.json({ ok: true });
});

panelAvisosAlTelefonoRouter.delete('/suscripcion', async (req, res) => {
  const { endpoint } = req.body || {};
  if (typeof endpoint !== 'string' || !endpoint) {
    return responderError(res, new ErrorConMotivo('faltan_datos', 'falta el aparato a dar de baja'));
  }

  // Con la sesión de quien pide: la base sólo le deja borrar las suyas, en la Prestadora donde está.
  const { error } = await clienteDelPedido(req)
    .from('push_subscriptions')
    .delete()
    .eq('endpoint', endpoint)
    .eq('usuario_id', req.usuarioPanel.id);
  if (error) return responderError(res, error);

  res.json({ ok: true });
});

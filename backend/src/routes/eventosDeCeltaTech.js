// La puerta por la que CeltaTech avisa los cambios comerciales de una Prestadora.
//
// Es la entrada `POST /integracion/v1/eventos` del contrato entre CeltaTech y sus productos
// (`celtatech/docs/MODELO_COMERCIAL_CELTATECH.md`, §6.2): suscripción activada, suspendida,
// cancelada, en mora, reactivada o actualizada, y funciones compradas que cambiaron.
//
// CÓMO SE SABE QUE EL AVISO ES DE CELTATECH. Igual que el alta (`routes/altaDePrestadora.js`): el
// cuerpo se recibe crudo, porque la firma se calcula sobre los bytes exactos, y por eso en
// `server.js` se monta antes del `express.json()` general. Ante cualquier duda sobre la firma se
// corta con 401, antes de tocar nada, y siempre con la misma respuesta.
//
// QUÉ CONTESTA.
//   - 200 `{ aplicado, repetido }` cuando el aviso se aplicó, cuando ya se había aplicado y cuando
//     era más viejo que el último y quedó anotado sin aplicarse. Los tres le dicen a CeltaTech que
//     no reintente.
//   - 400 con el dato que falta o vino mal.
//   - 404 `no_encontrado` cuando la Prestadora no existe y cuando la suscripción no es la suya. Las
//     dos cosas se contestan igual: distinguirlas enseñaría qué Prestadoras existen.
//   - 502 cuando falló algo de este lado. CeltaTech reintenta.
import express, { Router } from 'express';
import { claveDeFirmaDeCeltaTech, comprobarFirmaDeCeltaTech } from '../utils/firmaDeCeltaTech.js';
import { aplicarAvisoComercial, loQueFaltaEnElAviso, PRESTADORA_DESCONOCIDA } from '../utils/eventosDeCeltaTech.js';

/** Qué contesta cada motivo. Ninguno nombra una tabla ni una columna. */
const RESPUESTA_POR_MOTIVO = {
  faltan_datos: [400, 'faltan_datos'],
  tipo_desconocido: [400, 'tipo_desconocido'],
  funciones_ilegibles: [400, 'funciones_ilegibles'],
  aviso_ajeno: [404, 'no_encontrado'],
  [PRESTADORA_DESCONOCIDA]: [404, 'no_encontrado'],
};

/**
 * Arma la puerta. Las pruebas le pasan lo suyo; en el servidor se usa la de abajo, con lo de
 * verdad.
 */
export function crearEventosDeCeltaTechRouter({ clave = claveDeFirmaDeCeltaTech, aplicar = aplicarAvisoComercial } = {}) {
  const router = Router();
  router.use(express.raw({ type: 'application/json', limit: '64kb' }));

  router.post('/', async (req, res) => {
    const cuerpoCrudo = Buffer.isBuffer(req.body) ? req.body : null;
    const firma = comprobarFirmaDeCeltaTech({
      secreto: clave(),
      cabecera: req.get('X-CeltaTech-Firma'),
      cuerpoCrudo,
    });
    if (!firma.valido) {
      console.warn('Aviso de CeltaTech rechazado:', firma.motivo);
      return res.status(401).json({ error: 'Pedido no autenticado' });
    }

    // De acá para abajo el aviso está probado auténtico: lo que esté mal se contesta con el dato,
    // para que CeltaTech pueda corregirlo.
    let aviso;
    try {
      aviso = JSON.parse(cuerpoCrudo.toString('utf8'));
    } catch {
      return res.status(400).json({ error: 'Cuerpo ilegible' });
    }

    const falta = loQueFaltaEnElAviso(aviso, req.get('X-CeltaTech-Evento-Id'));
    if (falta) return res.status(400).json({ error: 'faltan_datos', dato: falta });

    try {
      const { aplicado, repetido } = await aplicar(aviso);
      return res.status(200).json({ aplicado, repetido });
    } catch (error) {
      const respuesta = RESPUESTA_POR_MOTIVO[error?.motivo];
      if (respuesta) {
        console.warn('Aviso de CeltaTech no aplicado:', error.motivo);
        return res.status(respuesta[0]).json({ error: respuesta[1] });
      }
      // El detalle queda en el registro del servidor. Afuera sale sólo que no se pudo.
      console.error('No se pudo aplicar el aviso de CeltaTech:', error?.message ?? error);
      return res.status(502).json({ error: 'aviso_no_aplicado' });
    }
  });

  return router;
}

export const eventosDeCeltaTechRouter = crearEventosDeCeltaTechRouter();

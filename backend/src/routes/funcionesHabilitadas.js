import { Router } from 'express';
import { requiereRolPanel } from '../middleware/requiereRolPanel.js';
import { requiereRolAsistente } from '../middleware/requiereRolAsistente.js';
import { requiereRolCliente } from '../middleware/requiereRolCliente.js';
import { leerFuncionesHabilitadas } from '../middleware/exigirFuncion.js';

// LO QUE TIENE ENCENDIDO LA PRESTADORA DE LA SESIÓN, PARA LA INTERFAZ.
//
// Devuelve tal cual lo que contesta la base: cada función encendida con `true`, cada tope con su
// número (-1 es sin límite) y `careonys.modo_lectura` en `true` cuando la Prestadora está
// suspendida o cancelada. Es la misma lectura que usa el backend para negar
// (`middleware/exigirFuncion.js`), así que lo que la interfaz muestra y lo que el backend deja
// hacer no pueden discrepar.
//
// La interfaz lo usa para no ofrecer lo que no corresponde; el que niega de verdad es el backend.
//
// Una ruta para cada una de las tres partes, con su propio middleware de rol: es el mismo
// enrutador montado tres veces, como la seguridad de la cuenta (`cuentaSegura.js`).

function rutaDeFuncionesHabilitadas(requiereSesion) {
  const router = Router();
  router.get('/', requiereSesion, async (req, res) => {
    const juego = await leerFuncionesHabilitadas(req);
    // Falla cerrado: sin la lectura, la interfaz no recibe un juego vacío que parezca verdadero.
    if (!juego) {
      return res.status(503).json({ error: 'No se pudieron leer las funciones. Intente nuevamente.' });
    }
    res.set('Cache-Control', 'no-store');
    res.json(juego);
  });
  return router;
}

export const panelFuncionesHabilitadasRouter = rutaDeFuncionesHabilitadas(requiereRolPanel);
export const appAsistentesFuncionesHabilitadasRouter = rutaDeFuncionesHabilitadas(requiereRolAsistente);
export const appClientesFuncionesHabilitadasRouter = rutaDeFuncionesHabilitadas(requiereRolCliente);

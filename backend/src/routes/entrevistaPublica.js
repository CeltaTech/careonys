import { Router } from 'express';
import { entrevistaPorLlave } from '../utils/entrevistaDePostulacion.js';
import { responderError } from '../utils/errorConMotivo.js';
import { resolverPrestadoraPublica } from '../middleware/resolverPrestadoraPublica.js';
import { exigirFuncion, funcionHabilitada } from '../middleware/exigirFuncion.js';
import { claveDeFuncion } from '../config/codigoEnCeltaTech.js';

/* La única puerta del postulante.
   ==============================

   SIN SESIÓN A PROPÓSITO. Quien llega acá se postuló y todavía no es Asistente: no hay ninguna
   cuenta que darle. Lo que trae es la llave que le llegó por correo, y la llave es toda su
   credencial. Es la misma forma que ya tiene la activación de cuenta (`activarCuenta.js`).

   LA PRESTADORA VIAJA EN LA DIRECCIÓN, igual que en la activación y en la clave nueva. El enlace
   del correo ya la trae (`enlaceDeLaEntrevista`), así que no se le pide a la persona ningún dato
   que no tenga, y la llave se busca sólo adentro de esa Prestadora.

   LO QUE SALE LO DECIDE `entrevistaPorLlave`, que falla cerrado y no distingue una llave que no
   existe de una entrevista que ya se cerró. */

export const entrevistaPublicaRouter = Router();

// La entrevista es parte del reclutamiento: sin él contratado, la llave no abre nada. La sala de
// videollamada es una función aparte; apagada, la cita se ve igual, pero sin sala.
entrevistaPublicaRouter.get(
  '/:prestadora/:llave',
  resolverPrestadoraPublica,
  exigirFuncion(claveDeFuncion('reclutamiento.habilitado')),
  async (req, res) => {
    try {
      const entrevista = await entrevistaPorLlave(req.params.llave, req.prestadoraPublica.prestadora_id);
      if (!(await funcionHabilitada(req, claveDeFuncion('reclutamiento.entrevista_por_videollamada')))) {
        return res.json({ ...entrevista, hay_videollamada: false, url: null });
      }
      res.json(entrevista);
    } catch (error) {
      responderError(res, error);
    }
  },
);

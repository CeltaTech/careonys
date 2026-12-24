import { enLaPrestadora } from '../db/connection.js';
import { hayApoderadoDeSignosVitales } from '../utils/apoderado.js';
import { AUTORIZACION_DE_SIGNOS_VITALES } from '../utils/autorizacionDeSignosVitales.js';
import { exigirFuncion } from '../middleware/exigirFuncion.js';
import { claveDeFuncion } from '../config/codigoEnCeltaTech.js';
import { rutasDeLaAutorizacionDelCliente } from './autorizacionDelCliente.js';

// La autorización para que un Asistente le tome los signos vitales al Paciente, vista desde la
// aplicación del Cliente. La contraparte del Panel está en `panelVitalesAutorizacion.js`.

// Con un Apoderado aprobado firma él, y el titular deja de firmar. El Cliente no lee esa tabla: se
// pregunta con el trabajo de la Prestadora.
function hayApoderado(usuarioCliente) {
  return enLaPrestadora(usuarioCliente.prestadoraId, 'saber si firma un Apoderado', (trabajo) =>
    hayApoderadoDeSignosVitales({
      db: trabajo,
      clienteId: usuarioCliente.clienteId,
      prestadoraId: usuarioCliente.prestadoraId,
    }));
}

export const appClientesVitalesAutorizacionRouter = rutasDeLaAutorizacionDelCliente(AUTORIZACION_DE_SIGNOS_VITALES, {
  // Pedirla y firmarla es parte de los signos vitales, y sin esa función contratada se niega.
  controles: [exigirFuncion(claveDeFuncion('directa.signos_vitales'))],
  hayApoderado,
});

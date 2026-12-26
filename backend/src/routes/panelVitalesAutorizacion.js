import { exigirFuncion } from '../middleware/exigirFuncion.js';
import { claveDeFuncion } from '../config/codigoEnCeltaTech.js';
import { AUTORIZACION_DE_SIGNOS_VITALES } from '../utils/autorizacionDeSignosVitales.js';
import { rutasDeLaAutorizacionDelPanel } from './autorizacionDelPanel.js';

// La autorización del Cliente para que un Asistente le tome los signos vitales al Paciente, vista
// desde la Ficha del Cliente.
//
// Tomarle los signos vitales al Paciente es una función que CeltaTech enciende o no en cada
// Prestadora, y la autorización existe sólo para ella. Sin la función no se pide, no se firma ni se
// revisa.
export const panelVitalesAutorizacionRouter = rutasDeLaAutorizacionDelPanel(AUTORIZACION_DE_SIGNOS_VITALES, {
  controles: [exigirFuncion(claveDeFuncion('directa.signos_vitales'))],
  seRetira: true,
});

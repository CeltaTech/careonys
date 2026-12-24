import { AUTORIZACION_DATOS_EN_EL_EXTERIOR } from '../utils/datosEnElExterior.js';
import { rutasDeLaAutorizacionDelPanel } from './autorizacionDelPanel.js';

// La autorización del Cliente para guardar los datos fuera del país, vista desde la Ficha del
// Cliente. Sólo aparece en los países cuya ley la exige, y el Cliente la puede retirar.
export const panelDatosEnElExteriorRouter = rutasDeLaAutorizacionDelPanel(AUTORIZACION_DATOS_EN_EL_EXTERIOR, { seRetira: true });

import { AUTORIZACION_DATOS_EN_EL_EXTERIOR } from '../utils/datosEnElExterior.js';
import { rutasDeLaAutorizacionDelCliente } from './autorizacionDelCliente.js';

// La autorización para guardar los datos fuera del país, vista desde la aplicación del Cliente. Sólo
// aparece en los países cuya ley la exige.
export const appClientesDatosEnElExteriorRouter = rutasDeLaAutorizacionDelCliente(AUTORIZACION_DATOS_EN_EL_EXTERIOR);

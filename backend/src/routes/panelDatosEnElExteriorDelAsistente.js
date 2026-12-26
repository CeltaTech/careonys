import { exigirAdminDePrestadora } from '../middleware/exigirAdministracion.js';
import { AUTORIZACION_DATOS_EN_EL_EXTERIOR_DEL_ASISTENTE } from '../utils/datosEnElExterior.js';
import { rutasDeLaAutorizacionDelPanel } from './autorizacionDelPanel.js';

// La autorización del Asistente para guardar sus datos fuera del país, vista desde su Legajo.
// La revoca sólo el Administrador; la base lo comprueba también.
export const panelDatosEnElExteriorDelAsistenteRouter = rutasDeLaAutorizacionDelPanel(
  AUTORIZACION_DATOS_EN_EL_EXTERIOR_DEL_ASISTENTE,
  { seRetira: true, controlesDelRetiro: [exigirAdminDePrestadora('sin_permiso')] },
);

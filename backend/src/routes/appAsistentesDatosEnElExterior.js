import { requiereRolAsistente } from '../middleware/requiereRolAsistente.js';
import { AUTORIZACION_DATOS_EN_EL_EXTERIOR_DEL_ASISTENTE } from '../utils/datosEnElExterior.js';
import { rutasDeLaAutorizacionEnLaAplicacion } from './autorizacionEnLaAplicacion.js';

// La autorización del Asistente para guardar sus propios datos fuera del país, desde su aplicación.
// La persona sale de la sesión: ninguna dirección lleva el identificador de un Asistente.
const APLICACION_DEL_ASISTENTE = {
  rol: 'asistente',
  base: '',
  puedeVer: [requiereRolAsistente],
  puedeFirmar: [requiereRolAsistente],
  quien: (req) => req.usuarioAsistente,
  persona: async (db, req) => ({ id: req.usuarioAsistente.asistenteId, prestadora_id: req.usuarioAsistente.prestadoraId }),
  esElQueFirma: () => true,
};

export const appAsistentesDatosEnElExteriorRouter = rutasDeLaAutorizacionEnLaAplicacion(
  AUTORIZACION_DATOS_EN_EL_EXTERIOR_DEL_ASISTENTE,
  APLICACION_DEL_ASISTENTE,
);

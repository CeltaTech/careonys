import { requiereRolCliente } from '../middleware/requiereRolCliente.js';
import { exigeDePersonasAutorizadas, soloElTitular } from '../utils/accesosDePersonasAutorizadas.js';
import { ErrorConMotivo } from '../utils/errorConMotivo.js';
import { rutasDeLaAutorizacionEnLaAplicacion } from './autorizacionEnLaAplicacion.js';

// Una autorización que firma el Cliente sobre su Paciente, vista desde su aplicación. Hoy la usan
// dos: la de signos vitales y la de guardar los datos fuera del país. Las rutas son las de
// `autorizacionEnLaAplicacion.js`.
//
// La ven el titular y las personas autorizadas a ver los datos del Paciente. Firmar es sólo del
// titular.

async function pacienteDelCliente(db, pacienteId, usuarioCliente) {
  const { data, error } = await db
    .from('pacientes')
    .select('id, prestadora_id')
    .eq('id', pacienteId)
    .eq('cliente_id', usuarioCliente.clienteId)
    .eq('prestadora_id', usuarioCliente.prestadoraId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new ErrorConMotivo('paciente_no_encontrado');
  return data;
}

const APLICACION_DEL_CLIENTE = {
  rol: 'cliente',
  base: '/:pacienteId',
  puedeVer: [requiereRolCliente, exigeDePersonasAutorizadas('persona_autorizada_ficha_del_paciente')],
  puedeFirmar: [requiereRolCliente, soloElTitular],
  quien: (req) => req.usuarioCliente,
  persona: (db, req) => pacienteDelCliente(db, req.params.pacienteId, req.usuarioCliente),
  esElQueFirma: (req) => req.usuarioCliente.esTitular === true,
};

/**
 * @param autorizacion  tabla, categoría, funciones de la base y, si depende del país, `seExige`.
 * @param opciones      `controles` y `hayApoderado`, como en `autorizacionEnLaAplicacion.js`.
 */
export const rutasDeLaAutorizacionDelCliente = (autorizacion, opciones) =>
  rutasDeLaAutorizacionEnLaAplicacion(autorizacion, APLICACION_DEL_CLIENTE, opciones);

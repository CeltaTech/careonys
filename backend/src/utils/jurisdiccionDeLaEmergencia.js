import { verificadorComparable } from './celularDeUnaSolaPersona.js';
import { diaEnLaZona } from './relojDeLaPrestadora.js';

/* En qué provincia hay que pedir la ambulancia cuando llega una emergencia por WhatsApp.
   ======================================================================================

   EL ORDEN, Y NO HAY OTRO:
     1. La provincia del domicilio del Paciente de quien escribe, si se lo puede reconocer.
     2. Si no, la provincia de la Prestadora, cuando todas sus zonas quedan en una sola provincia.
     3. Si no, ninguna: se usa el número del país.

   CUÁNDO SE RECONOCE AL PACIENTE. Quien escribe tiene que ser una cuenta de Cliente de esta
   Prestadora, activa, con el mismo teléfono. De esa cuenta se llega a su Cliente —como titular
   o como persona autorizada— y de ahí a sus Pacientes. Si todos los Pacientes tienen hoy su
   domicilio en la misma provincia, ésa es la provincia. Si tienen domicilios en provincias
   distintas, o alguno no tiene domicilio, no se sabe cuál de ellos tiene la emergencia, y no
   se elige ninguno.

   EL TELÉFONO NO VIAJA. A la base va el identificador de verificación del número, nunca el
   número, igual que en el resto del producto.

   FALLA CERRADO. Una consulta que no contestó no es una provincia: ese paso queda sin provincia
   y se pasa al siguiente. Nunca se adivina.

   La provincia de cada lugar no se decide acá: la decide la base, en un solo lugar
   (`provincias_de_los_lugares`). */

/** Una sola provincia si todos los lugares están en la misma; si no, ninguna. */
async function provinciaUnicaDeLosLugares(db, lugarIds) {
  const pedidos = [...new Set(lugarIds)];
  if (pedidos.length === 0) return null;

  const { data, error } = await db.rpc('provincias_de_los_lugares', { p_lugares: pedidos });
  if (error || !Array.isArray(data)) return null;

  // Un lugar que la base no devolvió cuenta igual que uno sin provincia: no se sabe dónde está.
  const porLugar = new Map(data.map((fila) => [fila.lugar_id, fila.provincia]));
  const provincias = new Set(pedidos.map((id) => porLugar.get(id) ?? null));
  if (provincias.has(null) || provincias.size !== 1) return null;
  return [...provincias][0];
}

/**
 * Los Clientes de esta Prestadora a los que pertenece quien escribe, como titular o como persona
 * autorizada. Vacío si no se lo pudo reconocer.
 */
export async function clientesDeQuienEscribe(db, { prestadoraId, telefonoDeQuienEscribe }) {
  const verificador = verificadorComparable(telefonoDeQuienEscribe);
  if (!prestadoraId || !verificador) return [];

  const { data: cuentas, error: errorCuentas } = await db
    .from('usuarios')
    .select('id')
    .eq('prestadora_id', prestadoraId)
    .eq('telefono_comparable', verificador)
    .eq('rol', 'cliente')
    .is('desactivada_en', null);
  if (errorCuentas || !cuentas?.length) return [];
  const cuentaIds = cuentas.map((c) => c.id);

  const { data: autorizadas, error: errorAutorizadas } = await db
    .from('personas_autorizadas')
    .select('cliente_id')
    .eq('prestadora_id', prestadoraId)
    .in('usuario_id', cuentaIds);
  if (errorAutorizadas) return [];
  const clientesAutorizados = [...new Set((autorizadas ?? []).map((a) => a.cliente_id).filter(Boolean))];

  const filtroClientes = [`usuario_id.in.(${cuentaIds.join(',')})`];
  if (clientesAutorizados.length) filtroClientes.push(`id.in.(${clientesAutorizados.join(',')})`);
  const { data: clientes, error: errorClientes } = await db
    .from('clientes')
    .select('id')
    .eq('prestadora_id', prestadoraId)
    .is('deleted_at', null)
    .or(filtroClientes.join(','));
  if (errorClientes || !clientes?.length) return [];
  return clientes.map((c) => c.id);
}

/**
 * La provincia del domicilio de hoy del Paciente de quien escribe, o `null` si no se lo pudo
 * reconocer o si sus Pacientes no están todos en la misma provincia.
 *
 * @param db                      la conexión de la Prestadora (`enLaPrestadora`)
 * @param prestadoraId            la misma Prestadora, escrita también en cada consulta
 * @param telefonoDeQuienEscribe  el número del que llegó el mensaje
 * @param zonaHoraria             la de la Prestadora, para saber qué día es hoy allá
 */
export async function provinciaDelPacienteDeQuienEscribe(db, { prestadoraId, telefonoDeQuienEscribe, zonaHoraria, ahora = new Date() }) {
  if (!prestadoraId || !telefonoDeQuienEscribe || !zonaHoraria) return null;

  let hoy;
  try {
    hoy = diaEnLaZona(ahora, zonaHoraria);
  } catch {
    return null;
  }

  const clienteIds = await clientesDeQuienEscribe(db, { prestadoraId, telefonoDeQuienEscribe });
  if (!clienteIds.length) return null;

  const { data: pacientes, error: errorPacientes } = await db
    .from('pacientes')
    .select('id')
    .eq('prestadora_id', prestadoraId)
    .in('cliente_id', clienteIds)
    .is('deleted_at', null);
  if (errorPacientes || !pacientes?.length) return null;
  const pacienteIds = pacientes.map((p) => p.id);

  const { data: domicilios, error: errorDomicilios } = await db.rpc('domicilios_de_pacientes_en', {
    p_pacientes: pacienteIds,
    p_fecha: hoy,
  });
  if (errorDomicilios || !Array.isArray(domicilios)) return null;

  // Cada Paciente tiene que tener su domicilio con lugar. Uno sin lugar deja la duda abierta.
  const lugarDelPaciente = new Map(domicilios.map((d) => [d.paciente_id, d.lugar_id ?? null]));
  const lugares = pacienteIds.map((id) => lugarDelPaciente.get(id) ?? null);
  if (lugares.includes(null)) return null;

  return provinciaUnicaDeLosLugares(db, lugares);
}

/**
 * La provincia de la Prestadora: la de todos los lugares de sus zonas activas, si es una sola.
 * Con zonas en más de una provincia, o con algún lugar del que no se sabe la provincia, `null`.
 */
export async function provinciaDeLaPrestadora(db, { prestadoraId } = {}) {
  if (!prestadoraId) return null;
  const { data: zonas, error: errorZonas } = await db
    .from('zonas_cobertura')
    .select('id')
    .eq('prestadora_id', prestadoraId)
    .eq('activa', true);
  if (errorZonas || !zonas?.length) return null;

  const { data: enLasZonas, error: errorLugares } = await db
    .from('zona_lugares')
    .select('lugar_id')
    .eq('prestadora_id', prestadoraId)
    .in('zona_id', zonas.map((z) => z.id));
  if (errorLugares || !enLasZonas?.length) return null;

  return provinciaUnicaDeLosLugares(db, enLasZonas.map((z) => z.lugar_id).filter(Boolean));
}

/**
 * La provincia donde corresponde pedir la ambulancia, en el orden de arriba, o `null` si no se
 * sabe. Cuando se reconoce al Paciente manda su provincia, aunque la Prestadora esté en otra.
 */
export async function provinciaDeLaEmergencia(db, { prestadoraId, telefonoDeQuienEscribe, zonaHoraria, ahora } = {}) {
  const delPaciente = await provinciaDelPacienteDeQuienEscribe(db, { prestadoraId, telefonoDeQuienEscribe, zonaHoraria, ahora });
  if (delPaciente) return delPaciente;
  return provinciaDeLaPrestadora(db, { prestadoraId });
}

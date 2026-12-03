/* El cifrado de los respaldos: cada Prestadora con su propia clave.
   ==================================================================

   Todo lo que sale hacia los depósitos de respaldo —los datos y los archivos— sale cifrado con la
   clave de la Prestadora de la que es. Así, quien se lleve una copia de los depósitos se lleva algo
   que no puede leer, y quien abra el respaldo de una Prestadora no puede abrir el de otra.

   La clave tiene dos mitades: la pública, que cifra, y la privada, que abre. Las dos viven en la
   caja de secretos de la base de la Prestadora, y sólo la cuenta de la copia de respaldo de esa
   Prestadora puede pedirlas. Ninguna cuenta alcanza las claves de todas.

   LA CLAVE LA FABRICA EL SISTEMA. La primera vez que se respalda una Prestadora, la base todavía no
   tiene su clave: el servidor la fabrica y se la entrega para guardar. La base guarda sólo la
   primera que le llega y devuelve siempre ésa, así que dos respaldos que arrancan juntos cifran
   con la misma. Una clave guardada no se reemplaza: los respaldos ya hechos quedarían sin abrir.

   SIN CLAVE NO SE COPIA. Si la base no entrega la clave, esa Prestadora no se respalda y el
   respaldo termina con error. Subir la copia sin cifrar «mientras tanto» es justo lo que esto
   viene a impedir. */

import { Encrypter, generateX25519Identity, identityToRecipient } from 'age-encryption';

const CLAVE_PUBLICA = /^age1[02-9ac-hj-np-z]{58}$/;
const CLAVE_PRIVADA = /^AGE-SECRET-KEY-1[02-9AC-HJ-NP-Z]{58}$/;

const SIN_CLAVE = 'La Prestadora no tiene clave para cifrar su respaldo: no se copia';

/**
 * La mitad pública de la clave de la Prestadora de la conexión. Si todavía no tiene, la fabrica y
 * la guarda en la base. `conexion` es la de la cuenta de la copia de respaldo de esa Prestadora.
 */
async function clavePublicaDeLaPrestadora(conexion) {
  const { data: guardada, error } = await conexion.rpc('clave_publica_del_respaldo');
  if (error) throw new Error(SIN_CLAVE);
  if (guardada) return guardada;

  const privada = await generateX25519Identity();
  const publica = await identityToRecipient(privada);
  const { data: queda, error: alGuardar } = await conexion.rpc('guardar_la_clave_del_respaldo', {
    p_publica: publica,
    p_privada: privada,
  });
  if (alGuardar) throw new Error(SIN_CLAVE);
  return queda;
}

/**
 * La función que cifra para la Prestadora de la conexión. Falla en el momento si la base no
 * entrega su clave, antes de leer nada de ella.
 */
export async function cifradorDeLaPrestadora(conexion) {
  const clave = await clavePublicaDeLaPrestadora(conexion);
  if (typeof clave !== 'string' || !CLAVE_PUBLICA.test(clave)) throw new Error(SIN_CLAVE);
  return cifradorConLaClave(clave);
}

/** La función que cifra con una clave pública dada. La usa también la prueba de restauración. */
export function cifradorConLaClave(clavePublica) {
  const cifrador = new Encrypter();
  cifrador.addRecipient(clavePublica);
  return async (contenido) => Buffer.from(await cifrador.encrypt(new Uint8Array(contenido)));
}

/**
 * La mitad privada de la clave de la Prestadora de la conexión, para abrir un respaldo suyo. La
 * base anota cada entrega. Nunca se imprime.
 */
export async function clavePrivadaDeLaPrestadora(conexion) {
  const { data, error } = await conexion.rpc('clave_privada_del_respaldo');
  if (error) throw new Error('La base no entregó la clave del respaldo de la Prestadora.');
  if (typeof data !== 'string' || !CLAVE_PRIVADA.test(data)) {
    throw new Error('La Prestadora no tiene clave guardada para abrir sus respaldos.');
  }
  return data;
}

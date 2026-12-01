// Las contraseñas de terceros, para las pruebas que contestan con una base de mentira.
//
// La base de verdad guarda cada contraseña cifrada con la clave de su Prestadora, y le entrega esa
// clave al servidor cuando la cuenta del trabajo de esa Prestadora la pide. Acá se inventa una
// clave por Prestadora, la base de mentira la entrega con `respuestaDeLaClaveDePrueba`, y se arma
// la fila cifrada tal como la devolvería la base. Así cada prueba pasa por el descifrado de verdad,
// y no por un atajo que nunca podría fallar.
//
// Datos y claves inventados.
import { randomBytes } from 'node:crypto';
import { cifrarSecreto } from '../utils/secretosDeTerceros.js';

/** El pedido con el que el servidor le pide a la base la clave de la Prestadora. */
export const PEDIDO_DE_LA_CLAVE = 'POST /rest/v1/rpc/clave_de_los_secretos_de_terceros';

const CLAVES = new Map();

/** Le inventa una clave a la Prestadora, si no tenía. Devuelve `{ [prestadoraId]: clave }`. */
export function claveDePruebaPara(prestadoraId) {
  if (!CLAVES.get(prestadoraId)) {
    CLAVES.set(prestadoraId, { version: 1, claves: { 1: randomBytes(32).toString('base64') } });
  }
  return { [prestadoraId]: CLAVES.get(prestadoraId) };
}

/** Le quita la clave a la Prestadora: para probar que sin clave se falla cerrado. */
export function quitarClaveDePrueba(prestadoraId) {
  CLAVES.set(prestadoraId, null);
}

/**
 * Lo que contesta la base de mentira al pedido de la clave: la clave de la Prestadora, o nada si
 * se la quitó. Una base de verdad sin clave para entregar contesta con un error, y el servidor
 * falla cerrado igual en los dos casos.
 */
export function respuestaDeLaClaveDePrueba(prestadoraId) {
  if (!prestadoraId || CLAVES.get(prestadoraId) === null) return null;
  return claveDePruebaPara(prestadoraId)[prestadoraId];
}

/**
 * La Prestadora de la cuenta que hizo el pedido, leída del pase como la lee la base de verdad.
 * Sirve cuando una prueba trabaja para más de una Prestadora: cada cuenta recibe la clave de la
 * suya, y ninguna otra.
 */
export function prestadoraDelPase(credencial) {
  try {
    const contenido = String(credencial ?? '').replace(/^Bearer /, '').split('.')[1];
    return JSON.parse(Buffer.from(contenido, 'base64url').toString()).prestadora_id ?? null;
  } catch {
    return null;
  }
}

/** La fila cifrada, como la devuelve la base: texto cifrado y versión de la clave. */
export function filaCifradaDePrueba(prestadoraId, uso, texto) {
  const claves = claveDePruebaPara(prestadoraId);
  return { prestadora_id: prestadoraId, uso, ...cifrarSecreto({ prestadoraId, uso, texto }, claves) };
}

/** Los parámetros de la consulta, vengan como vengan en cada base de mentira. */
function parametrosDe(argumento) {
  if (argumento instanceof URLSearchParams) return argumento;
  if (argumento?.url) return new URL(argumento.url, 'http://interno').searchParams;
  return null;
}

/**
 * La respuesta de la base de mentira a una lectura de `secretos_de_terceros`, para una Prestadora
 * con estas contraseñas cargadas (`{ uso: texto }`; un texto `null` es «no cargada»).
 *
 * Si la consulta pide sólo los usos, contesta la lista. Si pide uno, contesta su fila cifrada o
 * nada. Si la base de mentira no le pasa los parámetros, contesta la fila del único uso cargado.
 */
export function respuestaDeSecretosDePrueba(prestadoraId, textosPorUso) {
  const filas = Object.entries(textosPorUso)
    .filter(([, texto]) => texto != null)
    .map(([uso, texto]) => filaCifradaDePrueba(prestadoraId, uso, texto));
  return (argumento) => {
    const parametros = parametrosDe(argumento);
    if (parametros?.get('select') === 'uso') return filas.map(({ uso }) => ({ uso }));
    const pedido = parametros?.get('uso')?.replace(/^eq\./, '');
    if (pedido) return filas.find((fila) => fila.uso === pedido) ?? null;
    return filas[0] ?? null;
  };
}

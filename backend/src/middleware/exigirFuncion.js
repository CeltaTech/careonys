import { clienteDelPedido, conexionSinPersonaDelPedido } from '../db/connection.js';
import { claveDeFuncion } from '../config/codigoEnCeltaTech.js';

// El candado de «esta función está contratada en esta Prestadora».
// ================================================================
//
// POR QUÉ EXISTE. Qué funciones tiene cada Prestadora lo decide CeltaTech, y el producto lo
// recibe ya resuelto en la base: cada función encendida y cada tope con su número. Que la
// pantalla no muestre un botón no es un candado: escribiendo la dirección a mano se llega
// igual. Lo que de verdad niega es esto, del lado del backend.
//
// DE DÓNDE SALE LA RESPUESTA. De `funciones_habilitadas()`, llamada con la credencial de quien
// pide (`clienteDelPedido`) o, en una puerta pública o en la dirección que llama otro programa,
// con la del trabajo de la Prestadora de esa dirección. La base contesta por la Prestadora de la sesión y por ninguna
// otra, y ya filtra cada función por lo que necesita: una función encendida cuya necesaria
// está apagada no aparece. Es la misma lectura que reciben el Panel y las dos aplicaciones,
// así que lo que se ve y lo que se deja hacer no pueden discrepar.
//
// SE LEE UNA VEZ POR PEDIDO. El resultado queda en `req.funcionesHabilitadas`; el candado de
// solo lectura y cualquier `exigirFuncion` del mismo pedido usan esa misma lectura.
//
// FALLA CERRADO (CLAUDE.md §5). Sin Prestadora en la sesión, con un error de la base, con una
// respuesta que no tiene la forma esperada o con cualquier valor que no sea exactamente
// `true`, se niega. Un tope que no está vale cero, no «sin límite».
//
// Se usa así, siempre después del middleware de rol —que es quien deja puesta la persona—:
//
//   router.post('/algo', requiereRolPanel, exigirFuncion(claveDeFuncion('x.y')), ...);
//
// El texto del error no es el que lee la persona: la frase vive en las traducciones, en los
// tres idiomas, y se busca por el `motivo` (`panel/src/lib/errores.js`).

/** El código con el que la interfaz encuentra la frase traducida. */
export const MOTIVO_FUNCION_NO_CONTRATADA = 'funcion_no_contratada';

/** La clave que la base enciende cuando la Prestadora está suspendida o cancelada. */
export const CLAVE_MODO_LECTURA = claveDeFuncion('modo_lectura');

/** El número con el que la base escribe «este tope no tiene límite». */
const SIN_LIMITE_EN_LA_BASE = -1;

/** La Prestadora de la sesión, la deje quien la deje: Panel, Asistentes o Clientes. */
export function prestadoraDelPedido(req) {
  return (
    req.usuarioPanel?.prestadoraId
    ?? req.usuarioAsistente?.prestadoraId
    ?? req.usuarioCliente?.prestadoraId
    ?? null
  );
}

/**
 * Lo encendido en una Prestadora, leído con la conexión que se le pase: la de una persona o la del
 * trabajo de esa Prestadora. La base contesta por la Prestadora de esa conexión y por ninguna otra.
 *
 * Devuelve el objeto que contestó la base, o `null` si no se pudo leer. Quien lo use tiene que
 * tratar el `null` como «no»: es lo que lo hace fallar cerrado. Lo usan también los trabajos sin
 * persona, con la conexión que les da `enLaPrestadora` o `paraCadaPrestadora`.
 */
export async function leerFuncionesConLaConexion(conexion) {
  if (!conexion) return null;
  try {
    const { data, error } = await conexion.rpc('funciones_habilitadas');
    if (error) throw new Error(error.message);
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
    console.error('Las funciones habilitadas llegaron sin la forma esperada.');
  } catch (e) {
    // Que la lectura falle no puede quedar en silencio: sin este registro, un problema de la
    // base se ve desde afuera igual que una función apagada. El identificador de la
    // Prestadora no entra acá (CLAUDE.md §6).
    console.error('No se pudieron leer las funciones habilitadas:', e.message);
  }
  return null;
}

/** Si una función está encendida en lo leído. Sólo un `true` exacto dice que sí. */
export function estaEncendida(juego, clave) {
  return Boolean(juego) && juego[clave] === true;
}

/**
 * El tope de una función que tiene límite, en lo leído.
 *
 * Devuelve `Infinity` cuando la base dice que no hay límite (-1), así quien compara puede
 * escribir `cantidad < tope` sin casos aparte. Una clave que no está, un valor que no es un
 * número entero de cero para arriba o una lectura fallida dan cero: falla cerrado.
 */
export function topeEn(juego, clave) {
  const valor = juego ? juego[clave] : undefined;
  if (valor === SIN_LIMITE_EN_LA_BASE) return Infinity;
  if (Number.isInteger(valor) && valor >= 0) return valor;
  return 0;
}

/**
 * La conexión con la que se lee lo encendido para un pedido: la de la persona si hay sesión; si
 * no, la del trabajo de la Prestadora que dejó la puerta pública o la dirección que llama otro
 * programa. Sin ninguna de las dos, no hay a quién preguntarle y se niega.
 */
function conexionParaLeer(req) {
  if (prestadoraDelPedido(req)) return clienteDelPedido(req);
  return conexionSinPersonaDelPedido(req);
}

/**
 * Lo encendido en la Prestadora del pedido, leído una sola vez por pedido.
 *
 * Devuelve el objeto que contestó la base, o `null` si no se pudo leer. Quien lo use tiene que
 * tratar el `null` como «no»: es lo que lo hace fallar cerrado.
 */
export async function leerFuncionesHabilitadas(req) {
  if (Object.prototype.hasOwnProperty.call(req, 'funcionesHabilitadas')) {
    return req.funcionesHabilitadas;
  }
  let conexion = null;
  try {
    conexion = conexionParaLeer(req);
  } catch (e) {
    console.error('No se pudieron leer las funciones habilitadas:', e.message);
  }
  const juego = await leerFuncionesConLaConexion(conexion);
  req.funcionesHabilitadas = juego;
  return juego;
}

/** Si la función está encendida. Sólo un `true` exacto dice que sí. */
export async function funcionHabilitada(req, clave) {
  return estaEncendida(await leerFuncionesHabilitadas(req), clave);
}

/** El tope de una función que tiene límite, para la Prestadora del pedido. */
export async function topeDeFuncion(req, clave) {
  return topeEn(await leerFuncionesHabilitadas(req), clave);
}

/** Si la Prestadora está en solo lectura. Una lectura fallida no dice que no: devuelve `null`. */
export async function enSoloLectura(req) {
  const juego = await leerFuncionesHabilitadas(req);
  if (!juego) return null;
  return juego[CLAVE_MODO_LECTURA] === true;
}

export function exigirFuncion(clave) {
  if (typeof clave !== 'string' || !clave) {
    throw new Error('exigirFuncion necesita la clave de la función');
  }
  return async function soloConLaFuncionContratada(req, res, next) {
    if (!(await funcionHabilitada(req, clave))) return negar(res);
    next();
  };
}

/** Contesta que la función no está contratada. La usan también las rutas que mezclan funciones. */
export function negar(res) {
  return res.status(403).json({
    error: 'La función no está contratada',
    motivo: MOTIVO_FUNCION_NO_CONTRATADA,
  });
}

/** El código con el que la interfaz encuentra la frase del tope alcanzado. */
export const MOTIVO_TOPE_ALCANZADO = 'tope_de_funcion_alcanzado';

/**
 * Contesta que la Prestadora ya llegó al tope de una función con límite: Pacientes activos o
 * usuarios del Panel. Quien llama cuenta y compara contra `topeDeFuncion`; esto sólo contesta.
 */
export function negarPorTope(res) {
  return res.status(403).json({
    error: 'Se alcanzó el tope contratado',
    motivo: MOTIVO_TOPE_ALCANZADO,
  });
}

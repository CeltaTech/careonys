import { leerFuncionesConLaConexion, estaEncendida } from '../middleware/exigirFuncion.js';

// El candado de las funciones contratadas, del lado de los trabajos sin persona.
// ==============================================================================
//
// Una ruta se cierra con `exigirFuncion`. Un trabajo programado no tiene pedido ni persona: corre
// solo, de a una Prestadora por vez, y si la Prestadora no tiene contratada la función de ese
// trabajo, no tiene que correr para ella. Lo encendido se lee con la conexión del trabajo de esa
// Prestadora, la que deja `paraCadaPrestadora`, así que la base contesta por ella y por ninguna
// otra.
//
// FALLA CERRADO (CLAUDE.md §5). Sin conexión, con la lectura fallida o con cualquier valor que no
// sea exactamente `true`, el trabajo no corre para esa Prestadora.
//
// Sin función, el trabajo corre siempre: son los que no dependen de nada contratado, como la
// conservación de la historia clínica o el registro de accesos.

/**
 * Corre `correr` si la función está encendida en la Prestadora de `conexion`, o siempre si no se
 * pide ninguna función. Devuelve si corrió.
 */
export async function correrSiLaFuncionEstaEncendida({ funcion, conexion, correr }) {
  if (funcion !== undefined) {
    const juego = await leerFuncionesConLaConexion(conexion);
    if (!estaEncendida(juego, funcion)) return false;
  }
  await correr();
  return true;
}

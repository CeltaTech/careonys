// codigoEnCeltaTech.js — el código con el que CeltaTech conoce a este producto.
//
// Es la primera parte de toda clave de función que CeltaTech manda en el alta y en los cambios
// de paquete (`<código>.directa.habilitado`), y la parte de la dirección donde se publica el menú
// de funciones. Es nombre guardado: vive en la base de los dos lados y no cambia nunca, ni
// cuando cambia la marca. Por eso no sale de identidadProducto.js, que es la marca visible.
//
// Es el único archivo del código que lo escribe; todos los demás lo importan.

export const CODIGO_EN_CELTATECH = 'careonys';

/** La clave entera de una función: `claveDeFuncion('directa.habilitado')`. */
export function claveDeFuncion(resto) {
  return `${CODIGO_EN_CELTATECH}.${resto}`;
}

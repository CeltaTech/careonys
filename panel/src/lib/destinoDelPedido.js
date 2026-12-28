/* Adónde lleva un pedido de autorización de entrada o de salida: a Guardias, con su turno de guardia
   abierto y la ventana del pedido encima. La usa todo lo que avisa de un pedido. */
export function destinoDelPedido(pedido) {
  return `/turnos-guardia?turno=${encodeURIComponent(pedido.turnoGuardiaId)}&pedido=${encodeURIComponent(pedido.id)}`;
}

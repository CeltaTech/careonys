/* El motivo de un pedido de autorización, dicho en el idioma de quien mira. Sin texto para esa
   clave devuelve `null`: la clave de la base nunca se muestra. */
export function textoDelMotivoDelPedido(motivo, t) {
  if (!motivo) return null;
  return t.turnos_guardia.listado[`solicitud_motivo_${motivo}`] ?? null;
}

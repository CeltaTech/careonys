/* Una cosa señalada en la dirección (`?alarma=…`, `?pedido=…`, `?alerta=…`, `?postulacion=…`) que la
   sección tiene que abrir sola. Mientras la lista no está lista no se resuelve nada, y el dato
   sigue en la dirección. Si está, se abre. Si no está pero la lista es sólo una parte, hay que
   ampliarla y volver a mirar; si es la lista entera, ya no existe y el dato se quita. */
export const RESOLUCION = Object.freeze({
  ESPERAR: 'esperar',
  ABRIR: 'abrir',
  AMPLIAR: 'ampliar',
  QUITAR: 'quitar',
});

export function resolverSenalado({ id, estado, filas, esUnaParte = false }) {
  if (!id || estado !== 'listo') return { que: RESOLUCION.ESPERAR };
  const fila = (filas ?? []).find((f) => f.id === id);
  if (fila) return { que: RESOLUCION.ABRIR, fila };
  return { que: esUnaParte ? RESOLUCION.AMPLIAR : RESOLUCION.QUITAR };
}

/** Los mismos parámetros de la dirección, sin uno. */
export function sinParametro(parametros, clave) {
  const nuevos = new URLSearchParams(parametros);
  nuevos.delete(clave);
  return nuevos;
}

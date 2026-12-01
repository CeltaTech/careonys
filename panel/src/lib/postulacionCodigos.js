// Una postulación guarda listas de identificadores o de claves —especialidades, zonas,
// disponibilidad, experiencia clínica—, nunca el texto ya traducido: así una postulación hecha en
// cualquier idioma guarda siempre lo mismo. Estas dos funciones pasan esas listas al nombre que ve
// quien mira el Panel, y preguntan si una lista tiene un valor.

function comoLista(valorGuardado) {
  return Array.isArray(valorGuardado) ? valorGuardado.filter(Boolean) : [];
}

// Los nombres de una lista guardada, separados por coma. Lo que el diccionario todavía no tiene
// —porque el catálogo no terminó de llegar— no se muestra como un identificador suelto.
export function nombresDe(valorGuardado, nombres) {
  return comoLista(valorGuardado)
    .map((valor) => nombres?.[valor])
    .filter(Boolean)
    .join(', ');
}

// Si la lista guardada tiene ese valor. Sin valor pedido no filtra.
export function contiene(valorGuardado, valor) {
  if (!valor) return true;
  return comoLista(valorGuardado).includes(valor);
}

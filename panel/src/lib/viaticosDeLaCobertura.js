// Los viáticos que se cargan al cubrir un turno de guardia: cero o varios renglones, cada uno con
// su motivo, su importe y su moneda. Acá vive la revisión de lo escrito y lo que se manda al
// backend, aparte de la pantalla para poder probarlo.

/** Orden de los casilleros de un renglón, para saltar al primero que tenga un aviso. */
export const CASILLEROS_DEL_VIATICO = ['motivo', 'importe', 'moneda'];

/** Un renglón nuevo, en la moneda de la Prestadora. */
export function viaticoNuevo(moneda) {
  return { motivo: '', importe: '', moneda: moneda ?? '' };
}

function estaVacio(valor) {
  return valor === '' || valor === null || valor === undefined;
}

/**
 * Qué casillero de qué renglón tiene un dato que falta o está mal. Devuelve un arreglo con un
 * objeto por renglón (vacío si el renglón está bien): `{ motivo: 'falta_el_dato' }`,
 * `{ importe: 'importe_no_valido' }`.
 */
export function revisarViaticos(renglones) {
  return (renglones ?? []).map((renglon) => {
    const avisos = {};
    if (!renglon?.motivo) avisos.motivo = 'falta_el_dato';
    if (estaVacio(renglon?.importe)) {
      avisos.importe = 'falta_el_dato';
    } else {
      const numero = Number(renglon.importe);
      if (!Number.isFinite(numero) || numero <= 0) avisos.importe = 'importe_no_valido';
    }
    return avisos;
  });
}

/** El primer casillero con aviso, como `{ indice, casillero }`, o `null` si está todo bien. */
export function primerViaticoConAviso(avisos) {
  for (let indice = 0; indice < (avisos ?? []).length; indice += 1) {
    const casillero = CASILLEROS_DEL_VIATICO.find((c) => avisos[indice]?.[c]);
    if (casillero) return { indice, casillero };
  }
  return null;
}

/** Lo que viaja al backend: el motivo guardado, el importe como número y la moneda o `null`. */
export function viaticosParaEnviar(renglones) {
  return (renglones ?? []).map((renglon) => ({
    motivo: renglon.motivo,
    importe: Number(renglon.importe),
    moneda: renglon.moneda || null,
  }));
}

/** Los códigos de moneda del catálogo, sin repetir, con la elegida aunque el catálogo no la traiga. */
export function monedasParaElegir(filas, ...elegidas) {
  const codigos = (filas ?? []).map((fila) => fila.moneda).filter(Boolean);
  for (const elegida of elegidas) if (elegida) codigos.push(elegida);
  return [...new Set(codigos)].sort();
}

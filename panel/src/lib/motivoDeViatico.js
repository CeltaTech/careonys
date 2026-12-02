// Cómo se llama un motivo de viático al cubrir un turno de guardia.
//
// Los motivos que trae el producto guardan una clave, y su nombre sale de las frases del sistema
// (`viatico.motivo_<clave>`), en el idioma de quien mira y con la frase propia de la Prestadora
// si escribió una. Los que agrega la Prestadora guardan el nombre que escribió ella, que es
// información suya y no se traduce. Lo que se guarda al elegir uno es lo mismo que en los demás
// catálogos de motivos: la clave o el nombre.

import { esMotivoDeFabrica, valorGuardado } from './motivoDeCatalogo';

export { esMotivoDeFabrica, valorGuardado };

export const PREFIJO_DE_LA_FRASE = 'viatico.motivo_';

/** La clave de la frase que nombra un motivo de fábrica. */
export function claveDeLaFrase(clave) {
  return `${PREFIJO_DE_LA_FRASE}${clave}`;
}

/** Las claves de frase que hacen falta para nombrar las filas de fábrica, sin repetir. */
export function clavesDeLasFrases(filas) {
  const claves = (filas ?? []).filter(esMotivoDeFabrica).map((fila) => claveDeLaFrase(fila.clave));
  return [...new Set(claves)].sort();
}

/** El nombre para mostrar de una fila del catálogo. Nunca devuelve la clave cruda. */
export function nombreMotivoViatico(motivo, frases) {
  if (!motivo) return '—';
  if (esMotivoDeFabrica(motivo)) return frases?.[claveDeLaFrase(motivo.clave)] || '—';
  return motivo.nombre || '—';
}

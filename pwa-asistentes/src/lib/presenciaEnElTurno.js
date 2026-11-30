// LA PRESENCIA DURANTE EL TURNO DE GUARDIA, del lado del teléfono.
//
// Mientras el turno de guardia está en curso y la aplicación abierta, el teléfono avisa cada minuto
// que sigue abierta. Cada tantos minutos como diga la Prestadora, el aviso lleva además la
// ubicación. Con el control apagado por la Prestadora, el aviso va igual pero sin ubicación.
// La cuenta de cuándo toca cada cosa vive acá, aparte de la pantalla, para poder probarla.

/** Cada cuánto avisa el teléfono que la aplicación sigue abierta. */
export const ESPACIO_ENTRE_SENALES_MS = 60_000;

/**
 * Si este aviso tiene que llevar la ubicación. Con el control apagado o sin minutos configurados,
 * nunca. Sin un control anterior, sí. Después, cuando pasaron los minutos de la Prestadora.
 */
export function tocaControlarLaUbicacion({ controlDeUbicacion, minutosEntreControles, ultimoControlMs, ahoraMs }) {
  if (controlDeUbicacion !== true) return false;
  const minutos = Number(minutosEntreControles);
  if (!Number.isFinite(minutos) || minutos <= 0) return false;
  if (ultimoControlMs == null) return true;
  return ahoraMs - ultimoControlMs >= minutos * 60_000;
}

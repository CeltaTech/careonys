import { useCatalogo } from './useCatalogo';

/* Los motivos de viático encendidos de la Prestadora, para elegir al cubrir un turno de guardia.
   Devuelve lo mismo que `useCatalogo`: `{ filas, estado, error, recargar }`. */
export function useMotivosViaticoTurnoGuardia(prestadoraId) {
  return useCatalogo('motivos_viatico_turno_guardia', {
    filtros: { prestadora_id: prestadoraId, activo: true },
    requiere: [prestadoraId],
  });
}

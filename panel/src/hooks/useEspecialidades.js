import { useMemo } from 'react';
import { useCatalogo } from './useCatalogo';

/* Las especialidades que cargó esta Prestadora, en su orden.
 *
 * Una postulación guarda los identificadores de las especialidades elegidas; el nombre se lee de
 * acá. `nombres` es el diccionario `id → nombre` que hace falta para mostrar lo que alguien eligió.
 *
 * Los cuatro estados de carga salen de `useCatalogo`. */
export function useEspecialidades(prestadoraId) {
  const { filas, estado, error, recargar } = useCatalogo('especialidades', {
    columnas: 'id, nombre, orden',
    filtros: { prestadora_id: prestadoraId, activo: true },
    orden: 'orden',
    requiere: [prestadoraId],
  });

  const nombres = useMemo(() => Object.fromEntries(filas.map((fila) => [fila.id, fila.nombre])), [filas]);

  return { filas, nombres, estado, error, recargar };
}

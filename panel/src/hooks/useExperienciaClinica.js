import { useMemo } from 'react';
import { useListaDeOpciones } from './useListaDeOpciones';

/* La experiencia clínica de una postulación guarda claves de cinco listas de opciones a la vez.
 * Esto junta las cinco en un solo diccionario `clave → texto`, para mostrar lo que la persona
 * eligió, y un solo estado de carga: cargando mientras alguna no llegó, error si alguna falló,
 * vacío si ninguna trae opciones. */
export function useExperienciaClinica() {
  const discapacidades = useListaDeOpciones('experiencia_clinica_discapacidades');
  const patologias = useListaDeOpciones('experiencia_clinica_patologias');
  const cuidadoDirecto = useListaDeOpciones('experiencia_clinica_cuidado_directo');
  const acompanamiento = useListaDeOpciones('experiencia_clinica_acompanamiento');
  const tareasDomesticas = useListaDeOpciones('experiencia_clinica_tareas_domesticas');

  return useMemo(() => {
    const listas = [discapacidades, patologias, cuidadoDirecto, acompanamiento, tareasDomesticas];
    const conError = listas.find((lista) => lista.estado === 'error');
    let estado = 'listo';
    if (conError) estado = 'error';
    else if (listas.some((lista) => lista.estado === 'cargando')) estado = 'cargando';
    else if (listas.every((lista) => lista.estado === 'vacio')) estado = 'vacio';

    return {
      textos: Object.assign({}, ...listas.map((lista) => lista.textos)),
      estado,
      error: conError?.error ?? null,
      recargar: () => listas.forEach((lista) => lista.recargar()),
    };
  }, [discapacidades, patologias, cuidadoDirecto, acompanamiento, tareasDomesticas]);
}

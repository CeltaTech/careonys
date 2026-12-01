import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';

/* LA ALARMA QUE SE TOCÓ, abierta a la vista.
   ==========================================================================

   Un renglón de alarma lleva a la sección donde se atiende con el número de esa alarma en la
   dirección. Cada lista de esa sección llama a esta función: la que tiene el renglón lo trae a la
   vista y lo marca, para que la persona no tenga que buscarlo. La que no lo tiene no hace nada. */

/** El identificador del renglón de una alarma en su lista. */
export const idDelRenglon = (id) => `alarma-${id}`;

/**
 * @param {boolean} listo Si la lista ya terminó de cargar.
 * @returns {string|null} El número de la alarma señalada, o `null`.
 */
export function useAlarmaSenalada(listo) {
  const [parametros] = useSearchParams();
  const senalada = parametros.get('alarma');
  useEffect(() => {
    if (!listo || !senalada) return;
    const renglon = document.getElementById(idDelRenglon(senalada));
    renglon?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }, [listo, senalada]);
  return senalada;
}

/** La clase del renglón: la de siempre, y la marca si es la alarma señalada. */
export const claseDelRenglon = (base, id, senalada) => (senalada && id === senalada ? `${base} panel-fila-senalada` : base);

import { useEffect, useRef } from 'react';

/* Cada cuánto se vuelve a leer el Inicio. Es el mismo ritmo de los contadores de la barra de
   arriba, así los números del Inicio y los de la barra no se contradicen. */
const CADA_CUANTO_MS = 2 * 60 * 1000;

/**
 * Llama a `refrescar` cada dos minutos y otra vez al volver a la pestaña. Con la pestaña oculta
 * no lee nada: nadie está mirando.
 */
export function useRefrescoAutomatico(refrescar) {
  const ultima = useRef(refrescar);
  useEffect(() => {
    ultima.current = refrescar;
  }, [refrescar]);

  useEffect(() => {
    const siEstaALaVista = () => {
      if (document.visibilityState === 'visible') ultima.current?.();
    };
    const intervalo = setInterval(siEstaALaVista, CADA_CUANTO_MS);
    document.addEventListener('visibilitychange', siEstaALaVista);
    return () => {
      clearInterval(intervalo);
      document.removeEventListener('visibilitychange', siEstaALaVista);
    };
  }, []);
}

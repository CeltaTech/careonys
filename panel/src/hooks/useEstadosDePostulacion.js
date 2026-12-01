import { useCallback, useMemo } from 'react';
import { useCatalogo } from './useCatalogo';
import { useLocale } from '../i18n/LocaleContext';
import { textoDeLaOpcion } from '../lib/listasDeOpciones';

/* Los estados en que puede estar una postulación, en el orden en que avanza.
 *
 * Salen del catálogo de la base y no de una lista escrita en la pantalla: el nombre viene en los
 * tres idiomas y se muestra el de quien mira. Las columnas del tablero, el filtro de estado y el
 * rótulo de la ficha leen todos de acá.
 *
 * Devuelve los cuatro estados de carga de `useCatalogo`, para pasárselos enteros a quien dibuja. */
export function useEstadosDePostulacion() {
  const { locale } = useLocale();

  const { filas, estado, error, recargar } = useCatalogo('catalogo_estados_de_postulacion', {
    columnas: 'clave, nombre, orden, inicial',
    filtros: { activo: true },
    orden: 'orden',
  });

  const estados = useMemo(
    () => filas.map((fila) => ({ ...fila, texto: textoDeLaOpcion(fila.nombre, locale) || fila.clave })),
    [filas, locale],
  );

  const textos = useMemo(
    () => Object.fromEntries(estados.map((cada) => [cada.clave, cada.texto])),
    [estados],
  );

  const claves = useMemo(() => estados.map((cada) => cada.clave), [estados]);

  const nombreDe = useCallback((clave) => textos[clave] ?? '', [textos]);

  return { estados, claves, nombreDe, estado, error, recargar };
}

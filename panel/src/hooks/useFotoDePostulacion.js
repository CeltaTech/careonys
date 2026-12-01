import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { mensajeDeError } from '../lib/errores';
import { useLocale } from '../i18n/LocaleContext';

// El depósito privado donde el formulario público deja la foto de cada postulación.
const DEPOSITO = 'fotos-de-postulaciones';
// Cuánto dura el enlace temporal: lo justo para que la imagen cargue, como en el resto del producto.
const SEGUNDOS_DEL_ENLACE = 60;

/* La foto de una postulación, con un enlace temporal. El archivo es privado: el depósito sólo le
 * da el enlace a quien trabaja en el Panel de la Prestadora dueña de la carpeta.
 *
 * Devuelve los cuatro estados: sin ruta guardada es «vacio». */
export function useFotoDePostulacion(ruta) {
  const { t } = useLocale();
  const [enlace, setEnlace] = useState(null);
  const [estado, setEstado] = useState(ruta ? 'cargando' : 'vacio');
  const [error, setError] = useState(null);

  const recargar = useCallback(async () => {
    if (!ruta) {
      setEnlace(null);
      setEstado('vacio');
      return;
    }
    setEstado('cargando');
    setError(null);
    const { data, error: errorDelEnlace } = await supabase.storage
      .from(DEPOSITO)
      .createSignedUrl(ruta, SEGUNDOS_DEL_ENLACE);
    if (errorDelEnlace || !data?.signedUrl) {
      setError(mensajeDeError(errorDelEnlace, t));
      setEstado('error');
      return;
    }
    setEnlace(data.signedUrl);
    setEstado('listo');
  }, [ruta, t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  return { enlace, estado, error, recargar };
}

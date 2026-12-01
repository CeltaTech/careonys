import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { usePrestadoraActual } from './usePrestadoraActual';
import { useLocale } from '../i18n/LocaleContext';
import { mensajeDeError } from '../lib/errores';
import { marcarConversacionLeida, resumirSinLeer, traerMensajesSinLeer } from '../lib/mensajesSinLeer';
import { IDENTIDAD } from '../config/identidadProducto';

/* CUÁNTOS MENSAJES DE COMUNICACIÓN NO LEYÓ LA PERSONA, PARA LA PANTALLA
   ==========================================================================

   Lo usan la barra de arriba, que muestra el total, y Comunicación, que marca leída la conversación
   que se abre. Cuando una pantalla marca una conversación, la otra se entera en el momento por un
   aviso del navegador, sin esperar la vuelta siguiente.

   CÓMO SE ENTERA DE UN MENSAJE NUEVO. Una vuelta cada medio minuto y cada vez que se vuelve a mirar
   la pestaña. */

const CADA_CUANTO_MS = 30 * 1000;
const AVISO_DE_LECTURA = `${IDENTIDAD.codigo}:conversacion-leida`;
const VACIO = { cantidad: 0, porConversacion: {} };

export function useMensajesSinLeer() {
  const { session } = useAuth();
  const { t } = useLocale();
  const prestadoraId = usePrestadoraActual();
  const hayQuePreguntar = Boolean(session) && Boolean(prestadoraId);

  const [resumen, setResumen] = useState(VACIO);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const enVueloRef = useRef(false);

  const recargar = useCallback(async () => {
    if (!hayQuePreguntar) {
      setResumen(VACIO);
      setEstado('listo');
      setError(null);
      return;
    }
    if (enVueloRef.current) return;
    enVueloRef.current = true;
    try {
      setResumen(resumirSinLeer(await traerMensajesSinLeer()));
      setError(null);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado((anterior) => (anterior === 'cargando' ? 'error' : anterior));
    } finally {
      enVueloRef.current = false;
    }
  }, [hayQuePreguntar, t]);

  useEffect(() => {
    recargar();
    if (!hayQuePreguntar) return undefined;
    const reloj = setInterval(recargar, CADA_CUANTO_MS);
    const alVolverAMirar = () => {
      if (document.visibilityState === 'visible') recargar();
    };
    document.addEventListener('visibilitychange', alVolverAMirar);
    window.addEventListener(AVISO_DE_LECTURA, recargar);
    return () => {
      clearInterval(reloj);
      document.removeEventListener('visibilitychange', alVolverAMirar);
      window.removeEventListener(AVISO_DE_LECTURA, recargar);
    };
  }, [recargar, hayQuePreguntar]);

  /** Marca leída una conversación. Si falla, la cuenta queda como estaba y el error se registra. */
  const marcarLeido = useCallback(async (canal, conversacionId) => {
    try {
      await marcarConversacionLeida(canal, conversacionId);
      window.dispatchEvent(new Event(AVISO_DE_LECTURA));
    } catch (err) {
      console.error(err);
    }
  }, []);

  return { ...resumen, estado, error, marcarLeido, recargar };
}

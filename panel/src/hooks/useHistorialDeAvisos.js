import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { usePrestadoraActual } from './usePrestadoraActual';
import { useLocale } from '../i18n/LocaleContext';
import { mensajeDeError } from '../lib/errores';

/* EL HISTORIAL DE LA CAMPANA: los últimos avisos que mandó la escalada.
   ==========================================================================

   Cada vez que una alarma sube un escalón, el backend deja constancia de a quién se avisó y
   cuándo. La campana muestra esas constancias, de la más nueva a la más vieja. Es historial: no
   tiene contador, porque lo que hay que atender ya está en Alarmas.

   Se pregunta sólo al abrir la campana: nadie mira un historial que no abrió. */

const CUANTOS = 20;

export function useHistorialDeAvisos(abierto) {
  const prestadoraId = usePrestadoraActual();
  const { t } = useLocale();
  const [avisos, setAvisos] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);

  const recargar = useCallback(async () => {
    if (!prestadoraId) return;
    setEstado('cargando');
    const { data, error: errorDeLaBase } = await supabase
      .from('escalones_de_alarma_avisados')
      .select('id, tipo, referencia_id, escalon, avisado_at')
      .eq('prestadora_id', prestadoraId)
      .order('avisado_at', { ascending: false })
      .limit(CUANTOS);
    if (errorDeLaBase) {
      setError(mensajeDeError(errorDeLaBase, t));
      setEstado('error');
      return;
    }
    setAvisos(data ?? []);
    setError(null);
    setEstado('listo');
  }, [prestadoraId, t]);

  useEffect(() => {
    if (abierto) recargar();
  }, [abierto, recargar]);

  return { avisos, estado, error, recargar };
}

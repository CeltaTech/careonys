import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useLocale } from '../i18n/LocaleContext';
import { useModalidades } from '../context/ModalidadesContext';
import { useVetosSinVer } from '../context/VetosSinVerContext';
import { usePrestadoraActual } from './usePrestadoraActual';
import { MODALIDAD } from '../lib/modalidades';
import { mensajeDeError } from '../lib/errores';
import { contarAlertasSinResolver, contarDocumentosPorVencer } from '../lib/avisosDeLaBarra';

/* LOS AVISOS DE LA BARRA DE ARRIBA, PARA LA PANTALLA
   ==========================================================================

   Tres cuentas que no suenan: las decisiones vetadas sin ver, los documentos por vencer y las
   alertas de la IA sin resolver. Cada una aparece sólo para quien ve la sección donde se atiende,
   con la misma condición que el menú: si el menú no lleva a esa sección, el aviso tampoco.

   Un aviso no es urgente: se pregunta cada cinco minutos y al volver a mirar la pestaña. */

const CADA_CUANTO_MS = 5 * 60 * 1000;

export const AVISOS = {
  VETADAS: 'decisiones_vetadas',
  DOCUMENTOS: 'documentos_por_vencer',
  ALERTAS_IA: 'alertas_ia',
};

/** Adónde lleva cada aviso: a la sección donde se atiende. */
export const DESTINO_DEL_AVISO = {
  [AVISOS.VETADAS]: '/decisiones-vetadas',
  [AVISOS.DOCUMENTOS]: '/documentacion',
  [AVISOS.ALERTAS_IA]: '/salud-del-paciente?vista=estado',
};

const SIN_CUENTAS = { documentos: 0, alertas: 0 };

export function useAvisosDeLaBarra() {
  const { session, usuario } = useAuth();
  const { t } = useLocale();
  const prestadoraId = usePrestadoraActual();
  const { tieneModalidad, enVista } = useModalidades();
  const { vetadas, estado: estadoVetos } = useVetosSinVer();

  const directa = tieneModalidad(MODALIDAD.DIRECTA);
  const hayPadron = directa || tieneModalidad(MODALIDAD.INTERMEDIACION);
  const verVetadas = directa && enVista(MODALIDAD.DIRECTA) && usuario?.rol === 'coordinador';
  const hayQuePreguntar = Boolean(session) && Boolean(prestadoraId) && hayPadron;

  const [cuentas, setCuentas] = useState(SIN_CUENTAS);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const enVueloRef = useRef(false);

  const recargar = useCallback(async () => {
    if (!hayQuePreguntar) {
      setCuentas(SIN_CUENTAS);
      setEstado('listo');
      setError(null);
      return;
    }
    if (enVueloRef.current) return;
    enVueloRef.current = true;
    try {
      const [documentos, alertas] = await Promise.all([
        contarDocumentosPorVencer(prestadoraId),
        directa ? contarAlertasSinResolver() : 0,
      ]);
      setCuentas({ documentos, alertas });
      setError(null);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado((anterior) => (anterior === 'cargando' ? 'error' : anterior));
    } finally {
      enVueloRef.current = false;
    }
  }, [hayQuePreguntar, directa, prestadoraId, t]);

  useEffect(() => {
    recargar();
    if (!hayQuePreguntar) return undefined;
    const reloj = setInterval(recargar, CADA_CUANTO_MS);
    const alVolverAMirar = () => {
      if (document.visibilityState === 'visible') recargar();
    };
    document.addEventListener('visibilitychange', alVolverAMirar);
    return () => {
      clearInterval(reloj);
      document.removeEventListener('visibilitychange', alVolverAMirar);
    };
  }, [recargar, hayQuePreguntar]);

  // Sólo los avisos que tienen algo que mirar: uno en cero no ocupa lugar en la lista.
  const avisos = useMemo(() => {
    const lista = [];
    if (verVetadas && vetadas.length > 0) lista.push({ clave: AVISOS.VETADAS, cantidad: vetadas.length });
    if (hayPadron && cuentas.documentos > 0) lista.push({ clave: AVISOS.DOCUMENTOS, cantidad: cuentas.documentos });
    if (directa && cuentas.alertas > 0) lista.push({ clave: AVISOS.ALERTAS_IA, cantidad: cuentas.alertas });
    return lista.map((a) => ({ ...a, destino: DESTINO_DEL_AVISO[a.clave] }));
  }, [verVetadas, vetadas.length, hayPadron, directa, cuentas]);

  const total = avisos.reduce((suma, a) => suma + a.cantidad, 0);
  const cargando = estado === 'cargando' || (verVetadas && estadoVetos === 'cargando');

  return { avisos, total, estado: estado === 'error' ? 'error' : cargando ? 'cargando' : 'listo', error, recargar };
}

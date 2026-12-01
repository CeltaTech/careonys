import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { usePrestadoraActual } from '../../hooks/usePrestadoraActual';
import { documentosQueVencen } from '../../lib/documentosQueVencen';
import { diasDePreavisoDeLaPrestadora } from '../../lib/plazoDeAviso';
import { mensajeDeError } from '../../lib/errores';
import { filasDeVencimiento } from './estadosDeLaDocumentacion';

/**
 * Los documentos de los Asistentes con su estado de vencimiento. Qué documentos entran lo decide
 * `lib/documentosQueVencen.js`, el mismo que usan los avisos que traen hasta acá.
 *
 * @returns {{ filas, estado: 'cargando'|'error'|'listo', error, recargar }}
 */
export function useDocumentacionARegularizar() {
  const { t } = useLocale();
  const prestadoraId = usePrestadoraActual();
  const [filas, setFilas] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);

  const recargar = useCallback(async () => {
    if (!prestadoraId) return;
    setEstado('cargando');
    setError(null);
    const [{ documentos, error: errorDocs }, diasDePreaviso] = await Promise.all([
      documentosQueVencen({ prestadoraId }),
      diasDePreavisoDeLaPrestadora(prestadoraId),
    ]);
    if (errorDocs) {
      setError(mensajeDeError(errorDocs, t));
      setEstado('error');
      return;
    }
    setFilas(filasDeVencimiento(documentos, diasDePreaviso));
    setEstado('listo');
  }, [prestadoraId, t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  return { filas, estado, error, recargar };
}

import { useLocale } from '../../../i18n/LocaleContext';
import { fechaYHoraDelMomento } from '../../../lib/horarios';
import { useHistorialDeAvisos } from '../../../hooks/useHistorialDeAvisos';
import { EstadoDeLaLista } from './EstadoDeLaLista';
import { textoDelHistorial } from './textosDeLaBarra';

/* EL HISTORIAL DE LA CAMPANA: los últimos avisos que mandó la escalada, del más nuevo al más viejo.
   Sólo se monta con la campana abierta, y recién ahí pregunta. */
export function HistorialDeAvisos() {
  const { t, locale } = useLocale();
  const { avisos, estado, error, recargar } = useHistorialDeAvisos(true);
  if (estado !== 'listo' || avisos.length === 0) {
    return (
      <EstadoDeLaLista
        estado={estado}
        error={error}
        vacia={avisos.length === 0}
        textoVacio={t.barra_superior.sin_historial}
        onReintentar={recargar}
      />
    );
  }
  return (
    <ul className="barra-sup-lista">
      {avisos.map((aviso) => {
        const { alarma, escalon } = textoDelHistorial(aviso, t);
        return (
          <li key={aviso.id} className="barra-sup-historial">
            <strong>{alarma}</strong>
            <small>
              {escalon}
              {escalon ? ' · ' : ''}
              {fechaYHoraDelMomento(aviso.avisado_at, locale)}
            </small>
          </li>
        );
      })}
    </ul>
  );
}

import { useLocale } from '../../i18n/LocaleContext';
import { TextoDeAutorizacion } from './TextoDeAutorizacion';

/* El texto de la autorización para que un Asistente le tome los signos vitales al Paciente. */
export function AutorizacionSignosVitales({ onClose }) {
  const { t } = useLocale();
  return (
    <TextoDeAutorizacion ruta="/autorizacion-signos-vitales" titulo={t.vitales_autorizacion.titulo_texto} onClose={onClose} />
  );
}

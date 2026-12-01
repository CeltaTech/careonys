import { useLocale } from '../i18n/LocaleContext';
import { Cabecera } from '../components/ui/Cabecera';
import { DocumentacionARegularizar } from './asistentes/DocumentacionARegularizar';
import { useDocumentacionARegularizar } from './asistentes/useDocumentacionARegularizar';
import './tarjetas.css';

/** Documentación a regularizar: los documentos de los Asistentes vencidos o por vencer. */
export function Documentacion() {
  const { t } = useLocale();
  const datos = useDocumentacionARegularizar();

  return (
    <div>
      <Cabecera titulo={t.documentacion.titulo} />
      <DocumentacionARegularizar datos={datos} />
    </div>
  );
}

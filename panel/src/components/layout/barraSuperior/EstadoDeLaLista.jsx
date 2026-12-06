import { useLocale } from '../../../i18n/LocaleContext';
import { Button } from '../../ui/Button';

/* Los tres estados de un desplegable que no son «listo»: cargando, error y vacío. Devuelve `null`
   cuando la lista está lista y tiene renglones, para que quien llama dibuje los suyos. */
export function EstadoDeLaLista({ estado, error, vacia, textoVacio, onReintentar }) {
  const { t } = useLocale();
  const tb = t.barra_superior;
  if (estado === 'cargando') {
    return <p className="barra-sup-nada" role="status">{tb.cargando}</p>;
  }
  if (estado === 'error') {
    return (
      <div className="barra-sup-nada barra-sup-error" role="alert">
        <span>{error}</span>
        <Button variant="secondary" onClick={onReintentar}>{tb.reintentar}</Button>
      </div>
    );
  }
  // Sin texto para la lista vacía no se dice nada (así las alarmas: si no hay, no hay nada que decir).
  if (vacia) return textoVacio ? <p className="barra-sup-nada">{textoVacio}</p> : null;
  return null;
}

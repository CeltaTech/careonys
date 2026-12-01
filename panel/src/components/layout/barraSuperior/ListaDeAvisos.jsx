import { Link } from 'react-router-dom';
import { useLocale } from '../../../i18n/LocaleContext';
import { EstadoDeLaLista } from './EstadoDeLaLista';

/* EL DESPLEGABLE DE AVISOS: lo que no suena pero espera a alguien. Cada renglón lleva a la sección
   donde se atiende. */
export function ListaDeAvisos({ avisos, estado, error, recargar, onCerrar }) {
  const { t } = useLocale();
  const tb = t.barra_superior;
  if (avisos.length === 0) {
    return (
      <EstadoDeLaLista estado={estado} error={error} vacia textoVacio={tb.sin_avisos} onReintentar={recargar} />
    );
  }
  return (
    <ul className="barra-sup-lista">
      {avisos.map((aviso) => (
        <li key={aviso.clave}>
          <Link className="barra-sup-enlace" to={aviso.destino} onClick={onCerrar}>
            <span>{tb[aviso.clave]}</span>
            <span className="barra-sup-cuenta">{aviso.cantidad}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

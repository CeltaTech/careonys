import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLocale } from '../../../i18n/LocaleContext';
import { useAuth } from '../../../context/AuthContext';
import { esAdminOSuperior } from '../../../lib/roles';
import { mensajeDeError } from '../../../lib/errores';
import { con } from '../../../lib/textos';
import { nombresDeLasConversaciones } from '../../../lib/mensajesSinLeer';
import { EstadoDeLaLista } from './EstadoDeLaLista';

/* EL DESPLEGABLE DE MENSAJES: las conversaciones con mensajes sin leer, cada una lleva a
   Comunicación con esa conversación abierta. Los nombres se buscan al abrir el desplegable. */
export function ListaDeMensajes({ porConversacion, estado, error, recargar, onCerrar }) {
  const { t } = useLocale();
  const tb = t.barra_superior;
  const { usuario } = useAuth();
  const esAdmin = esAdminOSuperior(usuario?.rol);
  const claves = useMemo(() => Object.keys(porConversacion), [porConversacion]);
  const [nombres, setNombres] = useState({});
  const [errorDeNombres, setErrorDeNombres] = useState(null);
  const [vuelta, setVuelta] = useState(0);

  useEffect(() => {
    if (claves.length === 0) return undefined;
    let vigente = true;
    nombresDeLasConversaciones(claves, { esAdmin })
      .then((encontrados) => {
        if (!vigente) return;
        setNombres(encontrados);
        setErrorDeNombres(null);
      })
      .catch((err) => {
        if (vigente) setErrorDeNombres(mensajeDeError(err, t));
      });
    return () => {
      vigente = false;
    };
  }, [claves, esAdmin, t, vuelta]);

  const reintentar = () => {
    setErrorDeNombres(null);
    setVuelta((v) => v + 1);
    recargar();
  };

  const nombreDe = (clave) => {
    const conocido = nombres[clave];
    if (conocido?.nombre) return conocido.nombre;
    if (conocido?.telefono) return con(tb.conversacion_whatsapp, { telefono: conocido.telefono });
    return tb.conversacion_sin_nombre;
  };

  const enlaceAComunicacion = (
    <Link className="barra-sup-pie" to="/comunicacion" onClick={onCerrar}>
      {tb.ir_a_comunicacion}
    </Link>
  );

  if (claves.length === 0 || errorDeNombres) {
    return (
      <>
        <EstadoDeLaLista
          estado={errorDeNombres ? 'error' : estado}
          error={errorDeNombres ?? error}
          vacia
          textoVacio={tb.sin_mensajes}
          onReintentar={reintentar}
        />
        {enlaceAComunicacion}
      </>
    );
  }

  return (
    <>
      <ul className="barra-sup-lista">
        {claves.map((clave) => (
          <li key={clave}>
            <Link
              className="barra-sup-enlace"
              to={`/comunicacion?conversacion=${encodeURIComponent(clave)}`}
              onClick={onCerrar}
            >
              <span>{nombreDe(clave)}</span>
              <span className="barra-sup-cuenta">{porConversacion[clave]}</span>
            </Link>
          </li>
        ))}
      </ul>
      {enlaceAComunicacion}
    </>
  );
}

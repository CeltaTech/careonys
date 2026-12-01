import { NavLink } from 'react-router-dom';
import { useLocale } from '../i18n/LocaleContext';
import { useAuth } from '../context/AuthContext';
import { usePermisos } from '../context/PermisosContext';
import { useModalidades } from '../context/ModalidadesContext';
import { esAdminOSuperior } from '../lib/roles';
import { MODALIDAD } from '../lib/modalidades';
import { Cabecera } from '../components/ui/Cabecera';
import { pestanasVisibles } from './facturacionYPagos';

/* El título de la sección «Facturación y pagos» y sus pestañas. Lo usan las cuatro páginas de la
   sección, cada una en su dirección de siempre. A la derecha del título van las acciones de la
   pestaña abierta. */
export function CabeceraDeFacturacionYPagos({ children }) {
  const { t } = useLocale();
  const { usuario } = useAuth();
  const { puede } = usePermisos();
  const { tieneModalidad, enVista } = useModalidades();
  const directa = tieneModalidad(MODALIDAD.DIRECTA);
  const pestanas = pestanasVisibles({
    esAdmin: esAdminOSuperior(usuario?.rol),
    puede,
    verDirecta: directa && enVista(MODALIDAD.DIRECTA),
    hayPadron: directa || tieneModalidad(MODALIDAD.INTERMEDIACION),
  });

  return (
    <>
      <Cabecera titulo={t.facturacion.seccion_titulo}>{children}</Cabecera>
      {pestanas.length > 1 && (
        <nav className="panel-tabs" aria-label={t.facturacion.seccion_titulo}>
          {pestanas.map((p) => (
            <NavLink
              key={p.clave}
              to={p.a}
              className={({ isActive }) => `panel-tab ${isActive ? 'panel-tab-activo' : ''}`}
            >
              {t.facturacion[`pestana_${p.clave}`]}
            </NavLink>
          ))}
        </nav>
      )}
    </>
  );
}

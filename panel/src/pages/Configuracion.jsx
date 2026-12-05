import { Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useLocale } from '../i18n/LocaleContext';
import { useFunciones } from '../context/FuncionesContext';
import { EstadoLista } from '../components/layout/EstadoLista';
import './configuracion/configuracion.css';

/* Configuración es una cáscara: el título, la barra de las secciones y el hueco donde entra la
   que esté elegida.

   Cada sección tiene su propia dirección (/configuracion/prestadora, y así), así el enlace de una
   sección se guarda y se manda, y su propio archivo en `pages/configuracion/`. Adentro de cada una
   los temas van en tarjetas, todo a la vista sin más clics. */
const SECCIONES = ['prestadora', 'asistentes', 'reclutamiento', 'cuidado', 'listas', 'avisos', 'aplicaciones', 'accesos', 'puesta_en_marcha'];

// Las secciones que existen sólo si la Prestadora compró la función. La que no está acá se ve siempre.
const FUNCION_DE_LA_SECCION = {
  reclutamiento: 'reclutamiento.habilitado',
};

export function Configuracion() {
  const { t } = useLocale();
  const { tieneFuncion, estado } = useFunciones();
  const { pathname } = useLocation();

  const visibles = SECCIONES.filter((seccion) => !FUNCION_DE_LA_SECCION[seccion] || tieneFuncion(FUNCION_DE_LA_SECCION[seccion]));

  // La sección abierta, tal como está en la dirección: /configuracion/<sección>/…
  const abierta = pathname.split('/configuracion/')[1]?.split('/')[0]?.replaceAll('-', '_');
  const abiertaEscondida = abierta && SECCIONES.includes(abierta) && !visibles.includes(abierta);

  return (
    <div>
      <div className="config-cabecera">
        <h1>{t.configuracion.titulo}</h1>
      </div>

      {/* Mientras no se sabe qué compró la Prestadora no se dibuja ninguna sección: así ninguna
          pestaña aparece y desaparece de golpe. Con error, lo condicionado queda escondido. */}
      {estado === 'cargando' ? (
        <EstadoLista estado="cargando" />
      ) : abiertaEscondida ? (
        // Quien entra por la dirección a una sección que la Prestadora no compró cae a la primera
        // visible, igual que la dirección sin sección cae a la primera.
        <Navigate to={visibles[0].replaceAll('_', '-')} replace />
      ) : (
        <>
          <nav className="config-secciones" aria-label={t.configuracion.titulo}>
            {visibles.map((seccion) => (
              <NavLink
                key={seccion}
                to={seccion.replaceAll('_', '-')}
                className={({ isActive }) => (isActive ? 'config-seccion config-seccion-activa' : 'config-seccion')}
              >
                {t.configuracion[`seccion_${seccion}`]}
              </NavLink>
            ))}
          </nav>

          <Outlet />
        </>
      )}
    </div>
  );
}

import { NavLink, Outlet } from 'react-router-dom';
import { useLocale } from '../i18n/LocaleContext';
import './configuracion/configuracion.css';

/* Configuración es una cáscara: el título, la barra de las secciones y el hueco donde entra la
   que esté elegida.

   Cada sección tiene su propia dirección (/configuracion/prestadora, y así), así el enlace de una
   sección se guarda y se manda, y su propio archivo en `pages/configuracion/`. Adentro de cada una
   los temas van en tarjetas, todo a la vista sin más clics. */
const SECCIONES = ['prestadora', 'asistentes', 'reclutamiento', 'cuidado', 'listas', 'avisos', 'aplicaciones', 'accesos', 'puesta_en_marcha'];

export function Configuracion() {
  const { t } = useLocale();

  return (
    <div>
      <div className="config-cabecera">
        <h1>{t.configuracion.titulo}</h1>
      </div>

      <nav className="config-secciones" aria-label={t.configuracion.titulo}>
        {SECCIONES.map((seccion) => (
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
    </div>
  );
}

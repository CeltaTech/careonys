import { Navigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { usePermisos } from '../../context/PermisosContext';
import { useModalidades } from '../../context/ModalidadesContext';
import { useEmpresa } from '../../context/EmpresaContext';
import { zonaHorariaAnotada } from '../../lib/horarios';
import { useLocale } from '../../i18n/LocaleContext';
import { esAdminOSuperior, ROLES_PANEL } from '../../lib/roles';
import { ESTADO_DEL_TOKEN } from '../../lib/token';
import { Alert } from '../ui/Alert';

export function ProtectedRoute({ children, soloAdmin = false, roles = null, permiso = null, modalidad = null }) {
  const { session, usuario, estado: estadoSesion, estadoToken } = useAuth();
  const { puede, estado: estadoPermisos } = usePermisos();
  const { tieneModalidad, estado: estadoModalidades } = useModalidades();
  const { estado: estadoEmpresa } = useEmpresa();
  const { t } = useLocale();

  // Que no se haya podido averiguar algo no es lo mismo que que no exista: se lo dice, y la
  // pantalla no se abre. Sin esto, una lectura fallida dejaba un «Cargando…» para siempre o,
  // peor, un vacío que se lee como «acá no hay nada».
  function mensajeDeFalla() {
    return (
      <div className="pantalla-cargando">
        <Alert variant="error">{t.comun.error_generico}</Alert>
      </div>
    );
  }

  if (estadoSesion === 'cargando') {
    return <div className="pantalla-cargando">{t.comun.cargando}</div>;
  }

  if (estadoSesion === 'error') {
    return mensajeDeFalla();
  }

  // Qué roles entran al Panel se decide en un solo lugar (lib/roles.js, CLAUDE.md §7.12) —
  // no se repite la lista acá.
  if (!session || !usuario || !ROLES_PANEL.includes(usuario.rol)) {
    return <Navigate to="/login" replace />;
  }

  // EL TOKEN ES OBLIGATORIO EN EL PANEL (`lib/token.js`). Sin haberlo escrito no se abre ninguna
  // pantalla: se lo configura o se lo pide. Falla cerrado: lo que no sea «ya lo escribió» no pasa.
  if (estadoToken === ESTADO_DEL_TOKEN.ERROR) return mensajeDeFalla();
  if (estadoToken !== ESTADO_DEL_TOKEN.OK) return <Navigate to="/token" replace />;

  // El reloj de la Prestadora. Toda pantalla del Panel cuenta «hoy» y los turnos de guardia con la
  // zona horaria de la Prestadora (lib/horarios.js), que llega con su fila. Mientras no llega no
  // se entra, y si no se pudo leer, la pantalla no se abre: contar con el reloj del aparato
  // mostraría otro día justo en las horas en que la zona del aparato y la de la Prestadora no
  // coinciden.
  if (estadoEmpresa === 'cargando') return <div className="pantalla-cargando">{t.comun.cargando}</div>;
  if (estadoEmpresa === 'error' || !zonaHorariaAnotada()) return mensajeDeFalla();

  if (soloAdmin && !esAdminOSuperior(usuario.rol)) {
    return <Navigate to="/" replace />;
  }

  if (roles && !roles.includes(usuario.rol)) {
    return <Navigate to="/" replace />;
  }

  // Candado por permiso configurable. El Admin entra siempre, sin esperar nada: para él la
  // respuesta ya se sabe. El Coordinador tiene que esperar a que lleguen sus permisos, y
  // mientras no llegan no entra — si algo falla, la pantalla no se abre, que es el lado
  // correcto para equivocarse. `permiso` puede ser uno o una lista: con una lista, alcanza con
  // tener cualquiera de ellos.
  if (permiso && !esAdminOSuperior(usuario.rol)) {
    if (estadoPermisos === 'cargando') return <div className="pantalla-cargando">{t.comun.cargando}</div>;
    if (estadoPermisos === 'error') return mensajeDeFalla();
    if (![].concat(permiso).some((p) => puede(p))) return <Navigate to="/" replace />;
  }

  // Candado por modalidad de negocio. No es un candado por rol y no tiene excepción para el
  // Admin: una pantalla de Match no existe en una Prestadora que trabaja solamente en
  // prestación directa, la mire quien la mire. El menú ya esconde estos enlaces
  // (`layout/Layout.jsx`), pero esconder un enlace no impide escribir la dirección a mano.
  //
  // Esto es para no mostrar lo que no corresponde. **El candado de verdad está en el backend**
  // (`backend/src/middleware/exigirModalidad.js`), que es lo único que no se puede saltear.
  //
  // Mismo criterio de espera que el permiso, y por el mismo motivo: mientras no se sepa qué
  // modalidades tiene la Prestadora, no se entra. Si algo falla, la pantalla no se abre, que
  // es el lado correcto para equivocarse.
  if (modalidad) {
    if (estadoModalidades === 'cargando') return <div className="pantalla-cargando">{t.comun.cargando}</div>;
    if (estadoModalidades === 'error') return mensajeDeFalla();
    if (!tieneModalidad(modalidad)) return <Navigate to="/" replace />;
  }

  return children;
}

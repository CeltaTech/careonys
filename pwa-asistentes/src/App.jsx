import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { PerfilProvider, useOfreceIntermediacion } from './context/PerfilContext';
import { LocaleProvider, useLocale } from './i18n/LocaleContext';
import Layout from './components/Layout';
import Login from './pages/Login';
import ActivarCuenta from './pages/ActivarCuenta';
import ClaveNueva from './pages/ClaveNueva';
import RecuperarClave from './pages/RecuperarClave';
import Inicio from './pages/Inicio';
import MisTurnosGuardia from './pages/MisTurnosGuardia';
import Servicio from './pages/Servicio';
import AsignacionesSinResponder from './pages/AsignacionesSinResponder';
import ConsultaDeRelevo from './pages/ConsultaDeRelevo';
import TurnoGuardiaActivo from './pages/TurnoGuardiaActivo';
import Reporte from './pages/Reporte';
import MiPerfil from './pages/MiPerfil';
import MiClave from './pages/MiClave';
import Seguridad from './pages/Seguridad';
import TextoDeConsentimiento from './pages/TextoDeConsentimiento';
import MisCalificaciones from './pages/MisCalificaciones';
import DatosBancarios from './pages/DatosBancarios';
import Documentos from './pages/Documentos';
import Documento from './pages/Documento';
import Contenidos from './pages/Contenidos';
import Mensajes from './pages/Mensajes';
import Conversacion from './pages/Conversacion';
import { MensajeEmergente } from './lib/mensajeEmergente';

function RutaPrivada({ children }) {
  const { session, estado } = useAuth();
  const { t } = useLocale();
  if (estado === 'cargando') return <div className="pantalla-cargando estado-cargando">{t.comun.cargando}</div>;
  // No se pudo averiguar quién entró. Se lo dice, en vez de dejarla pasar sin su usuario y mostrarle
  // una aplicación vacía como si no tuviera nada.
  if (estado === 'error') {
    return (
      <div className="pantalla-cargando">
        <div className="alert alert-error" role="alert">{t.comun.error_generico}</div>
      </div>
    );
  }
  if (!session) return <Navigate to="/login" replace />;
  return children;
}

// El chat con los Clientes de la vidriera cuelga de la modalidad en la que trabaja la
// Prestadora, no de un interruptor que ella encienda: donde no hay Match no hay con quién
// hablar. El candado de verdad está en el backend, que contesta que no ofrece esa modalidad; esto
// es para que no quede una dirección que lleve a una pantalla de error.
function SoloConIntermediacion({ children }) {
  if (!useOfreceIntermediacion()) return <Navigate to="/turnos-guardia" replace />;
  return children;
}

function Rutas() {
  const { session, cargando } = useAuth();
  const { t } = useLocale();

  return (
    <Routes>
      <Route
        path="/login"
        element={cargando ? <div className="estado-cargando" role="status">{t.comun.cargando}</div> : session ? <Navigate to="/inicio" replace /> : <Login />}
      />
      <Route path="/activar-cuenta" element={<ActivarCuenta />} />
      {/* Adonde apunta el enlace del correo de recuperación. Va afuera del guardián de sesión
          porque quien llega acá perdió justamente la forma de tener una. */}
      <Route path="/clave-nueva" element={<ClaveNueva />} />
      <Route path="/recuperar-clave" element={<RecuperarClave />} />
      <Route
        path="/"
        element={
          <RutaPrivada>
            <Layout />
          </RutaPrivada>
        }
      >
        <Route index element={<Navigate to="/inicio" replace />} />
        <Route path="inicio" element={<Inicio />} />
        <Route path="turnos-guardia" element={<MisTurnosGuardia />} />
        {/* Los Pacientes que atiende, cada uno con su próximo turno de guardia. */}
        <Route path="servicio" element={<Servicio />} />
        {/* Los turnos de guardia que se le asignaron y todavía no respondió. Es una pantalla aparte de
            "Turnos de guardia" a propósito: un turno de guardia sin aceptar todavía no es un turno de guardia suyo. */}
        <Route path="asignaciones" element={<AsignacionesSinResponder />} />
        {/* La consulta de relevo: si puede cubrir un turno de guardia que quedó sin nadie, y en
            cuántos minutos llega. Adonde lleva el aviso al teléfono. */}
        <Route path="relevo/:consultaId" element={<ConsultaDeRelevo />} />
        <Route path="turnos-guardia/:id" element={<TurnoGuardiaActivo />} />
        {/* El reporte lleva el Paciente en la dirección: un turno de guardia puede cubrir a varias
            personas y cada una tiene su propio reporte (tarea 93h). */}
        <Route path="turnos-guardia/:id/reporte/:pacienteId" element={<Reporte />} />
        {/* El chat con un Cliente de la vidriera. El hilo lo abre siempre él: acá se
            contestan los que llegaron. */}
        <Route
          path="mensajes"
          element={
            <SoloConIntermediacion>
              <Mensajes />
            </SoloConIntermediacion>
          }
        />
        <Route
          path="mensajes/:id"
          element={
            <SoloConIntermediacion>
              <Conversacion />
            </SoloConIntermediacion>
          }
        />
        <Route path="perfil" element={<MiPerfil />} />
        {/* El texto completo de un permiso, abierto desde la tarjeta Privacidad de Perfil. */}
        <Route path="privacidad/:clave" element={<TextoDeConsentimiento />} />
        {/* Cambiar la propia clave estando adentro. No lleva guardián más allá de la sesión:
            cualquiera que entró puede cambiar la suya, y la pantalla pide la actual antes. */}
        <Route path="mi-clave" element={<MiClave />} />
        <Route path="seguridad" element={<Seguridad />} />
        {/* Las calificaciones que le pusieron y el descargo que puede dejar ante cada una
            (pendiente #85). Cuelga de Mi Perfil y no de la barra de abajo: la barra es para el
            trabajo del día, y esto se mira cada tanto. */}
        <Route path="calificaciones" element={<MisCalificaciones />} />
        <Route path="contenidos" element={<Contenidos />} />
        <Route path="documentos" element={<Documentos />} />
        {/* Adónde se le paga. Cuelga de Mi Perfil, junto a Documentos. */}
        <Route path="datos-bancarios" element={<DatosBancarios />} />
        <Route path="documentos/:tipoId" element={<Documento />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <LocaleProvider>
      <AuthProvider>
        <PerfilProvider>
          <BrowserRouter>
            <Rutas />
            <MensajeEmergente />
          </BrowserRouter>
        </PerfilProvider>
      </AuthProvider>
    </LocaleProvider>
  );
}

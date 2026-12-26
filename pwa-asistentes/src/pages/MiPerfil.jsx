import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useLocale } from '../i18n/LocaleContext';
import { mensajeDeError } from '../lib/errores';
import { activarPush, desactivarPush, pushSoportado, suscripcionActual } from '../lib/push';
import { traducirValor } from '../i18n/valores';
import { nombreTipo } from '../lib/tipoDeAsistente';
import { textoDeLaOpcion } from '../lib/listasDeOpciones';
import Consentimientos from '../components/Consentimientos';
import TarjetaDatosEnElExterior from '../components/TarjetaDatosEnElExterior';
import LlavesDeEsteAparato from '../components/LlavesDeEsteAparato';

export default function MiPerfil() {
  const { t, locale } = useLocale();
  const { logout } = useAuth();
  const [perfil, setPerfil] = useState(null);
  const [error, setError] = useState('');
  const [notifActivas, setNotifActivas] = useState(false);
  const [notifCargando, setNotifCargando] = useState(false);
  const [notifError, setNotifError] = useState('');
  const [dispCargando, setDispCargando] = useState(false);
  const [dispError, setDispError] = useState('');
  const [opcionesHorarios, setOpcionesHorarios] = useState([]);
  const [horarios, setHorarios] = useState([]);
  const [horariosGuardando, setHorariosGuardando] = useState(false);
  const [horariosError, setHorariosError] = useState('');
  const [hayContenidos, setHayContenidos] = useState(false);

  useEffect(() => {
    let activo = true;
    api
      .perfil()
      .then(({ perfil: data, opciones_disponibilidad: opciones }) => {
        if (!activo) return;
        setPerfil(data);
        setOpcionesHorarios(opciones ?? []);
        setHorarios(Array.isArray(data?.disponibilidad) ? data.disponibilidad : []);
      })
      .catch(() => {
        if (activo) setError(t.comun.error_generico);
      });
    // Si la pregunta falla, el botón no se muestra: no hay nada que ofrecer que no se pueda abrir.
    api
      .contenidos()
      .then(({ contenidos }) => {
        if (activo) setHayContenidos(contenidos.length > 0);
      })
      .catch(() => {});
    if (pushSoportado()) {
      suscripcionActual().then((suscripcion) => {
        if (activo) setNotifActivas(!!suscripcion);
      });
    }
    return () => {
      activo = false;
    };
  }, []);

  // El interruptor de disponibilidad. Lo mueve el Asistente y nadie más: `estado` —lo que decide
  // la Prestadora— es otra cosa y se muestra arriba, sin tocar.
  //
  // Lo que queda en pantalla es lo que contestó el backend, no lo que se mandó. Si el pedido no
  // llegó, el interruptor tiene que seguir mostrando lo de antes: decirle a alguien que quedó no
  // disponible cuando en realidad no quedó es el único error que esta pantalla no puede cometer.
  async function alternarDisponibilidad() {
    setDispError('');
    setDispCargando(true);
    try {
      const ahora = perfil?.disponible !== false;
      const { disponible } = await api.cambiarDisponibilidad(!ahora);
      setPerfil((previo) => ({ ...previo, disponible }));
    } catch (e) {
      setDispError(mensajeDeError(e, t, 'cambiar disponibilidad'));
    } finally {
      setDispCargando(false);
    }
  }

  // En qué horarios suele estar disponible. La cambia él cuando quiere; quien coordina la ve al
  // asignar turnos de guardia. Como con el interruptor, lo que queda marcado es lo que contestó el backend.
  const horariosGuardados = Array.isArray(perfil?.disponibilidad) ? perfil.disponibilidad : [];
  const horariosCambiaron =
    horarios.length !== horariosGuardados.length || horarios.some((c) => !horariosGuardados.includes(c));

  function alternarHorario(clave) {
    setHorariosError('');
    setHorarios((previos) => (previos.includes(clave) ? previos.filter((c) => c !== clave) : [...previos, clave]));
  }

  async function guardarHorarios() {
    setHorariosError('');
    setHorariosGuardando(true);
    try {
      const { disponibilidad } = await api.cambiarHorariosDisponibles(horarios);
      const guardados = Array.isArray(disponibilidad) ? disponibilidad : [];
      setPerfil((previo) => ({ ...previo, disponibilidad: guardados }));
      setHorarios(guardados);
    } catch (e) {
      setHorariosError(mensajeDeError(e, t, 'cambiar horarios disponibles'));
    } finally {
      setHorariosGuardando(false);
    }
  }

  async function alternarNotificaciones() {
    setNotifError('');
    setNotifCargando(true);
    try {
      if (notifActivas) {
        await desactivarPush();
        setNotifActivas(false);
      } else {
        if (Notification.permission === 'denied') {
          setNotifError(t.perfil.notificaciones_permiso_denegado);
          return;
        }
        const permiso = await Notification.requestPermission();
        if (permiso !== 'granted') {
          setNotifError(t.perfil.notificaciones_permiso_denegado);
          return;
        }
        await activarPush();
        setNotifActivas(true);
      }
    } catch {
      setNotifError(t.perfil.notificaciones_error);
    } finally {
      setNotifCargando(false);
    }
  }

  // La salida va siempre, también cuando el perfil no se pudo leer: es la única forma de salir.
  const salir = (
    <button type="button" className="btn btn-full" onClick={logout}>
      {t.nav.cerrar_sesion}
    </button>
  );

  if (error) {
    return (
      <div>
        <div className="alert alert-error" role="alert">{error}</div>
        {salir}
      </div>
    );
  }
  if (!perfil) return <div className="estado-cargando" role="status">{t.comun.cargando}</div>;

  return (
    <div>
      <h1>{t.perfil.titulo}</h1>

      <section className="pwa-card">
        {/* La foto que ven los Clientes. Va arriba de todo y sólo si hay: un recuadro vacío con
            la silueta de nadie no informa nada. Se mira y no se cambia —la carga la Prestadora,
            igual que el resto de sus datos—. */}
        {perfil.foto_url && <img className="foto-perfil" src={perfil.foto_url} alt={t.perfil.foto_alt} />}

        <dl className="lista-datos">
          <dt>{t.perfil.nombre}</dt>
          <dd>{perfil.nombre}</dd>
          <dt>{t.perfil.email}</dt>
          <dd>{perfil.email}</dd>
          <dt>{t.perfil.telefono}</dt>
          <dd>{perfil.telefono || '—'}</dd>
          <dt>{t.perfil.tipo}</dt>
          <dd>{nombreTipo(perfil.tipos_asistente, t)}</dd>
          {/* La relación laboral, con el nombre que le da su Prestadora. Si quedó mal cargada, él
              es el primero en notarlo. */}
          <dt>{t.perfil.relacion_laboral}</dt>
          <dd>{perfil.relaciones_laborales?.nombre || '—'}</dd>
          <dt>{t.perfil.zonas}</dt>
          <dd>{(perfil.zonas || []).join(', ') || '—'}</dd>
          <dt>{t.perfil.estado}</dt>
          <dd>
            <span className={`badge badge-${perfil.estado}`}>{traducirValor(t.perfil, `estado_${perfil.estado}`)}</span>
          </dd>
        </dl>
      </section>

      {/* El interruptor de disponibilidad. Va inmediatamente después del estado que decide la
          Prestadora, y con su propio título, para que se vea que son dos cosas distintas: una la
          decide ella y la otra la decide él. */}
      <section className="pwa-card">
        <h2 id="titulo-disponibilidad">{t.perfil.disponibilidad_titulo}</h2>
        <div className="mini">
          {perfil.disponible !== false
            ? t.perfil.disponibilidad_disponible
            : t.perfil.disponibilidad_no_disponible}
        </div>
        <button type="button" className="btn btn-full pwa-card-pie" disabled={dispCargando} onClick={alternarDisponibilidad}>
          {dispCargando
            ? t.comun.guardando
            : perfil.disponible !== false
            ? t.perfil.disponibilidad_ponerse_no_disponible
            : t.perfil.disponibilidad_ponerse_disponible}
        </button>
        {dispError && <div className="alert alert-error pwa-card-pie" role="alert">{dispError}</div>}
        {opcionesHorarios.length > 0 && (
          <div className="pwa-card-bloque" role="group" aria-labelledby="titulo-disponibilidad">
            {opcionesHorarios.map((opcion) => (
              <label key={opcion.clave} className="opcion-varias">
                <input
                  type="checkbox"
                  checked={horarios.includes(opcion.clave)}
                  onChange={() => alternarHorario(opcion.clave)}
                  disabled={horariosGuardando}
                />
                {textoDeLaOpcion(opcion.i18n, locale)}
              </label>
            ))}
            {horariosCambiaron && (
              <button type="button" className="btn btn-full pwa-card-pie" disabled={horariosGuardando} onClick={guardarHorarios}>
                {horariosGuardando ? t.comun.guardando : t.comun.guardar}
              </button>
            )}
            {horariosError && <div className="alert alert-error pwa-card-pie" role="alert">{horariosError}</div>}
          </div>
        )}
        {/* Lo que dijeron de su trabajo, y lo que él tiene para contestar (pendiente #85). Va acá
            y no en la barra de abajo porque no es trabajo del día: se mira cada tanto. */}
        <Link to="/calificaciones" className="btn btn-full pwa-card-pie">
          {t.perfil.ver_calificaciones}
        </Link>
        {/* Lo que la Prestadora publicó para los Asistentes. El botón aparece sólo cuando hay
            algo publicado. */}
        {hayContenidos && (
          <Link to="/contenidos" className="btn btn-full pwa-card-pie">
            {t.contenidos.titulo}
          </Link>
        )}
      </section>

      {/* Los documentos que le pide la Prestadora, la Matrícula entre ellos. Va antes que las
          notificaciones porque es lo único de esta pantalla que puede dejarlo sin trabajo. */}
      <section className="pwa-card">
        <Link to="/documentos" className="btn btn-full">
          {t.documentos.titulo}
        </Link>
        <Link to="/datos-bancarios" className="btn btn-full pwa-card-pie">
          {t.datos_bancarios.titulo}
        </Link>
      </section>

      <section className="pwa-card">
        <h2>{t.perfil.notificaciones_titulo}</h2>
        {!pushSoportado() ? (
          <div className="mini">{t.perfil.notificaciones_no_soportadas}</div>
        ) : (
          <>
            {notifActivas && !notifCargando && <div className="mini">{t.perfil.notificaciones_activas}</div>}
            <button type="button" className="btn btn-primary btn-full pwa-card-pie" disabled={notifCargando} onClick={alternarNotificaciones}>
              {notifCargando
                ? t.perfil.notificaciones_activando
                : notifActivas
                ? t.perfil.notificaciones_desactivar
                : t.perfil.notificaciones_activar}
            </button>
            {notifError && <div className="alert alert-error pwa-card-pie" role="alert">{notifError}</div>}
          </>
        )}
      </section>

      {/* Pendiente #102. Vive en Mi Perfil y no en una pantalla aparte a
          propósito: es algo que la persona tiene que poder volver a mirar
          cuando quiera, no un trámite de una sola vez que después desaparece. */}
      <Consentimientos />
      <TarjetaDatosEnElExterior />

      {/* Cómo se entra a esta aplicación, y cómo se sale. Va al final: son cosas de este aparato
          y no del trabajo. */}
      <section className="pwa-card">
        <h2>{t.auth.mi_clave}</h2>
        <Link to="/mi-clave" className="btn btn-full">
          {t.auth.mi_clave_titulo}
        </Link>
        <Link to="/seguridad" className="btn btn-full pwa-card-pie">
          {t.cuenta_segura.titulo}
        </Link>
      </section>

      {/* Las llaves son una copia compartida con la otra aplicación: la tarjeta que las envuelve
          les acomoda el margen del título. */}
      <section className="pwa-card pwa-card-llaves">
        <LlavesDeEsteAparato />
      </section>

      {salir}
    </div>
  );
}

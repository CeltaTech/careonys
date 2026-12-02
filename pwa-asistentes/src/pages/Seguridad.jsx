import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useLocale } from '../i18n/LocaleContext';
import { mensajeDeError } from '../lib/errores';
import { fraseDeEspera } from '../lib/fraseDeEspera';
import { avisar } from '../lib/mensajeEmergente';

// La seguridad de la propia cuenta: verificar el teléfono, cambiarlo y cerrar todas las sesiones.
//
// LA LISTA DE EQUIPOS NO ESTÁ ACÁ. Puede mostrar aparatos de otras personas, así que se ve sólo
// desde el Panel; el backend ni siquiera la manda a esta aplicación.
//
// EL NÚMERO NO LLEGA HASTA ACÁ. El backend contesta si hay uno cargado, si está verificado y si la
// Prestadora tiene por dónde mandar el código.
//
// Cambiar el número y cerrar todas las sesiones piden la contraseña actual: una sesión abierta no
// prueba que quien tiene el teléfono en la mano sea el dueño de la cuenta.

// Qué casillero señala cada motivo con que el backend rechaza un pedido. El texto sale del grupo
// de esta pantalla: el catálogo general dice otra cosa para algunos de estos motivos.
const CAMPO_DEL_MOTIVO = {
  codigo_incorrecto: 'codigo',
  codigo_vencido: 'codigo',
  telefono_invalido: 'telefono',
  clave_actual_incorrecta: null, // depende del formulario: se resuelve al llamar
};

export default function Seguridad() {
  const { t } = useLocale();
  const textos = t.cuenta_segura;
  const { salirTrasCerrarTodas } = useAuth();

  const [datos, setDatos] = useState(null);
  const [errorCarga, setErrorCarga] = useState('');
  const [cargando, setCargando] = useState(false);

  const [hayCodigo, setHayCodigo] = useState(false);
  const [codigo, setCodigo] = useState('');
  const [telefono, setTelefono] = useState('');
  const [claveDelCambio, setClaveDelCambio] = useState('');
  const [claveDelCierre, setClaveDelCierre] = useState('');

  const [errores, setErrores] = useState({});
  const [errorTelefono, setErrorTelefono] = useState('');
  const [errorCierre, setErrorCierre] = useState('');
  const [enCurso, setEnCurso] = useState('');

  const cargar = useCallback(async () => {
    setCargando(true);
    setErrorCarga('');
    try {
      setDatos(await api.cuentaSegura());
    } catch (e) {
      setErrorCarga(mensajeDeError(e, t, 'seguridad'));
    } finally {
      setCargando(false);
    }
  }, [t]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  function limpiar(campo) {
    setErrores((anteriores) => {
      if (!anteriores[campo]) return anteriores;
      const siguientes = { ...anteriores };
      delete siguientes[campo];
      return siguientes;
    });
  }

  function senalar(encontrados) {
    setErrores(encontrados);
    const primero = Object.keys(encontrados)[0];
    if (primero) document.getElementById(`seguridad-${primero}`)?.focus();
    return Boolean(primero);
  }

  // Un rechazo del backend va pegado al casillero que lo causó; si no es de ninguno, arriba de la
  // tarjeta. La espera por demasiados intentos dice cuántos minutos faltan.
  function explicar(e, campoDeLaClave, ponerArriba, donde) {
    const motivo = e?.motivo;
    if (motivo === 'demasiados_intentos' || motivo === 'demasiados_pedidos') {
      ponerArriba(fraseDeEspera(t, e.minutos));
      return;
    }
    if (motivo in CAMPO_DEL_MOTIVO) {
      const campo = CAMPO_DEL_MOTIVO[motivo] ?? campoDeLaClave;
      senalar({ [campo]: textos[motivo] });
      return;
    }
    ponerArriba(mensajeDeError(e, t, donde));
  }

  async function pedirCodigo() {
    setErrorTelefono('');
    setEnCurso('pedir');
    try {
      await api.pedirCodigoAlTelefono();
      setHayCodigo(true);
      avisar(textos.codigo_enviado);
    } catch (e) {
      explicar(e, null, setErrorTelefono, 'pedir código');
    } finally {
      setEnCurso('');
    }
  }

  async function confirmar(evento) {
    evento.preventDefault();
    setErrorTelefono('');
    const escrito = codigo.trim();
    if (senalar(escrito ? {} : { codigo: textos.falta_codigo })) return;

    setEnCurso('confirmar');
    try {
      await api.confirmarTelefono(escrito);
      setCodigo('');
      setHayCodigo(false);
      avisar(textos.telefono_confirmado);
      await cargar();
    } catch (e) {
      explicar(e, null, setErrorTelefono, 'confirmar teléfono');
    } finally {
      setEnCurso('');
    }
  }

  async function cambiar(evento) {
    evento.preventDefault();
    setErrorTelefono('');
    const numero = telefono.trim();
    const encontrados = {};
    if (!numero) encontrados.telefono = textos.falta_telefono;
    if (!claveDelCambio) encontrados.claveDelCambio = textos.falta_clave;
    if (senalar(encontrados)) return;

    setEnCurso('cambiar');
    try {
      await api.cambiarTelefono(claveDelCambio, numero);
      setTelefono('');
      setClaveDelCambio('');
      setCodigo('');
      setHayCodigo(true);
      avisar(textos.codigo_enviado);
      await cargar();
    } catch (e) {
      explicar(e, 'claveDelCambio', setErrorTelefono, 'cambiar teléfono');
    } finally {
      setEnCurso('');
    }
  }

  async function cerrarTodas(evento) {
    evento.preventDefault();
    setErrorCierre('');
    if (senalar(claveDelCierre ? {} : { claveDelCierre: textos.falta_clave })) return;

    setEnCurso('cerrar');
    try {
      await api.cerrarTodasLasSesiones(claveDelCierre);
    } catch (e) {
      explicar(e, 'claveDelCierre', setErrorCierre, 'cerrar sesiones');
      setEnCurso('');
      return;
    }
    // Esta sesión también se cerró: la aplicación vuelve a la entrada.
    await salirTrasCerrarTodas();
  }

  function casillero(nombre, etiqueta, valor, alCambiar, propiedades = {}) {
    const id = `seguridad-${nombre}`;
    return (
      <div className="form-field">
        <label htmlFor={id}>{etiqueta}</label>
        <input
          id={id}
          value={valor}
          onChange={(e) => {
            alCambiar(e.target.value);
            limpiar(nombre);
          }}
          aria-invalid={errores[nombre] ? 'true' : undefined}
          aria-describedby={errores[nombre] ? `${id}-error` : undefined}
          {...propiedades}
        />
        {errores[nombre] && (
          <span className="form-error" id={`${id}-error`} role="alert">{errores[nombre]}</span>
        )}
      </div>
    );
  }

  const ocupado = enCurso !== '';
  const hayVia = Boolean(datos?.viaDeTelefono);
  const insignia = !datos?.telefonoCargado
    ? textos.sin_telefono
    : datos.telefonoVerificado
      ? textos.telefono_verificado
      : textos.telefono_sin_verificar;

  return (
    <>
      <h1>{textos.titulo}</h1>

      {errorCarga && (
        <div className="alert alert-error" role="alert">
          {errorCarga}
          <button type="button" className="btn btn-secondary" onClick={cargar} disabled={cargando}>
            {t.comun.reintentar}
          </button>
        </div>
      )}

      {datos === null && !errorCarga && (
        <div className="estado-cargando" role="status">{t.comun.cargando}</div>
      )}

      {datos && (
        <>
          <section className="pwa-card">
            <h2>{textos.verificacion_titulo}</h2>
            <div className="pwa-card-dato">
              <span className="badge">{insignia}</span>
            </div>

            {errorTelefono && <div className="alert alert-error" role="alert">{errorTelefono}</div>}

            {!hayVia && <div className="estado-vacio" role="status">{textos.sin_via}</div>}

            {hayVia && datos.telefonoCargado && !datos.telefonoVerificado && !hayCodigo && (
              <button type="button" className="btn btn-full pwa-card-pie" onClick={pedirCodigo} disabled={ocupado}>
                {enCurso === 'pedir' ? textos.enviando_codigo : textos.pedir_codigo}
              </button>
            )}

            {hayCodigo && (
              <form onSubmit={confirmar} noValidate>
                {casillero('codigo', textos.codigo, codigo, setCodigo, {
                  inputMode: 'numeric',
                  autoComplete: 'one-time-code',
                })}
                <button type="submit" className="btn btn-primary btn-full" disabled={ocupado}>
                  {enCurso === 'confirmar' ? textos.confirmando : textos.confirmar}
                </button>
              </form>
            )}
          </section>

          {hayVia && (
            <form className="pwa-card" onSubmit={cambiar} noValidate>
              <h2>{textos.cambiar_telefono_titulo}</h2>
              {casillero('telefono', textos.telefono_nuevo, telefono, setTelefono, {
                type: 'tel',
                autoComplete: 'tel',
              })}
              {casillero('claveDelCambio', textos.clave_actual, claveDelCambio, setClaveDelCambio, {
                type: 'password',
                autoComplete: 'current-password',
              })}
              <button type="submit" className="btn btn-primary btn-full btn-abajo" disabled={ocupado}>
                {enCurso === 'cambiar' ? textos.cambiando_telefono : textos.cambiar_telefono}
              </button>
            </form>
          )}

          <form className="pwa-card" onSubmit={cerrarTodas} noValidate>
            <h2>{textos.cerrar_sesiones}</h2>
            {errorCierre && <div className="alert alert-error" role="alert">{errorCierre}</div>}
            {casillero('claveDelCierre', textos.clave_actual, claveDelCierre, setClaveDelCierre, {
              type: 'password',
              autoComplete: 'current-password',
            })}
            <button type="submit" className="btn btn-secondary btn-full btn-abajo" disabled={ocupado}>
              {enCurso === 'cerrar' ? textos.cerrando_sesiones : textos.cerrar_sesiones}
            </button>
          </form>
        </>
      )}
    </>
  );
}

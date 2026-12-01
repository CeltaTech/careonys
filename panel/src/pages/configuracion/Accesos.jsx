import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../context/AuthContext';
import { llamarApiConfiguracion as llamarApi } from '../../lib/apiConfiguracion';
import { IconoInfo } from '../../components/ui/IconoInfo';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { mensajeDeError } from '../../lib/errores';
import { avisar } from '../../lib/mensajeEmergente';
import { con } from '../../lib/textos';
import { MINUTOS_DE_INACTIVIDAD } from '../../lib/cierrePorInactividad';
import { MINUTOS_DE_ACCESO_DE_EMERGENCIA } from '../../lib/duracionDelAccesoDeEmergencia';
import { Desplegable, Interruptor, Numero } from './Interruptor';
import '../../styles/molde-paginas.css';

/* Quién puede hacer qué: los permisos de cada rol, la información de salud y el cierre por
   inactividad. Todo se guarda al tocarlo: no hay botón Guardar. */
export function ConfiguracionAccesos() {
  const { t } = useLocale();
  return (
    <div className="config-grilla">
      <TabPermisos />
      <PoliticaDeVerificacion />
      <section className="config-tarjeta">
        <h2>{t.configuracion.accesos_salud_titulo}</h2>
        <SaludVisibleParaTodos />
        <DuracionDelAccesoDeEmergencia />
      </section>
      <CierrePorInactividad />
    </div>
  );
}

/* Si la información de salud de un Paciente la ve sólo quien lo atiende. La opción se muestra al
   revés de como se guarda: «visible para todos» es la restricción de HCE apagada. Donde el país la
   exige queda fija; eso lo contesta la base, y la base también niega apagarla ahí. */
function SaludVisibleParaTodos() {
  const { t } = useLocale();
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [visible, setVisible] = useState(false);
  const [fija, setFija] = useState(false);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const resultado = await llamarApi('/restriccion-de-hce');
      setVisible(!resultado.rige);
      setFija(resultado.la_exige_el_pais);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  async function guardar(nuevo) {
    await llamarApi('/restriccion-de-hce', { method: 'PATCH', body: JSON.stringify({ rige: !nuevo }) });
    setVisible(nuevo);
  }

  return (
    <EstadoLista estado={estado} error={error} vacio={false} recargar={recargar}>
      <Interruptor
        etiqueta={t.configuracion.salud_visible_para_todos}
        valor={visible}
        guardar={guardar}
        deshabilitado={fija}
      />
    </EstadoLista>
  );
}

// Cuántos minutos queda abierto un acceso de emergencia a la información de salud
// (lib/duracionDelAccesoDeEmergencia.js). El valor de fábrica lo pone la base.
function DuracionDelAccesoDeEmergencia() {
  const { t } = useLocale();
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [minutos, setMinutos] = useState('');
  const [bordes, setBordes] = useState(MINUTOS_DE_ACCESO_DE_EMERGENCIA);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const resultado = await llamarApi('/duracion-del-acceso-de-emergencia');
      setMinutos(resultado.minutos);
      if (resultado.bordes) setBordes(resultado.bordes);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  async function guardar(nuevo) {
    await llamarApi('/duracion-del-acceso-de-emergencia', {
      method: 'PATCH',
      body: JSON.stringify({ minutos: nuevo }),
    });
    setMinutos(nuevo);
  }

  return (
    <EstadoLista estado={estado} error={error} vacio={false} recargar={recargar}>
      <Numero
        etiqueta={t.configuracion.acceso_de_emergencia_minutos}
        nombre="minutos_de_acceso_de_emergencia"
        valor={minutos}
        minimo={bordes.minimo}
        maximo={bordes.maximo}
        guardar={guardar}
      />
    </EstadoLista>
  );
}

// Cuánto queda abierta una sesión del Panel sin nadie delante (lib/cierrePorInactividad.js).
// La ruta pide las dos cosas juntas: cada control manda la suya y la otra tal como está guardada.
function CierrePorInactividad() {
  const { t } = useLocale();
  const { refrescarUsuario } = useAuth();
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [activo, setActivo] = useState(true);
  const [minutos, setMinutos] = useState('');
  const [bordes, setBordes] = useState(MINUTOS_DE_INACTIVIDAD);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const resultado = await llamarApi('/cierre-por-inactividad');
      setActivo(resultado.activo);
      setMinutos(resultado.minutos);
      if (resultado.bordes) setBordes(resultado.bordes);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  async function mandar(cambios) {
    const cuerpo = { activo, minutos: Number(minutos), ...cambios };
    await llamarApi('/cierre-por-inactividad', { method: 'PATCH', body: JSON.stringify(cuerpo) });
    setActivo(cuerpo.activo);
    setMinutos(cuerpo.minutos);
    // La configuración viaja pegada al usuario: sin releerlo, esta misma sesión seguiría
    // contando con la de antes hasta la próxima entrada.
    await refrescarUsuario();
  }

  return (
    <section className="config-tarjeta">
      <h2>{t.configuracion.inactividad_titulo}</h2>
      <EstadoLista estado={estado} error={error} vacio={false} recargar={recargar}>
        <>
          <Interruptor
            etiqueta={t.configuracion.inactividad_activo}
            valor={activo}
            guardar={(nuevo) => mandar({ activo: nuevo })}
          />
          {activo && (
            <Numero
              etiqueta={t.configuracion.inactividad_minutos}
              nombre="cierre_por_inactividad_minutos"
              valor={minutos}
              minimo={bordes.minimo}
              maximo={bordes.maximo}
              guardar={(nuevo) => mandar({ minutos: nuevo })}
            />
          )}
        </>
      </EstadoLista>
    </section>
  );
}

/* Qué hace el alta manual de un Asistente con sus etapas de verificación. */
function PoliticaDeVerificacion() {
  const { t } = useLocale();
  const [politica, setPolitica] = useState('omitir');
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const { politica_verificacion_alta_manual } = await llamarApi('/politica-verificacion');
      setPolitica(politica_verificacion_alta_manual);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  async function guardar(nuevo) {
    await llamarApi('/politica-verificacion', { method: 'PATCH', body: JSON.stringify({ politica: nuevo }) });
    setPolitica(nuevo);
  }

  return (
    <section className="config-tarjeta">
      <h2>{t.configuracion.permisos_verificacion_titulo}</h2>
      <EstadoLista estado={estado} error={error} vacio={false} recargar={recargar}>
        <Desplegable
          etiqueta={t.configuracion.permisos_verificacion_label}
          nombre="politica_verificacion"
          valor={politica}
          guardar={guardar}
          opciones={['omitir', 'pendiente', 'aprobado'].map((valor) => ({
            valor,
            texto: t.configuracion[`permisos_verificacion_${valor}`],
          }))}
        />
      </EstadoLista>
    </section>
  );
}

function TabPermisos() {
  const { t } = useLocale();
  const [permisos, setPermisos] = useState([]);
  const [coordinadores, setCoordinadores] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [guardandoAccion, setGuardandoAccion] = useState(null);
  const [errores, setErrores] = useState({});

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const { permisos: filas, coordinadores: coords } = await llamarApi('/permisos');
      setPermisos(filas);
      setCoordinadores(coords);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  function excepcionDe(fila, coordId) {
    if ((fila.excepciones_permitir || []).includes(coordId)) return 'permitir';
    if ((fila.excepciones_denegar || []).includes(coordId)) return 'denegar';
    return 'general';
  }

  function conExcepcion(fila, coordId, valor) {
    const permitir = (fila.excepciones_permitir || []).filter((id) => id !== coordId);
    const denegar = (fila.excepciones_denegar || []).filter((id) => id !== coordId);
    if (valor === 'permitir') permitir.push(coordId);
    if (valor === 'denegar') denegar.push(coordId);
    return { ...fila, excepciones_permitir: permitir, excepciones_denegar: denegar };
  }

  function reemplazar(nueva) {
    setPermisos((filas) => filas.map((f) => (f.accion === nueva.accion ? nueva : f)));
  }

  // Cada elección se guarda en el momento: la fila cambia en la pantalla, viaja entera y, si la
  // ruta la rechaza, vuelve a como estaba con el error al pie.
  async function guardar(anterior, nueva) {
    reemplazar(nueva);
    setGuardandoAccion(nueva.accion);
    setErrores((e) => ({ ...e, [nueva.accion]: null }));
    try {
      await llamarApi(`/permisos/${nueva.accion}`, {
        method: 'PATCH',
        body: JSON.stringify({
          alcance: nueva.alcance,
          excepciones_permitir: nueva.excepciones_permitir,
          excepciones_denegar: nueva.excepciones_denegar,
        }),
      });
      avisar(t.configuracion.interruptor_guardado);
    } catch (err) {
      reemplazar(anterior);
      setErrores((e) => ({ ...e, [nueva.accion]: mensajeDeError(err, t) || t.configuracion.interruptor_no_guardado }));
    } finally {
      setGuardandoAccion(null);
    }
  }

  return (
    <section className="config-tarjeta config-ancho">
      <h2>{t.configuracion.permisos_titulo}</h2>
      <EstadoLista estado={estado} error={error} vacio={false} recargar={recargar}>
        <table className="panel-tabla">
          <thead>
            <tr>
              <th>{t.configuracion.permisos_col_accion}</th>
              <th>{t.configuracion.permisos_col_alcance}</th>
            </tr>
          </thead>
          <tbody>
            {permisos.map((fila) => {
              const nombreAccion = t.configuracion[`permisos_accion_${fila.accion}`];
              const guardando = guardandoAccion === fila.accion;
              return (
                <tr key={fila.accion}>
                  <td>
                    <b>{nombreAccion}</b>
                    <IconoInfo
                      texto={t.configuracion[`permisos_incluye_${fila.accion}`]}
                      etiqueta={t.configuracion.permisos_que_incluye}
                    />
                  </td>
                  <td>
                    <select
                      value={fila.alcance}
                      disabled={guardando}
                      onChange={(e) => guardar(fila, { ...fila, alcance: e.target.value })}
                      aria-label={con(t.comun.campo_de_fila, { campo: t.configuracion.permisos_col_alcance, nombre: nombreAccion })}
                    >
                      <option value="solo_admin">{t.configuracion.permisos_alcance_solo_admin}</option>
                      <option value="admin_y_coordinador">{t.configuracion.permisos_alcance_admin_y_coordinador}</option>
                    </select>
                    {coordinadores.length > 0 && (
                      <div className="panel-permisos-excepciones">
                        <span>{t.configuracion.permisos_excepciones_titulo}</span>
                        {coordinadores.map((c) => (
                          <label key={c.id} className="panel-permisos-excepcion-fila">
                            {c.nombre}
                            <select
                              value={excepcionDe(fila, c.id)}
                              disabled={guardando}
                              onChange={(e) => guardar(fila, conExcepcion(fila, c.id, e.target.value))}
                            >
                              <option value="general">{t.configuracion.permisos_excepcion_general}</option>
                              <option value="permitir">{t.configuracion.permisos_excepcion_permitir}</option>
                              <option value="denegar">{t.configuracion.permisos_excepcion_denegar}</option>
                            </select>
                          </label>
                        ))}
                      </div>
                    )}
                    {errores[fila.accion] && (
                      <p className="config-fila-error" role="alert">{errores[fila.accion]}</p>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </EstadoLista>
    </section>
  );
}

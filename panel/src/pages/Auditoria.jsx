import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLocale } from '../i18n/LocaleContext';
import { Cabecera } from '../components/ui/Cabecera';
import { supabase } from '../lib/supabaseClient';
import { EstadoLista } from '../components/layout/EstadoLista';
import { mensajeDeError, errorDeLaRespuesta } from '../lib/errores';
import { nombreDeLaAccion, queCambio } from '../lib/registroDeActividad';
import { Alert } from '../components/ui/Alert';
import { Button } from '../components/ui/Button';
import { armarCsv, bajarCsv } from '../lib/exportarCsv';
import { encabezadosDelRegistroDeAccesos, renglonDelRegistroDeAccesos } from '../lib/planillaDelRegistroDeAccesos';
import { RevisionDelRegistro } from './auditoria/RevisionDelRegistro';
import { AccesosDeEmergencia } from './auditoria/AccesosDeEmergencia';
import { PedidosDeDerechos } from './auditoria/PedidosDeDerechos';
import { IncidentesDeSeguridad } from './auditoria/IncidentesDeSeguridad';
import { ConservacionDeDatos } from './auditoria/ConservacionDeDatos';
import '../styles/molde-paginas.css';
import './tarjetas.css';
import './administracion.css';
import { fechaYHoraDelMomento } from '../lib/horarios';

const API_URL = import.meta.env.VITE_API_URL;

// La operación guardada en el registro, dicha como alta, cambio o baja.
const CLASE_DEL_CAMBIO = { INSERT: 'alta', POST: 'alta', UPDATE: 'cambio', PUT: 'cambio', PATCH: 'cambio', DELETE: 'baja' };

async function llamarApi(path) {
  const { data } = await supabase.auth.getSession();
  const respuesta = await fetch(`${API_URL}/api/panel${path}`, {
    headers: { Authorization: `Bearer ${data.session?.access_token}` },
  });
  const resultado = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) throw errorDeLaRespuesta(respuesta, resultado);
  return resultado;
}

// El año del registro de accesos a la información de salud que se va a borrar por vencimiento,
// con la descarga para guardarlo afuera si la Prestadora quiere. El backend sólo contesta desde el
// preaviso por correo hasta el borrado; fuera de ese tramo, mientras carga o si no pudo preguntar, no se
// muestra nada, porque la franja es un aviso y no frena ningún trabajo.
function RegistroDeAccesosPorBorrar() {
  const { t, locale } = useLocale();
  const [porBorrar, setPorBorrar] = useState(null);
  const [bajando, setBajando] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let vigente = true;
    llamarApi('/auditoria/registro-de-accesos-por-borrar')
      .then((r) => { if (vigente && r.anio) setPorBorrar(r); })
      .catch(() => {});
    return () => { vigente = false; };
  }, []);

  if (!porBorrar) return null;
  const anio = String(porBorrar.anio);
  const fecha = new Date(`${porBorrar.se_borra_el}T12:00:00`).toLocaleDateString(locale);

  async function bajar() {
    setBajando(true);
    setError(null);
    try {
      const { accesos } = await llamarApi('/auditoria/registro-de-accesos-por-borrar/renglones');
      const filas = (accesos ?? []).map((a) => renglonDelRegistroDeAccesos(a, t, locale));
      bajarCsv(`${t.auditoria.por_borrar_archivo.replace('{{anio}}', anio)}.csv`, armarCsv(encabezadosDelRegistroDeAccesos(t), filas));
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setBajando(false);
    }
  }

  return (
    <>
      <Alert variant="warning">
        {t.auditoria.por_borrar_aviso.replace('{{anio}}', anio).replace('{{fecha}}', fecha)}{' '}
        <Button variant="secondary" onClick={bajar} disabled={bajando}>
          {t.auditoria.por_borrar_descargar.replace('{{anio}}', anio)}
        </Button>
      </Alert>
      {error && <Alert variant="error">{error}</Alert>}
    </>
  );
}

// Las pestañas de la página, en el orden en que se muestran. La elegida viaja en la dirección
// (`?pestania=`), para que un enlace o el botón de volver abran la misma.
export const PESTANIAS_DE_AUDITORIA = [
  'registro',
  'revision',
  'accesos_de_emergencia',
  'pedidos_de_derechos',
  'incidentes_de_seguridad',
  'conservacion_de_datos',
];

export function pestaniaDeAuditoria(valor) {
  return PESTANIAS_DE_AUDITORIA.includes(valor) ? valor : PESTANIAS_DE_AUDITORIA[0];
}

export function Auditoria() {
  const { t } = useLocale();
  const [parametros, setParametros] = useSearchParams();
  const pestania = pestaniaDeAuditoria(parametros.get('pestania'));

  function elegir(otra) {
    setParametros((actuales) => {
      const nuevos = new URLSearchParams(actuales);
      if (otra === PESTANIAS_DE_AUDITORIA[0]) nuevos.delete('pestania');
      else nuevos.set('pestania', otra);
      return nuevos;
    });
  }

  return (
    <div>
      <Cabecera titulo={t.auditoria.titulo} />

      <div className="molde-pila">
        <section className="panel-tarjeta">
          <div className="panel-tabs" role="tablist">
            {PESTANIAS_DE_AUDITORIA.map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={pestania === id}
                className={`panel-tab ${pestania === id ? 'panel-tab-activo' : ''}`}
                onClick={() => elegir(id)}
              >
                {t.auditoria[`pestania_${id}`]}
              </button>
            ))}
          </div>
        </section>

        {pestania === 'registro' && <RegistroDeAuditoria />}
        {pestania === 'revision' && <RevisionDelRegistro />}
        {pestania === 'accesos_de_emergencia' && <AccesosDeEmergencia />}
        {pestania === 'pedidos_de_derechos' && <PedidosDeDerechos />}
        {pestania === 'incidentes_de_seguridad' && <IncidentesDeSeguridad />}
        {pestania === 'conservacion_de_datos' && <ConservacionDeDatos />}
      </div>
    </div>
  );
}

// Lectura del registro de los accesos (auditoria_de_accesos) y del registro de actividad de la
// Prestadora. El alcance lo decide el backend, no esta pantalla: se ve el registro de una sola
// Organización. El porqué está escrito en `backend/src/routes/panelAuditoria.js`, que es donde
// vive el filtro.
function RegistroDeAuditoria() {
  const { t, locale } = useLocale();
  const [eventos, setEventos] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [actividad, setActividad] = useState([]);
  const [estadoActividad, setEstadoActividad] = useState('cargando');
  const [errorActividad, setErrorActividad] = useState(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const { eventos: filas } = await llamarApi('/auditoria');
      setEventos(filas);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  const recargarActividad = useCallback(async () => {
    setEstadoActividad('cargando');
    setErrorActividad(null);
    try {
      const { actividad: filas } = await llamarApi('/auditoria/actividad');
      setActividad(filas);
      setEstadoActividad('listo');
    } catch (err) {
      setErrorActividad(mensajeDeError(err, t));
      setEstadoActividad('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
    recargarActividad();
  }, [recargar, recargarActividad]);

  function descripcionEvento(evento) {
    if (evento.tipo_evento === 'login') return t.auditoria.evento_login;
    if (evento.tipo_evento === 'renovacion') return t.auditoria.evento_renovacion;
    if (evento.tipo_evento === 'logout') {
      const motivo = evento.detalle?.motivo;
      if (motivo === 'tope_60min') return t.auditoria.evento_logout_tope;
      if (motivo === 'inactividad_5min') return t.auditoria.evento_logout_inactividad;
      return t.auditoria.evento_logout_manual;
    }
    // Un cambio de datos se dice por la clase de cambio. El nombre interno de la tabla o de la
    // dirección no se muestra: no es texto para quien lee el registro.
    const clase = CLASE_DEL_CAMBIO[String(evento.operacion ?? evento.detalle?.metodo ?? '').toUpperCase()];
    return clase ? `${t.auditoria.evento_mutacion} · ${t.decisiones[`operacion_${clase}`]}` : t.auditoria.evento_mutacion;
  }

  return (
    <>
      <RegistroDeAccesosPorBorrar />
      <section className="panel-tarjeta">
        <div className="panel-tarjeta-titulo">
          <h2>{t.auditoria.titulo}</h2>
          {estado === 'listo' && <span className="panel-mini">{eventos.length}</span>}
        </div>
        <EstadoLista
          estado={estado}
          error={error}
          vacio={estado === 'listo' && eventos.length === 0}
          recargar={recargar}
        >
          <table className="panel-tabla adm-tabla">
            <thead>
              <tr>
                <th>{t.auditoria.col_fecha}</th>
                <th>{t.auditoria.col_admin}</th>
                <th>{t.auditoria.col_prestadora}</th>
                <th>{t.auditoria.col_evento}</th>
              </tr>
            </thead>
            <tbody>
              {eventos.map((evento) => (
                <tr key={evento.id}>
                  <td className="panel-mini">{fechaYHoraDelMomento(evento.created_at, locale)}</td>
                  <td><b>{evento.usuarios?.nombre || '—'}</b></td>
                  <td>{evento.prestadoras?.nombre_fantasia || '—'}</td>
                  <td>{descripcionEvento(evento)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </EstadoLista>
      </section>

      <section className="panel-tarjeta">
        <div className="panel-tarjeta-titulo">
          <h2>{t.auditoria.actividad_titulo}</h2>
          {estadoActividad === 'listo' && <span className="panel-mini">{actividad.length}</span>}
        </div>
        <EstadoLista
          estado={estadoActividad}
          error={errorActividad}
          vacio={estadoActividad === 'listo' && actividad.length === 0}
          recargar={recargarActividad}
        >
          <table className="panel-tabla adm-tabla">
            <thead>
              <tr>
                <th>{t.auditoria.col_fecha}</th>
                <th>{t.auditoria.col_admin}</th>
                <th>{t.auditoria.col_accion}</th>
                <th>{t.auditoria.col_que_cambio}</th>
              </tr>
            </thead>
            <tbody>
              {actividad.map((fila) => (
                <tr key={fila.id}>
                  <td className="panel-mini">{fechaYHoraDelMomento(fila.created_at, locale)}</td>
                  <td><b>{fila.usuarios?.nombre || (fila.usuario_id ? '—' : t.clientes.accesos_salud.sistema)}</b></td>
                  <td>{nombreDeLaAccion(fila, t)}</td>
                  <td>{queCambio(fila, t)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </EstadoLista>
      </section>
    </>
  );
}

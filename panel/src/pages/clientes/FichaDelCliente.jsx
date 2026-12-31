import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { traducirValor } from '../../i18n/valores';
import { claseBadge } from '../../lib/tonos';
import { fechaVisible } from '../../lib/fechaVisible';
import { useVistaRecordada } from '../../hooks/useVistaRecordada';
import { useAuth } from '../../context/AuthContext';
import { usePermisos } from '../../context/PermisosContext';
import { useConfirmarDestructivo } from '../../context/ConfirmacionContext';
import { esAdminOSuperior } from '../../lib/roles';
import { linkWhatsapp } from '../../lib/telefono';
import { supabase } from '../../lib/supabaseClient';
import { Button } from '../../components/ui/Button';
import { propsDelRenglonQueActua } from '../../lib/filaQueAbre';
import { Alert } from '../../components/ui/Alert';
import { PrestacionesPaciente } from './PrestacionesPaciente';
import { EditarPacienteModal } from './EditarPacienteModal';
import { NuevoPacienteModal } from './NuevoPacienteModal';
import { SignosVitalesPaciente } from './SignosVitalesPaciente';
import { DatosEnElExteriorPaciente, useSeExigeDatosEnElExterior } from './DatosEnElExteriorPaciente';
import { DomiciliosTemporalesPaciente } from './DomiciliosTemporalesPaciente';
import { AgregarPersonaAutorizadaModal } from './AgregarPersonaAutorizadaModal';
import { ContactosDeEmergencia } from './ContactosDeEmergencia';
import { AccesosALaInformacionDeSalud } from './AccesosALaInformacionDeSalud';
import { BloqueDeAntecedentes } from '../../components/antecedentes/BloqueDeAntecedentes';
import {
  AlertasDelCliente,
  TurnosGuardiaActivosDelCliente,
  ReportesDelCliente,
} from './TurnosGuardiaReportesYAlertas';
import {
  AccesosDePersonasAutorizadasModal,
  DocumentoDeLaInstruccion,
  RegistrarDocumentoFirmadoModal,
} from './AccesosDePersonasAutorizadasModal';
import { mensajeDeError, errorDeLaRespuesta } from '../../lib/errores';
import { llamarApiPanel } from '../../lib/apiPanel';
import { con } from '../../lib/textos';
import { FICHA_COMPLETA, conSusFichas } from '../../lib/fichaDelPaciente';
import { nombresDeClientes } from '../../lib/nombresDeClientes';
import { informacionDeSalud } from '../../lib/informacionDeSalud';
import { abrirAccesoDeEmergencia, pacientesSinAlcance } from '../../lib/accesoDeEmergencia';
import { horaDelMomento } from '../../lib/horarios';
import { palabrasDelDomicilio } from '../../lib/partesDeDomicilio';
import '../../styles/molde-paginas.css';
import '../tarjetas.css';
import '../listadosMaqueta.css';

const API_URL = import.meta.env.VITE_API_URL;

/* Qué ve, en una línea, cada Persona autorizada.
   ==========================================================================

   La tabla no tiene lugar para once casillas por renglón, y tampoco hace falta: lo que la
   Prestadora necesita de un vistazo es si esa persona ve todo, no ve nada, o ve una parte. El
   detalle está a un clic, en la ventana de accesos.

   Se cuenta sobre lo que manda el backend y no sobre una lista escrita acá, así que una casilla
   nueva del catálogo cambia sola el «7 de 11» sin tocar esta pantalla. */
function resumenDeAccesos(accesos, t) {
  const total = accesos?.length ?? 0;
  // Todavía no llegó el detalle: mejor un guion que un «0 de 0», que se leería como «no ve
  // nada» justo cuando lo que pasa es que no se sabe.
  if (!total) return '—';

  const permitidos = accesos.filter((acceso) => acceso.permitido).length;
  if (permitidos === total) return t.clientes.personas_autorizadas.accesos_todo;
  if (permitidos === 0) return t.clientes.personas_autorizadas.accesos_ninguno;
  return con(t.clientes.personas_autorizadas.accesos_parcial, { n: permitidos, total });
}

/* La ficha de un Cliente, a la derecha de la lista de Clientes: arriba sus datos, en el centro sus
   pestañas y al costado lo que tiene relacionado. */
export function FichaDelCliente({ id, onCerrar }) {
  const { t, locale } = useLocale();
  const { usuario } = useAuth();
  const { puede } = usePermisos();
  const confirmarDestructivo = useConfirmarDestructivo();
  const esAdmin = esAdminOSuperior(usuario?.rol);
  const puedeEditarCliente = esAdmin || puede('editar_datos_cliente');
  const puedeEditarPaciente = esAdmin || puede('editar_datos_paciente');
  // Leer no es escribir: el estado del Pagador lo ve quien edita el Cliente, porque saber si firmó
  // hace falta para trabajar. Hacerlo firmar pide su propio permiso, que nace reservado al Admin.
  const puedeRegistrarConsentimiento = esAdmin || puede('registrar_consentimiento_pagador');
  // Los Antecedentes del Cliente son facturas, cobros y deudas de antes: los ve quien ve la
  // facturación. El backend lo vuelve a decidir; esto es no pedir lo que va a contestar que no.
  const puedeVerAntecedentesDelCliente = esAdmin || puede('ver_facturacion_cliente');
  const [cliente, setCliente] = useState(null);
  // Los Servicios de este Cliente, para llegar a cada uno desde la ficha.
  const [serviciosDelCliente, setServiciosDelCliente] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [pacienteSeleccionado, setPacienteSeleccionado] = useState(null);
  const [pacienteParaVitales, setPacienteParaVitales] = useState(null);
  const seExigeDatosEnElExterior = useSeExigeDatosEnElExterior();
  const [pacienteParaDomicilios, setPacienteParaDomicilios] = useState(null);
  const [pacienteAEditar, setPacienteAEditar] = useState(null);
  const [mostrarNuevoPaciente, setMostrarNuevoPaciente] = useState(false);
  const [personas_autorizadas, setPersonasAutorizadas] = useState(null);
  const [estadoPersonasAutorizadas, setEstadoPersonasAutorizadas] = useState('cargando');
  const [errorPersonasAutorizadas, setErrorPersonasAutorizadas] = useState(null);
  const [instruccionPendiente, setInstruccionPendiente] = useState(null);
  const [mostrarAgregarPersonaAutorizada, setMostrarAgregarPersonaAutorizada] = useState(false);
  // Guarda a quién se estaba mirando al abrir la ventana de accesos, para que esa persona
  // quede a la vista. `null` es la ventana cerrada.
  const [accesosDe, setAccesosDe] = useState(null);
  const [documentoAVer, setDocumentoAVer] = useState(null);
  const [documentoAConfirmar, setDocumentoAConfirmar] = useState(null);
  const [quitandoUsuarioId, setQuitandoUsuarioId] = useState(null);
  // Los Pacientes cuya información de salud la sesión no alcanza, el acceso de emergencia que se
  // abrió (hasta cuándo vale) y a qué Paciente se le está abriendo ahora.
  const [sinAlcance, setSinAlcance] = useState(() => new Set());
  const [accesoDeEmergencia, setAccesoDeEmergencia] = useState(null);
  const [abriendoAcceso, setAbriendoAcceso] = useState(null);
  const [errorDeAcceso, setErrorDeAcceso] = useState(null);
  // La pestaña que la persona dejó abierta vuelve la próxima vez. Quien llega desde un documento
  // pendiente de la Situación operativa, o desde otra ficha, entra en la solapa que se pidió.
  const location = useLocation();
  const { f: vista, set: ponerVista } = useVistaRecordada('clientes-ficha', { solapa: 'pacientes' });
  const solapaPedida = location.state?.solapa;
  useEffect(() => {
    if (solapaPedida) ponerVista('solapa', solapaPedida);
  }, [location.key, solapaPedida, ponerVista]);
  const setTab = useCallback((solapa) => ponerVista('solapa', solapa), [ponerVista]);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    const { data, error: errorConsulta } = await supabase
      .from('clientes')
      .select(
        `id, prestadora_id, created_at, pacientes(*, ${FICHA_COMPLETA}), ` +
          // Los datos de contacto son los de quien contrata, en Contactos, y se corrigen allá.
          'personas!clientes_contratante_de_la_misma_prestadora(nombre_visible, email, lugares!personas_lugar_fkey(nombre), ' +
          'telefonos_de_la_persona!el_telefono_es_de_una_persona_de_esta_prestadora(telefono))',
      )
      .eq('id', id)
      .single();

    if (errorConsulta) {
      setError(errorConsulta.code === 'PGRST116' ? null : mensajeDeError(errorConsulta, t));
      setEstado(errorConsulta.code === 'PGRST116' ? 'no_encontrado' : 'error');
      return;
    }

    // La información de salud no viaja pegada a la consulta: se pide aparte, por la ruta que anota
    // a qué Pacientes alcanzó.
    const ids = (data.pacientes ?? []).map((p) => p.id);
    let saludPorPaciente = new Map();
    if (ids.length) {
      const { data: salud, error: errorSalud } = await informacionDeSalud
        .from('informacion_de_salud_del_paciente')
        .select('paciente_id, patologias, nivel_complejidad')
        .in('paciente_id', ids);
      if (errorSalud) {
        setError(mensajeDeError(errorSalud, t));
        setEstado('error');
        return;
      }
      saludPorPaciente = new Map((salud ?? []).map((s) => [s.paciente_id, s]));
    }
    const { data: servicios, error: errorServicios } = await supabase
      .from('servicios')
      .select('id, etiqueta, estado')
      .eq('cliente_id', id)
      .order('created_at', { ascending: false });
    if (errorServicios) {
      setError(mensajeDeError(errorServicios, t));
      setEstado('error');
      return;
    }
    const { nombres, error: errorNombres } = await nombresDeClientes(supabase, [id]);
    if (errorNombres) {
      setError(mensajeDeError(errorNombres, t));
      setEstado('error');
      return;
    }
    setServiciosDelCliente(servicios ?? []);

    const pacientes = (data.pacientes ?? []).map((p) => ({ ...p, salud: saludPorPaciente.get(p.id) ?? null }));
    setSinAlcance(await pacientesSinAlcance(ids.filter((pid) => !saludPorPaciente.has(pid))));

    setCliente({ ...data, nombre: nombres.get(id) ?? null, pacientes: conSusFichas(pacientes, palabrasDelDomicilio(t)) });
    setEstado('listo');
  }, [id, t]);

  const recargarPersonasAutorizadas = useCallback(async () => {
    setEstadoPersonasAutorizadas('cargando');
    setErrorPersonasAutorizadas(null);
    try {
      // Por el único camino del Panel hacia el backend: es el que hace viajar el número de la
      // respuesta adentro del error, y sin ese número todo falla igual —una sesión vencida se
      // vería como «ocurrió un error»—.
      const resultado = await llamarApiPanel(`/cuentas/cliente/${id}/personas_autorizadas`);
      const miembros = resultado.miembros ?? [];
      setPersonasAutorizadas(miembros);
      setInstruccionPendiente(resultado.instruccionPendiente ?? null);
      setEstadoPersonasAutorizadas(miembros.length ? 'listo' : 'vacio');
    } catch (err) {
      setErrorPersonasAutorizadas(mensajeDeError(err, t));
      setEstadoPersonasAutorizadas('error');
    }
  }, [id, t]);

  useEffect(() => {
    recargar();
    recargarPersonasAutorizadas();
  }, [recargar, recargarPersonasAutorizadas]);

  async function quitarPersonaAutorizada(usuarioId) {
    // La cuenta de la persona no se borra: se desactiva, y guarda el motivo.
    const motivo = await confirmarDestructivo({ texto: t.clientes.personas_autorizadas.quitar_confirmacion, motivo: true });
    if (!motivo) return;
    setQuitandoUsuarioId(usuarioId);
    try {
      const { data } = await supabase.auth.getSession();
      const respuesta = await fetch(`${API_URL}/api/panel/cuentas/cliente/${id}/personas_autorizadas/${usuarioId}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token}` },
        body: JSON.stringify({ motivo }),
      });
      const resultado = await respuesta.json().catch(() => ({}));
      if (!respuesta.ok) throw errorDeLaRespuesta(respuesta, resultado);
      recargarPersonasAutorizadas();
    } catch (err) {
      setErrorPersonasAutorizadas(mensajeDeError(err, t));
    } finally {
      setQuitandoUsuarioId(null);
    }
  }

  // El «break the glass»: el motivo se pide en la ventana, la base abre el acceso y deja la
  // constancia, y la información se pone en la fila sin recargar la página.
  async function abrirAcceso(paciente) {
    const motivo = await confirmarDestructivo({
      texto: t.clientes.acceso_de_emergencia_confirmacion,
      confirmar: t.clientes.acceso_de_emergencia,
      motivo: true,
    });
    if (!motivo) return;
    setAbriendoAcceso(paciente.id);
    setErrorDeAcceso(null);
    try {
      const { hasta, salud } = await abrirAccesoDeEmergencia(paciente.id, motivo);
      setCliente((actual) => ({
        ...actual,
        pacientes: actual.pacientes.map((p) => (p.id === paciente.id && salud ? { ...p, ...salud } : p)),
      }));
      setSinAlcance((actuales) => {
        const quedan = new Set(actuales);
        quedan.delete(paciente.id);
        return quedan;
      });
      setAccesoDeEmergencia({ hasta });
    } catch (err) {
      setErrorDeAcceso(mensajeDeError(err, t));
    } finally {
      setAbriendoAcceso(null);
    }
  }

  if (estado === 'cargando') {
    return (
      <section className="panel-tarjeta lista-ficha-ficha">
        <p className="estado-cargando">{t.comun.cargando}</p>
      </section>
    );
  }
  if (estado === 'no_encontrado' || estado === 'error') {
    return (
      <section className="panel-tarjeta lista-ficha-ficha">
        <div className="ficha-cabecera">
          <Button variant="secondary" onClick={onCerrar}>
            {t.clientes.volver_a_clientes}
          </Button>
        </div>
        {estado === 'no_encontrado' ? (
          <Alert variant="error">{t.comun.no_encontrado}</Alert>
        ) : (
          <Alert variant="error">
            {error || t.comun.error_generico}{' '}
            <Button variant="secondary" onClick={() => recargar()}>{t.comun.reintentar}</Button>
          </Alert>
        )}
      </section>
    );
  }

  // Una pestaña por sección, con el mismo texto que antes llevaba el título de cada una.
  const pestanas = [
    ['pacientes', t.clientes.pacientes],
    ['personas_autorizadas', t.clientes.personas_autorizadas.titulo],
    ['contactos_de_emergencia', t.clientes.contactos_de_emergencia.titulo],
    ['turnos_guardia', t.clientes.turnos_guardia_activos],
    ['reportes', t.clientes.historial_reportes],
    ['alertas', t.clientes.alertas_activas],
    ...(esAdmin ? [['accesos_salud', t.clientes.accesos_salud.titulo]] : []),
  ];
  // Una pestaña recordada que esta persona ya no puede ver vuelve a Pacientes.
  const tab = pestanas.some(([tabId]) => tabId === vista.solapa) ? vista.solapa : 'pacientes';
  const d = t.servicios.detalle;
  const pacientesVigentes = (cliente.pacientes ?? []).filter((p) => !p.deleted_at);

  // La línea de datos de la Ficha del cliente, con lo que dicen los datos de quien contrata.
  const persona = cliente.personas;
  const telefono = persona?.telefonos_de_la_persona?.[0]?.telefono;
  const datosDeLaFichaDelCliente = [
    persona?.lugares?.nombre,
    telefono,
    persona?.email,
    `${t.clientes.col_fecha_alta}: ${fechaVisible(cliente.created_at, locale)}`,
  ].filter(Boolean);

  return (
    <section className="panel-tarjeta lista-ficha-ficha">
      <div className="ficha-cabecera">
        <div className="ficha-cabecera-titulo">
          <h2>{cliente.nombre || '—'}</h2>
          <span className="panel-mini">
            {datosDeLaFichaDelCliente.join(' · ')}
            {telefono && (
              <>
                {' · '}
                <a className="panel-enlace" href={linkWhatsapp(telefono)} target="_blank" rel="noreferrer">
                  {t.clientes.abrir_whatsapp}
                </a>
              </>
            )}
          </span>
        </div>
        <div className="ficha-cabecera-acciones">
          <Button variant="secondary" onClick={onCerrar}>
            {t.clientes.volver_a_clientes}
          </Button>
        </div>
      </div>

      <div className="ficha-cuerpo">
      <div className="ficha-principal molde-pila">
        <div>
          <div className="panel-tabs" role="tablist">
            {pestanas.map(([tabId, titulo]) => (
              <button
                key={tabId}
                type="button"
                role="tab"
                aria-selected={tab === tabId}
                className={`panel-tab ${tab === tabId ? 'panel-tab-activo' : ''}`}
                onClick={() => setTab(tabId)}
              >
                {titulo}
              </button>
            ))}
          </div>
        </div>

        {tab === 'pacientes' && (
          <section className="panel-tarjeta tarjeta-desplazable">
            <div className="panel-tarjeta-titulo">
              <h2>{t.clientes.pacientes}</h2>
              {puedeEditarPaciente && (
                <Button variant="secondary" onClick={() => setMostrarNuevoPaciente(true)}>
                  {t.clientes.agregar_paciente}
                </Button>
              )}
            </div>
            {accesoDeEmergencia && (
              <Alert variant="warning">
                {t.clientes.acceso_de_emergencia_vence.replace('{{hora}}', horaDelMomento(accesoDeEmergencia.hasta, locale))}
              </Alert>
            )}
            {errorDeAcceso && <Alert variant="error">{errorDeAcceso}</Alert>}
            {cliente.pacientes?.length ? (
              <table className="panel-tabla">
                <thead>
                  <tr>
                    <th>{t.clientes.col_nombre}</th>
                    <th>{t.clientes.fecha_nacimiento}</th>
                    <th>{t.clientes.nivel_complejidad}</th>
                    <th>{t.clientes.domicilio}</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {cliente.pacientes.map((p) => (
                    <tr key={p.id} {...propsDelRenglonQueActua(puedeEditarPaciente ? () => setPacienteAEditar(p) : null, '')}>
                      <td><b>{p.nombre}</b></td>
                      <td>{p.fecha_nacimiento ? fechaVisible(p.fecha_nacimiento, locale) : '—'}</td>
                      <td>
                        {sinAlcance.has(p.id) ? (
                          <Button variant="secondary" onClick={() => abrirAcceso(p)} disabled={abriendoAcceso !== null}>
                            {t.clientes.acceso_de_emergencia}
                          </Button>
                        ) : (
                          t.clientes.niveles_complejidad[p.nivel_complejidad] || '—'
                        )}
                      </td>
                      <td>{p.domicilio || '—'}</td>
                      <td>
                        <Button variant="secondary" onClick={() => setPacienteSeleccionado(p)}>
                          {t.prestaciones.titulo}
                        </Button>{' '}
                        <Button variant="secondary" onClick={() => setPacienteParaVitales(p)}>
                          {t.vitales_autorizacion.titulo}
                        </Button>{' '}
                        {seExigeDatosEnElExterior && (
                          <>
                            <DatosEnElExteriorPaciente paciente={p} />{' '}
                          </>
                        )}
                        <Button variant="secondary" onClick={() => setPacienteParaDomicilios(p)}>
                          {t.domicilios_temporales.titulo}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="molde-vacio">{t.clientes.sin_pacientes}</p>
            )}
          </section>
        )}

        {/* Lo que trajo la importación de antes del sistema. Cada bloque aparece sólo si hay algo. */}
        {tab === 'pacientes' && (cliente.pacientes ?? []).map((p) => (
          <BloqueDeAntecedentes
            key={p.id}
            sujeto="paciente"
            id={p.id}
            titulo={con(t.antecedentes.historia_anterior_de, { nombre: p.nombre || '—' })}
          />
        ))}
        {tab === 'pacientes' && puedeVerAntecedentesDelCliente && (
          <BloqueDeAntecedentes sujeto="cliente" id={cliente.id} titulo={t.antecedentes.antecedentes_del_cliente} />
        )}

        {tab === 'personas_autorizadas' && (
          <>
            {/* La instrucción cargada y todavía sin firmar: los dos caminos de cierre —imprimir el
                documento, o registrar que ya volvió firmado—, que son lo único que queda por hacer. La
                anuncia la Situación operativa, así que acá no lleva texto. */}
            {instruccionPendiente && (
              <div className="molde-acciones">
                <Button variant="secondary" onClick={() => setDocumentoAVer(instruccionPendiente)}>
                  {t.clientes.personas_autorizadas.ver_documento}
                </Button>
                {puedeEditarCliente && (
                  <Button onClick={() => setDocumentoAConfirmar(instruccionPendiente)}>
                    {t.clientes.personas_autorizadas.registrar_documento}
                  </Button>
                )}
              </div>
            )}
            <section className="panel-tarjeta tarjeta-desplazable">
            <div className="panel-tarjeta-titulo">
              <h2>{t.clientes.personas_autorizadas.titulo}</h2>
              {puedeEditarCliente && (
                <Button variant="secondary" onClick={() => setMostrarAgregarPersonaAutorizada(true)}>
                  {t.clientes.personas_autorizadas.agregar}
                </Button>
              )}
            </div>

            {estadoPersonasAutorizadas === 'cargando' && <p className="molde-vacio">{t.comun.cargando}</p>}
            {estadoPersonasAutorizadas === 'error' && <p className="molde-vacio">{errorPersonasAutorizadas || t.comun.error_generico}</p>}
            {estadoPersonasAutorizadas === 'vacio' && <p className="molde-vacio">{t.clientes.personas_autorizadas.sin_miembros}</p>}
            {estadoPersonasAutorizadas === 'listo' && (
              <table className="panel-tabla">
                <thead>
                  <tr>
                    <th>{t.clientes.personas_autorizadas.col_nombre}</th>
                    <th>{t.clientes.personas_autorizadas.col_email}</th>
                    <th>{t.clientes.personas_autorizadas.col_que_ve}</th>
                    {puedeEditarCliente && <th></th>}
                  </tr>
                </thead>
                <tbody>
                  {personas_autorizadas.map((m) => (
                    <tr key={m.usuarioId} {...propsDelRenglonQueActua(() => setAccesosDe(m.usuarioId), '')}>
                      <td><b>{m.nombre || '—'}</b></td>
                      <td>{m.email || '—'}</td>
                      <td>{resumenDeAccesos(m.accesos, t)}</td>
                      {puedeEditarCliente && (
                        <td>
                          <Button
                            variant="secondary"
                            onClick={() => quitarPersonaAutorizada(m.usuarioId)}
                            disabled={quitandoUsuarioId === m.usuarioId}
                          >
                            {t.clientes.personas_autorizadas.quitar}
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {errorPersonasAutorizadas && estadoPersonasAutorizadas === 'listo' && <Alert variant="error">{errorPersonasAutorizadas}</Alert>}
            </section>
          </>
        )}

        {/* Las tres secciones traen sus propios datos y manejan sus propios cuatro estados; viven
            en `TurnosGuardiaReportesYAlertas.jsx` y hacen las mismas preguntas que las pantallas de
            Guardias, Reportes y Alertas, acotadas a los Pacientes de este Cliente. */}
        {tab === 'contactos_de_emergencia' && <ContactosDeEmergencia clienteId={cliente.id} puedeEditar={puedeEditarCliente} />}
        {tab === 'turnos_guardia' && <TurnosGuardiaActivosDelCliente pacientes={cliente.pacientes} />}
        {tab === 'reportes' && <ReportesDelCliente pacientes={cliente.pacientes} />}
        {tab === 'alertas' && <AlertasDelCliente pacientes={cliente.pacientes} />}
        {tab === 'accesos_salud' && esAdmin && <AccesosALaInformacionDeSalud clienteId={cliente.id} />}
      </div>

      <aside className="ficha-relacionado" aria-label={d.relacionado}>
        <h3>{d.relacionado}</h3>
        <dl className="ficha-relacionado-lista">
          <dt>{t.clientes.pacientes}</dt>
          <dd>
            {pacientesVigentes.length === 0 ? '—' : pacientesVigentes.map((p) => (
              <button key={p.id} type="button" className="ficha-enlace" onClick={() => setTab('pacientes')}>
                {p.nombre || '—'}
              </button>
            ))}
          </dd>
          <dt>{d.contratante}</dt>
          <dd>{persona?.nombre_visible || '—'}</dd>
          <dt>{t.clientes.listado.col_servicios}</dt>
          <dd>
            {serviciosDelCliente.length === 0 ? '—' : serviciosDelCliente.map((s) => (
              <Link key={s.id} to={`/servicios/${s.id}`}>
                {s.etiqueta || '—'}{' '}
                <span className={claseBadge(s.estado)}>{traducirValor(t.servicios, `estado_${s.estado}`)}</span>
              </Link>
            ))}
          </dd>
          <dt>{d.tab_turnos_guardia}</dt>
          <dd>
            <button type="button" className="ficha-enlace" onClick={() => setTab('turnos_guardia')}>
              {t.clientes.turnos_guardia_activos}
            </button>
          </dd>
        </dl>
      </aside>
      </div>

      {pacienteSeleccionado && (
        <PrestacionesPaciente paciente={pacienteSeleccionado} onClose={() => setPacienteSeleccionado(null)} />
      )}

      {pacienteParaVitales && (
        <SignosVitalesPaciente
          paciente={pacienteParaVitales}
          clienteId={cliente.id}
          puedeRegistrar={puedeRegistrarConsentimiento}
          esAdmin={esAdmin}
          onClose={() => setPacienteParaVitales(null)}
        />
      )}

      {pacienteParaDomicilios && (
        <DomiciliosTemporalesPaciente
          paciente={pacienteParaDomicilios}
          puedeEditar={puedeEditarPaciente}
          onClose={() => setPacienteParaDomicilios(null)}
        />
      )}

      {pacienteAEditar && (
        <EditarPacienteModal
          paciente={pacienteAEditar}
          onClose={() => setPacienteAEditar(null)}
          onGuardado={() => {
            setPacienteAEditar(null);
            recargar();
          }}
        />
      )}

      {mostrarNuevoPaciente && (
        <NuevoPacienteModal
          clienteId={cliente.id}
          onClose={() => setMostrarNuevoPaciente(false)}
          onCreado={() => {
            setMostrarNuevoPaciente(false);
            recargar();
          }}
        />
      )}

      {mostrarAgregarPersonaAutorizada && (
        <AgregarPersonaAutorizadaModal
          clienteId={cliente.id}
          prestadoraId={cliente.prestadora_id}
          onClose={() => setMostrarAgregarPersonaAutorizada(false)}
          onAgregada={() => {
            setMostrarAgregarPersonaAutorizada(false);
            recargarPersonasAutorizadas();
          }}
        />
      )}

      {accesosDe && (
        <AccesosDePersonasAutorizadasModal
          clienteId={cliente.id}
          miembros={personas_autorizadas}
          puedeEditar={puedeEditarCliente}
          usuarioIdInicial={accesosDe}
          onClose={() => setAccesosDe(null)}
          onGuardado={() => {
            setAccesosDe(null);
            recargarPersonasAutorizadas();
          }}
        />
      )}

      {documentoAVer && (
        <DocumentoDeLaInstruccion
          texto={documentoAVer.documento_texto}
          fecha={documentoAVer.created_at}
          idioma={documentoAVer.documento_idioma}
          onCerrar={() => setDocumentoAVer(null)}
        />
      )}

      {documentoAConfirmar && (
        <RegistrarDocumentoFirmadoModal
          clienteId={cliente.id}
          instruccionId={documentoAConfirmar.id}
          onClose={() => setDocumentoAConfirmar(null)}
          onRegistrado={() => {
            setDocumentoAConfirmar(null);
            recargarPersonasAutorizadas();
          }}
        />
      )}
    </section>
  );
}

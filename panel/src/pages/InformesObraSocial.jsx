import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../i18n/LocaleContext';
import { usePermisos } from '../context/PermisosContext';
import { useConfirmarDestructivo } from '../context/ConfirmacionContext';
import { supabase } from '../lib/supabaseClient';
import { Button } from '../components/ui/Button';
import { FormField } from '../components/ui/FormField';
import { Alert } from '../components/ui/Alert';
import { Cabecera } from '../components/ui/Cabecera';
import { EstadoLista } from '../components/layout/EstadoLista';
import { traducirValor } from '../i18n/valores';
import { claseBadge } from '../lib/tonos';
import { con } from '../lib/textos';
import { mensajeDeError, errorDeLaRespuesta } from '../lib/errores';
import { hoyISO } from '../lib/horarios';
import { fechaVisible } from '../lib/fechaVisible';
import { avisar } from '../lib/mensajeEmergente';
import { useModalAccesible } from '../hooks/useModalAccesible';
import '../styles/molde-paginas.css';
import './informesObraSocial.css';
import { FICHA_NOMBRE, conSusFichas } from '../lib/fichaDelPaciente';
import { usePrestadoraActual } from '../hooks/usePrestadoraActual';

const API_URL = import.meta.env.VITE_API_URL;

async function llamarApi(path, opciones = {}) {
  const { data } = await supabase.auth.getSession();
  const respuesta = await fetch(`${API_URL}/api/panel/informes-obra-social${path}`, {
    ...opciones,
    headers: {
      Authorization: `Bearer ${data.session?.access_token}`,
      'Content-Type': 'application/json',
      ...opciones.headers,
    },
  });
  const resultado = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) throw errorDeLaRespuesta(respuesta, resultado);
  return resultado;
}

function primerDiaDelMes(fechaISO) {
  return `${fechaISO.slice(0, 7)}-01`;
}

function ultimoDiaDelMes(fechaISO) {
  const [anio, mes] = fechaISO.slice(0, 7).split('-').map(Number);
  // En hora universal: es una cuenta de calendario, y en la hora del aparato daba el día anterior
  // en las zonas que van adelante de la hora universal.
  return new Date(Date.UTC(anio, mes, 0)).toISOString().slice(0, 10);
}

function ContenidoInforme({ contenido, t }) {
  const { locale } = useLocale();
  const modalidades = Object.entries(contenido.totales_por_modalidad || {});
  // Los informes ya validados guardan una foto del contenido de ese momento. Las fotos
  // anteriores al reparto de horas no traen estos dos datos, y se siguen mostrando igual:
  // en aquel entonces un turno de guardia cubría a un solo Paciente, así que no era compartida y las
  // horas imputadas eran las del turno de guardia entero.
  const hayTurnoGuardiaCompartido = (contenido.turnos_guardia || []).some((g) => (g.pacientes_en_el_turno_guardia || 1) > 1);
  return (
    <div className="informe-obra-social-contenido">
      <h3>{contenido.paciente.nombre}</h3>
      <p>
        {t.informesObraSocial.paciente_obra_social}: {contenido.paciente.obra_social || '—'}
        {' — '}
        {t.informesObraSocial.paciente_numero_afiliado}: {contenido.paciente.numero_afiliado || '—'}
      </p>
      <p>
        {t.informesObraSocial.col_periodo}: {fechaVisible(contenido.periodo_desde, locale)} — {fechaVisible(contenido.periodo_hasta, locale)}
      </p>

      <h4>{t.informesObraSocial.totales_titulo}</h4>
      {modalidades.length === 0 ? (
        <p className="molde-vacio">{t.informesObraSocial.sin_turnos_guardia}</p>
      ) : (
        <table className="panel-tabla">
          <thead>
            <tr>
              <th>{t.informesObraSocial.col_modalidad_total}</th>
              <th>{t.informesObraSocial.col_cantidad_turnos_guardia}</th>
              <th>{t.informesObraSocial.col_horas_totales}</th>
            </tr>
          </thead>
          <tbody>
            {modalidades.map(([modalidad, totales]) => (
              <tr key={modalidad}>
                <td>{modalidad}</td>
                <td>{totales.cantidad_turnos_guardia}</td>
                <td>{totales.horas_totales.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h4>{t.informesObraSocial.detalle_titulo}</h4>
      <div style={{ overflowX: 'auto' }}>
        <table className="panel-tabla">
          <thead>
            <tr>
              <th>{t.informesObraSocial.col_fecha}</th>
              <th>{t.informesObraSocial.col_hora_inicio}</th>
              <th>{t.informesObraSocial.col_hora_fin}</th>
              <th>{t.informesObraSocial.col_modalidad}</th>
              <th>{t.informesObraSocial.col_asistente}</th>
              <th>{t.informesObraSocial.col_estado}</th>
              {hayTurnoGuardiaCompartido && <th>{t.informesObraSocial.col_horas_imputadas}</th>}
            </tr>
          </thead>
          <tbody>
            {contenido.turnos_guardia.map((g, i) => {
              const enElTurnoGuardia = g.pacientes_en_el_turno_guardia || 1;
              return (
                <tr key={i}>
                  <td>{fechaVisible(g.fecha, locale)}</td>
                  <td>{g.hora_inicio}</td>
                  <td>{g.hora_fin}</td>
                  <td>{g.modalidad}</td>
                  <td>{g.asistente_nombre || '—'}</td>
                  <td>{traducirValor(t.turnos_guardia, `estado_${g.estado}`)}</td>
                  {hayTurnoGuardiaCompartido && (
                    <td>
                      {(g.horas_imputadas ?? 0).toFixed(1)}
                      {enElTurnoGuardia > 1 && (
                        <span className="informe-obra-social-compartida">
                          {con(t.informesObraSocial.turno_guardia_compartido, { n: enElTurnoGuardia })}
                        </span>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="informe-obra-social-firma">
        <div className="informe-obra-social-firma-linea" />
        <span>{t.informesObraSocial.firma_asistente_o_cliente}</span>
      </div>
    </div>
  );
}

function AnularInformeModal({ onCerrar, onConfirmar, guardando, t }) {
  const modal = useModalAccesible(onCerrar);
  const [motivo, setMotivo] = useState('');
  const motivoValido = motivo.trim() !== '';

  function handleSubmit(e) {
    e.preventDefault();
    if (!motivoValido) return;
    onConfirmar(motivo.trim());
  }

  return (
    <div className="panel-modal-fondo" onClick={onCerrar}>
      <div className="panel-modal" onClick={(e) => e.stopPropagation()} {...modal.props}>
        <h2 id={modal.idTitulo}>{t.informesObraSocial.anular}</h2>
        <form onSubmit={handleSubmit}>
          <div className="molde-formgrid">
            <div className="molde-ancho">
              <FormField
                label={t.informesObraSocial.motivo_anulacion}
                name="motivo_anulacion"
                type="textarea"
                required
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
              />
            </div>
          </div>
          <div className="panel-modal-acciones">
            <Button type="button" variant="secondary" onClick={onCerrar} disabled={guardando}>{t.comun.cancelar}</Button>
            <Button type="submit" disabled={!motivoValido || guardando}>
              {guardando ? t.comun.guardando : t.informesObraSocial.anular}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

function VistaImpresion({ informe, onCerrar, t }) {
  const modal = useModalAccesible(onCerrar, t.informesObraSocial.vista_impresion_titulo);
  return (
    <div className="panel-modal-fondo" onClick={onCerrar}>
      <div className="panel-modal informe-obra-social-modal" onClick={(e) => e.stopPropagation()} {...modal.props}>
        <div className="informe-obra-social-acciones-no-imprimir">
          <Button variant="secondary" onClick={onCerrar}>{t.comun.cerrar}</Button>
          <Button onClick={() => window.print()}>{t.informesObraSocial.imprimir}</Button>
        </div>
        <div id="area-imprimible">
          {/* Un informe anulado no puede salir igual que uno válido: arriba de todo lo dice, con
              el motivo que se escribió al anularlo. */}
          {informe.estado === 'anulado' && (
            <div className="informe-obra-social-anulado">
              <strong>{t.informesObraSocial.estado_anulado}</strong>
              <p>
                {t.informesObraSocial.motivo_de_la_anulacion}: {informe.motivo_anulacion}
              </p>
            </div>
          )}
          <ContenidoInforme contenido={informe.contenido} t={t} />
        </div>
      </div>
    </div>
  );
}

export function InformesObraSocial() {
  const { t, locale } = useLocale();
  const prestadoraId = usePrestadoraActual();
  const { puede, cargado } = usePermisos();
  const confirmarDestructivo = useConfirmarDestructivo();

  const [pacientes, setPacientes] = useState([]);
  const [estadoPacientes, setEstadoPacientes] = useState('cargando');

  const [pacienteId, setPacienteId] = useState('');
  const [tipo, setTipo] = useState('resumen_mensual');
  const [periodoDesde, setPeriodoDesde] = useState(primerDiaDelMes(hoyISO()));
  const [periodoHasta, setPeriodoHasta] = useState(ultimoDiaDelMes(hoyISO()));

  const [preview, setPreview] = useState(null);
  const [cargandoPreview, setCargandoPreview] = useState(false);
  const [validando, setValidando] = useState(false);
  const [error, setError] = useState(null);

  const [historial, setHistorial] = useState([]);
  const [estadoHistorial, setEstadoHistorial] = useState('cargando');
  const [informeAbierto, setInformeAbierto] = useState(null);
  const [anulandoId, setAnulandoId] = useState(null);
  const [informeAAnular, setInformeAAnular] = useState(null);

  useEffect(() => {
    if (!prestadoraId) return;
    async function cargarPacientes() {
      setEstadoPacientes('cargando');
      const { data, error: errorConsulta } = await supabase
        .from('pacientes')
        .select(`id, cliente_id, ${FICHA_NOMBRE}`)
        .eq('prestadora_id', prestadoraId)
        .is('deleted_at', null);
      if (errorConsulta) {
        setEstadoPacientes('error');
        return;
      }
      setPacientes(conSusFichas(data).sort((a, b) => (a.nombre ?? '').localeCompare(b.nombre ?? '')));
      setEstadoPacientes('listo');
    }
    cargarPacientes();
  }, [prestadoraId]);

  const recargarHistorial = useCallback(async () => {
    setEstadoHistorial('cargando');
    try {
      const params = new URLSearchParams();
      if (pacienteId) params.set('paciente_id', pacienteId);
      const data = await llamarApi(`/?${params.toString()}`);
      setHistorial(data);
      setEstadoHistorial('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstadoHistorial('error');
    }
  }, [pacienteId, t]);

  useEffect(() => {
    recargarHistorial();
  }, [recargarHistorial]);

  async function handlePreview(e) {
    e.preventDefault();
    setError(null);
    setCargandoPreview(true);
    setPreview(null);
    try {
      const params = new URLSearchParams({ paciente_id: pacienteId, tipo, periodo_desde: periodoDesde, periodo_hasta: periodoHasta });
      const data = await llamarApi(`/preview?${params.toString()}`);
      setPreview(data.contenido);
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setCargandoPreview(false);
    }
  }

  async function handleValidar() {
    const confirmado = await confirmarDestructivo(t.informesObraSocial.confirmar_validar);
    if (!confirmado) return;

    setValidando(true);
    setError(null);
    try {
      await llamarApi('/', {
        method: 'POST',
        body: JSON.stringify({ paciente_id: pacienteId, tipo, periodo_desde: periodoDesde, periodo_hasta: periodoHasta }),
      });
      avisar(t.informesObraSocial.informe_validado_exito);
      setPreview(null);
      recargarHistorial();
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setValidando(false);
    }
  }

  async function handleAbrirInforme(id) {
    setError(null);
    try {
      const data = await llamarApi(`/${id}`);
      setInformeAbierto(data);
    } catch (err) {
      setError(mensajeDeError(err, t));
    }
  }

  async function handleConfirmarAnulacion(motivo) {
    const informe = informeAAnular;
    const confirmado = await confirmarDestructivo(t.informesObraSocial.confirmar_anular);
    if (!confirmado) return;

    setAnulandoId(informe.id);
    setError(null);
    try {
      await llamarApi(`/${informe.id}/anular`, { method: 'POST', body: JSON.stringify({ motivo }) });
      setInformeAAnular(null);
      recargarHistorial();
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setAnulandoId(null);
    }
  }

  const pacienteSeleccionable = pacienteId !== '';

  return (
    <div>
      <Cabecera titulo={t.informesObraSocial.titulo} />
      {error && <Alert variant="error">{error}</Alert>}

      <div className="molde-pila">
        <section className="panel-tarjeta">
          <div className="panel-tarjeta-titulo">
            <h2>{t.informesObraSocial.generar_preview}</h2>
          </div>
          <form onSubmit={handlePreview}>
            <div className="molde-formgrid">
              <FormField label={t.informesObraSocial.seleccionar_paciente} name="paciente_id" type="select" required value={pacienteId} onChange={(e) => setPacienteId(e.target.value)}>
                <option value="">{t.comun.seleccionar}</option>
                {pacientes.map((p) => (
                  <option key={p.id} value={p.id}>{p.nombre}</option>
                ))}
              </FormField>
              <FormField label={t.informesObraSocial.tipo_informe} name="tipo" type="select" value={tipo} onChange={(e) => setTipo(e.target.value)}>
                <option value="resumen_mensual">{t.informesObraSocial.tipo_resumen_mensual}</option>
                <option value="planilla_asistencia">{t.informesObraSocial.tipo_planilla_asistencia}</option>
              </FormField>
              <FormField label={t.informesObraSocial.periodo_desde} name="periodo_desde" type="date" required value={periodoDesde} onChange={(e) => setPeriodoDesde(e.target.value)} />
              <FormField label={t.informesObraSocial.periodo_hasta} name="periodo_hasta" type="date" required value={periodoHasta} onChange={(e) => setPeriodoHasta(e.target.value)} />
            </div>
            {estadoPacientes === 'error' && <Alert variant="error">{t.comun.error_generico}</Alert>}
            <div className="molde-acciones">
              <Button type="submit" disabled={cargandoPreview || !pacienteSeleccionable}>
                {cargandoPreview ? t.informesObraSocial.generando_preview : t.informesObraSocial.generar_preview}
              </Button>
            </div>
          </form>
        </section>

        {preview && (
          <section className="panel-tarjeta">
            <div className="panel-tarjeta-titulo">
              <h2>{t.informesObraSocial.vista_previa}</h2>
            </div>
            <ContenidoInforme contenido={preview} t={t} />
            {cargado && puede('validar_informe_obra_social') && (
              <div className="molde-acciones">
                <Button onClick={handleValidar} disabled={validando}>
                  {validando ? t.informesObraSocial.validando : t.informesObraSocial.validar_y_guardar}
                </Button>
              </div>
            )}
          </section>
        )}

        <section className="panel-tarjeta">
          <div className="panel-tarjeta-titulo">
            <h2>{t.informesObraSocial.historial_titulo}</h2>
            {estadoHistorial === 'listo' && <span className="panel-mini">{historial.length}</span>}
          </div>
          <EstadoLista estado={estadoHistorial} error={error} vacio={estadoHistorial === 'listo' && historial.length === 0} recargar={recargarHistorial}>
            <table className="panel-tabla">
              <thead>
                <tr>
                  <th>{t.informesObraSocial.col_tipo}</th>
                  <th>{t.informesObraSocial.col_periodo}</th>
                  <th>{t.informesObraSocial.col_estado_informe}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {historial.map((informe) => (
                  <tr key={informe.id}>
                    <td>
                      <b>{t.informesObraSocial[`tipo_${informe.tipo}`]}</b>
                    </td>
                    <td>{fechaVisible(informe.periodo_desde, locale)} — {fechaVisible(informe.periodo_hasta, locale)}</td>
                    <td>
                      <span className={claseBadge(informe.estado)}>
                        {t.informesObraSocial[`estado_${informe.estado}`]}
                      </span>
                    </td>
                    <td>
                      <div className="informes-os-acciones">
                        <Button variant="secondary" onClick={() => handleAbrirInforme(informe.id)}>{t.informesObraSocial.imprimir}</Button>
                        {informe.estado === 'validado' && cargado && puede('validar_informe_obra_social') && (
                          <Button variant="secondary" onClick={() => setInformeAAnular(informe)} disabled={anulandoId === informe.id}>
                            {anulandoId === informe.id ? t.comun.guardando : t.informesObraSocial.anular}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </EstadoLista>
        </section>
      </div>

      {informeAbierto && <VistaImpresion informe={informeAbierto} onCerrar={() => setInformeAbierto(null)} t={t} />}

      {informeAAnular && (
        <AnularInformeModal
          onCerrar={() => setInformeAAnular(null)}
          onConfirmar={handleConfirmarAnulacion}
          guardando={anulandoId === informeAAnular.id}
          t={t}
        />
      )}
    </div>
  );
}

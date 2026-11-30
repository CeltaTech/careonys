import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { Button } from '../../components/ui/Button';
import { FormField } from '../../components/ui/FormField';
import { Alert } from '../../components/ui/Alert';
import { usePrestadoraActual } from '../../hooks/usePrestadoraActual';
import { mensajeDeError } from '../../lib/errores';
import { con } from '../../lib/textos';
import { fechaYHoraDelMomento, momentoDelCampo, momentoParaElCampo } from '../../lib/horarios';
import {
  COLUMNA_DEL_AVISO,
  CONCLUSIONES,
  DESTINATARIOS,
  FACTORES,
  TONO_DE_LA_SITUACION,
  agregarPacientes,
  cuentaRegresiva,
  guardarEvaluacion,
  registrarAviso,
  registrarIncidente,
  situacionDelIncidente,
  traerDetalle,
  traerIncidentes,
  traerPacientes,
} from '../../lib/incidentesDeSeguridad';

/* LOS INCIDENTES DE SEGURIDAD de la Prestadora: se registran en una fila, se ven con la cuenta
   regresiva del aviso cuando el país fija plazo, y al abrir uno se completa en la misma pantalla:
   los Pacientes alcanzados, la evaluación de los cuatro factores y los avisos. */
export function IncidentesDeSeguridad() {
  const { t, locale } = useLocale();
  const textos = t.incidentes_seguridad;
  const [incidentes, setIncidentes] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [errorDeAlta, setErrorDeAlta] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [abierto, setAbierto] = useState(null);

  const recargar = useCallback(() => {
    let vigente = true;
    setEstado('cargando');
    traerIncidentes()
      .then((r) => {
        if (!vigente) return;
        const lista = r.incidentes ?? [];
        setIncidentes(lista);
        setEstado(lista.length ? 'listo' : 'vacio');
      })
      .catch((err) => {
        if (!vigente) return;
        setError(mensajeDeError(err, t));
        setEstado('error');
      });
    return () => { vigente = false; };
  }, [t]);

  useEffect(() => recargar(), [recargar]);

  async function alRegistrar(datos) {
    setGuardando(true);
    setErrorDeAlta(null);
    try {
      const { incidente } = await registrarIncidente(datos);
      // La cuenta regresiva la trae el detalle, que se abre solo: es lo próximo que se completa.
      setIncidentes((anteriores) => [{ ...incidente, plazos: [] }, ...anteriores]);
      setEstado('listo');
      setAbierto(incidente.id);
      return true;
    } catch (err) {
      setErrorDeAlta(mensajeDeError(err, t));
      return false;
    } finally {
      setGuardando(false);
    }
  }

  // Lo que cambió en el detalle se ve también en la lista, sin volver a pedirla.
  const alCambiarDetalle = useCallback((incidente, plazos) => {
    setIncidentes((anteriores) => anteriores.map((i) => (i.id === incidente.id ? { ...incidente, plazos } : i)));
  }, []);

  return (
    <section className="panel-tarjeta tarjeta-desplazable">
      <div className="panel-tarjeta-titulo">
        <h2>{textos.titulo}</h2>
      </div>

      {estado !== 'cargando' && estado !== 'error' && (
        <FormularioDeIncidente t={t} guardando={guardando} alGuardar={alRegistrar} />
      )}
      {errorDeAlta && <Alert variant="error">{errorDeAlta}</Alert>}

      {estado === 'cargando' && <p className="molde-vacio">{t.comun.cargando}</p>}
      {estado === 'error' && (
        <p className="molde-vacio">
          {error || t.comun.error_generico}{' '}
          <Button variant="secondary" onClick={recargar}>{t.comun.reintentar}</Button>
        </p>
      )}
      {estado === 'vacio' && <p className="molde-vacio">{textos.vacio}</p>}
      {estado === 'listo' && (
        <TablaDeIncidentes
          t={t}
          locale={locale}
          incidentes={incidentes}
          abierto={abierto}
          alAbrir={(id) => setAbierto((actual) => (actual === id ? null : id))}
        />
      )}
      {estado === 'listo' && abierto && (
        <DetalleDelIncidente
          key={abierto}
          id={abierto}
          alCerrar={() => setAbierto(null)}
          alCambiar={alCambiarDetalle}
        />
      )}
    </section>
  );
}

export function FormularioDeIncidente({ t, guardando, alGuardar }) {
  const textos = t.incidentes_seguridad;
  const [ocurrido, setOcurrido] = useState('');
  const [conocido, setConocido] = useState(() => momentoParaElCampo(new Date()));
  const [descripcion, setDescripcion] = useState('');
  const [faltan, setFaltan] = useState({});
  const ahora = momentoParaElCampo(new Date());
  const requerido = t.formularios.falta_un_dato_obligatorio;

  async function guardar(evento) {
    evento.preventDefault();
    const ocurridoAt = momentoDelCampo(ocurrido);
    const conocidoAt = momentoDelCampo(conocido);
    const faltantes = { ocurrido: !ocurridoAt, conocido: !conocidoAt, descripcion: !descripcion.trim() };
    setFaltan(faltantes);
    if (Object.values(faltantes).some(Boolean)) return;
    const listo = await alGuardar({
      ocurridoAt: ocurridoAt.toISOString(),
      conocidoAt: conocidoAt.toISOString(),
      descripcion: descripcion.trim(),
    });
    if (listo) {
      setOcurrido('');
      setConocido(momentoParaElCampo(new Date()));
      setDescripcion('');
    }
  }

  return (
    <form className="panel-form-fila" onSubmit={guardar} noValidate>
      <FormField
        label={textos.col_ocurrido}
        name="incidente_ocurrido"
        type="datetime-local"
        required
        max={ahora}
        value={ocurrido}
        error={faltan.ocurrido ? requerido : null}
        onChange={(e) => { setOcurrido(e.target.value); if (e.target.value) setFaltan((f) => ({ ...f, ocurrido: false })); }}
        disabled={guardando}
      />
      <FormField
        label={textos.col_conocido}
        name="incidente_conocido"
        type="datetime-local"
        required
        max={ahora}
        value={conocido}
        error={faltan.conocido ? requerido : null}
        onChange={(e) => { setConocido(e.target.value); if (e.target.value) setFaltan((f) => ({ ...f, conocido: false })); }}
        disabled={guardando}
      />
      <FormField
        label={textos.col_descripcion}
        name="incidente_descripcion"
        required
        value={descripcion}
        error={faltan.descripcion ? requerido : null}
        onChange={(e) => { setDescripcion(e.target.value); if (e.target.value.trim()) setFaltan((f) => ({ ...f, descripcion: false })); }}
        disabled={guardando}
      />
      <Button type="submit" disabled={guardando}>
        {guardando ? t.comun.guardando : textos.registrar}
      </Button>
    </form>
  );
}

/** La etiqueta de la cuenta regresiva, o nada si no corre ninguna. */
export function EtiquetaDelPlazo({ t, incidente, plazos, ahora = new Date() }) {
  const textos = t.incidentes_seguridad;
  const cuenta = cuentaRegresiva(incidente, plazos, ahora);
  if (!cuenta) return null;
  if (cuenta.vencido) return <span className="badge badge-critico">{textos.plazo_vencido}</span>;
  const texto = cuenta.horas !== undefined
    ? con(textos.quedan_horas, { horas: cuenta.horas })
    : con(textos.quedan_dias, { dias: cuenta.dias });
  return <span className={`badge ${cuenta.horas !== undefined ? 'badge-atencion' : 'badge-info'}`}>{texto}</span>;
}

export function TablaDeIncidentes({ t, locale, incidentes, abierto, alAbrir, ahora = new Date() }) {
  const textos = t.incidentes_seguridad;
  return (
    <table className="panel-tabla">
      <thead>
        <tr>
          <th>{textos.col_ocurrido}</th>
          <th>{textos.col_descripcion}</th>
          <th>{textos.col_estado}</th>
          <th>{textos.col_plazo}</th>
          <th aria-label={textos.col_acciones} />
        </tr>
      </thead>
      <tbody>
        {incidentes.map((incidente) => {
          const situacion = situacionDelIncidente(incidente);
          return (
            <tr key={incidente.id}>
              <td>{fechaYHoraDelMomento(incidente.ocurrido_at, locale)}</td>
              <td>{incidente.descripcion}</td>
              <td>
                <span className={`badge ${TONO_DE_LA_SITUACION[situacion]}`}>{textos[`situacion_${situacion}`]}</span>
              </td>
              <td><EtiquetaDelPlazo t={t} incidente={incidente} plazos={incidente.plazos} ahora={ahora} /></td>
              <td>
                <div className="panel-fila-acciones">
                  <Button variant="secondary" aria-expanded={abierto === incidente.id} onClick={() => alAbrir(incidente.id)}>
                    {abierto === incidente.id ? t.comun.cerrar : t.comun.detalle}
                  </Button>
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/* El incidente abierto, debajo de la lista. Cada parte se guarda sola: agregar Pacientes, la
   evaluación y cada aviso. */
function DetalleDelIncidente({ id, alCerrar, alCambiar }) {
  const { t, locale } = useLocale();
  const textos = t.incidentes_seguridad;
  const prestadoraId = usePrestadoraActual();
  const [detalle, setDetalle] = useState(null);
  const [pacientesDeLaPrestadora, setPacientesDeLaPrestadora] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [errorDeAccion, setErrorDeAccion] = useState(null);
  const [enCurso, setEnCurso] = useState(null);

  const cargar = useCallback(() => {
    let vigente = true;
    setEstado('cargando');
    traerDetalle(id)
      .then((r) => {
        if (!vigente) return;
        setDetalle(r);
        setEstado('listo');
      })
      .catch((err) => {
        if (!vigente) return;
        setError(mensajeDeError(err, t));
        setEstado('error');
      });
    return () => { vigente = false; };
  }, [id, t]);

  useEffect(() => cargar(), [cargar]);

  useEffect(() => {
    if (!prestadoraId) return undefined;
    let vigente = true;
    traerPacientes(prestadoraId)
      .then((lista) => { if (vigente) setPacientesDeLaPrestadora(lista); })
      .catch((err) => { if (vigente) setErrorDeAccion(mensajeDeError(err, t)); });
    return () => { vigente = false; };
  }, [prestadoraId, t]);

  async function actuar(clave, operacion) {
    setEnCurso(clave);
    setErrorDeAccion(null);
    try {
      await operacion();
      // La cuenta regresiva y los textos de aviso dependen de lo que se acaba de guardar.
      const nuevo = await traerDetalle(id);
      setDetalle(nuevo);
      alCambiar(nuevo.incidente, nuevo.plazos ?? []);
      return true;
    } catch (err) {
      setErrorDeAccion(mensajeDeError(err, t));
      return false;
    } finally {
      setEnCurso(null);
    }
  }

  return (
    <div className="panel-detalle">
      <div className="panel-detalle-encabezado">
        <h2>{detalle?.incidente?.descripcion ?? t.comun.detalle}</h2>
        <Button variant="secondary" onClick={alCerrar}>{t.comun.cerrar}</Button>
      </div>
      {estado === 'cargando' && <p className="molde-vacio">{t.comun.cargando}</p>}
      {estado === 'error' && (
        <p className="molde-vacio">
          {error || t.comun.error_generico}{' '}
          <Button variant="secondary" onClick={cargar}>{t.comun.reintentar}</Button>
        </p>
      )}
      {errorDeAccion && <Alert variant="error">{errorDeAccion}</Alert>}
      {estado === 'listo' && detalle && (
        <ContenidoDelDetalle
          t={t}
          locale={locale}
          detalle={detalle}
          pacientesDeLaPrestadora={pacientesDeLaPrestadora}
          enCurso={enCurso}
          alAgregarPaciente={(pacienteId) => actuar('pacientes', () => agregarPacientes(id, [pacienteId]))}
          alEvaluar={(evaluacion) => actuar('evaluacion', () => guardarEvaluacion(id, evaluacion))}
          alAvisar={(destinatario) => actuar(`aviso:${destinatario}`, () => registrarAviso(id, destinatario))}
        />
      )}
    </div>
  );
}

export function ContenidoDelDetalle({
  t, locale, detalle, pacientesDeLaPrestadora, enCurso, alAgregarPaciente, alEvaluar, alAvisar,
}) {
  const textos = t.incidentes_seguridad;
  const { incidente, pacientes = [], plazos = [], avisos = [] } = detalle;
  const ocupado = enCurso !== null;

  return (
    <>
      <dl className="panel-detalle-lista">
        <dt>{textos.col_ocurrido}</dt>
        <dd>{fechaYHoraDelMomento(incidente.ocurrido_at, locale)}</dd>
        <dt>{textos.col_conocido}</dt>
        <dd>{fechaYHoraDelMomento(incidente.conocido_at, locale)}</dd>
        <dt>{textos.col_plazo}</dt>
        <dd><EtiquetaDelPlazo t={t} incidente={incidente} plazos={plazos} /></dd>
      </dl>

      <h3>{textos.pacientes_titulo}</h3>
      {pacientes.length === 0
        ? <p className="molde-vacio">{textos.pacientes_vacio}</p>
        : (
          <ul>
            {pacientes.map((fila) => <li key={fila.id}>{fila.paciente?.persona?.nombre_visible ?? ''}</li>)}
          </ul>
        )}
      <BuscadorDePaciente
        t={t}
        pacientes={pacientesDeLaPrestadora}
        yaAlcanzados={pacientes.map((fila) => fila.paciente_id)}
        guardando={enCurso === 'pacientes'}
        deshabilitado={ocupado}
        alAgregar={alAgregarPaciente}
      />

      <h3>{textos.evaluacion_titulo}</h3>
      <FormularioDeEvaluacion t={t} incidente={incidente} guardando={enCurso === 'evaluacion'} deshabilitado={ocupado} alGuardar={alEvaluar} />

      <h3>{textos.avisos_titulo}</h3>
      {DESTINATARIOS.map((destinatario) => (
        <Aviso
          key={destinatario}
          t={t}
          locale={locale}
          destinatario={destinatario}
          avisadoAt={incidente[COLUMNA_DEL_AVISO[destinatario]]}
          aviso={avisos.find((a) => a.destinatario === destinatario)}
          guardando={enCurso === `aviso:${destinatario}`}
          deshabilitado={ocupado}
          alAvisar={() => alAvisar(destinatario)}
        />
      ))}
    </>
  );
}

export function BuscadorDePaciente({ t, pacientes, yaAlcanzados, guardando, deshabilitado, alAgregar }) {
  const textos = t.incidentes_seguridad;
  const [busqueda, setBusqueda] = useState('');
  const [elegido, setElegido] = useState('');

  const opciones = useMemo(() => {
    const buscado = busqueda.trim().toLowerCase();
    return pacientes.filter((p) => (
      !yaAlcanzados.includes(p.id)
      && (!buscado || String(p.nombre ?? '').toLowerCase().includes(buscado))
    ));
  }, [pacientes, yaAlcanzados, busqueda]);

  async function agregar(evento) {
    evento.preventDefault();
    if (!elegido) return;
    const listo = await alAgregar(elegido);
    if (listo) {
      setElegido('');
      setBusqueda('');
    }
  }

  return (
    <form className="panel-form-fila" onSubmit={agregar}>
      <FormField
        label={t.personas.selector_buscar}
        name="incidente_paciente_busqueda"
        value={busqueda}
        onChange={(e) => setBusqueda(e.target.value)}
        disabled={deshabilitado}
      />
      <FormField
        label={textos.paciente}
        name="incidente_paciente"
        type="select"
        value={elegido}
        onChange={(e) => setElegido(e.target.value)}
        disabled={deshabilitado}
      >
        <option value="">{t.comun.seleccionar}</option>
        {opciones.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
      </FormField>
      <Button type="submit" disabled={deshabilitado || !elegido}>
        {guardando ? t.comun.guardando : textos.agregar_paciente}
      </Button>
    </form>
  );
}

export function FormularioDeEvaluacion({ t, incidente, guardando, deshabilitado, alGuardar }) {
  const textos = t.incidentes_seguridad;
  const [valores, setValores] = useState(() => Object.fromEntries(
    [...FACTORES, 'conclusion'].map((campo) => [campo, incidente[campo] ?? '']),
  ));
  const [faltan, setFaltan] = useState({});
  const requerido = t.formularios.falta_un_dato_obligatorio;

  function cambiar(campo, valor) {
    setValores((v) => ({ ...v, [campo]: valor }));
    if (String(valor).trim()) setFaltan((f) => ({ ...f, [campo]: false }));
  }

  function guardar(evento) {
    evento.preventDefault();
    const faltantes = Object.fromEntries(Object.entries(valores).map(([campo, valor]) => [campo, !String(valor).trim()]));
    setFaltan(faltantes);
    if (Object.values(faltantes).some(Boolean)) return;
    alGuardar(Object.fromEntries(Object.entries(valores).map(([campo, valor]) => [campo, String(valor).trim()])));
  }

  return (
    <form onSubmit={guardar} noValidate>
      {FACTORES.map((factor) => (
        <FormField
          key={factor}
          label={textos[factor]}
          name={`incidente_${factor}`}
          type="textarea"
          required
          value={valores[factor]}
          error={faltan[factor] ? requerido : null}
          onChange={(e) => cambiar(factor, e.target.value)}
          disabled={deshabilitado}
        />
      ))}
      <FormField
        label={textos.conclusion}
        name="incidente_conclusion"
        type="select"
        required
        value={valores.conclusion}
        error={faltan.conclusion ? requerido : null}
        onChange={(e) => cambiar('conclusion', e.target.value)}
        disabled={deshabilitado}
      >
        <option value="">{t.comun.seleccionar}</option>
        {CONCLUSIONES.map((c) => <option key={c} value={c}>{textos[`conclusion_${c}`]}</option>)}
      </FormField>
      <Button type="submit" disabled={deshabilitado}>
        {guardando ? t.comun.guardando : t.comun.guardar}
      </Button>
    </form>
  );
}

export function Aviso({ t, locale, destinatario, avisadoAt, aviso, guardando, deshabilitado, alAvisar }) {
  const textos = t.incidentes_seguridad;
  return (
    <Fragment>
      <div className="panel-form-fila">
        <strong>{textos[`destinatario_${destinatario}`]}</strong>
        {avisadoAt
          ? <span className="badge badge-exito">{con(textos.avisado, { momento: fechaYHoraDelMomento(avisadoAt, locale) })}</span>
          : (
            <Button variant="secondary" disabled={deshabilitado} onClick={alAvisar}>
              {guardando ? t.comun.guardando : textos.registrar_aviso}
            </Button>
          )}
      </div>
      {aviso?.texto && (
        <FormField
          label={textos.texto_del_aviso}
          name={`incidente_aviso_${destinatario}`}
          type="textarea"
          value={aviso.texto}
          readOnly
        />
      )}
    </Fragment>
  );
}

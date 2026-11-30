import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { Button } from '../../components/ui/Button';
import { FormField } from '../../components/ui/FormField';
import { Alert } from '../../components/ui/Alert';
import { useConfirmarDestructivo } from '../../context/ConfirmacionContext';
import { usePrestadoraActual } from '../../hooks/usePrestadoraActual';
import { mensajeDeError } from '../../lib/errores';
import { fechaVisible } from '../../lib/fechaVisible';
import { hoyISO } from '../../lib/horarios';
import { con } from '../../lib/textos';
import { traerPacientes } from '../../lib/incidentesDeSeguridad';
import {
  borrarHistoriaClinica,
  congelarPorReclamo,
  levantarCongelamiento,
  plazoEnAnios,
  traerCongelamientos,
  traerHistoriasVencidas,
} from '../../lib/apiConservacion';

/* LA CONSERVACIÓN DE LAS HISTORIAS CLÍNICAS. Arriba, las historias con el plazo cumplido, cada una
   con la regla del país que lo fija; se borran de a una, desde la fila. Abajo, los congelamientos
   por reclamo: se cargan en una fila y se levantan desde la suya. */
export function ConservacionDeDatos() {
  const { t, locale } = useLocale();
  const textos = t.conservacion;
  const prestadoraId = usePrestadoraActual();
  const confirmar = useConfirmarDestructivo();
  const [vencidas, setVencidas] = useState([]);
  const [congelamientos, setCongelamientos] = useState([]);
  const [pacientes, setPacientes] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [errorDeAccion, setErrorDeAccion] = useState(null);
  const [enCurso, setEnCurso] = useState(null);

  const recargar = useCallback(() => {
    let vigente = true;
    setEstado('cargando');
    Promise.all([traerHistoriasVencidas(), traerCongelamientos()])
      .then(([listaVencidas, listaCongelamientos]) => {
        if (!vigente) return;
        setVencidas(listaVencidas ?? []);
        setCongelamientos(listaCongelamientos ?? []);
        setEstado('listo');
      })
      .catch((err) => {
        if (!vigente) return;
        setError(mensajeDeError(err, t));
        setEstado('error');
      });
    return () => { vigente = false; };
  }, [t]);

  useEffect(() => recargar(), [recargar]);

  useEffect(() => {
    if (!prestadoraId) return undefined;
    let vigente = true;
    traerPacientes(prestadoraId)
      .then((lista) => { if (vigente) setPacientes(lista); })
      .catch((err) => { if (vigente) setErrorDeAccion(mensajeDeError(err, t)); });
    return () => { vigente = false; };
  }, [prestadoraId, t]);

  async function actuar(clave, operacion) {
    setEnCurso(clave);
    setErrorDeAccion(null);
    try {
      await operacion();
      return true;
    } catch (err) {
      setErrorDeAccion(mensajeDeError(err, t));
      return false;
    } finally {
      setEnCurso(null);
    }
  }

  async function alBorrar(historia) {
    const seguro = await confirmar({
      texto: con(textos.borrar_confirmar, { nombre: historia.nombre }),
      confirmar: t.comun.borrar,
    });
    if (!seguro) return;
    await actuar(`borrar:${historia.paciente_id}`, async () => {
      await borrarHistoriaClinica(historia.paciente_id);
      setVencidas((anteriores) => anteriores.filter((h) => h.paciente_id !== historia.paciente_id));
    });
  }

  const alCongelar = (datos) => actuar('congelar', async () => {
    await congelarPorReclamo(datos);
    const [listaVencidas, listaCongelamientos] = await Promise.all([traerHistoriasVencidas(), traerCongelamientos()]);
    setVencidas(listaVencidas ?? []);
    setCongelamientos(listaCongelamientos ?? []);
  });

  const alLevantar = (congelamiento) => actuar(`levantar:${congelamiento.id}`, async () => {
    await levantarCongelamiento(congelamiento.id);
    const [listaVencidas, listaCongelamientos] = await Promise.all([traerHistoriasVencidas(), traerCongelamientos()]);
    setVencidas(listaVencidas ?? []);
    setCongelamientos(listaCongelamientos ?? []);
  });

  return (
    <>
      <section className="panel-tarjeta tarjeta-desplazable">
        <div className="panel-tarjeta-titulo">
          <h2>{textos.titulo_vencidas}</h2>
        </div>
        {errorDeAccion && <Alert variant="error">{errorDeAccion}</Alert>}
        {estado === 'cargando' && <p className="molde-vacio">{t.comun.cargando}</p>}
        {estado === 'error' && (
          <p className="molde-vacio">
            {error || t.comun.error_generico}{' '}
            <Button variant="secondary" onClick={recargar}>{t.comun.reintentar}</Button>
          </p>
        )}
        {estado === 'listo' && !vencidas.length && <p className="molde-vacio">{textos.vencidas_vacio}</p>}
        {estado === 'listo' && vencidas.length > 0 && (
          <TablaDeVencidas t={t} locale={locale} vencidas={vencidas} enCurso={enCurso} alBorrar={alBorrar} />
        )}
      </section>

      <section className="panel-tarjeta tarjeta-desplazable">
        <div className="panel-tarjeta-titulo">
          <h2>{textos.titulo_congelamientos}</h2>
        </div>
        {estado === 'listo' && (
          <FormularioDeCongelamiento
            t={t}
            pacientes={pacientes}
            guardando={enCurso === 'congelar'}
            deshabilitado={enCurso !== null}
            alGuardar={alCongelar}
          />
        )}
        {estado === 'cargando' && <p className="molde-vacio">{t.comun.cargando}</p>}
        {estado === 'error' && <p className="molde-vacio">{error || t.comun.error_generico}</p>}
        {estado === 'listo' && !congelamientos.length && <p className="molde-vacio">{textos.congelamientos_vacio}</p>}
        {estado === 'listo' && congelamientos.length > 0 && (
          <TablaDeCongelamientos
            t={t}
            locale={locale}
            congelamientos={congelamientos}
            enCurso={enCurso}
            alLevantar={alLevantar}
          />
        )}
      </section>
    </>
  );
}

/** El plazo de la regla, dicho en años cuando son años enteros. */
function plazoVisible(textos, meses) {
  const plazo = plazoEnAnios(meses);
  if (!plazo) return '';
  return plazo.anios ? con(textos.plazo_anios, { anios: plazo.anios }) : con(textos.plazo_meses, { meses: plazo.meses });
}

export function TablaDeVencidas({ t, locale, vencidas, enCurso, alBorrar }) {
  const textos = t.conservacion;
  return (
    <table className="panel-tabla">
      <thead>
        <tr>
          <th>{textos.col_paciente}</th>
          <th>{textos.col_desde}</th>
          <th>{textos.col_vencio}</th>
          <th>{textos.col_regla}</th>
          <th>{textos.col_estado}</th>
          <th aria-label={textos.col_acciones} />
        </tr>
      </thead>
      <tbody>
        {vencidas.map((historia) => (
          <tr key={historia.paciente_id}>
            <td>{historia.nombre}</td>
            <td>
              {textos[`hecho_${historia.hecho_de_inicio}`] ?? historia.hecho_de_inicio}
              {historia.inicio ? ` · ${fechaVisible(historia.inicio, locale)}` : ''}
            </td>
            <td>{fechaVisible(historia.vence_el, locale)}</td>
            <td>{[historia.fuente, plazoVisible(textos, historia.plazo_meses)].filter(Boolean).join(' · ')}</td>
            <td>
              <span className={`badge ${historia.congelada ? 'badge-atencion' : 'badge-critico'}`}>
                {historia.congelada ? textos.situacion_congelada : textos.situacion_vencida}
              </span>
            </td>
            <td>
              <div className="panel-fila-acciones">
                <Button
                  variant="secondary"
                  disabled={enCurso !== null || historia.congelada}
                  onClick={() => alBorrar(historia)}
                >
                  {enCurso === `borrar:${historia.paciente_id}` ? textos.borrando : t.comun.borrar}
                </Button>
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** El último día que admite un congelamiento: diez años desde hoy. */
function topeDelCongelamiento() {
  const [anio, mes, dia] = hoyISO().split('-');
  return `${Number(anio) + 10}-${mes}-${dia}`;
}

export function FormularioDeCongelamiento({ t, pacientes, guardando, deshabilitado, alGuardar }) {
  const textos = t.conservacion;
  const [busqueda, setBusqueda] = useState('');
  const [pacienteId, setPacienteId] = useState('');
  const [motivo, setMotivo] = useState('');
  const [hasta, setHasta] = useState('');
  const [faltan, setFaltan] = useState({});

  const opciones = useMemo(() => {
    const buscado = busqueda.trim().toLowerCase();
    return pacientes.filter((p) => !buscado || String(p.nombre ?? '').toLowerCase().includes(buscado));
  }, [pacientes, busqueda]);

  async function guardar(evento) {
    evento.preventDefault();
    const faltantes = { paciente: !pacienteId, motivo: !motivo.trim(), hasta: !hasta };
    setFaltan(faltantes);
    if (Object.values(faltantes).some(Boolean)) return;
    const listo = await alGuardar({ pacienteId, motivo: motivo.trim(), hasta });
    if (listo) {
      setBusqueda('');
      setPacienteId('');
      setMotivo('');
      setHasta('');
    }
  }

  const requerido = t.formularios.falta_un_dato_obligatorio;

  return (
    <form className="panel-form-fila" onSubmit={guardar} noValidate>
      <FormField
        label={t.personas.selector_buscar}
        name="congelamiento_busqueda"
        value={busqueda}
        onChange={(e) => setBusqueda(e.target.value)}
        disabled={deshabilitado}
      />
      <FormField
        label={textos.col_paciente}
        name="congelamiento_paciente"
        type="select"
        required
        value={pacienteId}
        error={faltan.paciente ? requerido : null}
        onChange={(e) => { setPacienteId(e.target.value); if (e.target.value) setFaltan((f) => ({ ...f, paciente: false })); }}
        disabled={deshabilitado}
      >
        <option value="">{t.comun.seleccionar}</option>
        {opciones.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
      </FormField>
      <FormField
        label={t.comun.motivo}
        name="congelamiento_motivo"
        required
        value={motivo}
        error={faltan.motivo ? requerido : null}
        onChange={(e) => { setMotivo(e.target.value); if (e.target.value.trim()) setFaltan((f) => ({ ...f, motivo: false })); }}
        disabled={deshabilitado}
      />
      <FormField
        label={textos.col_hasta}
        name="congelamiento_hasta"
        type="date"
        required
        min={hoyISO()}
        max={topeDelCongelamiento()}
        value={hasta}
        error={faltan.hasta ? requerido : null}
        onChange={(e) => { setHasta(e.target.value); if (e.target.value) setFaltan((f) => ({ ...f, hasta: false })); }}
        disabled={deshabilitado}
      />
      <Button type="submit" disabled={deshabilitado}>
        {guardando ? t.comun.guardando : textos.congelar}
      </Button>
    </form>
  );
}

export function TablaDeCongelamientos({ t, locale, congelamientos, enCurso, alLevantar }) {
  const textos = t.conservacion;
  return (
    <table className="panel-tabla">
      <thead>
        <tr>
          <th>{textos.col_paciente}</th>
          <th>{t.comun.motivo}</th>
          <th>{textos.col_desde_congelamiento}</th>
          <th>{textos.col_hasta}</th>
          <th aria-label={textos.col_acciones} />
        </tr>
      </thead>
      <tbody>
        {congelamientos.map((congelamiento) => (
          <tr key={congelamiento.id}>
            <td>{congelamiento.nombre}</td>
            <td>{congelamiento.motivo}</td>
            <td>{fechaVisible(congelamiento.desde, locale)}</td>
            <td>{fechaVisible(congelamiento.hasta, locale)}</td>
            <td>
              <div className="panel-fila-acciones">
                <Button
                  variant="secondary"
                  disabled={enCurso !== null}
                  onClick={() => alLevantar(congelamiento)}
                >
                  {enCurso === `levantar:${congelamiento.id}` ? t.comun.guardando : textos.levantar}
                </Button>
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

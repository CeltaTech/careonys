import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { useConfirmarDestructivo } from '../../context/ConfirmacionContext';
import { supabase } from '../../lib/supabaseClient';
import { llamarApiConfiguracion as llamarApi } from '../../lib/apiConfiguracion';
import { Button } from '../../components/ui/Button';
import { FormField } from '../../components/ui/FormField';
import { Alert } from '../../components/ui/Alert';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { ESTADO_ACTIVO } from '../../lib/candidatos';
import { minutosDeDemoraTolerados } from '../../lib/llegadaEstimada';
import { mensajeDeError } from '../../lib/errores';
import { avisar } from '../../lib/mensajeEmergente';
import { esMotivoDeFabrica, nombreMotivo } from '../../lib/motivoDeCierre';
import { con } from '../../lib/textos';
import { propsDelRenglonQueActua } from '../../lib/filaQueAbre';
import { useModalAccesible } from '../../hooks/useModalAccesible';
import { usePrestadoraActual } from '../../hooks/usePrestadoraActual';
import { useFunciones } from '../../context/FuncionesContext';
import { ElCalculoDeCandidatos } from './ElCalculoDeCandidatos';
import { LaFirmaDelResponsableDePagos } from './LaFirmaDelResponsableDePagos';
import { TurnosGuardiaSinCubrirTab } from './TurnosGuardiaSinCubrirTab';
import { PagoDeLasSuplencias } from '../../pagoAsistentes/index.js';
import { AutorizacionSignosVitales } from './AutorizacionSignosVitales';
import { ListaPropiaDeLaPrestadora } from './ListaPropiaDeLaPrestadora';
import { PREFIJO_DE_LA_FRASE } from '../../lib/motivoDeViatico';
import { informacionDeSalud } from '../../lib/informacionDeSalud';
import { Interruptor, InterruptorDeFila, Numero, Paso } from './Interruptor';
import { ROLES_DE_LA_ESCALADA as ROLES_RELEVO, etiquetaDelRol } from '../../lib/configuracionDelRelevo';
import '../../styles/molde-paginas.css';
import './configuracion.css';

/* Las reglas del cuidado en sí: cómo se arman los Servicios y sus turnos de guardia, qué
   signos vitales se toman.

   Cada bloque aparece sólo si la Prestadora compró la función de la que trata. Lo que no compró
   desaparece entero: título, controles y tarjeta. Mientras se averigua qué compró, la página
   muestra el mismo «cargando» de siempre; si no se pudo averiguar, no muestra ningún bloque
   condicionado, porque `tieneFuncion` contesta que no. */
export function ConfiguracionCuidado() {
  const { t } = useLocale();
  const { tieneFuncion, estado: estadoFunciones } = useFunciones();

  if (estadoFunciones === 'cargando') {
    return (
      <div className="config-grilla">
        <EstadoLista estado="cargando" />
      </div>
    );
  }

  // Todo lo que trata de los Servicios y sus turnos de guardia es la prestación directa.
  const conPrestacionDirecta = tieneFuncion('directa.habilitado');

  return (
    <div className="config-grilla">
      {conPrestacionDirecta && (
        <>
          <TabServicios />
          <PagoDeLasSuplencias />
          <LaFirmaDelResponsableDePagos />
        </>
      )}
      {tieneFuncion('directa.candidatos') && <ElCalculoDeCandidatos />}
      {conPrestacionDirecta && (
        <>
          <TurnosGuardiaSinCubrirTab />
          <ListaPropiaDeLaPrestadora
            ruta="/motivos-viatico-turno-guardia"
            prefijoDeFrases={PREFIJO_DE_LA_FRASE}
            textos={{
              titulo: t.configuracion.motivos_viatico.titulo,
              agregar: t.configuracion.motivos_viatico.agregar,
              vacio: t.configuracion.motivos_viatico.vacio,
              confirmar_borrar: t.configuracion.motivos_viatico.confirmar_borrar,
              col_nombre: t.configuracion.motivos_viatico.col_nombre,
            }}
          />
        </>
      )}
      {tieneFuncion('directa.signos_vitales') && <TabVitales />}
    </div>
  );
}

const TIPOS_PERSONAL_EMERGENCIA = ['franquero', 'emergencia'];

function TabServicios() {
  const { t } = useLocale();
  const { tieneFuncion } = useFunciones();
  // La fila de la ausencia automática y del pase de guardia está detrás del candado del check-in:
  // sin esa función no se la pide, porque la negativa del servidor tiraría abajo toda la tarjeta.
  const conCheckIn = tieneFuncion('directa.check_in');
  const conAusenteSinRelevo = tieneFuncion('directa.ausente_sin_relevo');
  const confirmarDestructivo = useConfirmarDestructivo();
  const [niveles, setNiveles] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [creandoNuevo, setCreandoNuevo] = useState(false);
  const [nivelEditando, setNivelEditando] = useState(null);
  const [actualizandoId, setActualizandoId] = useState(null);

  const [diasGeneracion, setDiasGeneracion] = useState(null);
  // La ausencia automática y el pase de guardia (pendiente #113) son la misma fila de la base y
  // el servidor la pide entera: cada control manda las cuatro decisiones, con la suya cambiada.
  // La copia vive en una referencia para que dos cambios seguidos no se pisen con un valor viejo.
  const [ausencia, setAusencia] = useState(null);
  const ausenciaGuardada = useRef(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const [{ niveles: filas }, { dias_generacion_series_turno_guardia }, deLaFila] = await Promise.all([
        llamarApi('/escalada-relevo'),
        llamarApi('/turnos-guardia/horizonte-generacion'),
        conCheckIn ? llamarApi('/ausencia-automatica') : null,
      ]);
      const configuracion = deLaFila?.configuracion;
      const deLaAusencia = configuracion
        ? {
            activo: configuracion.activo,
            minutos_tolerancia_checkin: configuracion.minutos_tolerancia_checkin,
            metros_tolerancia_checkin: configuracion.metros_tolerancia_checkin,
            segundos_codigo_en_pantalla: configuracion.segundos_codigo_en_pantalla,
          }
        : null;
      setNiveles(filas);
      setDiasGeneracion(dias_generacion_series_turno_guardia);
      ausenciaGuardada.current = deLaAusencia;
      setAusencia(deLaAusencia);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t, conCheckIn]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  async function guardarHorizonte(dias) {
    await llamarApi('/turnos-guardia/horizonte-generacion', {
      method: 'PATCH',
      body: JSON.stringify({ dias }),
    });
  }

  async function guardarAusencia(cambio) {
    const cuerpo = { ...ausenciaGuardada.current, ...cambio };
    await llamarApi('/ausencia-automatica', { method: 'PATCH', body: JSON.stringify(cuerpo) });
    ausenciaGuardada.current = cuerpo;
  }

  async function borrar(fila) {
    if (!(await confirmarDestructivo(t.configuracion.escalada_confirmar_borrar))) return;
    setActualizandoId(fila.id);
    try {
      await llamarApi(`/escalada-relevo/${fila.id}`, { method: 'DELETE' });
      recargar();
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setActualizandoId(null);
    }
  }

  const casilleroDeMetros = ausencia && (
    <Numero
      etiqueta={t.configuracion.servicios_ausencia_metros}
      nombre="metros_tolerancia_checkin"
      minimo={1}
      valor={ausencia.metros_tolerancia_checkin}
      guardar={(metros) => guardarAusencia({ metros_tolerancia_checkin: metros })}
    />
  );

  return (
    <>
      <section className="config-tarjeta">
        <h2>{t.configuracion.servicios_horizonte_titulo}</h2>
        <EstadoLista estado={estado} error={error} recargar={recargar}>
          <Numero
            etiqueta={t.configuracion.servicios_horizonte_dias}
            nombre="dias_de_generacion"
            minimo={1}
            valor={diasGeneracion}
            guardar={guardarHorizonte}
          />
        </EstadoLista>
      </section>

      {conAusenteSinRelevo && (
      <section className="config-tarjeta">
        <h2>{t.configuracion.servicios_ausencia_titulo}</h2>
        <EstadoLista estado={estado} error={error} recargar={recargar}>
          {ausencia && (
            <>
              <Interruptor
                etiqueta={t.configuracion.servicios_ausencia_activa}
                valor={ausencia.activo}
                guardar={(activo) => guardarAusencia({ activo })}
              />
              <Paso
                etiqueta={t.configuracion.servicios_ausencia_minutos}
                valor={ausencia.minutos_tolerancia_checkin}
                minimo={1}
                guardar={(minutos) => guardarAusencia({ minutos_tolerancia_checkin: minutos })}
              />
              {casilleroDeMetros}
            </>
          )}
        </EstadoLista>
      </section>
      )}

      {/* El pase de guardia (pendiente #113) es otra pregunta para quien configura, aunque se
          guarde en la misma fila que la ausencia automática: por eso va en su propia tarjeta. */}
      {conCheckIn && (
      <section className="config-tarjeta">
        <h2>{t.configuracion.servicios_pase_titulo}</h2>
        <EstadoLista estado={estado} error={error} recargar={recargar}>
          {ausencia && (
            <>
              <Numero
                etiqueta={t.configuracion.servicios_pase_segundos}
                nombre="segundos_codigo_en_pantalla"
                minimo={1}
                valor={ausencia.segundos_codigo_en_pantalla}
                guardar={(segundos) => guardarAusencia({ segundos_codigo_en_pantalla: segundos })}
              />
              {/* Los metros miden el check-in contra el domicilio aunque no haya ausencia
                  automática: sin ella, el casillero vive acá. */}
              {!conAusenteSinRelevo && casilleroDeMetros}
            </>
          )}
        </EstadoLista>
      </section>
      )}

      <section className="config-tarjeta config-ancho">
        <div className="config-titulo-con-accion">
          <h2>{t.configuracion.servicios_escalada_titulo}</h2>
          {/* El atraso que rige hoy (pendiente #101) se muestra porque el número se usa aunque
              no haya ningún nivel cargado. Sale de `minutosDeDemoraTolerados`, la misma función
              que usa el backend, así que la pantalla no puede decir uno y el sistema usar otro. */}
          <div className="config-acciones-en-fila">
            <span className="panel-mini">
              {minutosDeDemoraTolerados(niveles) === 1
                ? t.configuracion.escalada_demora_en_uso_uno
                : con(t.configuracion.escalada_demora_en_uso, { minutos: minutosDeDemoraTolerados(niveles) })}
            </span>
            <Button onClick={() => setCreandoNuevo(true)}>{t.configuracion.escalada_nuevo_nivel}</Button>
          </div>
        </div>
        {estado === 'listo' && error && <Alert variant="error">{error}</Alert>}
        <EstadoLista estado={estado} error={error} vacio={estado === 'listo' && niveles.length === 0} recargar={recargar} mensajeVacio={t.configuracion.escalada_vacio}>
          <table className="panel-tabla">
            <thead>
              <tr>
                <th>{t.configuracion.escalada_col_nivel}</th>
                <th>{t.configuracion.escalada_col_minutos}</th>
                <th>{t.configuracion.escalada_col_orden}</th>
                <th>{t.configuracion.escalada_col_mensaje}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {niveles.map((n) => (
                <tr key={n.id} {...propsDelRenglonQueActua(actualizandoId === n.id ? null : () => setNivelEditando(n))}>
                  <td>{n.nivel}</td>
                  <td>{n.minutos_demora ?? '—'}</td>
                  <td>{(n.orden_prioridad || []).map((r) => etiquetaDelRol(t, r)).join(' → ') || '—'}</td>
                  <td>{n.plantilla_mensaje}</td>
                  <td>
                    <div className="config-acciones-en-fila">
                      <Button variant="secondary" onClick={() => borrar(n)} disabled={actualizandoId === n.id}>{t.comun.borrar}</Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </EstadoLista>
      </section>

      {/* Un solo formulario para crear y para editar. Si fueran dos, el día que se agregue un
          campo habría que acordarse de los dos, y el que se olvide queda sin él. */}
      {creandoNuevo && (
        <NivelEscalada onClose={() => setCreandoNuevo(false)} onGuardado={() => { setCreandoNuevo(false); recargar(); }} />
      )}
      {nivelEditando && (
        <NivelEscalada
          nivelExistente={nivelEditando}
          onClose={() => setNivelEditando(null)}
          onGuardado={() => { setNivelEditando(null); recargar(); }}
        />
      )}

      <TabServiciosPersonalEmergencia />
      <TabServiciosMotivosAvisoPrevio />
      <TabServiciosMotivosCierre />
      <ListaPropiaDeLaPrestadora
        ruta="/lista-de-comprobacion-baja"
        textos={{
          titulo: t.configuracion.lista_baja.titulo,
          agregar: t.configuracion.lista_baja.agregar,
          vacio: t.configuracion.lista_baja.vacio,
          confirmar_borrar: t.configuracion.lista_baja.confirmar_borrar,
          col_nombre: t.configuracion.lista_baja.col_nombre,
        }}
      />
      <ListaPropiaDeLaPrestadora
        ruta="/motivos-reactivacion-servicio"
        conDetalle
        textos={{
          titulo: t.configuracion.motivos_reactivacion.titulo,
          agregar: t.configuracion.motivos_reactivacion.agregar,
          vacio: t.configuracion.motivos_reactivacion.vacio,
          confirmar_borrar: t.configuracion.motivos_reactivacion.confirmar_borrar,
          col_nombre: t.configuracion.motivos_cierre_col_nombre,
        }}
      />
    </>
  );
}

/* Por qué se cierra la atención de un Paciente. La Prestadora nace con siete motivos y a partir
   de ahí la lista es suya: apaga los que no usa, borra los que le sobran y agrega los propios.
   Los que trae el producto se muestran traducidos y los de ella, tal como los escribió; el
   archivo `lib/motivoDeCierre.js` es el único que sabe cuál es cuál. */
function TabServiciosMotivosCierre() {
  const modal = useModalAccesible(() => setCreandoNuevo(false));
  const { t } = useLocale();
  const confirmarDestructivo = useConfirmarDestructivo();
  const [motivos, setMotivos] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [creandoNuevo, setCreandoNuevo] = useState(false);
  const [nombreNuevo, setNombreNuevo] = useState('');
  const [pideDetalleNuevo, setPideDetalleNuevo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [actualizandoId, setActualizandoId] = useState(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const { motivos: filas } = await llamarApi('/motivos-cierre-servicio');
      setMotivos(filas);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  // El interruptor de la fila avisa «Cambio guardado.» o deja el error a su pie.
  async function cambiar(fila, cambios) {
    setActualizandoId(fila.id);
    try {
      await llamarApi(`/motivos-cierre-servicio/${fila.id}`, { method: 'PATCH', body: JSON.stringify(cambios) });
      recargar();
    } finally {
      setActualizandoId(null);
    }
  }

  async function borrar(fila) {
    if (!(await confirmarDestructivo(t.configuracion.motivos_cierre_confirmar_borrar))) return;
    setActualizandoId(fila.id);
    setError(null);
    try {
      await llamarApi(`/motivos-cierre-servicio/${fila.id}`, { method: 'DELETE' });
      recargar();
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setActualizandoId(null);
    }
  }

  async function crear() {
    setGuardando(true);
    setError(null);
    try {
      await llamarApi('/motivos-cierre-servicio', {
        method: 'POST',
        body: JSON.stringify({ nombre: nombreNuevo, pide_detalle: pideDetalleNuevo }),
      });
      setNombreNuevo('');
      setPideDetalleNuevo(false);
      setCreandoNuevo(false);
      recargar();
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <section className="config-tarjeta config-ancho">
      <div className="config-titulo-con-accion">
        <h2>{t.configuracion.motivos_cierre_titulo}</h2>
        <Button onClick={() => setCreandoNuevo(true)}>{t.configuracion.motivos_cierre_nuevo}</Button>
      </div>
      {estado === 'listo' && error && <Alert variant="error">{error}</Alert>}
      <EstadoLista
        estado={estado}
        error={error}
        vacio={estado === 'listo' && motivos.length === 0}
        recargar={recargar}
        mensajeVacio={t.configuracion.motivos_cierre_vacio}
      >
        <table className="panel-tabla">
          <thead>
            <tr>
              <th>{t.configuracion.motivos_cierre_col_nombre}</th>
              <th>{t.configuracion.motivos_cierre_col_origen}</th>
              <th>{t.configuracion.motivos_cierre_col_pide_detalle}</th>
              <th>{t.configuracion.documentos_tipos_col_activo}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {motivos.map((m) => {
              const nombre = nombreMotivo(m, t);
              return (
                <tr key={m.id}>
                  <td>{nombre}</td>
                  <td>
                    {esMotivoDeFabrica(m)
                      ? t.configuracion.motivos_cierre_origen_producto
                      : t.configuracion.motivos_cierre_origen_prestadora}
                  </td>
                  <td>
                    <InterruptorDeFila
                      valor={m.pide_detalle}
                      guardar={(pideDetalle) => cambiar(m, { pide_detalle: pideDetalle })}
                      deshabilitado={actualizandoId === m.id}
                      etiqueta={con(t.comun.campo_de_fila, { campo: t.configuracion.motivos_cierre_col_pide_detalle, nombre })}
                    />
                  </td>
                  <td>
                    <InterruptorDeFila
                      valor={m.activo}
                      guardar={(activo) => cambiar(m, { activo })}
                      deshabilitado={actualizandoId === m.id}
                      etiqueta={con(t.comun.campo_de_fila, { campo: t.configuracion.documentos_tipos_col_activo, nombre })}
                    />
                  </td>
                  <td>
                    <div className="config-acciones-en-fila">
                      <Button variant="secondary" onClick={() => borrar(m)} disabled={actualizandoId === m.id}>
                        {t.comun.borrar}
                      </Button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </EstadoLista>

      {creandoNuevo && (
        <div className="panel-modal-fondo" onClick={() => setCreandoNuevo(false)}>
          <div className="panel-modal" onClick={(e) => e.stopPropagation()} {...modal.props}>
            <h2 id={modal.idTitulo}>{t.configuracion.motivos_cierre_nuevo}</h2>
            <FormField
              label={t.configuracion.motivos_cierre_col_nombre}
              name="nombre"
              value={nombreNuevo}
              onChange={(e) => setNombreNuevo(e.target.value)}
              required
            />
            <FormField
              label={t.configuracion.motivos_cierre_col_pide_detalle}
              name="pide_detalle"
              type="checkbox"
              checked={pideDetalleNuevo}
              onChange={(e) => setPideDetalleNuevo(e.target.checked)}
            />
            <div className="panel-modal-acciones">
              <Button variant="secondary" onClick={() => setCreandoNuevo(false)} disabled={guardando}>{t.comun.cancelar}</Button>
              <Button onClick={crear} disabled={guardando || !nombreNuevo}>{guardando ? t.comun.guardando : t.comun.guardar}</Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function TabServiciosMotivosAvisoPrevio() {
  const modal = useModalAccesible(() => setCreandoNuevo(false));
  const { t } = useLocale();
  const [motivos, setMotivos] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [creandoNuevo, setCreandoNuevo] = useState(false);
  const [nombreNuevo, setNombreNuevo] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [actualizandoId, setActualizandoId] = useState(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const { motivos: filas } = await llamarApi('/motivos-aviso-previo');
      setMotivos(filas);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  // El interruptor de la fila avisa «Cambio guardado.» o deja el error a su pie.
  async function toggleActivo(fila) {
    setActualizandoId(fila.id);
    try {
      await llamarApi(`/motivos-aviso-previo/${fila.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ nombre: fila.nombre, activo: !fila.activo }),
      });
      recargar();
    } finally {
      setActualizandoId(null);
    }
  }

  async function crear() {
    setGuardando(true);
    setError(null);
    try {
      await llamarApi('/motivos-aviso-previo', { method: 'POST', body: JSON.stringify({ nombre: nombreNuevo }) });
      setNombreNuevo('');
      setCreandoNuevo(false);
      recargar();
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <section className="config-tarjeta config-ancho">
      <div className="config-titulo-con-accion">
        <h2>{t.configuracion.motivos_aviso_previo_titulo}</h2>
        <Button onClick={() => setCreandoNuevo(true)}>{t.configuracion.motivos_aviso_previo_nuevo}</Button>
      </div>
      {estado === 'listo' && error && <Alert variant="error">{error}</Alert>}
      <EstadoLista estado={estado} error={error} vacio={estado === 'listo' && motivos.length === 0} recargar={recargar}>
        <table className="panel-tabla">
          <thead>
            <tr>
              <th>{t.configuracion.motivos_aviso_previo_col_nombre}</th>
              <th>{t.configuracion.documentos_tipos_col_activo}</th>
            </tr>
          </thead>
          <tbody>
            {motivos.map((m) => (
              <tr key={m.id}>
                <td>{m.nombre}</td>
                <td>
                  <InterruptorDeFila
                    valor={m.activo}
                    guardar={() => toggleActivo(m)}
                    deshabilitado={actualizandoId === m.id}
                    etiqueta={con(t.comun.campo_de_fila, { campo: t.configuracion.documentos_tipos_col_activo, nombre: m.nombre })}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </EstadoLista>

      {creandoNuevo && (
        <div className="panel-modal-fondo" onClick={() => setCreandoNuevo(false)}>
          <div className="panel-modal" onClick={(e) => e.stopPropagation()} {...modal.props}>
            <h2 id={modal.idTitulo}>{t.configuracion.motivos_aviso_previo_nuevo}</h2>
            <FormField label={t.configuracion.motivos_aviso_previo_col_nombre} name="nombre" value={nombreNuevo} onChange={(e) => setNombreNuevo(e.target.value)} required />
            <div className="panel-modal-acciones">
              <Button variant="secondary" onClick={() => setCreandoNuevo(false)} disabled={guardando}>{t.comun.cancelar}</Button>
              <Button onClick={crear} disabled={guardando || !nombreNuevo}>{guardando ? t.comun.guardando : t.comun.guardar}</Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function TabServiciosPersonalEmergencia() {
  const { t } = useLocale();
  const prestadoraId = usePrestadoraActual();
  const confirmarDestructivo = useConfirmarDestructivo();
  const [personal, setPersonal] = useState([]);
  const [asistentes, setAsistentes] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [creandoNuevo, setCreandoNuevo] = useState(false);
  const [actualizandoId, setActualizandoId] = useState(null);

  const recargar = useCallback(async () => {
    if (!prestadoraId) return;
    setEstado('cargando');
    setError(null);
    try {
      const [{ personal: filas }, { data: asistentesData, error: errorAsistentes }] = await Promise.all([
        llamarApi('/personal-emergencia'),
        /* Anotar a alguien como personal de emergencia es ponerlo en la lista de a quién llamar
           cuando se cae un turno de guardia, o sea repartir trabajo: quien ya no está en la Prestadora no
           puede entrar ahí. Acá sí se filtra en la consulta, y no en el desplegable como en las
           otras puertas, porque esta lista no se usa para mostrar a nadie —los nombres de la
           tabla de arriba salen de `/personal-emergencia`, no de esto—, así que no hay ningún
           nombre que se pueda quedar sin dueño. El valor sale de `ESTADO_ACTIVO` y no escrito a
           mano: es la misma regla que contesta `estaEnElPadron`, y una consulta a la base no
           puede llamar a una función de JavaScript (regla 12 de CLAUDE.md §7). */
        supabase.from('asistentes').select('id, nombre').eq('prestadora_id', prestadoraId).eq('estado', ESTADO_ACTIVO).eq('cuenta_desactivada', false).order('nombre'),
      ]);
      if (errorAsistentes) throw errorAsistentes;
      setPersonal(filas);
      setAsistentes(asistentesData ?? []);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [prestadoraId, t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  // El interruptor de la fila avisa «Cambio guardado.» o deja el error a su pie.
  async function toggleActivo(fila) {
    setActualizandoId(fila.id);
    try {
      await llamarApi(`/personal-emergencia/${fila.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ activo: !fila.activo }),
      });
      recargar();
    } finally {
      setActualizandoId(null);
    }
  }

  async function borrar(fila) {
    if (!(await confirmarDestructivo(t.configuracion.personal_emergencia_confirmar_borrar))) return;
    setActualizandoId(fila.id);
    try {
      await llamarApi(`/personal-emergencia/${fila.id}`, { method: 'DELETE' });
      recargar();
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setActualizandoId(null);
    }
  }

  return (
    <section className="config-tarjeta config-ancho">
      <div className="config-titulo-con-accion">
        <h2>{t.configuracion.personal_emergencia_titulo}</h2>
        <Button onClick={() => setCreandoNuevo(true)}>{t.configuracion.personal_emergencia_nuevo}</Button>
      </div>
      {estado === 'listo' && error && <Alert variant="error">{error}</Alert>}
      <EstadoLista
        estado={estado}
        error={error}
        vacio={estado === 'listo' && personal.length === 0}
        recargar={recargar}
        mensajeVacio={t.configuracion.personal_emergencia_vacio}
      >
        <table className="panel-tabla">
          <thead>
            <tr>
              <th>{t.configuracion.personal_emergencia_col_asistente}</th>
              <th>{t.configuracion.personal_emergencia_col_tipo}</th>
              <th>{t.configuracion.personal_emergencia_col_activo}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {personal.map((fila) => (
              <tr key={fila.id}>
                <td>{fila.asistentes?.nombre || '—'}</td>
                <td>{t.configuracion[`personal_emergencia_tipo_${fila.tipo}`]}</td>
                <td>
                  <InterruptorDeFila
                    valor={fila.activo}
                    guardar={() => toggleActivo(fila)}
                    deshabilitado={actualizandoId === fila.id}
                    etiqueta={con(t.comun.campo_de_fila, {
                      campo: t.configuracion.documentos_tipos_col_activo,
                      nombre: fila.asistentes?.nombre || t.configuracion[`personal_emergencia_tipo_${fila.tipo}`],
                    })}
                  />
                </td>
                <td>
                  <div className="config-acciones-en-fila">
                    <Button variant="secondary" onClick={() => borrar(fila)} disabled={actualizandoId === fila.id}>{t.comun.borrar}</Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </EstadoLista>

      {creandoNuevo && (
        <NuevoPersonalEmergencia
          asistentes={asistentes}
          onClose={() => setCreandoNuevo(false)}
          onCreado={() => { setCreandoNuevo(false); recargar(); }}
        />
      )}
    </section>
  );
}

function NuevoPersonalEmergencia({ asistentes, onClose, onCreado }) {
  const modal = useModalAccesible(onClose);
  const { t } = useLocale();
  const [asistenteId, setAsistenteId] = useState('');
  const [tipo, setTipo] = useState('franquero');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);

  async function handleGuardar() {
    setGuardando(true);
    setError(null);
    try {
      await llamarApi('/personal-emergencia', {
        method: 'POST',
        body: JSON.stringify({ asistente_id: asistenteId, tipo }),
      });
      onCreado();
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="panel-modal-fondo" onClick={onClose}>
      <div className="panel-modal" onClick={(e) => e.stopPropagation()} {...modal.props}>
        <h2 id={modal.idTitulo}>{t.configuracion.personal_emergencia_nuevo}</h2>
        {error && <Alert variant="error">{error}</Alert>}
        <FormField
          label={t.configuracion.personal_emergencia_col_asistente}
          name="asistente_id"
          type="select"
          value={asistenteId}
          onChange={(e) => setAsistenteId(e.target.value)}
          required
        >
          <option value="">{t.configuracion.escalada_prioridad_vacio}</option>
          {asistentes.map((a) => (
            <option key={a.id} value={a.id}>{a.nombre}</option>
          ))}
        </FormField>
        <FormField
          label={t.configuracion.personal_emergencia_col_tipo}
          name="tipo"
          type="select"
          value={tipo}
          onChange={(e) => setTipo(e.target.value)}
        >
          {TIPOS_PERSONAL_EMERGENCIA.map((tipoOpcion) => (
            <option key={tipoOpcion} value={tipoOpcion}>{t.configuracion[`personal_emergencia_tipo_${tipoOpcion}`]}</option>
          ))}
        </FormField>
        <div className="panel-modal-acciones">
          <Button variant="secondary" onClick={onClose} disabled={guardando}>{t.comun.cancelar}</Button>
          <Button onClick={handleGuardar} disabled={guardando || !asistenteId}>
            {guardando ? t.comun.guardando : t.comun.guardar}
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * El formulario de un nivel de la escalada de relevo, para crearlo o para editarlo.
 *
 * Sin `nivelExistente` crea uno nuevo; con él, modifica ese. Es un solo formulario a propósito:
 * hasta el pendiente #101 se podía crear un nivel y borrarlo, pero no corregirlo, así que
 * cambiar los minutos de demora obligaba a borrar la fila y escribirla de nuevo entera —con el
 * mensaje y el orden de prioridad incluidos—, y en el medio la Prestadora se quedaba sin nivel.
 */
function NivelEscalada({ nivelExistente, onClose, onGuardado }) {
  const modal = useModalAccesible(onClose);
  const { t } = useLocale();
  const [nivel, setNivel] = useState(nivelExistente ? String(nivelExistente.nivel) : '');
  const [minutosDemora, setMinutosDemora] = useState(
    nivelExistente?.minutos_demora === null || nivelExistente?.minutos_demora === undefined
      ? ''
      : String(nivelExistente.minutos_demora),
  );
  // Siempre cuatro casillas: son los cuatro roles posibles, y las que sobran quedan vacías.
  const [ordenPrioridad, setOrdenPrioridad] = useState(() => {
    const guardado = nivelExistente?.orden_prioridad ?? [];
    return [0, 1, 2, 3].map((i) => guardado[i] ?? '');
  });
  const [plantillaMensaje, setPlantillaMensaje] = useState(nivelExistente?.plantilla_mensaje ?? '');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);

  function setPrioridad(indice, valor) {
    setOrdenPrioridad((actual) => actual.map((v, i) => (i === indice ? valor : v)));
  }

  async function handleGuardar() {
    setGuardando(true);
    setError(null);
    try {
      await llamarApi(
        nivelExistente ? `/escalada-relevo/${nivelExistente.id}` : '/escalada-relevo',
        {
          method: nivelExistente ? 'PATCH' : 'POST',
          body: JSON.stringify({
            nivel: Number(nivel),
            minutos_demora: minutosDemora === '' ? null : Number(minutosDemora),
            orden_prioridad: ordenPrioridad.filter(Boolean),
            plantilla_mensaje: plantillaMensaje,
          }),
        },
      );
      onGuardado();
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="panel-modal-fondo" onClick={onClose}>
      <div className="panel-modal" onClick={(e) => e.stopPropagation()} {...modal.props}>
        <h2 id={modal.idTitulo}>
          {nivelExistente
            ? con(t.configuracion.escalada_editar_nivel_numero, { nivel: nivelExistente.nivel })
            : t.configuracion.escalada_nuevo_nivel}
        </h2>
        {error && <Alert variant="error">{error}</Alert>}
        <div className="molde-formgrid">
          <FormField label={t.configuracion.escalada_col_nivel} name="nivel" type="number" value={nivel} onChange={(e) => setNivel(e.target.value)} required />
          <FormField label={t.configuracion.escalada_minutos_label} name="minutos_demora" type="number" value={minutosDemora} onChange={(e) => setMinutosDemora(e.target.value)} />
          {ordenPrioridad.map((valor, indice) => (
            <FormField
              key={indice}
              label={`${t.configuracion.escalada_prioridad_label} ${indice + 1}`}
              name={`prioridad_${indice}`}
              type="select"
              value={valor}
              onChange={(e) => setPrioridad(indice, e.target.value)}
            >
              <option value="">{t.configuracion.escalada_prioridad_vacio}</option>
              {ROLES_RELEVO.map((rol) => (
                <option key={rol} value={rol}>{etiquetaDelRol(t, rol)}</option>
              ))}
            </FormField>
          ))}
          <div className="molde-ancho">
            <FormField
              label={t.configuracion.escalada_col_mensaje}
              name="plantilla_mensaje"
              type="textarea"
              value={plantillaMensaje}
              onChange={(e) => setPlantillaMensaje(e.target.value)}
              required
            />
          </div>
        </div>
        <div className="panel-modal-acciones">
          <Button variant="secondary" onClick={onClose} disabled={guardando}>{t.comun.cancelar}</Button>
          <Button onClick={handleGuardar} disabled={guardando || !nivel || !plantillaMensaje}>
            {guardando ? t.comun.guardando : t.comun.guardar}
          </Button>
        </div>
      </div>
    </div>
  );
}

function TabVitales() {
  const { t } = useLocale();
  const prestadoraId = usePrestadoraActual();
  const [rangos, setRangos] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [guardandoSigno, setGuardandoSigno] = useState(null);
  const [erroresPorSigno, setErroresPorSigno] = useState({});
  const [editandoAutorizacion, setEditandoAutorizacion] = useState(false);
  // Lo último que quedó guardado de cada signo: salir del casillero sin cambiar nada no manda nada.
  const guardados = useRef({});

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    const { data, error: errorConsulta } = await informacionDeSalud
      .from('rangos_referencia_vitales')
      .select('*')
      .eq('prestadora_id', prestadoraId)
      .is('paciente_id', null)
      .order('signo');
    if (errorConsulta) {
      setError(mensajeDeError(errorConsulta, t));
      setEstado('error');
      return;
    }
    guardados.current = Object.fromEntries(
      (data ?? []).map((f) => [f.signo, { valor_min: String(f.valor_min), valor_max: String(f.valor_max) }]),
    );
    setRangos(data ?? []);
    setEstado('listo');
  }, [prestadoraId, t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  function set(signo, campo, valor) {
    setRangos((filas) => filas.map((f) => (f.signo === signo ? { ...f, [campo]: valor } : f)));
  }

  async function guardarAlSalir(fila) {
    const anterior = guardados.current[fila.signo];
    const actual = { valor_min: String(fila.valor_min), valor_max: String(fila.valor_max) };
    if (anterior && anterior.valor_min === actual.valor_min && anterior.valor_max === actual.valor_max) return;
    setGuardandoSigno(fila.signo);
    setErroresPorSigno((e) => ({ ...e, [fila.signo]: null }));
    const { error: errorUpdate } = await informacionDeSalud
      .from('rangos_referencia_vitales')
      .update({
        valor_min: Number(fila.valor_min),
        valor_max: Number(fila.valor_max),
        updated_at: new Date().toISOString(),
      })
      .eq('id', fila.id);
    setGuardandoSigno(null);
    if (errorUpdate) {
      setErroresPorSigno((e) => ({ ...e, [fila.signo]: mensajeDeError(errorUpdate, t) || t.configuracion.interruptor_no_guardado }));
      return;
    }
    guardados.current[fila.signo] = actual;
    avisar(t.configuracion.interruptor_guardado);
  }

  function alPresionarTecla(e) {
    if (e.key === 'Enter') e.currentTarget.blur();
  }

  return (
    <section className="config-tarjeta config-ancho">
      <div className="config-titulo-con-accion">
        <h2>{t.configuracion.vitales_titulo}</h2>
        <Button variant="secondary" onClick={() => setEditandoAutorizacion(true)}>
          {t.vitales_autorizacion.autorizacion}
        </Button>
      </div>
      <EstadoLista estado={estado} error={error} vacio={estado === 'listo' && rangos.length === 0} recargar={recargar}>
        <table className="panel-tabla">
          <thead>
            <tr>
              <th>{t.configuracion.vitales_col_signo}</th>
              <th>{t.configuracion.vitales_col_min}</th>
              <th>{t.configuracion.vitales_col_max}</th>
              <th>{t.configuracion.vitales_col_unidad}</th>
            </tr>
          </thead>
          <tbody>
            {rangos.map((fila) => {
              /* El nombre del signo se resuelve una sola vez porque lo usan la celda visible y
                 los dos campos, que fuera del renglón se leerían como "Mínimo" a secas. */
              const nombreSigno = t.configuracion[`vitales_signo_${fila.signo}`];
              const errorDelSigno = erroresPorSigno[fila.signo];
              const idError = `vitales-error-${fila.signo}`;
              const comunes = {
                type: 'number',
                step: '0.1',
                disabled: guardandoSigno === fila.signo,
                onBlur: () => guardarAlSalir(fila),
                onKeyDown: alPresionarTecla,
                'aria-invalid': errorDelSigno ? 'true' : undefined,
                'aria-describedby': errorDelSigno ? idError : undefined,
              };
              return (
                <tr key={fila.signo}>
                  <td>
                    {nombreSigno}
                    {errorDelSigno && <span className="form-error config-error-de-fila" id={idError} role="alert">{errorDelSigno}</span>}
                  </td>
                  <td><input {...comunes} value={fila.valor_min} onChange={(e) => set(fila.signo, 'valor_min', e.target.value)} aria-label={con(t.comun.campo_de_fila, { campo: t.configuracion.vitales_col_min, nombre: nombreSigno })} /></td>
                  <td><input {...comunes} value={fila.valor_max} onChange={(e) => set(fila.signo, 'valor_max', e.target.value)} aria-label={con(t.comun.campo_de_fila, { campo: t.configuracion.vitales_col_max, nombre: nombreSigno })} /></td>
                  <td>{fila.unidad}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </EstadoLista>
      {editandoAutorizacion && <AutorizacionSignosVitales onClose={() => setEditandoAutorizacion(false)} />}
    </section>
  );
}

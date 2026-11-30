import { useCallback, useEffect, useState } from 'react';
import { con } from '../../lib/textos';
import { useLocale } from '../../i18n/LocaleContext';
import { useConfirmarDestructivo } from '../../context/ConfirmacionContext';
import { llamarApiConfiguracion as llamarApi } from '../../lib/apiConfiguracion';
import { Button } from '../../components/ui/Button';
import { FormField } from '../../components/ui/FormField';
import { Alert } from '../../components/ui/Alert';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { mensajeDeError } from '../../lib/errores';
import { fechaVisible } from '../../lib/fechaVisible';
import '../../styles/molde-paginas.css';

/* La inscripción de las bases de datos personales ante el organismo de control del país.
   ==========================================================================

   QUÉ ES. El trámite se hace en el sitio oficial, con el enlace que trae el backend del catálogo
   del país. Acá se anota lo que el organismo entregó: el código de responsable con su fecha, y
   cada base con su fecha de inscripción y la de su última modificación.

   CUÁNDO APARECE. Sólo si el país de la Prestadora pide el trámite: el backend contesta
   `aplica: false` en los demás, y entonces la sección no se dibuja.

   SIN VENCIMIENTOS. La inscripción no se renueva por plazo, así que no se muestra ninguno.

   QUÉ VALIDA. Lo mismo que el backend, que es el que decide: cuáles son obligatorios y que la
   última modificación no sea anterior a la inscripción. Los textos al pie del campo aparecen al
   apretar guardar y se van solos cuando el dato se completa. */

const BASE_VACIA = { nombre: '', numero_de_inscripcion: '', inscripta_el: '', ultima_modificacion_el: '' };

const RUTA = '/inscripcion-de-las-bases-de-datos';

export function InscripcionDeLasBasesDeDatos() {
  const { t } = useLocale();
  const [datos, setDatos] = useState(null);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      setDatos(await llamarApi(RUTA));
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  // Después de guardar o borrar se vuelve a leer sin el cartel de carga, para que los
  // formularios no se rearmen y el aviso de guardado quede a la vista.
  const refrescar = useCallback(async () => {
    try {
      setDatos(await llamarApi(RUTA));
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  if (estado === 'listo' && datos?.aplica !== true) return null;

  return (
    <section className="panel-tarjeta">
      <div className="panel-tarjeta-titulo">
        <h2>{t.configuracion.inscripcion_titulo}</h2>
        {datos?.enlace_del_tramite && (
          <a className="panel-enlace" href={datos.enlace_del_tramite} target="_blank" rel="noopener noreferrer">
            {t.configuracion.inscripcion_ir_al_tramite}
          </a>
        )}
      </div>
      <EstadoLista estado={estado} error={error} vacio={false} recargar={recargar}>
        {datos && (
          <>
            <ElResponsable guardado={datos.responsable} alGuardar={refrescar} />
            <LasBases bases={datos.bases ?? []} alCambiar={refrescar} />
          </>
        )}
      </EstadoLista>
    </section>
  );
}

/* El código de responsable y su fecha. Una sola fila por Prestadora: guardar la reemplaza. */
function ElResponsable({ guardado, alGuardar }) {
  const { t } = useLocale();
  const [form, setForm] = useState({
    codigo_de_responsable: guardado?.codigo_de_responsable ?? '',
    inscripto_el: guardado?.inscripto_el ?? '',
  });
  const [intentado, setIntentado] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);
  const [listo, setListo] = useState(false);

  const faltaCodigo = intentado && !form.codigo_de_responsable.trim();
  const faltaFecha = intentado && !form.inscripto_el;

  function set(campo, valor) {
    setForm((f) => ({ ...f, [campo]: valor }));
    setListo(false);
  }

  async function guardar() {
    setIntentado(true);
    if (!form.codigo_de_responsable.trim() || !form.inscripto_el) {
      document.getElementById(!form.codigo_de_responsable.trim() ? 'field-codigo_de_responsable' : 'field-inscripto_el')?.focus();
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      await llamarApi(`${RUTA}/responsable`, { method: 'PUT', body: JSON.stringify(form) });
      setListo(true);
      alGuardar();
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <>
      {error && <Alert variant="error">{error}</Alert>}
      {listo && <Alert variant="info">{t.comun.guardar} <span aria-hidden="true">✓</span></Alert>}
      <div className="molde-formgrid">
        <FormField
          label={t.configuracion.inscripcion_codigo_de_responsable}
          name="codigo_de_responsable"
          required
          value={form.codigo_de_responsable}
          error={faltaCodigo ? t.formularios.falta_un_dato_obligatorio : null}
          onChange={(e) => set('codigo_de_responsable', e.target.value)}
        />
        <FormField
          label={t.configuracion.inscripcion_responsable_inscripto_el}
          name="inscripto_el"
          type="date"
          required
          value={form.inscripto_el}
          error={faltaFecha ? t.formularios.falta_un_dato_obligatorio : null}
          onChange={(e) => set('inscripto_el', e.target.value)}
        />
      </div>
      <div className="molde-acciones">
        <Button onClick={guardar} disabled={guardando}>{guardando ? t.comun.guardando : t.comun.guardar}</Button>
      </div>
    </>
  );
}

/* Las bases inscriptas: la tabla, y el formulario para agregar una o cambiarla. */
function LasBases({ bases, alCambiar }) {
  const { t, locale } = useLocale();
  const confirmarDestructivo = useConfirmarDestructivo();
  // null: no se está cargando ninguna; 'nueva': una base nueva; si no, el id de la que se cambia.
  const [editando, setEditando] = useState(null);
  const [borrando, setBorrando] = useState(null);
  const [error, setError] = useState(null);

  async function borrar(base) {
    if (!(await confirmarDestructivo(t.configuracion.inscripcion_confirmar_borrar_base))) return;
    setBorrando(base.id);
    setError(null);
    try {
      await llamarApi(`${RUTA}/bases/${base.id}`, { method: 'DELETE' });
      alCambiar();
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setBorrando(null);
    }
  }

  const terminar = () => {
    setEditando(null);
    alCambiar();
  };

  return (
    <>
      <div className="panel-tarjeta-titulo">
        <h3>{t.configuracion.inscripcion_bases_titulo}</h3>
        {editando === null && (
          <Button onClick={() => setEditando('nueva')}>{t.configuracion.inscripcion_agregar_base}</Button>
        )}
      </div>
      {error && <Alert variant="error">{error}</Alert>}
      {editando === 'nueva' && <FormularioDeLaBase onCancelar={() => setEditando(null)} onGuardada={terminar} />}
      <EstadoLista
        estado="listo"
        vacio={bases.length === 0}
        mensajeVacio={editando === 'nueva' ? undefined : t.configuracion.inscripcion_sin_bases}
      >
        <table className="panel-tabla">
          <thead>
            <tr>
              <th>{t.configuracion.inscripcion_col_base}</th>
              <th>{t.configuracion.inscripcion_col_numero}</th>
              <th>{t.configuracion.inscripcion_col_inscripta_el}</th>
              <th>{t.configuracion.inscripcion_col_ultima_modificacion_el}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {bases.map((base) => (editando === base.id ? (
              <tr key={base.id}>
                <td colSpan={5}>
                  <FormularioDeLaBase base={base} onCancelar={() => setEditando(null)} onGuardada={terminar} />
                </td>
              </tr>
            ) : (
              <tr key={base.id}>
                <td><b>{base.nombre}</b></td>
                <td>{base.numero_de_inscripcion || '—'}</td>
                <td>{fechaVisible(base.inscripta_el, locale)}</td>
                <td>{fechaVisible(base.ultima_modificacion_el, locale)}</td>
                <td>
                  <div className="molde-acciones">
                    <Button
                      variant="secondary"
                      onClick={() => setEditando(base.id)}
                      disabled={editando !== null || borrando === base.id}
                      aria-label={con(t.comun.campo_de_fila, { campo: t.comun.editar, nombre: base.nombre })}
                    >
                      {t.comun.editar}
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => borrar(base)}
                      disabled={editando !== null || borrando === base.id}
                      aria-label={con(t.comun.campo_de_fila, { campo: t.comun.borrar, nombre: base.nombre })}
                    >
                      {t.comun.borrar}
                    </Button>
                  </div>
                </td>
              </tr>
            )))}
          </tbody>
        </table>
      </EstadoLista>
    </>
  );
}

/* Una base, nueva o para cambiar. */
function FormularioDeLaBase({ base, onCancelar, onGuardada }) {
  const { t } = useLocale();
  const [form, setForm] = useState(() => ({
    nombre: base?.nombre ?? BASE_VACIA.nombre,
    numero_de_inscripcion: base?.numero_de_inscripcion ?? BASE_VACIA.numero_de_inscripcion,
    inscripta_el: base?.inscripta_el ?? BASE_VACIA.inscripta_el,
    ultima_modificacion_el: base?.ultima_modificacion_el ?? BASE_VACIA.ultima_modificacion_el,
  }));
  const [intentado, setIntentado] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);

  const faltaNombre = !form.nombre.trim();
  const faltaFecha = !form.inscripta_el;
  const modificacionAnterior = Boolean(form.ultima_modificacion_el && form.inscripta_el
    && form.ultima_modificacion_el < form.inscripta_el);

  const set = (campo, valor) => setForm((f) => ({ ...f, [campo]: valor }));

  async function guardar() {
    setIntentado(true);
    const primero = faltaNombre ? 'nombre' : faltaFecha ? 'inscripta_el' : modificacionAnterior ? 'ultima_modificacion_el' : null;
    if (primero) {
      document.getElementById(`field-base_${primero}`)?.focus();
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      await llamarApi(base ? `${RUTA}/bases/${base.id}` : `${RUTA}/bases`, {
        method: base ? 'PATCH' : 'POST',
        body: JSON.stringify(form),
      });
      onGuardada();
    } catch (err) {
      setError(mensajeDeError(err, t));
      setGuardando(false);
    }
  }

  return (
    <>
      {error && <Alert variant="error">{error}</Alert>}
      <div className="molde-formgrid">
        <FormField
          label={t.configuracion.inscripcion_base_nombre}
          name="base_nombre"
          required
          value={form.nombre}
          error={intentado && faltaNombre ? t.formularios.falta_un_dato_obligatorio : null}
          onChange={(e) => set('nombre', e.target.value)}
        />
        <FormField
          label={t.configuracion.inscripcion_base_numero}
          name="base_numero_de_inscripcion"
          value={form.numero_de_inscripcion}
          onChange={(e) => set('numero_de_inscripcion', e.target.value)}
        />
        <FormField
          label={t.configuracion.inscripcion_base_inscripta_el}
          name="base_inscripta_el"
          type="date"
          required
          value={form.inscripta_el}
          error={intentado && faltaFecha ? t.formularios.falta_un_dato_obligatorio : null}
          onChange={(e) => set('inscripta_el', e.target.value)}
        />
        <FormField
          label={t.configuracion.inscripcion_base_ultima_modificacion_el}
          name="base_ultima_modificacion_el"
          type="date"
          min={form.inscripta_el || undefined}
          value={form.ultima_modificacion_el}
          error={intentado && modificacionAnterior ? t.configuracion.inscripcion_modificacion_anterior : null}
          onChange={(e) => set('ultima_modificacion_el', e.target.value)}
        />
      </div>
      <div className="molde-acciones">
        <Button variant="secondary" onClick={onCancelar} disabled={guardando}>{t.comun.cancelar}</Button>
        <Button onClick={guardar} disabled={guardando}>{guardando ? t.comun.guardando : t.comun.guardar}</Button>
      </div>
    </>
  );
}

import { Fragment, useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { llamarApiConfiguracion as llamarApi } from '../../lib/apiConfiguracion';
import { mensajeDeError } from '../../lib/errores';
import { con } from '../../lib/textos';
import {
  agregarGrupo,
  ALERTAS_TEMPRANAS,
  CAMPOS_DEL_RELEVO,
  confirmacionPreviaValida,
  cuerpoDelRelevo,
  esObligatorio,
  esVisible,
  ETIQUETA_DEL_GRUPO,
  formularioInicial,
  gruposQueFaltan,
  bordesDeMinutos,
  moverEnLaLista,
  problemasDelRelevo,
  quitarGrupo,
} from '../../lib/configuracionDelRelevo';
import { Button } from '../../components/ui/Button';
import { FormField } from '../../components/ui/FormField';
import { Alert } from '../../components/ui/Alert';
import { EstadoLista } from '../../components/layout/EstadoLista';
import '../../styles/molde-paginas.css';
import './avisos.css';

/* LA CONFIGURACIÓN DEL RELEVO, en Configuración › Mensajes.
   ==========================================================================

   Lo que la Prestadora decide para cuando el relevo no llega. Los campos salen de
   `lib/configuracionDelRelevo.js`: esta pantalla los recorre y no dibuja ninguno a mano.

   Mientras no está confirmada, el formulario muestra la sugerencia del backend y una franja dice
   que no se pueden asignar turnos de guardia. El botón dice «Confirmar»; ya confirmada, «Guardar».

   Las cinco alertas tempranas van abajo, cada una con su interruptor, y se guardan al tocarlas.
   Debajo, los minutos de anticipación con que el Asistente confirma que va al turno de guardia,
   con su propio botón de guardar.

   `onGuardado` avisa a la tarjeta de la escalada, que muestra el Coordinador de respaldo y la
   convocatoria automática en su resumen y tiene que volver a leerlos. */
export function ConfiguracionDelRelevo({ onGuardado }) {
  const { t } = useLocale();
  const [estado, setEstado] = useState('cargando');
  const [errorDeCarga, setErrorDeCarga] = useState(null);
  const [form, setForm] = useState(null);
  const [confirmado, setConfirmado] = useState(false);
  const [coordinadores, setCoordinadores] = useState([]);
  const [alertas, setAlertas] = useState({});
  const [intentoGuardar, setIntentoGuardar] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [guardado, setGuardado] = useState(false);
  const [error, setError] = useState(null);
  const [alertaGuardando, setAlertaGuardando] = useState(null);
  const [minutosConfirmacion, setMinutosConfirmacion] = useState('');
  const [limitesConfirmacion, setLimitesConfirmacion] = useState(null);
  const [intentoGuardarConfirmacion, setIntentoGuardarConfirmacion] = useState(false);
  const [guardandoConfirmacion, setGuardandoConfirmacion] = useState(false);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setErrorDeCarga(null);
    try {
      const [respuestaRelevo, respuestaAlertas] = await Promise.all([
        llamarApi('/relevo'),
        llamarApi('/alertas-tempranas'),
      ]);
      setForm(formularioInicial(respuestaRelevo.relevo, respuestaRelevo.sugerencia));
      setConfirmado(respuestaRelevo.relevo?.confirmado === true);
      setCoordinadores(respuestaRelevo.coordinadores ?? []);
      setAlertas(respuestaAlertas.alertas ?? {});
      setMinutosConfirmacion(respuestaAlertas.minutos_confirmacion_previa ?? '');
      setLimitesConfirmacion(respuestaAlertas.limites_confirmacion_previa ?? null);
      setEstado('listo');
    } catch (err) {
      setErrorDeCarga(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  // Los textos al pie del campo aparecen al apretar el botón y se van solos al completar el dato.
  const problemas = form && intentoGuardar ? problemasDelRelevo(form) : {};
  const textoDelProblema = (problema, campo) => {
    if (problema === 'minutos') return con(t.configuracion.relevo_minutos_invalidos, bordesDeMinutos(campo));
    if (problema === 'segundos') return t.configuracion.relevo_segundos_invalidos;
    if (problema === 'mas_lento') return t.configuracion.relevo_sonido_mas_lento;
    if (problema === 'orden_vacio') return t.configuracion.relevo_orden_vacio;
    return t.configuracion.relevo_falta_el_dato;
  };

  function set(clave, valor) {
    setForm((f) => ({ ...f, [clave]: valor }));
    setGuardado(false);
  }

  async function confirmar() {
    setIntentoGuardar(true);
    const faltan = Object.keys(problemasDelRelevo(form));
    if (faltan.length > 0) {
      setGuardado(false);
      setError(t.configuracion.relevo_revise_los_datos);
      document.getElementById(`field-${faltan[0]}`)?.focus();
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      await llamarApi('/relevo', { method: 'PUT', body: JSON.stringify(cuerpoDelRelevo(form)) });
      setConfirmado(true);
      setGuardado(true);
      setIntentoGuardar(false);
      onGuardado?.();
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setGuardando(false);
    }
  }

  async function cambiarAlerta(clave, activa) {
    setAlertaGuardando(clave);
    setError(null);
    try {
      await llamarApi('/alertas-tempranas', { method: 'PATCH', body: JSON.stringify({ [clave]: activa }) });
      setAlertas((a) => ({ ...a, [clave]: activa }));
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setAlertaGuardando(null);
    }
  }

  const problemaConfirmacion = intentoGuardarConfirmacion && !confirmacionPreviaValida(minutosConfirmacion, limitesConfirmacion)
    ? con(t.configuracion.relevo_minutos_invalidos, limitesConfirmacion ?? {})
    : undefined;

  async function guardarConfirmacion() {
    setIntentoGuardarConfirmacion(true);
    setGuardado(false);
    if (!confirmacionPreviaValida(minutosConfirmacion, limitesConfirmacion)) {
      document.getElementById('field-minutos_confirmacion_previa')?.focus();
      return;
    }
    setGuardandoConfirmacion(true);
    setError(null);
    try {
      const minutos = Number(minutosConfirmacion);
      await llamarApi('/alertas-tempranas', { method: 'PATCH', body: JSON.stringify({ minutos_confirmacion_previa: minutos }) });
      setMinutosConfirmacion(minutos);
      setIntentoGuardarConfirmacion(false);
      setGuardado(true);
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setGuardandoConfirmacion(false);
    }
  }

  // Se llama como función y no como componente: un componente definido acá adentro se volvería a
  // montar en cada tecla y el casillero perdería el foco.
  function campoDibujado(campo) {
    const etiqueta = campo.etiqueta(t);
    const obligatorio = esObligatorio(campo, form);
    const problema = problemas[campo.clave] ? textoDelProblema(problemas[campo.clave], campo) : undefined;
    const valor = form[campo.clave];

    if (campo.tipo === 'coordinador') {
      return (
        <FormField
          label={etiqueta}
          name={campo.clave}
          type="select"
          required={obligatorio}
          error={problema}
          value={valor ?? ''}
          onChange={(e) => set(campo.clave, e.target.value || null)}
        >
          <option value="">{t.configuracion.escalada_prioridad_vacio}</option>
          {coordinadores.map((c) => (
            <option key={c.id} value={c.id}>{c.nombre}</option>
          ))}
        </FormField>
      );
    }

    if (campo.tipo === 'minutos') {
      return (
        <FormField
          label={etiqueta}
          name={campo.clave}
          type="number"
          min={bordesDeMinutos(campo).minimo}
          max={bordesDeMinutos(campo).maximo}
          required={obligatorio}
          error={problema}
          value={valor ?? ''}
          onChange={(e) => set(campo.clave, e.target.value)}
        />
      );
    }

    if (campo.tipo === 'segundos') {
      return (
        <FormField
          label={etiqueta}
          name={campo.clave}
          type="number"
          min={1}
          step={1}
          required={obligatorio}
          error={problema}
          value={valor ?? ''}
          onChange={(e) => set(campo.clave, e.target.value)}
        />
      );
    }

    if (campo.tipo === 'interruptor') {
      return (
        <div className="molde-ancho">
          <FormField
            label={etiqueta}
            name={campo.clave}
            type="checkbox"
            checked={valor === true}
            onChange={(e) => set(campo.clave, e.target.checked)}
          />
        </div>
      );
    }

    if (campo.tipo === 'opciones') {
      return (
        <div className="molde-ancho form-field">
          <fieldset aria-invalid={problema ? 'true' : undefined}>
            <legend>{etiqueta}{obligatorio && <span className="required">*</span>}</legend>
            <div className="avisos-acciones-fila">
              {campo.opciones.map((opcion) => (
                <label key={opcion}>
                  <input
                    type="radio"
                    id={opcion === campo.opciones[0] ? `field-${campo.clave}` : undefined}
                    name={campo.clave}
                    value={opcion}
                    checked={valor === opcion}
                    onChange={() => set(campo.clave, opcion)}
                  />{' '}
                  {campo.etiquetaDeOpcion(t, opcion)}
                </label>
              ))}
            </div>
          </fieldset>
          {problema && <span className="form-error">{problema}</span>}
        </div>
      );
    }

    // El orden de llamado: una lista que se reordena con Subir y Bajar.
    const lista = valor ?? [];
    const faltan = gruposQueFaltan(lista);
    return (
      <div className="molde-ancho form-field">
        <h3 className="avisos-subtitulo">{etiqueta}{obligatorio && <span className="required">*</span>}</h3>
        <ol id={`field-${campo.clave}`} tabIndex={-1}>
          {lista.map((grupo, indice) => (
            <li className="panel-fila-alerta" key={grupo}>
              <span>{ETIQUETA_DEL_GRUPO[grupo](t)}</span>
              <div className="avisos-acciones-fila">
                <Button variant="secondary" disabled={indice === 0} onClick={() => set(campo.clave, moverEnLaLista(lista, indice, -1))}>
                  {t.configuracion.relevo_subir}
                </Button>
                <Button variant="secondary" disabled={indice === lista.length - 1} onClick={() => set(campo.clave, moverEnLaLista(lista, indice, 1))}>
                  {t.configuracion.relevo_bajar}
                </Button>
                <Button variant="secondary" onClick={() => set(campo.clave, quitarGrupo(lista, grupo))}>
                  {t.configuracion.relevo_quitar}
                </Button>
              </div>
            </li>
          ))}
        </ol>
        {faltan.length > 0 && (
          <div className="avisos-acciones-fila">
            {faltan.map((grupo) => (
              <Button key={grupo} variant="secondary" onClick={() => set(campo.clave, agregarGrupo(lista, grupo))}>
                {t.configuracion.relevo_agregar}: {ETIQUETA_DEL_GRUPO[grupo](t)}
              </Button>
            ))}
          </div>
        )}
        {problema && <span className="form-error">{problema}</span>}
      </div>
    );
  }

  const textoDelBoton = confirmado
    ? (guardando ? t.comun.guardando : t.comun.guardar)
    : (guardando ? t.configuracion.relevo_confirmando : t.configuracion.relevo_confirmar);

  return (
    <section className="panel-tarjeta">
      <div className="panel-tarjeta-titulo">
        <h2>{t.configuracion.relevo_titulo}</h2>
      </div>
      <EstadoLista estado={estado} error={errorDeCarga} vacio={false} recargar={recargar}>
        {form && (
          <>
            {!confirmado && <Alert variant="warning">{t.configuracion.relevo_sin_confirmar}</Alert>}
            {error && <Alert variant="error">{error}</Alert>}
            {guardado && <Alert variant="info">{t.comun.guardar} <span aria-hidden="true">✓</span></Alert>}
            <div className="molde-formgrid">
              <div className="molde-ancho">
                <FormField
                  label={t.configuracion.relevo_sonido_activo}
                  name="sonido_de_alarma_activo"
                  type="checkbox"
                  checked={alertas.sonido_de_alarma_activo === true}
                  disabled={alertaGuardando !== null}
                  onChange={(e) => cambiarAlerta('sonido_de_alarma_activo', e.target.checked)}
                />
              </div>
            </div>
            <div className="molde-formgrid">
              {CAMPOS_DEL_RELEVO.filter((campo) => esVisible(campo, form)).map((campo) => (
                <Fragment key={campo.clave}>{campoDibujado(campo)}</Fragment>
              ))}
            </div>
            <div className="molde-acciones">
              <Button onClick={confirmar} disabled={guardando}>{textoDelBoton}</Button>
            </div>

            <h3 className="avisos-subtitulo">{t.configuracion.relevo_alertas}</h3>
            <div className="molde-formgrid">
              {ALERTAS_TEMPRANAS.map((alerta) => (
                <div className="molde-ancho" key={alerta.clave}>
                  <FormField
                    label={alerta.etiqueta(t)}
                    name={alerta.clave}
                    type="checkbox"
                    checked={alertas[alerta.clave] === true}
                    disabled={alertaGuardando !== null}
                    onChange={(e) => cambiarAlerta(alerta.clave, e.target.checked)}
                  />
                </div>
              ))}
            </div>
            <div className="molde-formgrid">
              <FormField
                label={t.configuracion.relevo_minutos_confirmacion_previa}
                name="minutos_confirmacion_previa"
                type="number"
                min={limitesConfirmacion?.minimo}
                max={limitesConfirmacion?.maximo}
                step={1}
                required
                error={problemaConfirmacion}
                value={minutosConfirmacion ?? ''}
                onChange={(e) => { setMinutosConfirmacion(e.target.value); setGuardado(false); }}
              />
            </div>
            <div className="molde-acciones">
              <Button onClick={guardarConfirmacion} disabled={guardandoConfirmacion}>
                {guardandoConfirmacion ? t.comun.guardando : t.comun.guardar}
              </Button>
            </div>
          </>
        )}
      </EstadoLista>
    </section>
  );
}

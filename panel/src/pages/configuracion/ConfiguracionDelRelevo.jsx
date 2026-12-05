import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { useFunciones } from '../../context/FuncionesContext';
import { llamarApiConfiguracion as llamarApi } from '../../lib/apiConfiguracion';
import { mensajeDeError } from '../../lib/errores';
import { avisar } from '../../lib/mensajeEmergente';
import { con } from '../../lib/textos';
import {
  agregarGrupo,
  ALERTAS_TEMPRANAS,
  CAMPOS_DEL_RELEVO,
  cuerpoDelRelevo,
  esObligatorio,
  esVisible,
  ETIQUETA_DEL_GRUPO,
  formularioInicial,
  gruposQueFaltan,
  bordesDeMinutos,
  moverEnLaLista,
  problemasDelRelevo as problemasDeTodoElRelevo,
  quitarGrupo,
} from '../../lib/configuracionDelRelevo';
import { Button } from '../../components/ui/Button';
import { Alert } from '../../components/ui/Alert';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { BotonInterruptor, Interruptor, Numero } from './Interruptor';
import '../../styles/molde-paginas.css';
import './configuracion.css';

/* LA CONFIGURACIÓN DEL RELEVO, en Configuración › Mensajes.
   ==========================================================================

   Lo que la Prestadora decide para cuando el relevo no llega. Los campos salen de
   `lib/configuracionDelRelevo.js`: esta pantalla los recorre y no dibuja ninguno a mano.

   Mientras no está confirmada, el formulario muestra la sugerencia del backend y una franja dice
   que no se pueden asignar turnos de guardia. Guardarla es confirmarla, así que hasta ese momento
   nada se guarda solo: el botón «Confirmar» es el acto de aceptar la configuración.

   Ya confirmada, cada opción se guarda al tocarla, como el resto de Configuración: una lista, un
   interruptor o el orden de llamado, en el momento; un número, al salir del casillero. El
   servidor pide la configuración entera, así que cada cambio la manda completa. Si con el cambio
   queda algún dato mal cargado, no se manda nada y el error aparece al pie de ese campo.

   Las alertas tempranas y el sonido de la alarma son interruptores que se guardan solos, y los
   minutos de anticipación con que el Asistente confirma que va al turno de guardia, un número que
   se guarda al salir del casillero: los tres con los controles de `Interruptor.jsx`.

   `onGuardado` avisa a la tarjeta de la escalada, que muestra el Coordinador de respaldo y la
   convocatoria automática en su resumen y tiene que volver a leerlos. */

// Los campos de la convocatoria automática. Sin el relevo automático comprado no se dibujan ni se
// revisan; lo guardado en ellos viaja tal cual estaba.
const CAMPOS_DEL_RELEVO_AUTOMATICO = ['fase_automatica_activa', 'convocatoria_arranque', 'minutos_antes_fase_automatica'];

export function ConfiguracionDelRelevo({ onGuardado }) {
  const { t } = useLocale();
  const { tieneFuncion, estado: estadoFunciones } = useFunciones();
  const conRelevoAutomatico = tieneFuncion('directa.relevo_automatico');
  const seMuestra = (campo) => conRelevoAutomatico || !CAMPOS_DEL_RELEVO_AUTOMATICO.includes(campo.clave);
  // Los datos mal cargados, sólo de los campos que se ven: uno escondido no puede marcarse.
  const problemasDelRelevo = (relevo) => Object.fromEntries(
    Object.entries(problemasDeTodoElRelevo(relevo)).filter(([clave]) => seMuestra({ clave })),
  );
  const [estado, setEstado] = useState('cargando');
  const [errorDeCarga, setErrorDeCarga] = useState(null);
  const [form, setForm] = useState(null);
  const [confirmado, setConfirmado] = useState(false);
  const [coordinadores, setCoordinadores] = useState([]);
  const [alertas, setAlertas] = useState({});
  const [intentoGuardar, setIntentoGuardar] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);
  const [minutosConfirmacion, setMinutosConfirmacion] = useState(null);
  const [limitesConfirmacion, setLimitesConfirmacion] = useState(null);
  // Lo último que quedó guardado: salir de un casillero sin cambiar nada no manda nada.
  const relevoGuardado = useRef(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setErrorDeCarga(null);
    try {
      const [respuestaRelevo, respuestaAlertas] = await Promise.all([
        llamarApi('/relevo'),
        llamarApi('/alertas-tempranas'),
      ]);
      const inicial = formularioInicial(respuestaRelevo.relevo, respuestaRelevo.sugerencia);
      const yaConfirmado = respuestaRelevo.relevo?.confirmado === true;
      setForm(inicial);
      setConfirmado(yaConfirmado);
      relevoGuardado.current = yaConfirmado ? JSON.stringify(cuerpoDelRelevo(inicial)) : null;
      setCoordinadores(respuestaRelevo.coordinadores ?? []);
      setAlertas(respuestaAlertas.alertas ?? {});
      setMinutosConfirmacion(respuestaAlertas.minutos_confirmacion_previa ?? null);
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

  // Los textos al pie del campo aparecen al intentar guardar y se van solos al completar el dato.
  const problemas = form && intentoGuardar ? problemasDelRelevo(form) : {};
  const textoDelProblema = (problema, campo) => {
    if (problema === 'minutos') return con(t.configuracion.relevo_minutos_invalidos, bordesDeMinutos(campo));
    if (problema === 'segundos') return t.configuracion.relevo_segundos_invalidos;
    if (problema === 'mas_lento') return t.configuracion.relevo_sonido_mas_lento;
    if (problema === 'orden_vacio') return t.configuracion.relevo_orden_vacio;
    return t.configuracion.relevo_falta_el_dato;
  };

  /* Manda la configuración entera, ya confirmada. Si algún dato está mal, no manda nada: el
     error aparece al pie del campo. Si es igual a lo guardado, tampoco. */
  async function guardarElRelevo(nuevo) {
    if (Object.keys(problemasDelRelevo(nuevo)).length > 0) {
      setIntentoGuardar(true);
      return;
    }
    const cuerpo = cuerpoDelRelevo(nuevo);
    const comoTexto = JSON.stringify(cuerpo);
    if (comoTexto === relevoGuardado.current) {
      setIntentoGuardar(false);
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      await llamarApi('/relevo', { method: 'PUT', body: comoTexto });
      relevoGuardado.current = comoTexto;
      setIntentoGuardar(false);
      avisar(t.configuracion.interruptor_guardado);
      onGuardado?.();
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setGuardando(false);
    }
  }

  // Cambia un dato en la pantalla. Ya confirmada, además lo guarda, salvo un número, que se
  // guarda al salir del casillero.
  function set(clave, valor, { guardarAhora = true } = {}) {
    const nuevo = { ...form, [clave]: valor };
    setForm(nuevo);
    if (confirmado && guardarAhora) guardarElRelevo(nuevo);
  }

  function alSalirDelNumero() {
    if (confirmado) guardarElRelevo(form);
  }

  async function confirmar() {
    setIntentoGuardar(true);
    const faltan = Object.keys(problemasDelRelevo(form));
    if (faltan.length > 0) {
      setError(t.configuracion.relevo_revise_los_datos);
      document.getElementById(`field-${faltan[0]}`)?.focus();
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      const comoTexto = JSON.stringify(cuerpoDelRelevo(form));
      await llamarApi('/relevo', { method: 'PUT', body: comoTexto });
      relevoGuardado.current = comoTexto;
      setConfirmado(true);
      setIntentoGuardar(false);
      avisar(t.configuracion.interruptor_guardado);
      onGuardado?.();
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setGuardando(false);
    }
  }

  async function cambiarAlerta(clave, activa) {
    await llamarApi('/alertas-tempranas', { method: 'PATCH', body: JSON.stringify({ [clave]: activa }) });
    setAlertas((a) => ({ ...a, [clave]: activa }));
  }

  async function guardarConfirmacion(minutos) {
    await llamarApi('/alertas-tempranas', { method: 'PATCH', body: JSON.stringify({ minutos_confirmacion_previa: minutos }) });
    setMinutosConfirmacion(minutos);
  }

  function salirConEnter(e) {
    if (e.key === 'Enter') e.currentTarget.blur();
  }

  /* Un renglón de la tarjeta: etiqueta a la izquierda, control a la derecha y el error al pie. */
  function renglon(clave, etiqueta, obligatorio, control, problema) {
    return (
      <div className="config-fila">
        <label className="config-fila-etiqueta" htmlFor={`field-${clave}`}>
          {etiqueta}{obligatorio && <span className="required">*</span>}
        </label>
        {control}
        {problema && <p className="config-fila-error" id={`field-${clave}-error`} role="alert">{problema}</p>}
      </div>
    );
  }

  // Se llama como función y no como componente: un componente definido acá adentro se volvería a
  // montar en cada tecla y el casillero perdería el foco.
  function campoDibujado(campo) {
    const etiqueta = campo.etiqueta(t);
    const obligatorio = esObligatorio(campo, form);
    const problema = problemas[campo.clave] ? textoDelProblema(problemas[campo.clave], campo) : undefined;
    const valor = form[campo.clave];
    const accesibilidad = {
      id: `field-${campo.clave}`,
      'aria-invalid': problema ? 'true' : undefined,
      'aria-describedby': problema ? `field-${campo.clave}-error` : undefined,
    };

    if (campo.tipo === 'coordinador') {
      return renglon(
        campo.clave,
        etiqueta,
        obligatorio,
        <select
          {...accesibilidad}
          className="config-campo"
          value={valor ?? ''}
          disabled={guardando}
          onChange={(e) => set(campo.clave, e.target.value || null)}
        >
          <option value="">{t.configuracion.escalada_prioridad_vacio}</option>
          {coordinadores.map((c) => (
            <option key={c.id} value={c.id}>{c.nombre}</option>
          ))}
        </select>,
        problema,
      );
    }

    if (campo.tipo === 'minutos' || campo.tipo === 'segundos') {
      const bordes = campo.tipo === 'minutos' ? bordesDeMinutos(campo) : { minimo: 1 };
      return renglon(
        campo.clave,
        etiqueta,
        obligatorio,
        <span className="config-numero">
          <input
            {...accesibilidad}
            className="config-campo"
            type="number"
            min={bordes.minimo}
            max={bordes.maximo}
            step={1}
            value={valor ?? ''}
            disabled={guardando}
            onChange={(e) => set(campo.clave, e.target.value, { guardarAhora: false })}
            onBlur={alSalirDelNumero}
            onKeyDown={salirConEnter}
          />
        </span>,
        problema,
      );
    }

    if (campo.tipo === 'interruptor') {
      return renglon(
        campo.clave,
        etiqueta,
        false,
        <BotonInterruptor
          {...accesibilidad}
          valor={valor === true}
          apagado={guardando}
          alTocar={() => set(campo.clave, !(valor === true))}
        />,
        problema,
      );
    }

    if (campo.tipo === 'opciones') {
      return (
        <div className="config-fila config-fila-ancha">
          <fieldset className="config-opciones" aria-invalid={problema ? 'true' : undefined}>
            <legend className="config-fila-etiqueta">{etiqueta}{obligatorio && <span className="required">*</span>}</legend>
            <div className="config-acciones-en-fila">
              {campo.opciones.map((opcion) => (
                <label key={opcion}>
                  <input
                    type="radio"
                    id={opcion === campo.opciones[0] ? `field-${campo.clave}` : undefined}
                    name={campo.clave}
                    value={opcion}
                    checked={valor === opcion}
                    disabled={guardando}
                    onChange={() => set(campo.clave, opcion)}
                  />{' '}
                  {campo.etiquetaDeOpcion(t, opcion)}
                </label>
              ))}
            </div>
          </fieldset>
          {problema && <p className="config-fila-error" role="alert">{problema}</p>}
        </div>
      );
    }

    // El orden de llamado: una lista que se reordena con Subir y Bajar.
    const lista = valor ?? [];
    const faltan = gruposQueFaltan(lista);
    return (
      <div className="config-fila config-fila-ancha">
        <h3 className="config-fila-etiqueta">{etiqueta}{obligatorio && <span className="required">*</span>}</h3>
        <ol id={`field-${campo.clave}`} tabIndex={-1}>
          {lista.map((grupo, indice) => (
            <li className="panel-fila-alerta" key={grupo}>
              <span>{ETIQUETA_DEL_GRUPO[grupo](t)}</span>
              <div className="config-acciones-en-fila">
                <Button variant="secondary" disabled={guardando || indice === 0} onClick={() => set(campo.clave, moverEnLaLista(lista, indice, -1))}>
                  {t.configuracion.relevo_subir}
                </Button>
                <Button variant="secondary" disabled={guardando || indice === lista.length - 1} onClick={() => set(campo.clave, moverEnLaLista(lista, indice, 1))}>
                  {t.configuracion.relevo_bajar}
                </Button>
                <Button variant="secondary" disabled={guardando} onClick={() => set(campo.clave, quitarGrupo(lista, grupo))}>
                  {t.configuracion.relevo_quitar}
                </Button>
              </div>
            </li>
          ))}
        </ol>
        {faltan.length > 0 && (
          <div className="config-acciones-en-fila">
            {faltan.map((grupo) => (
              <Button key={grupo} variant="secondary" disabled={guardando} onClick={() => set(campo.clave, agregarGrupo(lista, grupo))}>
                {t.configuracion.relevo_agregar}: {ETIQUETA_DEL_GRUPO[grupo](t)}
              </Button>
            ))}
          </div>
        )}
        {problema && <p className="config-fila-error" role="alert">{problema}</p>}
      </div>
    );
  }

  return (
    <section className="config-tarjeta config-ancho">
      <h2>{t.configuracion.relevo_titulo}</h2>
      <EstadoLista estado={estadoFunciones === 'cargando' ? 'cargando' : estado} error={errorDeCarga} vacio={false} recargar={recargar}>
        {form && (
          <>
            {!confirmado && <Alert variant="warning">{t.configuracion.relevo_sin_confirmar}</Alert>}
            {error && <Alert variant="error">{error}</Alert>}
            <Interruptor
              etiqueta={t.configuracion.relevo_sonido_activo}
              valor={alertas.sonido_de_alarma_activo === true}
              guardar={(activa) => cambiarAlerta('sonido_de_alarma_activo', activa)}
            />
            {CAMPOS_DEL_RELEVO.filter((campo) => seMuestra(campo) && esVisible(campo, form)).map((campo) => (
              <Fragment key={campo.clave}>{campoDibujado(campo)}</Fragment>
            ))}
            {!confirmado && (
              <div className="config-acciones">
                <Button onClick={confirmar} disabled={guardando}>
                  {guardando ? t.configuracion.relevo_confirmando : t.configuracion.relevo_confirmar}
                </Button>
              </div>
            )}
            <h3 className="config-subtitulo">{t.configuracion.relevo_alertas}</h3>
            {ALERTAS_TEMPRANAS.map((alerta) => (
              <Interruptor
                key={alerta.clave}
                etiqueta={alerta.etiqueta(t)}
                valor={alertas[alerta.clave] === true}
                guardar={(activa) => cambiarAlerta(alerta.clave, activa)}
              />
            ))}
            {/* Sin los bordes que da el servidor no se puede comprobar el número: queda apagado. */}
            <Numero
              nombre="minutos_confirmacion_previa"
              etiqueta={t.configuracion.relevo_minutos_confirmacion_previa}
              valor={minutosConfirmacion}
              minimo={limitesConfirmacion?.minimo ?? 0}
              maximo={limitesConfirmacion?.maximo}
              deshabilitado={!limitesConfirmacion}
              guardar={guardarConfirmacion}
            />
          </>
        )}
      </EstadoLista>
    </section>
  );
}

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
  cambiosParaGuardar,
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
import { Alert } from '../../components/ui/Alert';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { BotonInterruptor, Interruptor } from './Interruptor';
import '../../styles/molde-paginas.css';
import './configuracion.css';

/* LOS REEMPLAZOS, en Configuración › Mensajes.
   ==========================================================================

   Lo que la Prestadora decide para cuando el relevo no llega. Los campos salen de
   `lib/configuracionDelRelevo.js`: esta pantalla los recorre y no dibuja ninguno a mano.

   Los casilleros arrancan con lo guardado y, si no hay nada guardado, vacíos. Cada dato se guarda
   solo, como en Datos generales: una lista, un interruptor, una opción o el orden de llamado, en el
   momento; un número, al salir del casillero. Al servidor viaja sólo el dato que cambió, y un
   número vaciado viaja vacío. Un dato mal cargado no viaja: el error aparece al pie de su campo y
   se va en cuanto el dato se corrige. Si está completa lo decide el servidor.

   El sonido de la alarma y las alertas tempranas son interruptores que se guardan solos, con los
   controles de `Interruptor.jsx`, por la ruta de las alertas tempranas. Con el sonido encendido,
   sus tres tiempos son obligatorios.

   `onGuardado` avisa a la página, que vuelve a leer la escalada y la guía de primeros pasos. */

// Los campos de la convocatoria automática. Sin el relevo automático comprado no se dibujan ni se
// revisan; lo guardado en ellos queda como estaba.
const CAMPOS_DEL_RELEVO_AUTOMATICO = ['fase_automatica_activa', 'convocatoria_arranque', 'minutos_antes_fase_automatica'];

export function ConfiguracionDelRelevo({ onGuardado }) {
  const { t } = useLocale();
  const { tieneFuncion, estado: estadoFunciones } = useFunciones();
  const conRelevoAutomatico = tieneFuncion('directa.relevo_automatico');
  const seMuestra = (campo) => conRelevoAutomatico || !CAMPOS_DEL_RELEVO_AUTOMATICO.includes(campo.clave);
  const [estado, setEstado] = useState('cargando');
  const [errorDeCarga, setErrorDeCarga] = useState(null);
  const [form, setForm] = useState(null);
  const [coordinadores, setCoordinadores] = useState([]);
  const [alertas, setAlertas] = useState({});
  // Los datos mal cargados que se marcan al pie de su campo.
  const [problemas, setProblemas] = useState({});
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);
  // Lo último que quedó guardado: contra esto se decide qué cambió.
  const relevoGuardado = useRef(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setErrorDeCarga(null);
    try {
      const [respuestaRelevo, respuestaAlertas] = await Promise.all([
        llamarApi('/relevo'),
        llamarApi('/alertas-tempranas'),
      ]);
      const alertasGuardadas = respuestaAlertas.alertas ?? {};
      const inicial = formularioInicial({
        sonido_de_alarma_activo: alertasGuardadas.sonido_de_alarma_activo,
        ...respuestaRelevo.relevo,
      });
      setForm(inicial);
      relevoGuardado.current = inicial;
      setProblemas({});
      setCoordinadores(respuestaRelevo.coordinadores ?? []);
      setAlertas(alertasGuardadas);
      setEstado('listo');
    } catch (err) {
      setErrorDeCarga(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  const textoDelProblema = (problema, campo) => {
    if (problema === 'minutos') return con(t.configuracion.relevo_minutos_invalidos, bordesDeMinutos(campo));
    if (problema === 'segundos') return t.configuracion.relevo_segundos_invalidos;
    if (problema === 'mas_lento') return t.configuracion.relevo_sonido_mas_lento;
    if (problema === 'orden_vacio') return t.configuracion.relevo_orden_vacio;
    return t.configuracion.relevo_falta_el_dato;
  };

  /* Manda sólo lo que cambió respecto de lo guardado. Lo mal cargado no viaja: queda marcado al
     pie de su campo. Si el servidor lo rechaza, el campo vuelve a lo guardado y el error queda
     arriba. */
  async function guardarLoQueCambio(nuevo) {
    const { cambios, problemas: marcados } = cambiosParaGuardar(nuevo, relevoGuardado.current, { seMuestra });
    setProblemas(marcados);
    if (Object.keys(cambios).length === 0) return;
    setGuardando(true);
    setError(null);
    try {
      await llamarApi('/relevo', { method: 'PUT', body: JSON.stringify(cambios) });
      relevoGuardado.current = { ...relevoGuardado.current, ...cambios };
      avisar(t.configuracion.interruptor_guardado);
      onGuardado?.();
    } catch (err) {
      const anteriores = Object.fromEntries(Object.keys(cambios).map((clave) => [clave, relevoGuardado.current[clave]]));
      setForm((actual) => ({ ...actual, ...anteriores }));
      setError(mensajeDeError(err, t));
    } finally {
      setGuardando(false);
    }
  }

  // Cambia un dato en la pantalla y lo guarda, salvo un número, que se guarda al salir del
  // casillero. Mientras se escribe, la marca de error se va en cuanto el dato queda bien.
  function set(clave, valor, { guardarAhora = true } = {}) {
    const nuevo = { ...form, [clave]: valor };
    setForm(nuevo);
    if (guardarAhora) {
      guardarLoQueCambio(nuevo);
      return;
    }
    const ahora = problemasDelRelevo(nuevo);
    setProblemas((marcados) => Object.fromEntries(
      Object.entries(marcados).filter(([c]) => ahora[c] && ahora[c] !== 'falta'),
    ));
  }

  function alSalirDelNumero() {
    guardarLoQueCambio(form);
  }

  async function cambiarAlerta(clave, activa) {
    await llamarApi('/alertas-tempranas', { method: 'PATCH', body: JSON.stringify({ [clave]: activa }) });
    setAlertas((a) => ({ ...a, [clave]: activa }));
  }

  // El sonido se guarda por la ruta de las alertas, y además decide si sus tiempos son
  // obligatorios: la configuración puede quedar completa o dejar de estarlo.
  async function cambiarSonido(activo) {
    await cambiarAlerta('sonido_de_alarma_activo', activo);
    setForm((actual) => ({ ...actual, sonido_de_alarma_activo: activo }));
    relevoGuardado.current = { ...relevoGuardado.current, sonido_de_alarma_activo: activo };
    onGuardado?.();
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
            {error && <Alert variant="error">{error}</Alert>}
            <Interruptor
              etiqueta={t.configuracion.relevo_sonido_activo}
              valor={form.sonido_de_alarma_activo === true}
              guardar={cambiarSonido}
            />
            {CAMPOS_DEL_RELEVO.filter((campo) => seMuestra(campo) && esVisible(campo, form)).map((campo) => (
              <Fragment key={campo.clave}>{campoDibujado(campo)}</Fragment>
            ))}
            <h3 className="config-subtitulo">{t.configuracion.relevo_alertas}</h3>
            {ALERTAS_TEMPRANAS.map((alerta) => (
              <Interruptor
                key={alerta.clave}
                etiqueta={alerta.etiqueta(t)}
                valor={alertas[alerta.clave] === true}
                guardar={(activa) => cambiarAlerta(alerta.clave, activa)}
              />
            ))}
          </>
        )}
      </EstadoLista>
    </section>
  );
}

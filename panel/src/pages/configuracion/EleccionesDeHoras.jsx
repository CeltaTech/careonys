import { useCallback, useEffect, useId, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { con } from '../../lib/textos';
import { llamadorDe } from '../../lib/apiPanel';
import { useAdvertenciaLegal } from '../../context/AdvertenciaLegalContext';
import { usePrestadoraActual } from '../../hooks/usePrestadoraActual';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { mensajeDeError } from '../../lib/errores';
import { avisar } from '../../lib/mensajeEmergente';
import { fechaVisible } from '../../lib/fechaVisible';
import { Numero } from './Interruptor';

/* Las horas que se pagan, las que se informan y las que se cobran.
   ==========================================================================

   Tres elecciones separadas de la administración de la Prestadora: qué horas se le pagan al
   Asistente, qué horas se le informan a la obra social y qué horas se le cobran al Cliente. Las
   opciones de cada una, la que rige hoy y la que empieza mañana las manda el backend
   (backend/src/routes/panelEleccionesDeHoras.js); la tarjeta no conoce ninguna lista propia.

   UNA ELECCIÓN NUEVA RIGE DESDE MAÑANA, y lo ya liquidado, informado o facturado no se mueve. Por
   eso la tarjeta muestra aparte la elección que empieza mañana.

   LAS HORAS PROGRAMADAS LLEVAN LA ADVERTENCIA DEL PAÍS, si el documento legal dice algo. Se
   muestra antes de guardar; avisa y no bloquea. Que se avisó lo anota el backend en el mismo
   pedido que guarda.

   CADA ELECCIÓN SE GUARDA AL ELEGIRLA, con la misma ruta de siempre y sólo esa elección. */

const llamarApi = llamadorDe('/elecciones-de-horas');
const OPCION_CON_TOLERANCIA = 'programadas_con_tolerancia';

/** Lo que queda elegido de una elección: la que empieza mañana si hay una, y si no la de hoy. */
function eleccionQueQueda(e) {
  const fila = e.proxima ?? e.vigente;
  return { opcion: fila.opcion, minutos: fila.minutos_tolerancia ?? '' };
}

export function EleccionesDeHoras() {
  const { t } = useLocale();
  const [datos, setDatos] = useState(null);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      setDatos(await llamarApi(''));
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  // Después de guardar se vuelve a leer sin pasar por «cargando», para que la tarjeta no
  // parpadee: el backend dice desde cuándo rige lo elegido.
  async function releer() {
    setDatos(await llamarApi(''));
  }

  return (
    <section className="config-tarjeta">
      <h2>{t.configuracion.horas_titulo}</h2>
      <EstadoLista estado={estado} error={error} vacio={false} recargar={recargar}>
        {datos?.elecciones.map((e) => (
          <FilaDeEleccion
            key={e.que_se_elige}
            eleccion={e}
            borde={datos.minutos_tolerancia ?? { minimo: 1, maximo: 1 }}
            releer={releer}
          />
        ))}
      </EstadoLista>
    </section>
  );
}

/* Una elección: la opción se guarda al elegirla. Si la opción pide minutos de tolerancia y no hay
   minutos cargados, aparece el casillero y la elección se guarda al salir de él. La advertencia
   del país se muestra al elegir la opción que la lleva, antes de guardar; si se la cancela, la
   opción vuelve a la que estaba. */
function FilaDeEleccion({ eleccion: e, borde, releer }) {
  const { t, locale } = useLocale();
  const tc = t.configuracion;
  const id = useId();
  const prestadoraId = usePrestadoraActual();
  const { verificarAntesDeActivar } = useAdvertenciaLegal();
  const queda = eleccionQueQueda(e);
  const [opcion, setOpcion] = useState(queda.opcion);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    setOpcion(queda.opcion);
  }, [queda.opcion]);

  // 'seguir' si se puede guardar; si no, la opción vuelve a la que estaba.
  async function advertir(nueva) {
    if (nueva !== e.opcion_con_advertencia) return true;
    const respuesta = await verificarAntesDeActivar(prestadoraId, e.funcion_de_la_advertencia);
    if (respuesta === 'error') setError(t.comun.error_generico);
    return respuesta === 'seguir';
  }

  async function enviar(nueva, minutos) {
    await llamarApi('', {
      method: 'PUT',
      body: JSON.stringify({
        que_se_elige: e.que_se_elige,
        opcion: nueva,
        minutos_tolerancia: nueva === OPCION_CON_TOLERANCIA ? Number(minutos) : null,
      }),
    });
    await releer();
  }

  async function elegir(nueva) {
    setError(null);
    setOpcion(nueva);
    setGuardando(true);
    try {
      if (!(await advertir(nueva))) {
        setOpcion(queda.opcion);
        return;
      }
      // Sin minutos cargados, la opción con tolerancia espera al casillero de los minutos.
      if (nueva === OPCION_CON_TOLERANCIA && queda.minutos === '') return;
      await enviar(nueva, queda.minutos);
      avisar(tc.interruptor_guardado);
    } catch (err) {
      setOpcion(queda.opcion);
      setError(mensajeDeError(err, t) || tc.interruptor_no_guardado);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <>
      <div className="config-fila">
        <label className="config-fila-etiqueta" htmlFor={`${id}-opcion`}>
          {tc[`horas_${e.que_se_elige}`]}
        </label>
        <select
          id={`${id}-opcion`}
          className="config-campo"
          value={opcion}
          disabled={guardando}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(ev) => {
            if (ev.target.value !== opcion) elegir(ev.target.value);
          }}
        >
          {e.opciones.map((cual) => (
            <option key={cual} value={cual}>
              {tc[`horas_opcion_${cual}`]}
            </option>
          ))}
        </select>
        {error && (
          <p className="config-fila-error" id={`${id}-error`} role="alert">
            {error}
          </p>
        )}
        {e.proxima && (
          <p className="config-fila-dato">
            {con(tc.horas_rige_desde, {
              fecha: fechaVisible(e.proxima.rige_desde, locale),
              opcion: tc[`horas_opcion_${e.proxima.opcion}`],
            })}
          </p>
        )}
      </div>
      {opcion === OPCION_CON_TOLERANCIA && (
        <Numero
          etiqueta={tc.horas_minutos_tolerancia}
          valor={queda.opcion === OPCION_CON_TOLERANCIA ? queda.minutos : ''}
          minimo={borde.minimo}
          maximo={borde.maximo}
          unidad={tc.horas_minutos}
          deshabilitado={guardando}
          guardar={(minutos) => enviar(OPCION_CON_TOLERANCIA, minutos)}
        />
      )}
    </>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { con } from '../../lib/textos';
import { llamadorDe } from '../../lib/apiPanel';
import { useAdvertenciaLegal } from '../../context/AdvertenciaLegalContext';
import { usePrestadoraActual } from '../../hooks/usePrestadoraActual';
import { Button } from '../../components/ui/Button';
import { FormField } from '../../components/ui/FormField';
import { Alert } from '../../components/ui/Alert';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { mensajeDeError } from '../../lib/errores';
import { fechaVisible } from '../../lib/fechaVisible';
import '../../styles/molde-paginas.css';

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
   pedido que guarda. */

const llamarApi = llamadorDe('/elecciones-de-horas');
const OPCION_CON_TOLERANCIA = 'programadas_con_tolerancia';

/** Lo que queda elegido de una elección: la que empieza mañana si hay una, y si no la de hoy. */
function eleccionQueQueda(e) {
  const fila = e.proxima ?? e.vigente;
  return { opcion: fila.opcion, minutos: fila.minutos_tolerancia ?? '' };
}

export function EleccionesDeHoras() {
  const { t, locale } = useLocale();
  const tc = t.configuracion;
  const prestadoraId = usePrestadoraActual();
  const { verificarAntesDeActivar } = useAdvertenciaLegal();
  const [datos, setDatos] = useState(null);
  const [formulario, setFormulario] = useState({});
  const [errores, setErrores] = useState({});
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [guardado, setGuardado] = useState(false);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const respuesta = await llamarApi('');
      setDatos(respuesta);
      setFormulario(Object.fromEntries(respuesta.elecciones.map((e) => [e.que_se_elige, eleccionQueQueda(e)])));
      setErrores({});
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  const borde = datos?.minutos_tolerancia ?? { minimo: 1, maximo: 1 };

  function cambiar(que, campo, valor) {
    setGuardado(false);
    setFormulario((f) => ({ ...f, [que]: { ...f[que], [campo]: valor } }));
    // El texto al pie se va en cuanto el dato queda bien, sin esperar otro guardar.
    setErrores((e) => {
      if (!e[que]) return e;
      const siguiente = { ...e };
      delete siguiente[que];
      return siguiente;
    });
  }

  function toleranciaValida(minutos) {
    const n = Number(minutos);
    return minutos !== '' && Number.isInteger(n) && n >= borde.minimo && n <= borde.maximo;
  }

  async function guardar() {
    setError(null);
    setGuardado(false);
    const cambiadas = datos.elecciones.filter((e) => {
      const antes = eleccionQueQueda(e);
      const ahora = formulario[e.que_se_elige];
      if (ahora.opcion !== antes.opcion) return true;
      return ahora.opcion === OPCION_CON_TOLERANCIA && String(ahora.minutos) !== String(antes.minutos);
    });

    const faltan = {};
    for (const e of cambiadas) {
      const elegida = formulario[e.que_se_elige];
      if (elegida.opcion === OPCION_CON_TOLERANCIA && !toleranciaValida(elegida.minutos)) {
        faltan[e.que_se_elige] = con(tc.horas_tolerancia_fuera_de_borde, borde);
      }
    }
    setErrores(faltan);
    const primera = Object.keys(faltan)[0];
    if (primera) {
      document.getElementById(`field-minutos_${primera}`)?.focus();
      return;
    }

    setGuardando(true);
    try {
      for (const e of cambiadas) {
        const elegida = formulario[e.que_se_elige];
        if (elegida.opcion === e.opcion_con_advertencia) {
          const respuesta = await verificarAntesDeActivar(prestadoraId, e.funcion_de_la_advertencia);
          if (respuesta === 'error') {
            setError(t.comun.error_generico);
            return;
          }
          if (respuesta !== 'seguir') continue;
        }
        await llamarApi('', {
          method: 'PUT',
          body: JSON.stringify({
            que_se_elige: e.que_se_elige,
            opcion: elegida.opcion,
            minutos_tolerancia: elegida.opcion === OPCION_CON_TOLERANCIA ? Number(elegida.minutos) : null,
          }),
        });
      }
      await recargar();
      setGuardado(true);
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <section className="panel-tarjeta">
      <div className="panel-tarjeta-titulo">
        <h2>{tc.horas_titulo}</h2>
      </div>
      <EstadoLista estado={estado} error={error} vacio={false} recargar={recargar}>
        {error && <Alert variant="error">{error}</Alert>}
        {guardado && <Alert variant="info">{t.comun.guardar} <span aria-hidden="true">✓</span></Alert>}
        {datos?.elecciones.map((e) => {
          const elegida = formulario[e.que_se_elige] ?? eleccionQueQueda(e);
          return (
            <div className="molde-formgrid" key={e.que_se_elige}>
              <FormField
                label={tc[`horas_${e.que_se_elige}`]}
                name={`opcion_${e.que_se_elige}`}
                type="select"
                value={elegida.opcion}
                onChange={(ev) => cambiar(e.que_se_elige, 'opcion', ev.target.value)}
              >
                {e.opciones.map((opcion) => (
                  <option key={opcion} value={opcion}>{tc[`horas_opcion_${opcion}`]}</option>
                ))}
              </FormField>
              {elegida.opcion === OPCION_CON_TOLERANCIA && (
                <FormField
                  label={tc.horas_minutos_tolerancia}
                  name={`minutos_${e.que_se_elige}`}
                  type="number"
                  min={borde.minimo}
                  max={borde.maximo}
                  step={1}
                  unidad={tc.horas_minutos}
                  required
                  value={elegida.minutos}
                  error={errores[e.que_se_elige]}
                  onChange={(ev) => cambiar(e.que_se_elige, 'minutos', ev.target.value)}
                />
              )}
              {e.proxima && (
                <p className="molde-ancho">
                  {con(tc.horas_rige_desde, {
                    fecha: fechaVisible(e.proxima.rige_desde, locale),
                    opcion: tc[`horas_opcion_${e.proxima.opcion}`],
                  })}
                </p>
              )}
            </div>
          );
        })}
        <div className="molde-acciones">
          <Button onClick={guardar} disabled={guardando || !datos}>
            {guardando ? t.comun.guardando : t.comun.guardar}
          </Button>
        </div>
      </EstadoLista>
    </section>
  );
}

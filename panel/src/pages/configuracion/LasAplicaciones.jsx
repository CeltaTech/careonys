import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { llamarApiConfiguracion as llamarApi } from '../../lib/apiConfiguracion';
import { Button } from '../../components/ui/Button';
import { FormField } from '../../components/ui/FormField';
import { Alert } from '../../components/ui/Alert';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { mensajeDeError } from '../../lib/errores';
import { useConfirmacion } from '../../context/ConfirmacionContext';
import '../../styles/molde-paginas.css';

/* Qué muestran las dos aplicaciones del teléfono.
   ==========================================================================

   Cada Prestadora decide qué ve el Cliente y qué ve el Asistente. Lo que se apaga acá no se
   esconde de la pantalla: deja de pedirse en la consulta, así que no sale de la base y no
   llega al teléfono de ninguna manera. Esconderlo en el maquetado sería dejarlo viajando, y
   cualquiera que sepa mirar por debajo lo vería igual (tarea 65).

   LA LISTA NO SE ESCRIBE ACÁ. Los interruptores, con su nombre y su explicación, viven
   en `backend/src/utils/catalogoVisibilidad.js`, que es el único lugar donde se agrega o se
   saca una (CLAUDE.md §7 regla 12). Esta pantalla dibuja lo que le llega: un interruptor nuevo
   aparece sola, sin tocar este archivo.

   Los textos salen de las traducciones, no de lo que manda el servidor: el catálogo está
   escrito en español y solo (regla 1). La descripción del servidor queda de respaldo por si
   alguna vez llega un interruptor que las traducciones todavía no conocen — es preferible un
   renglón en español antes que un renglón en blanco. Es el mismo camino que la lista de
   avisos de Configuración › Avisos.

   Se guarda con un solo botón y se manda un solo interruptor por vez, porque así es la ruta del
   servidor. Solo viajan las que cambiaron: tocar una casilla y arrepentirse no escribe nada. */

const APLICACIONES = ['clientes', 'asistentes'];

export function ConfiguracionAplicaciones() {
  return (
    <>
      <QueMuestranLasAplicaciones />
      <UbicacionDelAsistente />
    </>
  );
}

/* Cómo se toma la ubicación del Asistente. Hay viaje en las dos formas: desde «Salgo ahora»
   hasta el check-in se sigue continuo. La diferencia es el turno de guardia: con «Viaje y turno» se hace
   un control cada tantos minutos, que anota sólo si estaba dentro o fuera del domicilio; con
   «Sólo viaje» no hay control, y queda la ubicación del check-in y del check-out.

   Con «Viaje y turno» corre además el control de presencia: cuántos minutos puede estar cerrada la
   aplicación del Asistente y cuánto puede durar una Salida con el Paciente antes de que haya
   alarma. Pasar a «Sólo viaje» apaga el control de presencia, y por eso se confirma antes. */
function UbicacionDelAsistente() {
  const { t } = useLocale();
  const { pedirConfirmacion } = useConfirmacion();
  const [enElTurnoGuardia, setEnElTurnoGuardia] = useState(true);
  const [estabaEncendido, setEstabaEncendido] = useState(true);
  const [minutosCerrada, setMinutosCerrada] = useState('');
  const [errorMinutosCerrada, setErrorMinutosCerrada] = useState(null);
  const [minutosSalida, setMinutosSalida] = useState('');
  const [errorMinutosSalida, setErrorMinutosSalida] = useState(null);
  const [minutos, setMinutos] = useState('');
  const [errorMinutos, setErrorMinutos] = useState(null);
  const [dias, setDias] = useState('');
  const [errorDias, setErrorDias] = useState(null);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [guardado, setGuardado] = useState(false);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const datos = await llamarApi('/ubicacion-del-asistente');
      setEnElTurnoGuardia(datos.control_de_ubicacion_en_el_turno_guardia);
      setEstabaEncendido(datos.control_de_ubicacion_en_el_turno_guardia);
      setMinutosCerrada(datos.minutos_de_aplicacion_cerrada_tolerados);
      setMinutosSalida(datos.minutos_maximos_de_salida_con_el_paciente);
      setMinutos(datos.minutos_entre_controles_de_ubicacion);
      setDias(datos.dias_para_aceptar_la_ubicacion);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  function minutosValidos(valor) {
    const n = Number(valor);
    return Number.isInteger(n) && n >= 1 && n <= 60;
  }

  function diasValidos(valor) {
    const n = Number(valor);
    return Number.isInteger(n) && n >= 1 && n <= 365;
  }

  function minutosCerradaValidos(valor) {
    const n = Number(valor);
    return Number.isInteger(n) && n >= 1 && n <= 120;
  }

  function minutosSalidaValidos(valor) {
    const n = Number(valor);
    return Number.isInteger(n) && n >= 10 && n <= 720;
  }

  async function guardar() {
    // Con «Sólo viaje» los campos están escondidos y guardan lo que tenían.
    const faltaMinutos = enElTurnoGuardia && !minutosValidos(minutos);
    const faltaDias = enElTurnoGuardia && !diasValidos(dias);
    const faltaCerrada = enElTurnoGuardia && !minutosCerradaValidos(minutosCerrada);
    const faltaSalida = enElTurnoGuardia && !minutosSalidaValidos(minutosSalida);
    setErrorMinutos(faltaMinutos ? t.configuracion.ubicacion_minutos_fuera_de_rango : null);
    setErrorDias(faltaDias ? t.configuracion.ubicacion_dias_fuera_de_rango : null);
    setErrorMinutosCerrada(faltaCerrada ? t.configuracion.presencia_minutos_cerrada_fuera_de_rango : null);
    setErrorMinutosSalida(faltaSalida ? t.configuracion.presencia_minutos_salida_fuera_de_rango : null);
    const faltan = [
      [faltaMinutos, 'minutos_entre_controles_de_ubicacion'],
      [faltaDias, 'dias_para_aceptar_la_ubicacion'],
      [faltaCerrada, 'minutos_de_aplicacion_cerrada_tolerados'],
      [faltaSalida, 'minutos_maximos_de_salida_con_el_paciente'],
    ].filter(([falta]) => falta);
    if (faltan.length > 0) {
      document.getElementById(`field-${faltan[0][1]}`)?.focus();
      return;
    }
    if (estabaEncendido && !enElTurnoGuardia) {
      const sigue = await pedirConfirmacion({
        texto: t.configuracion.ubicacion_apagar_advertencia,
        confirmar: t.configuracion.ubicacion_apagar_confirmar,
      });
      if (!sigue) return;
    }
    setGuardando(true);
    setError(null);
    try {
      await llamarApi('/ubicacion-del-asistente', {
        method: 'PATCH',
        body: JSON.stringify({
          control_de_ubicacion_en_el_turno_guardia: enElTurnoGuardia,
          minutos_entre_controles_de_ubicacion: Number(minutos),
          dias_para_aceptar_la_ubicacion: Number(dias),
          minutos_de_aplicacion_cerrada_tolerados: Number(minutosCerrada),
          minutos_maximos_de_salida_con_el_paciente: Number(minutosSalida),
        }),
      });
      setEstabaEncendido(enElTurnoGuardia);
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
        <h2>{t.configuracion.ubicacion_titulo}</h2>
      </div>
      <EstadoLista estado={estado} error={error} vacio={false} recargar={recargar}>
        <>
          {error && <Alert variant="error">{error}</Alert>}
          {guardado && <Alert variant="info">{t.configuracion.visibilidad_guardado}</Alert>}
          <div className="molde-formgrid">
            <FormField
              label={t.configuracion.ubicacion_forma}
              name="control_de_ubicacion_en_el_turno_guardia"
              type="select"
              value={enElTurnoGuardia ? 'viaje_y_turno_guardia' : 'solo_viaje'}
              onChange={(e) => { setEnElTurnoGuardia(e.target.value === 'viaje_y_turno_guardia'); setGuardado(false); }}
            >
              <option value="viaje_y_turno_guardia">{t.configuracion.ubicacion_viaje_y_turno_guardia}</option>
              <option value="solo_viaje">{t.configuracion.ubicacion_solo_viaje}</option>
            </FormField>
            {enElTurnoGuardia && (
              <>
                <FormField
                  label={t.configuracion.ubicacion_minutos}
                  name="minutos_entre_controles_de_ubicacion"
                  type="number"
                  min="1"
                  max="60"
                  unidad={t.configuracion.escalada_repetir_emergencia_unidad}
                  value={minutos}
                  error={errorMinutos}
                  onChange={(e) => {
                    setMinutos(e.target.value);
                    setGuardado(false);
                    if (minutosValidos(e.target.value)) setErrorMinutos(null);
                  }}
                />
                <FormField
                  label={t.configuracion.ubicacion_dias}
                  name="dias_para_aceptar_la_ubicacion"
                  type="number"
                  min="1"
                  max="365"
                  unidad={t.configuracion.ubicacion_dias_unidad}
                  value={dias}
                  error={errorDias}
                  onChange={(e) => {
                    setDias(e.target.value);
                    setGuardado(false);
                    if (diasValidos(e.target.value)) setErrorDias(null);
                  }}
                />
                <FormField
                  label={t.configuracion.presencia_minutos_cerrada}
                  name="minutos_de_aplicacion_cerrada_tolerados"
                  type="number"
                  min="1"
                  max="120"
                  unidad={t.configuracion.escalada_repetir_emergencia_unidad}
                  value={minutosCerrada}
                  error={errorMinutosCerrada}
                  onChange={(e) => {
                    setMinutosCerrada(e.target.value);
                    setGuardado(false);
                    if (minutosCerradaValidos(e.target.value)) setErrorMinutosCerrada(null);
                  }}
                />
                <FormField
                  label={t.configuracion.presencia_minutos_salida}
                  name="minutos_maximos_de_salida_con_el_paciente"
                  type="number"
                  min="10"
                  max="720"
                  unidad={t.configuracion.escalada_repetir_emergencia_unidad}
                  value={minutosSalida}
                  error={errorMinutosSalida}
                  onChange={(e) => {
                    setMinutosSalida(e.target.value);
                    setGuardado(false);
                    if (minutosSalidaValidos(e.target.value)) setErrorMinutosSalida(null);
                  }}
                />
              </>
            )}
          </div>
          <div className="molde-acciones">
            <Button onClick={guardar} disabled={guardando}>{guardando ? t.comun.guardando : t.comun.guardar}</Button>
          </div>
        </>
      </EstadoLista>
    </section>
  );
}

function QueMuestranLasAplicaciones() {
  const { t } = useLocale();
  const [interruptores, setInterruptores] = useState([]);
  const [elegido, setElegido] = useState({});
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [guardado, setGuardado] = useState(false);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const { visibilidad } = await llamarApi('/visibilidad-app');
      setInterruptores(visibilidad);
      setElegido(Object.fromEntries(visibilidad.map((p) => [p.clave, p.visible])));
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  function cambiar(clave, valor) {
    setElegido((anterior) => ({ ...anterior, [clave]: valor }));
    setGuardado(false);
  }

  const cambiadas = interruptores.filter((p) => elegido[p.clave] !== p.visible);

  async function guardar() {
    setGuardando(true);
    setError(null);
    try {
      // De a una y en orden: si una falla, la recarga de abajo muestra exactamente cuáles
      // quedaron guardadas, en vez de dejar la pantalla diciendo algo que no pasó.
      for (const interruptor of cambiadas) {
        await llamarApi(`/visibilidad-app/${interruptor.clave}`, {
          method: 'PATCH',
          body: JSON.stringify({ visible: elegido[interruptor.clave] }),
        });
      }
      setGuardado(true);
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setGuardando(false);
      recargar();
    }
  }

  return (
    <section className="panel-tarjeta">
      <div className="panel-tarjeta-titulo">
        <h2>{t.configuracion.visibilidad_titulo}</h2>
      </div>
      <EstadoLista
        estado={estado}
        error={error}
        vacio={estado === 'listo' && interruptores.length === 0}
        recargar={recargar}
      >
        <>
          {error && <Alert variant="error">{error}</Alert>}
          {guardado && <Alert variant="info">{t.configuracion.visibilidad_guardado}</Alert>}

          <div className="panel-grilla panel-columnas-2">
            {APLICACIONES.map((app) => (
              <div key={app}>
                <h3>{t.configuracion[`visibilidad_grupo_${app}`]}</h3>
                <div className="molde-formgrid">
                  {interruptores
                    .filter((interruptor) => interruptor.app === app)
                    .map((interruptor) => (
                      <div key={interruptor.clave} className="molde-ancho">
                        <FormField
                          label={t.configuracion[`visibilidad_${interruptor.clave}`] || interruptor.descripcion}
                          name={interruptor.clave}
                          type="checkbox"
                          checked={elegido[interruptor.clave] ?? interruptor.de_fabrica}
                          onChange={(e) => cambiar(interruptor.clave, e.target.checked)}
                        />
                      </div>
                    ))}
                </div>
              </div>
            ))}
          </div>

          <div className="molde-acciones">
            <Button onClick={guardar} disabled={guardando || cambiadas.length === 0}>
              {guardando ? t.comun.guardando : t.comun.guardar}
            </Button>
          </div>
        </>
      </EstadoLista>
    </section>
  );
}

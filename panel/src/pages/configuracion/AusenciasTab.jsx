import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { llamarApiConfiguracion as llamarApi } from '../../lib/apiConfiguracion';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { mensajeDeError } from '../../lib/errores';
import { OPCIONES_DE_LA_REGLA, REGLA_QUE_SE_PUEDE_TOCAR } from '../../lib/avisoDeAusencia';
import { Interruptor, Numero } from './Interruptor';

/* Con cuánta anticipación una falta se considera avisada con tiempo, y cómo se vuelve de una ausencia.
   ==========================================================================

   DE ACÁ SALE SI UNA FALTA LLEGA COMO TAREA O COMO ALARMA. La distancia entre el momento en que la
   persona avisó y el primer turno que deja sin nadie se compara con este número. Por encima, la
   Coordinadora la resuelve cuando puede y se le dice una sola vez. Por debajo, es un turno que
   empieza enseguida y se insiste cada tantas horas hasta que esté tapado.

   NO SE GUARDA LO QUE NO SE TOCÓ. Lo que viaja al backend es solamente lo que difiere de fábrica, y
   el backend lo vuelve a filtrar. Así, el día que cambie un valor de fábrica, alcanza a todas las
   Prestadoras salvo en lo que cada una decidió. La cuenta y los bordes viven en
   `lib/avisoDeAusencia.js`, que es el mismo archivo que usa el backend.

   LA VUELTA. Por cada clase, la Prestadora decide si la persona confirma que vuelve. Sin ninguna
   encendida, los dos números de antes de la fecha no se usan y no se muestran. El de después sirve
   también para las demás ausencias. Si el mensaje sale, por dónde y a quién se elige en Notificaciones.

   CADA NÚMERO SE GUARDA AL SALIR DEL CASILLERO. Viaja la misma regla entera de siempre, con el
   número cambiado y los demás como estaban. */
export function AusenciasTab() {
  const { t } = useLocale();
  const [regla, setRegla] = useState(null);
  // La última guardada: dos cambios seguidos se suman en vez de pisarse.
  const actual = useRef(null);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const { configuracion } = await llamarApi('/ausencias');
      actual.current = configuracion.regla;
      setRegla(configuracion.regla);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  async function guardarRegla(clave, valor) {
    const anterior = actual.current;
    actual.current = { ...anterior, [clave]: valor };
    try {
      await llamarApi('/ausencias', { method: 'PUT', body: JSON.stringify({ regla: actual.current }) });
    } catch (err) {
      actual.current = { ...actual.current, [clave]: anterior[clave] };
      throw err;
    }
    setRegla((previa) => ({ ...previa, [clave]: valor }));
  }

  const numero = (clave) => (
    <Numero
      etiqueta={t.configuracion[clave]}
      valor={regla[clave]}
      minimo={REGLA_QUE_SE_PUEDE_TOCAR[clave].minimo}
      maximo={REGLA_QUE_SE_PUEDE_TOCAR[clave].maximo}
      guardar={(v) => guardarRegla(clave, v)}
    />
  );
  const seConfirma = OPCIONES_DE_LA_REGLA.some((clave) => regla?.[clave]);

  return (
    <>
    <section className="config-tarjeta">
      <h2>{t.configuracion.ausencias_titulo}</h2>
      <EstadoLista estado={estado} error={error} recargar={recargar}>
        {regla && (
          <>
          <Numero
            etiqueta={t.configuracion.ausencias_horas_con_tiempo}
            valor={regla.horas_para_considerarla_con_tiempo}
            minimo={REGLA_QUE_SE_PUEDE_TOCAR.horas_para_considerarla_con_tiempo.minimo}
            maximo={REGLA_QUE_SE_PUEDE_TOCAR.horas_para_considerarla_con_tiempo.maximo}
            guardar={(v) => guardarRegla('horas_para_considerarla_con_tiempo', v)}
          />
          <Numero
            etiqueta={t.configuracion.ausencias_horas_entre_avisos}
            valor={regla.horas_entre_avisos}
            minimo={REGLA_QUE_SE_PUEDE_TOCAR.horas_entre_avisos.minimo}
            maximo={REGLA_QUE_SE_PUEDE_TOCAR.horas_entre_avisos.maximo}
            guardar={(v) => guardarRegla('horas_entre_avisos', v)}
          />
          </>
        )}
      </EstadoLista>
    </section>

    <section className="config-tarjeta">
      <h2>{t.configuracion.vuelta_al_trabajo_titulo}</h2>
      <EstadoLista estado={estado} error={error} recargar={recargar}>
        {regla && (
          <>
          {OPCIONES_DE_LA_REGLA.map((clave) => (
            <Interruptor key={clave} etiqueta={t.configuracion[clave]} valor={regla[clave]} guardar={(v) => guardarRegla(clave, v)} />
          ))}
          {seConfirma && numero('dias_para_confirmar_la_vuelta')}
          {seConfirma && numero('horas_entre_mensajes_antes_de_la_vuelta')}
          {numero('horas_entre_mensajes_pasada_la_vuelta')}
          </>
        )}
      </EstadoLista>
    </section>
    </>
  );
}

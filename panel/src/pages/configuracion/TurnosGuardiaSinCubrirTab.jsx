import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { llamarApiConfiguracion as llamarApi } from '../../lib/apiConfiguracion';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { mensajeDeError } from '../../lib/errores';
import { REGLA_QUE_SE_PUEDE_TOCAR } from '../../lib/incidenteTurnoGuardiaSinCubrir';
import { Numero } from './Interruptor';

/* A cuántas horas un turno sin nadie deja de ser un renglón y pasa a ser grave.
   ==========================================================================

   SON DOS NÚMEROS Y NADA MÁS. A cuántas horas de empezar un turno que sigue sin Asistente abre un
   expediente, y cada cuánto se le vuelve a recordar a quien lo puede tapar.

   LO QUE NO SE CONFIGURA ACÁ, Y POR QUÉ. Ni a quién le llega ni si se manda. El recordatorio va a
   quien coordina a ese Paciente, que es quien puede taparlo, y no a una dirección elegible; y un
   defecto grave no se apaga. Dibujar acá una casilla para apagarlo sería ofrecer algo que el
   producto no hace.

   NO SE GUARDA LO QUE NO SE TOCÓ. Viaja solamente lo que difiere de fábrica, y el backend lo vuelve
   a filtrar. Así el día que cambie un valor de fábrica alcanza a todas las Prestadoras salvo en lo
   que cada una decidió. La cuenta y los bordes viven en `lib/incidenteTurnoGuardiaSinCubrir.js`, que es el
   mismo archivo que usa el backend.

   CADA NÚMERO SE GUARDA AL SALIR DEL CASILLERO. Viaja la misma regla entera de siempre, con el
   número cambiado y los demás como estaban. */
export function TurnosGuardiaSinCubrirTab() {
  const { t } = useLocale();
  const [regla, setRegla] = useState(null);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      const { configuracion } = await llamarApi('/incidentes-turno-guardia-sin-cubrir');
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
    const nueva = { ...regla, [clave]: valor };
    await llamarApi('/incidentes-turno-guardia-sin-cubrir', { method: 'PUT', body: JSON.stringify({ regla: nueva }) });
    setRegla(nueva);
  }

  return (
    <section className="config-tarjeta">
      <h2>{t.configuracion.turnos_guardia_sin_cubrir_titulo}</h2>
      <EstadoLista estado={estado} error={error} recargar={recargar}>
        {regla && (
          <>
          <Numero
            etiqueta={t.configuracion.turnos_guardia_sin_cubrir_horas_para_abrirlo}
            valor={regla.horas_para_abrirlo}
            minimo={REGLA_QUE_SE_PUEDE_TOCAR.horas_para_abrirlo.minimo}
            maximo={REGLA_QUE_SE_PUEDE_TOCAR.horas_para_abrirlo.maximo}
            guardar={(v) => guardarRegla('horas_para_abrirlo', v)}
          />
          <Numero
            etiqueta={t.configuracion.turnos_guardia_sin_cubrir_horas_entre_recordatorios}
            valor={regla.horas_entre_recordatorios}
            minimo={REGLA_QUE_SE_PUEDE_TOCAR.horas_entre_recordatorios.minimo}
            maximo={REGLA_QUE_SE_PUEDE_TOCAR.horas_entre_recordatorios.maximo}
            guardar={(v) => guardarRegla('horas_entre_recordatorios', v)}
          />
          </>
        )}
      </EstadoLista>
    </section>
  );
}

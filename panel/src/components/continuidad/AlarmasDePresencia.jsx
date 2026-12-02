import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { claseDelRenglon, idDelRenglon, useAlarmaSenalada } from '../../hooks/useAlarmaSenalada';
import { usePrestadoraActual } from '../../hooks/usePrestadoraActual';
import { useAlarmasTomadas } from '../../hooks/useAlarmasTomadas';
import { EstadoLista } from '../layout/EstadoLista';
import { LaTomoYo } from './LaTomoYo';
import { TIPOS_DE_ALARMA } from '../../lib/alarmasTomadas';
import { diaDelMomento, horaDelMomento } from '../../lib/horarios';
import { textoDePacientes } from '../../lib/pacientesDeTurnoGuardia';
import { mensajeDeError } from '../../lib/errores';
import { cargarAlarmasDePresenciaAbiertas } from '../../lib/alarmasDePresencia';
import { propsDelRenglonQueActua } from '../../lib/filaQueAbre';
import '../../pages/seguimientoDeTurnosGuardia.css';

/* LAS ALARMAS DE PRESENCIA ABIERTAS

   Durante el turno de guardia, la aplicación del Asistente estuvo cerrada demasiado tiempo, el
   teléfono quedó fuera del domicilio sin una Salida con el Paciente abierta, o la salida pasó su
   tiempo máximo. Lo abre el backend, que además le manda la alarma al Coordinador. Acá queda a la
   vista hasta que la situación termina, que es cuando el backend la resuelve. Quien se hace cargo
   la toma, como las demás alarmas: el Panel calla mientras dura la toma, y si la toma vence con la
   alarma abierta, vuelve a sonar.

   Trae y recarga sus propios datos, como la lista de Egresos sin relevo. */

export function AlarmasDePresencia() {
  const { t } = useLocale();
  const tomas = useAlarmasTomadas();
  const prestadoraId = usePrestadoraActual();
  const [filas, setFilas] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const senalada = useAlarmaSenalada(estado === 'listo');
  const [error, setError] = useState(null);
  const te = t.continuidad;
  const tp = t.presencia;

  const recargar = useCallback(async () => {
    if (!prestadoraId) return;
    setEstado('cargando');
    setError(null);
    try {
      setFilas(await cargarAlarmasDePresenciaAbiertas(prestadoraId));
      setEstado('listo');
    } catch (e) {
      setError(mensajeDeError(e, t));
      setEstado('error');
    }
  }, [prestadoraId, t]);

  useEffect(() => { recargar(); }, [recargar]);

  return (
    <section className="panel-tarjeta">
      <div className="panel-tarjeta-titulo">
        <h2>{tp.titulo}</h2>
      </div>
      <EstadoLista
        estado={estado}
        error={error}
        vacio={estado === 'listo' && filas.length === 0}
        recargar={recargar}
        mensajeVacio={tp.vacio}
      >
        {filas.map((f) => (
          <div
            key={f.id}
            id={idDelRenglon(f.id)}
            {...propsDelRenglonQueActua(
              tomas.tomaDe(TIPOS_DE_ALARMA.ALARMA_DE_PRESENCIA, f.id) || tomas.trabajando === f.id
                ? null
                : () => tomas.tomarAlActuar(TIPOS_DE_ALARMA.ALARMA_DE_PRESENCIA, f.id),
              claseDelRenglon('panel-fila-alerta seguimiento-fila', f.id, senalada),
            )}
          >
            <div>
              <b>
                {f.turno_guardia ? `${f.turno_guardia.fecha} · ${f.turno_guardia.hora_inicio} – ${f.turno_guardia.hora_fin}` : '—'}
              </b>
              <span className="panel-mini">
                {te.col_paciente}: {textoDePacientes(f.pacientes_nombres, t.turnos_guardia.pacientes_y_mas)}
              </span>
              <span className="panel-mini">{tp.col_asistente}: {f.asistente_nombre || '—'}</span>
              <div className="panel-turno-guardia-alerta">
                {tp.desde}: {diaDelMomento(f.abierta_at) || '—'} {horaDelMomento(f.abierta_at) || ''}
              </div>
              <span className="panel-mini">
                {tp.col_clase}: {tp[`clase_${f.clase}`] ?? tp.clase_desconocida}
              </span>
            </div>
            <div className="seguimiento-acciones">
              <LaTomoYo tipo={TIPOS_DE_ALARMA.ALARMA_DE_PRESENCIA} referenciaId={f.id} {...tomas} />
            </div>
          </div>
        ))}
      </EstadoLista>
    </section>
  );
}

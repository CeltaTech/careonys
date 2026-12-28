import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { claseDelRenglon, idDelRenglon, useAlarmaSenalada } from '../../hooks/useAlarmaSenalada';
import { useAuth } from '../../context/AuthContext';
import { usePrestadoraActual } from '../../hooks/usePrestadoraActual';
import { EstadoLista } from '../layout/EstadoLista';
import { AccionesDeAlarma } from './AccionesDeAlarma';
import { Alert } from '../ui/Alert';
import { TIPOS_DE_ALARMA } from '../../lib/alarmasTomadas';
import { ACCIONES } from '../../lib/situacionesDeAlarma';
import { fechaYHoraDelMomento, horaDelMomento } from '../../lib/horarios';
import { fechaYHorarioDelTurno } from '../../lib/fechaYHorarioDelTurno';
import { textoDePacientes } from '../../lib/pacientesDeTurnoGuardia';
import { mensajeDeError } from '../../lib/errores';
import { atenderEgresoSinRelevo, cargarEgresosSinAtender } from '../../lib/egresosSinRelevo';
import { propsDelRenglonQueActua } from '../../lib/filaQueAbre';
import '../../pages/seguimientoDeTurnosGuardia.css';

/* LOS EGRESOS SIN RELEVO QUE NADIE ATENDIÓ

   Un Asistente se fue del domicilio sin que llegara quien lo releva. Lo anota el backend, que
   además le manda la alarma al Coordinador y, vencido el plazo de la Prestadora, le avisa al
   Cliente. Acá queda a la vista hasta que una persona lo atiende, y mientras tanto el Panel suena.

   Trae y recarga sus propios datos, como la lista de turnos sin cubrir: no comparte ninguno con
   las otras listas de la página. */

export function EgresosSinRelevo({ acciones }) {
  const { t, locale } = useLocale();
  const { usuario } = useAuth();
  const prestadoraId = usePrestadoraActual();
  const [filas, setFilas] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const senalada = useAlarmaSenalada(estado === 'listo');
  const [error, setError] = useState(null);
  const [atendiendoId, setAtendiendoId] = useState(null);
  const [errorAlAtender, setErrorAlAtender] = useState(null);
  const te = t.continuidad;

  const recargar = useCallback(async () => {
    if (!prestadoraId) return;
    setEstado('cargando');
    setError(null);
    try {
      setFilas(await cargarEgresosSinAtender(prestadoraId));
      setEstado('listo');
    } catch (e) {
      setError(mensajeDeError(e, t));
      setEstado('error');
    }
  }, [prestadoraId, t]);

  useEffect(() => { recargar(); }, [recargar]);

  async function atender(fila) {
    setAtendiendoId(fila.id);
    setErrorAlAtender(null);
    try {
      const atendido = await atenderEgresoSinRelevo(fila.id, usuario?.id ?? null);
      if (!atendido) setErrorAlAtender(te.egresos_ya_atendido);
      await recargar();
    } catch (e) {
      setErrorAlAtender(mensajeDeError(e, t));
    } finally {
      setAtendiendoId(null);
    }
  }

  return (
    <section className="panel-tarjeta">
      <div className="panel-tarjeta-titulo">
        <h2>{te.egresos_titulo}</h2>
      </div>
      {errorAlAtender && <Alert variant="error">{errorAlAtender}</Alert>}
      <EstadoLista
        estado={estado}
        error={error}
        vacio={estado === 'listo' && filas.length === 0}
        recargar={recargar}
      >
        {filas.map((f) => (
          <div
            key={f.id}
            id={idDelRenglon(f.id)}
            {...propsDelRenglonQueActua(
              atendiendoId === f.id ? null : () => atender(f),
              claseDelRenglon('panel-fila-alerta seguimiento-fila', f.id, senalada),
            )}
          >
            <div>
              <b>
                {fechaYHorarioDelTurno(f.turno_guardia, locale)}
              </b>
              <span className="panel-mini">
                {te.col_paciente}: {textoDePacientes(f.pacientes_nombres, t.turnos_guardia.pacientes_y_mas)}
              </span>
              <span className="panel-mini">{te.egresos_col_asistente}: {f.asistente_nombre || '—'}</span>
              <div className="panel-turno-guardia-alerta">
                {te.egresos_desde}: {fechaYHoraDelMomento(f.detectado_at, locale) || '—'}
              </div>
              <span className="panel-mini">
                {te.egresos_col_origen}: {te[`egresos_origen_${f.origen}`] ?? te.egresos_origen_desconocido}
              </span>
              {f.cliente_avisado_at && (
                <span className="panel-mini">
                  {te.egresos_cliente_avisado}: {horaDelMomento(f.cliente_avisado_at, locale) || '—'}
                </span>
              )}
            </div>
            <div className="seguimiento-acciones">
              {/* La hora del aviso al Cliente ya está en el renglón: no se repite que salió. */}
              <AccionesDeAlarma
                tipo={TIPOS_DE_ALARMA.EGRESO_SIN_RELEVO}
                referenciaId={f.id}
                acciones={acciones}
                yaDicha={f.cliente_avisado_at ? ACCIONES.CLIENTE : null}
              />
            </div>
          </div>
        ))}
      </EstadoLista>
    </section>
  );
}

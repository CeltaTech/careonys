import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { claseDelRenglon, idDelRenglon, useAlarmaSenalada } from '../../hooks/useAlarmaSenalada';
import { useAuth } from '../../context/AuthContext';
import { usePrestadoraActual } from '../../hooks/usePrestadoraActual';
import { EstadoLista } from '../layout/EstadoLista';
import { Button } from '../ui/Button';
import { Alert } from '../ui/Alert';
import { diaDelMomento, horaDelMomento } from '../../lib/horarios';
import { textoDePacientes } from '../../lib/pacientesDeTurnoGuardia';
import { mensajeDeError } from '../../lib/errores';
import { atenderEgresoSinRelevo, cargarEgresosSinAtender } from '../../lib/egresosSinRelevo';
import '../../pages/seguimientoDeTurnosGuardia.css';

/* LOS EGRESOS SIN RELEVO QUE NADIE ATENDIÓ

   Un Asistente se fue del domicilio sin que llegara quien lo releva. Lo anota el backend, que
   además le manda la alarma al Coordinador y, vencido el plazo de la Prestadora, le avisa al
   Cliente. Acá queda a la vista hasta que una persona lo atiende, y mientras tanto el Panel suena.

   Trae y recarga sus propios datos, como la lista de turnos sin cubrir: no comparte ninguno con
   las otras listas de la página. */

export function EgresosSinRelevo() {
  const { t } = useLocale();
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
        mensajeVacio={te.egresos_vacio}
      >
        {filas.map((f) => (
          <div key={f.id} id={idDelRenglon(f.id)} className={claseDelRenglon('panel-fila-alerta seguimiento-fila', f.id, senalada)}>
            <div>
              <b>
                {f.turno_guardia ? `${f.turno_guardia.fecha} · ${f.turno_guardia.hora_inicio} – ${f.turno_guardia.hora_fin}` : '—'}
              </b>
              <span className="panel-mini">
                {te.col_paciente}: {textoDePacientes(f.pacientes_nombres, t.turnos_guardia.pacientes_y_mas)}
              </span>
              <span className="panel-mini">{te.egresos_col_asistente}: {f.asistente_nombre || '—'}</span>
              <div className="panel-turno-guardia-alerta">
                {te.egresos_desde}: {diaDelMomento(f.detectado_at) || '—'} {horaDelMomento(f.detectado_at) || ''}
              </div>
              <span className="panel-mini">
                {te.egresos_col_origen}: {te[`egresos_origen_${f.origen}`] ?? te.egresos_origen_desconocido}
              </span>
              {f.cliente_avisado_at && (
                <span className="panel-mini">
                  {te.egresos_cliente_avisado}: {horaDelMomento(f.cliente_avisado_at) || '—'}
                </span>
              )}
            </div>
            <div className="seguimiento-acciones">
              <Button onClick={() => atender(f)} disabled={atendiendoId === f.id}>
                {te.egresos_atender}
              </Button>
            </div>
          </div>
        ))}
      </EstadoLista>
    </section>
  );
}

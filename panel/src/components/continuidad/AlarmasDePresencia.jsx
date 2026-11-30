import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../context/AuthContext';
import { usePrestadoraActual } from '../../hooks/usePrestadoraActual';
import { EstadoLista } from '../layout/EstadoLista';
import { Button } from '../ui/Button';
import { Alert } from '../ui/Alert';
import { diaDelMomento, horaDelMomento } from '../../lib/horarios';
import { textoDePacientes } from '../../lib/pacientesDeTurnoGuardia';
import { mensajeDeError } from '../../lib/errores';
import { atenderAlarmaDePresencia, cargarAlarmasDePresenciaSinAtender } from '../../lib/alarmasDePresencia';
import '../../pages/seguimientoDeTurnosGuardia.css';

/* LAS ALARMAS DE PRESENCIA QUE NADIE ATENDIÓ

   Durante el turno de guardia, la aplicación del Asistente estuvo cerrada demasiado tiempo, el
   teléfono quedó fuera del domicilio sin una Salida con el Paciente abierta, o la salida pasó su
   tiempo máximo. Lo abre el backend, que además le manda la alarma al Coordinador. Acá queda a la
   vista hasta que una persona la atiende o la situación termina, y mientras tanto el Panel suena.

   Trae y recarga sus propios datos, como la lista de Egresos sin relevo. */

export function AlarmasDePresencia() {
  const { t } = useLocale();
  const { usuario } = useAuth();
  const prestadoraId = usePrestadoraActual();
  const [filas, setFilas] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [atendiendoId, setAtendiendoId] = useState(null);
  const [errorAlAtender, setErrorAlAtender] = useState(null);
  const te = t.continuidad;
  const tp = t.presencia;

  const recargar = useCallback(async () => {
    if (!prestadoraId) return;
    setEstado('cargando');
    setError(null);
    try {
      setFilas(await cargarAlarmasDePresenciaSinAtender(prestadoraId));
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
      const atendida = await atenderAlarmaDePresencia(fila.id, usuario?.id ?? null);
      if (!atendida) setErrorAlAtender(tp.ya_atendida);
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
        <h2>{tp.titulo}</h2>
      </div>
      {errorAlAtender && <Alert variant="error">{errorAlAtender}</Alert>}
      <EstadoLista
        estado={estado}
        error={error}
        vacio={estado === 'listo' && filas.length === 0}
        recargar={recargar}
        mensajeVacio={tp.vacio}
      >
        {filas.map((f) => (
          <div key={f.id} className="panel-fila-alerta seguimiento-fila">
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
              <Button onClick={() => atender(f)} disabled={atendiendoId === f.id}>
                {tp.atender}
              </Button>
            </div>
          </div>
        ))}
      </EstadoLista>
    </section>
  );
}

import { useRef, useState } from 'react';
import { api } from '../lib/api';
import { con } from '../lib/textos';
import { mensajeDeError } from '../lib/errores';
import { horaDelMomento } from '../lib/horarios';
import { agregarACola, nuevoId } from '../lib/colaOffline';
import { sincronizarCola } from '../lib/sincronizarCola';
import { textoDeLaOpcion } from '../lib/listasDeOpciones';

/**
 * La Salida con el Paciente, durante el turno de guardia.
 *
 * El Asistente avisa que sale del domicilio con el Paciente y elige el motivo de la lista de la
 * Prestadora. Mientras la salida está abierta, estar fuera del domicilio no es alarma. Al volver
 * aprieta el otro botón. Al Cliente le avisa el backend, al salir y al volver.
 *
 * Sin señal, el aviso queda en la cola con la hora del teléfono y sale cuando vuelve la conexión,
 * igual que el descanso.
 */
export default function SalidaConElPaciente({ t, locale, turnoGuardiaId, salidaAbierta, motivos, alCambiar }) {
  const tr = t.salida_con_el_paciente;
  const [abierta, setAbierta] = useState(salidaAbierta ?? null);
  const [eligiendo, setEligiendo] = useState(false);
  const [motivoClave, setMotivoClave] = useState('');
  const [faltaMotivo, setFaltaMotivo] = useState(false);
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState('');
  const [ultimaVuelta, setUltimaVuelta] = useState(null);
  const refMotivo = useRef(null);

  const opciones = motivos ?? [];

  async function alEmpezar() {
    if (!motivoClave) {
      setFaltaMotivo(true);
      refMotivo.current?.focus();
      return;
    }
    setError('');
    setUltimaVuelta(null);
    setTrabajando(true);
    // El identificador se pone antes del primer intento: el reenvío trae el mismo y no se anota
    // dos veces.
    const clienteUuid = nuevoId();
    const datos = { ocurrido_at: new Date().toISOString(), clienteUuid, motivo_clave: motivoClave };
    try {
      const resultado = await api.empezarSalidaConElPaciente(turnoGuardiaId, datos);
      setAbierta(resultado.salida ?? { empezada_at: datos.ocurrido_at, motivo_clave: motivoClave });
      setEligiendo(false);
      alCambiar?.();
    } catch (e) {
      if (!(e instanceof TypeError)) {
        setError(mensajeDeError(e, t, 'registrar la salida con el paciente'));
        setTrabajando(false);
        return;
      }
      await agregarACola({ id: clienteUuid, tipo: 'salida_con_el_paciente_empezar', turnoGuardiaId, payload: datos });
      setAbierta({ empezada_at: datos.ocurrido_at, motivo_clave: motivoClave });
      setEligiendo(false);
      alCambiar?.();
      sincronizarCola();
    } finally {
      setTrabajando(false);
    }
  }

  async function alTerminar() {
    setError('');
    setTrabajando(true);
    const clienteUuid = nuevoId();
    const datos = { ocurrido_at: new Date().toISOString(), clienteUuid };
    try {
      const resultado = await api.terminarSalidaConElPaciente(turnoGuardiaId, datos);
      setUltimaVuelta(resultado.terminadaAt ?? datos.ocurrido_at);
      setAbierta(null);
      setMotivoClave('');
      alCambiar?.();
    } catch (e) {
      if (!(e instanceof TypeError)) {
        setError(mensajeDeError(e, t, 'registrar la vuelta con el paciente'));
        setTrabajando(false);
        return;
      }
      await agregarACola({ id: clienteUuid, tipo: 'salida_con_el_paciente_terminar', turnoGuardiaId, payload: datos });
      setUltimaVuelta(datos.ocurrido_at);
      setAbierta(null);
      setMotivoClave('');
      alCambiar?.();
      sincronizarCola();
    } finally {
      setTrabajando(false);
    }
  }

  // Sin motivos cargados no hay salida que avisar: el bloque no se muestra.
  if (!abierta && opciones.length === 0) return null;

  return (
    <div className="pwa-card-bloque">
      {error && <div className="alert alert-error" role="alert">{error}</div>}

      {abierta && (
        <div className="alert alert-info" role="status">
          {con(tr.en_curso, { hora: horaDelMomento(abierta.empezada_at, locale) })}
        </div>
      )}

      {!abierta && ultimaVuelta && (
        <div className="alert alert-info" role="status">
          {con(tr.terminada, { hora: horaDelMomento(ultimaVuelta, locale) })}
        </div>
      )}

      {!abierta && eligiendo && (
        <div className="form-field">
          <label htmlFor={`motivo-salida-${turnoGuardiaId}`}>{tr.motivo}</label>
          <select
            id={`motivo-salida-${turnoGuardiaId}`}
            ref={refMotivo}
            value={motivoClave}
            onChange={(e) => {
              setMotivoClave(e.target.value);
              if (e.target.value) setFaltaMotivo(false);
            }}
            aria-invalid={faltaMotivo ? true : undefined}
            aria-describedby={faltaMotivo ? `motivo-salida-${turnoGuardiaId}-error` : undefined}
          >
            <option value="">{tr.elegir_motivo}</option>
            {opciones.map((opcion) => (
              <option key={opcion.clave} value={opcion.clave}>
                {textoDeLaOpcion(opcion.i18n, locale)}
              </option>
            ))}
          </select>
          {faltaMotivo && (
            <span className="form-error" id={`motivo-salida-${turnoGuardiaId}-error`} role="alert">
              {tr.falta_motivo}
            </span>
          )}
        </div>
      )}

      {abierta ? (
        <button className="btn btn-secondary btn-full" onClick={alTerminar} disabled={trabajando}>
          {tr.boton_terminar}
        </button>
      ) : eligiendo ? (
        <button className="btn btn-secondary btn-full" onClick={alEmpezar} disabled={trabajando}>
          {tr.boton_confirmar}
        </button>
      ) : (
        <button className="btn btn-secondary btn-full" onClick={() => setEligiendo(true)} disabled={trabajando}>
          {tr.boton_empezar}
        </button>
      )}
    </div>
  );
}

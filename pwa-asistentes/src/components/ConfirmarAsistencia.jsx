import { useState } from 'react';
import { api } from '../lib/api';
import { con } from '../lib/textos';
import { mensajeDeError } from '../lib/errores';
import { horaDelMomento } from '../lib/horarios';

/**
 * El botón con el que el Asistente confirma que va al turno de guardia.
 *
 * La Prestadora fija con cuánta anticipación tiene que estar la confirmación. Si no llega a tiempo,
 * el Coordinador recibe una alerta temprana. Acá hay un solo botón; confirmado, queda el hecho con
 * su hora y el botón desaparece, porque no hay nada que volver a apretar.
 *
 * Sólo tiene sentido con el turno de guardia programado: empezado o cancelado, no se muestra nada.
 * La hora que queda es la que guardó la base, no la del teléfono.
 */
export default function ConfirmarAsistencia({ t, locale, turnoGuardiaId, turno_guardia, alConfirmar }) {
  const [confirmando, setConfirmando] = useState(false);
  const [error, setError] = useState('');
  // La confirmación que acaba de devolver el backend, para mostrarla sin esperar a que se recargue
  // el turno de guardia.
  const [confirmadaAhora, setConfirmadaAhora] = useState(null);

  if (!turno_guardia || turno_guardia.estado !== 'programada') return null;

  const confirmadaAt = confirmadaAhora ?? turno_guardia.asistencia_confirmada_at;

  async function alApretar() {
    setError('');
    setConfirmando(true);
    try {
      const { asistencia_confirmada_at } = await api.confirmarAsistencia(turnoGuardiaId);
      setConfirmadaAhora(asistencia_confirmada_at);
      alConfirmar?.();
    } catch (e) {
      setError(mensajeDeError(e, t, 'confirmar la asistencia'));
    } finally {
      setConfirmando(false);
    }
  }

  return (
    <section className="pwa-card">
      {error && <div className="alert alert-error" role="alert">{error}</div>}

      {confirmadaAt ? (
        <div className="alert alert-info" role="status">
          {con(t.confirmar_asistencia.confirmada, { hora: horaDelMomento(confirmadaAt, locale) })}
        </div>
      ) : (
        <button className="btn btn-primary btn-full" onClick={alApretar} disabled={confirmando}>
          {confirmando ? t.confirmar_asistencia.confirmando : t.confirmar_asistencia.confirmar}
        </button>
      )}
    </section>
  );
}

import { useState } from 'react';
import { api } from '../lib/api';
import { useLocale } from '../i18n/LocaleContext';
import { mensajeDeError } from '../lib/errores';

// El botón «Paciente sin Asistente». El Cliente lo aprieta cuando su Paciente quedó solo: el
// Asistente no vino o se fue sin que llegara el relevo. El backend mira qué turno de guardia corre
// y le dispara la alarma al Coordinador por WhatsApp, correo, aviso al teléfono y sonido en el
// Panel. Antes de mandarla se pide una confirmación, porque la alarma no se puede retirar.
export default function PacienteSinAsistente({ pacienteId }) {
  const { t } = useLocale();
  const tp = t.paciente_sin_asistente;
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [error, setError] = useState('');

  async function avisar() {
    if (!window.confirm(tp.confirmar)) return;
    setEnviando(true);
    setError('');
    try {
      await api.pacienteSinAsistente(pacienteId);
      setEnviado(true);
    } catch (e) {
      setError(mensajeDeError(e, t, 'avisar que el Paciente está sin Asistente'));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <section className="pwa-card">
      <button type="button" className="btn btn-primary btn-full" onClick={avisar} disabled={enviando}>
        {tp.boton}
      </button>
      {enviado && <div className="alert alert-success" role="status">{tp.enviado}</div>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}
    </section>
  );
}

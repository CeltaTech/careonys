import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { con } from '../lib/textos';
import { mensajeDeError } from '../lib/errores';
import { fechaVisible } from '../lib/fechaVisible';

/**
 * El Asistente que está de vacaciones o de franco confirma que vuelve. Sin nada por confirmar no se ve
 * nada. Si no confirma a tiempo, el Coordinador recibe el mensaje para llamarlo.
 */
export default function ConfirmarLaVuelta({ t, locale, alConfirmar }) {
  const [vuelta, setVuelta] = useState(null);
  const [errorAlLeer, setErrorAlLeer] = useState('');
  const [errorAlConfirmar, setErrorAlConfirmar] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [confirmada, setConfirmada] = useState(false);

  const leer = useCallback(async () => {
    setOcupado(true);
    setErrorAlLeer('');
    try {
      const { vuelta: data } = await api.miVuelta();
      setVuelta(data ?? null);
    } catch (e) {
      setErrorAlLeer(mensajeDeError(e, t, 'cargar la vuelta de vacaciones'));
    } finally {
      setOcupado(false);
    }
  }, [t]);

  useEffect(() => {
    leer();
  }, [leer]);

  async function confirmar() {
    setOcupado(true);
    setErrorAlConfirmar('');
    try {
      const { vuelve_el } = await api.confirmarMiVuelta(vuelta.ausencia_id);
      setVuelta({ ...vuelta, vuelve_el });
      setConfirmada(true);
      alConfirmar?.();
    } catch (e) {
      setErrorAlConfirmar(mensajeDeError(e, t, 'confirmar la vuelta de vacaciones'));
    } finally {
      setOcupado(false);
    }
  }

  if (errorAlLeer) {
    return (
      <section className="pwa-card">
        <div className="alert alert-error" role="alert">
          {errorAlLeer}
          <button type="button" className="btn btn-secondary" onClick={leer} disabled={ocupado}>
            {t.comun.reintentar}
          </button>
        </div>
      </section>
    );
  }
  if (!vuelta) return null;

  return (
    <section className="pwa-card">
      <h2>{t.vuelta[`titulo_${vuelta.tipo}`]}</h2>
      <div className="pwa-card-dato">{con(t.vuelta.vuelve_el, { fecha: fechaVisible(vuelta.vuelve_el, locale) })}</div>
      {errorAlConfirmar && <div className="alert alert-error" role="alert">{errorAlConfirmar}</div>}
      {confirmada ? (
        <div className="alert alert-info" role="status">{t.vuelta.confirmada}</div>
      ) : (
        <button type="button" className="btn btn-primary btn-full pwa-card-pie" onClick={confirmar} disabled={ocupado}>
          {t.vuelta.confirmar}
        </button>
      )}
    </section>
  );
}

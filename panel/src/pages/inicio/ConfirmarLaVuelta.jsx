import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { supabase } from '../../lib/supabaseClient';
import { mensajeDeError } from '../../lib/errores';
import { fechaVisible } from '../../lib/fechaVisible';
import { con } from '../../lib/textos';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';

/* El Coordinador que está de vacaciones o de franco confirma que vuelve.
   ==========================================================================

   La misma rutina que la del Asistente en su aplicación, con las mismas funciones de la base, que
   sólo miran las ausencias de quien pide. Si no confirma a tiempo, la administración recibe el
   mensaje para llamarlo. Sin nada por confirmar no se ve nada. */
export function ConfirmarLaVuelta() {
  const { t, locale } = useLocale();
  const textos = t.inicio;
  const [vuelta, setVuelta] = useState(null);
  const [errorAlLeer, setErrorAlLeer] = useState(null);
  const [errorAlConfirmar, setErrorAlConfirmar] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [confirmada, setConfirmada] = useState(false);

  const leer = useCallback(async () => {
    setOcupado(true);
    setErrorAlLeer(null);
    const { data, error } = await supabase.rpc('mi_vuelta_de_vacaciones');
    setOcupado(false);
    if (error) setErrorAlLeer(mensajeDeError(error, t, 'vuelta de vacaciones'));
    else setVuelta(data?.[0] ?? null);
  }, [t]);

  useEffect(() => {
    leer();
  }, [leer]);

  async function confirmar() {
    setOcupado(true);
    setErrorAlConfirmar(null);
    const { data, error } = await supabase.rpc('confirmar_mi_vuelta', { p_ausencia: vuelta.ausencia_id });
    setOcupado(false);
    if (error) {
      setErrorAlConfirmar(mensajeDeError(error, t, 'confirmar la vuelta de vacaciones'));
      return;
    }
    setVuelta({ ...vuelta, vuelve_el: data });
    setConfirmada(true);
  }

  if (errorAlLeer) {
    return (
      <Alert variant="error">
        {errorAlLeer}{' '}
        <Button variant="secondary" onClick={leer} disabled={ocupado}>{t.comun.reintentar}</Button>
      </Alert>
    );
  }
  if (!vuelta) return null;

  return (
    <section className="panel-tarjeta">
      <div className="panel-tarjeta-titulo">
        <h2>{textos[`vuelta_titulo_${vuelta.tipo}`]}</h2>
      </div>
      <p>{con(textos.vuelta_vuelve_el, { fecha: fechaVisible(vuelta.vuelve_el, locale) })}</p>
      {errorAlConfirmar && <Alert variant="error">{errorAlConfirmar}</Alert>}
      {confirmada
        ? <Alert variant="success">{textos.vuelta_confirmada}</Alert>
        : <Button onClick={confirmar} disabled={ocupado}>{textos.vuelta_confirmar}</Button>}
    </section>
  );
}

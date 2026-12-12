import { useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { useAlarmasQueSuenan } from '../../context/AlarmasQueSuenanContext';
import { llamadorDe } from '../../lib/apiPanel';
import { mensajeDeError } from '../../lib/errores';
import { con } from '../../lib/textos';
import { horaDelMomento } from '../../lib/horarios';
import { avisar } from '../../lib/mensajeEmergente';
import { SE_QUEDA } from '../../lib/decisionDelRelevo';
import { Button } from '../ui/Button';
import { Alert } from '../ui/Alert';

const llamarApi = llamadorDe('/relevo');

/* QUIÉN SE QUEDA, cuando llegó el Asistente que faltaba y ya había reemplazo.
   ==========================================================================

   Debajo de la alarma, en Continuidad: a qué hora llegó cada uno y dos botones, uno por persona.
   La decisión la guarda el backend (`POST /api/panel/relevo/:id/decidir`), que además cancela al
   que se va. Con la decisión guardada, la alarma deja de estar en pie: se vuelven a pedir la
   lista y las alarmas de la barra de arriba.

   `puedeActuar` lo decide Continuidad con la misma regla que «Resolver». `antesDeDecidir` toma la
   alarma; si no se pudo tomar, devuelve el error y no se decide nada. */
export function DecisionDelRelevo({ incidente, puedeActuar, antesDeDecidir, onDecidido }) {
  const { t, locale } = useLocale();
  const tc = t.continuidad;
  const alarmas = useAlarmasQueSuenan();
  const [trabajando, setTrabajando] = useState(null);
  const [error, setError] = useState(null);

  const titular = incidente.titular_nombre ?? '—';
  const reemplazo = incidente.reemplazo_nombre ?? '—';
  const llegoElReemplazo = Boolean(incidente.reemplazo_llego_at);

  async function decidir(seQueda) {
    setTrabajando(seQueda);
    setError(null);
    try {
      if (await antesDeDecidir?.()) return;
      await llamarApi(`/${incidente.id}/decidir`, { method: 'POST', body: JSON.stringify({ se_queda: seQueda }) });
      avisar(con(tc.relevo_decision_guardada, { nombre: seQueda === SE_QUEDA.TITULAR ? titular : reemplazo }));
      alarmas.recargar();
      onDecidido?.();
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setTrabajando(null);
    }
  }

  const ocupado = trabajando !== null;

  return (
    <div className="seguimiento-relevo">
      {error && <Alert variant="error">{error}</Alert>}
      <h3 className="seguimiento-subtitulo">{tc.relevo_decision_titulo}</h3>
      <span className="panel-mini">
        {con(tc.relevo_decision_llego, { nombre: titular, hora: horaDelMomento(incidente.titular_llego_at, locale) })}
      </span>
      <span className="panel-mini">
        {llegoElReemplazo
          ? con(tc.relevo_decision_reemplazo_llego, { nombre: reemplazo, hora: horaDelMomento(incidente.reemplazo_llego_at, locale) })
          : con(tc.relevo_decision_reemplazo_no_llego, { nombre: reemplazo })}
      </span>
      {puedeActuar && (
        <div className="seguimiento-acciones">
          <Button onClick={() => decidir(SE_QUEDA.TITULAR)} disabled={ocupado}>
            {con(tc.relevo_decision_queda, { nombre: titular })}
          </Button>
          <Button variant="secondary" onClick={() => decidir(SE_QUEDA.REEMPLAZO)} disabled={ocupado}>
            {con(tc.relevo_decision_queda, { nombre: reemplazo })}
          </Button>
        </div>
      )}
    </div>
  );
}

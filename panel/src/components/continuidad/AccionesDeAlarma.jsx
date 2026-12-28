import { useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { con } from '../../lib/textos';
import { mensajeDeError } from '../../lib/errores';
import { traducirValor } from '../../i18n/valores';
import { claseBadgeTono, TONO } from '../../lib/tonos';
import { Button } from '../ui/Button';
import { Alert } from '../ui/Alert';

/* LO QUE UNA PERSONA PUEDE HACER CON UNA ALARMA ABIERTA, el mismo dibujo para todas.

   Un botón por acción, que se apaga mientras corre y después dice que ya se hizo, y el enlace para
   llamar a emergencias médicas, bomberos o policía. Qué acciones hay lo decidió la Prestadora en
   Emergencias y urgencias. Buscar un reemplazo tiene sus propios controles y no viene acá.

   Mientras otra persona atiende la alarma no se ofrecen los botones, porque el backend los rechaza;
   lo hecho y el teléfono se ven igual. `yaDicha` es la acción hecha que el renglón ya muestra por su
   cuenta. `acciones` es lo que devuelve `useAccionesDeAlarma()`. */
export function AccionesDeAlarma({ tipo, referenciaId, acciones, laTieneOtraPersona = false, yaDicha = null }) {
  const { t } = useLocale();
  const [haciendo, setHaciendo] = useState(null);
  const [error, setError] = useState(null);
  const alarma = acciones?.deLaAlarma(tipo, referenciaId);
  if (!alarma) return null;

  async function hacer(accion) {
    setHaciendo(accion);
    setError(null);
    try {
      await acciones.hacer(tipo, referenciaId, accion);
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setHaciendo(null);
    }
  }

  return (
    <>
      {error && <Alert variant="error">{error}</Alert>}
      {alarma.llamar && (
        <a href={`tel:${alarma.llamar.telefono.replace(/[^\d+]/g, '')}`}>
          {con(traducirValor(t.alarmas, `llamar_${alarma.llamar.servicio}`), { telefono: alarma.llamar.telefono })}
        </a>
      )}
      {alarma.acciones.map(({ accion, hecha }) => {
        if (hecha) {
          if (accion === yaDicha) return null;
          return <span key={accion} className={claseBadgeTono(TONO.EXITO)}>{traducirValor(t.alarmas, `hecha_${accion}`)}</span>;
        }
        if (laTieneOtraPersona) return null;
        return (
          <Button key={accion} variant="secondary" onClick={() => hacer(accion)} disabled={haciendo !== null}>
            {traducirValor(t.alarmas, `accion_${accion}`)}
          </Button>
        );
      })}
    </>
  );
}

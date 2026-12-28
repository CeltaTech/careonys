import { useCallback, useState } from 'react';
import { llamadorDe } from '../lib/apiPanel';

const llamarApi = llamadorDe('/alarmas');

const claveDe = (tipo, referenciaId) => `${tipo}:${referenciaId}`;

/* Lo que una persona puede hacer con cada alarma abierta: avisar al Cliente, avisar a los demás
   Coordinadores y llamar por teléfono, según lo que la Prestadora decidió para esa situación.

   Una sola lectura para toda la página. No arranca sola: la pide quien carga la lista de alarmas,
   cada vez que la carga. SI FALLA, LAS ALARMAS SE VEN IGUAL: queda lo que ya se sabía, sin error. */
export function useAccionesDeAlarma() {
  const [alarmas, setAlarmas] = useState({});

  const recargar = useCallback(async () => {
    try {
      const { alarmas: traidas } = await llamarApi('/acciones');
      setAlarmas(traidas ?? {});
    } catch (err) {
      console.error(err);
    }
  }, []);

  /** `{ situacion, llamar, acciones }` de una alarma, o `null` si no hay nada que mostrar. */
  const deLaAlarma = useCallback((tipo, referenciaId) => alarmas[claveDe(tipo, referenciaId)] ?? null, [alarmas]);

  /** Dispara una acción y la deja hecha. Levanta el error si no salió. */
  const hacer = useCallback(async (tipo, referenciaId, accion) => {
    await llamarApi(`/${tipo}/${referenciaId}/acciones/${accion}`, { method: 'POST' });
    const clave = claveDe(tipo, referenciaId);
    setAlarmas((previas) => (previas[clave]
      ? {
          ...previas,
          [clave]: {
            ...previas[clave],
            acciones: previas[clave].acciones.map((a) => (a.accion === accion ? { ...a, hecha: true } : a)),
          },
        }
      : previas));
  }, []);

  return { recargar, deLaAlarma, hacer };
}

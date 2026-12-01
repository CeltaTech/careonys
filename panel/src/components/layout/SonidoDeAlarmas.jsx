import { useEffect, useMemo, useRef } from 'react';
import { crearReproductor, intervaloDeInsistencia, minutosDeLaMasVieja } from '../../lib/sonidoDeAlarma';

/* EL SONIDO DEL PANEL mientras el relevo no llega, un turno de guardia queda sin cubrir, hay un
   relevo de emergencia, un Egreso sin relevo o una alarma de presencia, y nadie tomó ni atendió la
   alarma.
   ==========================================================================

   Vive en el marco del Panel, así que suena en cualquier pantalla. No dibuja nada: lo que suena lo
   muestran el contador del menú y los renglones de alarmas, que reciben la misma lista
   (`context/AlarmasQueSuenanContext.jsx`).

   LOS TIEMPOS DEL SONIDO son los de la configuración de la Prestadora. Mientras no llegaron, la
   alarma suena una vez en cada vuelta de la pregunta: el Panel no tiene tiempos propios, y callar
   el Panel sería peor. Las cuentas de cuándo y cada cuánto suena están en `lib/sonidoDeAlarma.js`. */

/** @param {{ suenan: { desde: string }[], tiempos: object|null, ahora: Date }} props La lista que sale de `useAlarmasQueSuenan`. */
export function SonidoDeAlarmas({ suenan, tiempos, ahora }) {
  const reproductorRef = useRef(null);

  // El navegador no deja sonar nada hasta que la persona tocó la página: el primer clic o tecla
  // despierta el audio.
  useEffect(() => {
    const reproductor = crearReproductor();
    reproductorRef.current = reproductor;
    const despertar = () => reproductor.despertar();
    window.addEventListener('pointerdown', despertar);
    window.addEventListener('keydown', despertar);
    return () => {
      window.removeEventListener('pointerdown', despertar);
      window.removeEventListener('keydown', despertar);
      reproductor.cerrar();
      reproductorRef.current = null;
    };
  }, []);

  const hayQueSonar = suenan.length > 0;
  const masVieja = useMemo(() => {
    const momentos = suenan.map((a) => new Date(a.desde).getTime()).filter(Number.isFinite);
    return momentos.length ? Math.min(...momentos) : null;
  }, [suenan]);

  // Suena enseguida y vuelve a sonar a un ritmo que se acelera: cada vuelta calcula la espera
  // siguiente con los minutos que lleva abierta la alarma más vieja y los tiempos de la
  // Prestadora. Sin los tiempos todavía, suena en cada vuelta de la pregunta, que cambia `ahora`.
  // Al tomarla o resolverla, la lista queda vacía y el efecto se limpia.
  const vueltaSinTiempos = tiempos ? null : ahora;
  useEffect(() => {
    if (!hayQueSonar) return undefined;
    let espera = null;
    const desde = masVieja === null ? null : new Date(masVieja).toISOString();
    function vuelta() {
      reproductorRef.current?.sonar();
      const minutos = minutosDeLaMasVieja([{ desde }], new Date());
      const siguiente = intervaloDeInsistencia(minutos, tiempos);
      if (siguiente !== null) espera = setTimeout(vuelta, siguiente);
    }
    vuelta();
    return () => clearTimeout(espera);
  }, [hayQueSonar, masVieja, tiempos, vueltaSinTiempos]);

  return null;
}

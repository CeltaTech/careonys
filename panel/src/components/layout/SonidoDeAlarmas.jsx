import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../lib/supabaseClient';
import { usePrestadoraActual } from '../../hooks/usePrestadoraActual';
import { useAlarmasTomadas } from '../../hooks/useAlarmasTomadas';
import { useEmergenciasSinAtender } from '../../context/EmergenciasSinAtenderContext';
import {
  alarmasQueSuenan,
  COLUMNAS_DE_LOS_TIEMPOS,
  crearReproductor,
  intervaloDeInsistencia,
  minutosDeLaMasVieja,
  tiemposDelSonido,
} from '../../lib/sonidoDeAlarma';

/* EL SONIDO DEL PANEL mientras el relevo no llega, un turno de guardia queda sin cubrir, hay un
   relevo de emergencia, un Egreso sin relevo o una alarma de presencia, y nadie tomó ni atendió la
   alarma.
   ==========================================================================

   Vive en el marco del Panel, así que suena en cualquier pantalla. No dibuja nada.

   QUÉ MIRA. Los incidentes de relevo y de turno de guardia sin cubrir abiertos, los Egresos sin
   relevo sin atender y las alarmas de presencia abiertas sin atender, que pregunta cada
   30 segundos y al volver a mirar la pestaña; las emergencias, que ya trae el contexto de
   emergencias sin atender; y las tomas, que pregunta en la misma vuelta. La protección por fila de
   la base decide qué ve cada persona: suena lo que esa persona puede atender.

   LOS TIEMPOS DEL SONIDO son los de la configuración de la Prestadora, que se pregunta en la misma
   vuelta. Mientras no llegaron, la alarma suena una vez en cada vuelta de la pregunta: el Panel no
   tiene tiempos propios, y callar el Panel sería peor.

   SI UNA CONSULTA FALLA, queda lo último que se supo. Callar el Panel por una consulta caída sería
   peor que un sonido de más. Las cuentas de cuándo y cada cuánto suena están en
   `lib/sonidoDeAlarma.js`. */

const CADA_CUANTO_SE_PREGUNTA_MS = 30000;

export function SonidoDeAlarmas() {
  const prestadoraId = usePrestadoraActual();
  const { emergencias } = useEmergenciasSinAtender();
  const { tomaDe, recargar: recargarTomas } = useAlarmasTomadas();
  const [abiertas, setAbiertas] = useState({ incidentesRelevo: [], sinCubrir: [], egresosSinRelevo: [], presencia: [] });
  const [tiempos, setTiempos] = useState(null);
  const [ahora, setAhora] = useState(() => new Date());
  const reproductorRef = useRef(null);

  useEffect(() => {
    if (!prestadoraId) {
      setAbiertas({ incidentesRelevo: [], sinCubrir: [], egresosSinRelevo: [], presencia: [] });
      setTiempos(null);
      return undefined;
    }
    let vigente = true;
    let enVuelo = false;
    // Un permiso de acceso abierto cambia la Prestadora sin cambiar la sesión: los tiempos de la
    // anterior no valen para ésta.
    setTiempos(null);
    async function preguntar() {
      if (enVuelo) return;
      enVuelo = true;
      try {
        const [relevo, sinCubrir, egresos, presencia, configuracion] = await Promise.all([
          supabase.from('incidentes_relevo').select('id, iniciado_at').eq('prestadora_id', prestadoraId).is('resuelto_at', null),
          supabase.from('incidentes_turno_guardia_sin_cubrir').select('id, abierto_at').eq('prestadora_id', prestadoraId).is('resuelto_at', null),
          supabase.from('egresos_sin_relevo').select('id, detectado_at, origen').eq('prestadora_id', prestadoraId).is('atendido_at', null),
          supabase.from('alarmas_de_presencia').select('id, abierta_at').eq('prestadora_id', prestadoraId).is('resuelta_at', null).is('atendida_at', null),
          supabase.from('configuracion_escalada_coordinador').select(COLUMNAS_DE_LOS_TIEMPOS.join(', ')).eq('prestadora_id', prestadoraId).maybeSingle(),
        ]);
        recargarTomas();
        if (!vigente) return;
        setAbiertas((anterior) => ({
          incidentesRelevo: relevo.error ? anterior.incidentesRelevo : relevo.data ?? [],
          sinCubrir: sinCubrir.error ? anterior.sinCubrir : sinCubrir.data ?? [],
          egresosSinRelevo: egresos.error ? anterior.egresosSinRelevo : egresos.data ?? [],
          presencia: presencia.error ? anterior.presencia : presencia.data ?? [],
        }));
        const traidos = configuracion.error ? null : tiemposDelSonido(configuracion.data);
        if (traidos) setTiempos(traidos);
        setAhora(new Date());
      } finally {
        enVuelo = false;
      }
    }
    preguntar();
    const reloj = setInterval(preguntar, CADA_CUANTO_SE_PREGUNTA_MS);
    const alVolverAMirar = () => {
      if (document.visibilityState === 'visible') preguntar();
    };
    document.addEventListener('visibilitychange', alVolverAMirar);
    return () => {
      vigente = false;
      clearInterval(reloj);
      document.removeEventListener('visibilitychange', alVolverAMirar);
    };
  }, [prestadoraId, recargarTomas]);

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

  const suenan = useMemo(
    () => alarmasQueSuenan({ ...abiertas, emergencias }, (tipo, id) => tomaDe(tipo, id, ahora)),
    [abiertas, emergencias, tomaDe, ahora],
  );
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

import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { usePrestadoraActual } from '../hooks/usePrestadoraActual';
import { useAlarmasTomadas } from '../hooks/useAlarmasTomadas';
import { useEmergenciasSinAtender } from './EmergenciasSinAtenderContext';
import { alarmasQueSuenan, COLUMNAS_DE_LOS_TIEMPOS, tiemposDelSonido } from '../lib/sonidoDeAlarma';

/* LAS ALARMAS QUE HACEN SONAR EL PANEL, en un solo lugar.
   ==========================================================================

   La misma lista alimenta todo lo que avisa de una alarma: el sonido, el contador en rojo del menú
   y los renglones de alarmas de Situación operativa y de Comunicación. Si cada uno preguntara por
   separado, el Panel podría sonar sin mostrar por qué.

   QUÉ MIRA. Los incidentes de relevo y de turno de guardia sin cubrir abiertos, los Egresos sin
   relevo sin atender y las alarmas de presencia abiertas, que pregunta cada
   30 segundos y al volver a mirar la pestaña; las emergencias, que ya trae el contexto de
   emergencias sin atender; y las tomas, que pregunta en la misma vuelta. La protección por fila de
   la base decide qué ve cada persona: suena lo que esa persona puede atender.

   LOS TIEMPOS DEL SONIDO son los de la configuración de la Prestadora, que se pregunta en la misma
   vuelta. Mientras no llegaron, quedan en nulo.

   EL INTERRUPTOR DEL SONIDO viene en la misma fila. Apagado, el Panel no suena, pero la lista no
   cambia: el contador del menú y los renglones de alarmas se siguen viendo igual. Sin fila, rige
   lo de fábrica, que es encendido.

   SI UNA CONSULTA FALLA, queda lo último que se supo. Callar el Panel por una consulta caída sería
   peor que un sonido de más. */

const CADA_CUANTO_SE_PREGUNTA_MS = 30000;

const NINGUNA = { incidentesRelevo: [], sinCubrir: [], egresosSinRelevo: [], presencia: [] };

const AlarmasQueSuenanContext = createContext(null);

export function AlarmasQueSuenanProvider({ children }) {
  const prestadoraId = usePrestadoraActual();
  const { emergencias } = useEmergenciasSinAtender();
  const { tomaDe, recargar: recargarTomas } = useAlarmasTomadas();
  const [abiertas, setAbiertas] = useState(NINGUNA);
  const [tiempos, setTiempos] = useState(null);
  const [sonidoActivo, setSonidoActivo] = useState(true);
  const [ahora, setAhora] = useState(() => new Date());

  useEffect(() => {
    if (!prestadoraId) {
      setAbiertas(NINGUNA);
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
          supabase.from('alarmas_de_presencia').select('id, abierta_at').eq('prestadora_id', prestadoraId).is('resuelta_at', null),
          supabase.from('configuracion_escalada_coordinador').select([...COLUMNAS_DE_LOS_TIEMPOS, 'sonido_de_alarma_activo'].join(', ')).eq('prestadora_id', prestadoraId).maybeSingle(),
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
        if (!configuracion.error) setSonidoActivo(configuracion.data?.sonido_de_alarma_activo !== false);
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

  // Una emergencia nueva o atendida puede haber cambiado también quién tomó cada alarma.
  useEffect(() => {
    recargarTomas();
  }, [emergencias, recargarTomas]);

  const suenan = useMemo(
    () => alarmasQueSuenan({ ...abiertas, emergencias }, (tipo, id) => tomaDe(tipo, id, ahora)),
    [abiertas, emergencias, tomaDe, ahora],
  );

  const valor = useMemo(
    () => ({ suenan, tiempos, sonidoActivo, ahora, tomaDe }),
    [suenan, tiempos, sonidoActivo, ahora, tomaDe],
  );
  return <AlarmasQueSuenanContext.Provider value={valor}>{children}</AlarmasQueSuenanContext.Provider>;
}

/**
 * @returns {{ suenan: { tipo: string, id: string, desde: string }[], tiempos: object|null, sonidoActivo: boolean, ahora: Date,
 *   tomaDe: (tipo: string, id: string, ahora?: Date) => object|null }}
 */
export function useAlarmasQueSuenan() {
  const ctx = useContext(AlarmasQueSuenanContext);
  if (!ctx) throw new Error('useAlarmasQueSuenan debe usarse dentro de AlarmasQueSuenanProvider');
  return ctx;
}

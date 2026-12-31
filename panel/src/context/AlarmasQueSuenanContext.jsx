import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { usePrestadoraActual } from '../hooks/usePrestadoraActual';
import { useAlarmasTomadas } from '../hooks/useAlarmasTomadas';
import { useEmergenciasSinAtender } from './EmergenciasSinAtenderContext';
import { usePedidosDeAutorizacion } from './PedidosDeAutorizacionContext';
import { alarmasEnPie, alarmasQueSuenan, COLUMNAS_DE_LOS_TIEMPOS, tiemposDelSonido } from '../lib/sonidoDeAlarma';
import { COLUMNAS_DE_LA_ESCALADA, escaladaDeLaFila } from '../lib/plazoDeLaAlarma';
import { FILTRO_DE_LAS_ALARMAS_EN_PIE } from '../lib/decisionDelRelevo';

/* LAS ALARMAS QUE HACEN SONAR EL PANEL, en un solo lugar.
   ==========================================================================

   La misma lista alimenta todo lo que avisa de una alarma: el sonido, el contador de Alarmas de la
   barra de arriba y los renglones de alarmas de Situación operativa y de Comunicación. Si cada uno
   preguntara por separado, el Panel podría sonar sin mostrar por qué.

   QUÉ MIRA. Los incidentes de relevo y de turno de guardia sin cubrir abiertos, los Egresos sin
   relevo y las emergencias por WhatsApp sin atender y las alarmas de presencia abiertas, que pregunta cada
   30 segundos y al volver a mirar la pestaña; las emergencias, que ya trae el contexto de
   emergencias sin atender; los Asistentes que esperan en la puerta, que ya trae el contexto de
   pedidos de autorización; y las tomas, que pregunta en la misma vuelta. La protección por fila de
   la base decide qué ve cada persona: suena lo que esa persona puede atender.

   LOS TIEMPOS DEL SONIDO Y DE LA ESCALADA son los de la configuración de la Prestadora, que se
   pregunta en la misma vuelta. Mientras no llegaron, quedan en nulo. Los de la escalada sirven para
   la cuenta regresiva de cada alarma: cuánto falta para que el aviso suba al siguiente escalón. Las situaciones de las listas de
   emergencias y urgencias vienen en la misma vuelta, porque cada una puede tener su minuto.

   EL INTERRUPTOR DEL SONIDO viene en la misma fila. Apagado, el Panel no suena, pero la lista no
   cambia: el contador del menú y los renglones de alarmas se siguen viendo igual. Sin fila, rige
   lo de fábrica, que es encendido.

   SI UNA CONSULTA FALLA, queda lo último que se supo. Callar el Panel por una consulta caída sería
   peor que un sonido de más. */

const CADA_CUANTO_SE_PREGUNTA_MS = 30000;

const NINGUNA = { incidentesRelevo: [], sinCubrir: [], egresosSinRelevo: [], presencia: [], emergenciasPorWhatsapp: [] };

const AlarmasQueSuenanContext = createContext(null);

export function AlarmasQueSuenanProvider({ children }) {
  const prestadoraId = usePrestadoraActual();
  const { emergencias } = useEmergenciasSinAtender();
  const { pedidos } = usePedidosDeAutorizacion();
  const tomas = useAlarmasTomadas();
  const { tomaDe, recargar: recargarTomas } = tomas;
  const [abiertas, setAbiertas] = useState(NINGUNA);
  const [tiempos, setTiempos] = useState(null);
  const [escalada, setEscalada] = useState(null);
  const [situaciones, setSituaciones] = useState(null);
  // Cambiarlo obliga a volver a preguntar en el momento, por ejemplo después de tomar una alarma.
  const [vuelta, setVuelta] = useState(0);
  const recargar = useCallback(() => setVuelta((v) => v + 1), []);
  const [sonidoActivo, setSonidoActivo] = useState(true);
  const [ahora, setAhora] = useState(() => new Date());
  // Para la lista de la barra de arriba: cargando hasta la primera respuesta, error si la primera
  // falló. Una vez que se supo algo, una consulta caída deja lo último sabido y no cambia el estado.
  const [estado, setEstado] = useState('cargando');
  useEffect(() => {
    setEstado('cargando');
  }, [prestadoraId]);

  useEffect(() => {
    if (!prestadoraId) {
      setEstado('listo');
      setAbiertas(NINGUNA);
      setTiempos(null);
      setEscalada(null);
      setSituaciones(null);
      return undefined;
    }
    let vigente = true;
    let enVuelo = false;
    // Un permiso de acceso abierto cambia la Prestadora sin cambiar la sesión: los tiempos de la
    // anterior no valen para ésta.
    setTiempos(null);
    setEscalada(null);
    setSituaciones(null);
    async function preguntar() {
      if (enVuelo) return;
      enVuelo = true;
      try {
        const [relevo, sinCubrir, egresos, presencia, porWhatsapp, configuracion, listas] = await Promise.all([
          supabase.from('incidentes_relevo').select('id, iniciado_at, turno_guardia_entrante_id, turno_guardia_saliente_id, titular_llego_at, titular_decision').eq('prestadora_id', prestadoraId).or(FILTRO_DE_LAS_ALARMAS_EN_PIE),
          supabase.from('incidentes_turno_guardia_sin_cubrir').select('id, abierto_at, turno_guardia_id').eq('prestadora_id', prestadoraId).is('resuelto_at', null),
          supabase.from('egresos_sin_relevo').select('id, detectado_at, origen, turno_guardia_id').eq('prestadora_id', prestadoraId).is('atendido_at', null),
          supabase.from('alarmas_de_presencia').select('id, abierta_at, turno_guardia_id').eq('prestadora_id', prestadoraId).is('resuelta_at', null),
          supabase.from('emergencias_por_whatsapp').select('id, reportado_at, conversacion_id').eq('prestadora_id', prestadoraId).is('atendida_at', null),
          supabase.from('configuracion_escalada_coordinador').select([...COLUMNAS_DE_LOS_TIEMPOS, ...COLUMNAS_DE_LA_ESCALADA, 'sonido_de_alarma_activo'].join(', ')).eq('prestadora_id', prestadoraId).maybeSingle(),
          supabase.from('situaciones_de_alarma').select('id, clave, clase, activo, acciones:acciones_de_situacion(accion, modo, minutos)').eq('prestadora_id', prestadoraId),
        ]);
        recargarTomas();
        if (!vigente) return;
        setAbiertas((anterior) => ({
          incidentesRelevo: relevo.error ? anterior.incidentesRelevo : relevo.data ?? [],
          sinCubrir: sinCubrir.error ? anterior.sinCubrir : sinCubrir.data ?? [],
          egresosSinRelevo: egresos.error ? anterior.egresosSinRelevo : egresos.data ?? [],
          presencia: presencia.error ? anterior.presencia : presencia.data ?? [],
          emergenciasPorWhatsapp: porWhatsapp.error ? anterior.emergenciasPorWhatsapp : porWhatsapp.data ?? [],
        }));
        const traidos = configuracion.error ? null : tiemposDelSonido(configuracion.data);
        if (traidos) setTiempos(traidos);
        if (!configuracion.error) setEscalada(escaladaDeLaFila(configuracion.data));
        if (!listas.error) setSituaciones(listas.data);
        if (!configuracion.error) setSonidoActivo(configuracion.data?.sonido_de_alarma_activo !== false);
        const fallo = [relevo, sinCubrir, egresos, presencia, porWhatsapp].some((r) => r.error);
        setEstado((anterior) => (fallo ? (anterior === 'cargando' ? 'error' : anterior) : 'listo'));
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
  }, [prestadoraId, recargarTomas, vuelta]);

  // Una emergencia nueva o atendida puede haber cambiado también quién tomó cada alarma.
  useEffect(() => {
    recargarTomas();
  }, [emergencias, recargarTomas]);

  const todas = useMemo(() => ({ ...abiertas, emergencias, pedidos }), [abiertas, emergencias, pedidos]);
  const suenan = useMemo(
    () => alarmasQueSuenan(todas, (tipo, id) => tomaDe(tipo, id, ahora)),
    [todas, tomaDe, ahora],
  );
  // Todas las alarmas en pie, tomadas o no: las que muestra la barra de arriba.
  const enPie = useMemo(() => alarmasEnPie(todas), [todas]);

  const valor = useMemo(
    () => ({ suenan, enPie, estado, tiempos, escalada, situaciones, sonidoActivo, ahora, tomaDe, tomas, recargar }),
    [suenan, enPie, estado, tiempos, escalada, situaciones, sonidoActivo, ahora, tomaDe, tomas, recargar],
  );
  return <AlarmasQueSuenanContext.Provider value={valor}>{children}</AlarmasQueSuenanContext.Provider>;
}

/**
 * @returns {{ suenan: { tipo: string, id: string, desde: string, turno?: string }[], enPie: object[],
 *   estado: 'cargando'|'error'|'listo', tiempos: object|null,
 *   escalada: object|null, situaciones: object[]|null, sonidoActivo: boolean, ahora: Date, tomaDe: (tipo: string, id: string, ahora?: Date) => object|null,
 *   tomas: ReturnType<typeof useAlarmasTomadas>, recargar: () => void }}
 */
export function useAlarmasQueSuenan() {
  const ctx = useContext(AlarmasQueSuenanContext);
  if (!ctx) throw new Error('useAlarmasQueSuenan debe usarse dentro de AlarmasQueSuenanProvider');
  return ctx;
}

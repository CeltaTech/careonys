import { enLaPrestadora } from '../db/connection.js';
import { abrirPedidoDeRelevo, marcarAusenteYCrearIncidente } from './marcarAusente.js';
import { FUENTES_DE_UNA_PERSONA } from './fuentesAlertaTemprana.js';
import { minutosDeDemoraTolerados } from './llegadaEstimada.js';
import { llegadaEstimadaDeTurnosGuardia } from './estimarLlegadaDeTurnoGuardia.js';
import { COLUMNAS_DEL_VIAJE, desdeElUltimoPunto, fueraDelMargen } from './revisarLlegadasDemoradas.js';
import { exigirLaPrestadora } from './prestadoraCertificada.js';
import { inicioDeTurnoGuardiaEnLaZona, zonaDeLaPrestadora } from './relojDeLaPrestadora.js';

// Detección automática de ausencia (pendiente #20 de docs/PLAN_HASTA_PRODUCCION.md, diseñado con el
// Desarrollador el 2026-07-12): reemplaza al botón manual "marcar ausente" de
// TurnoGuardiaAcciones.jsx como mecanismo principal — el botón queda como excepción/override
// para casos que este proceso no haya detectado solo. Corre cada pocos minutos (ver
// server.js) porque, a diferencia de revisarVencimientos (una vez por día alcanza), acá el
// margen de tolerancia se mide en minutos.
//
// Trabaja en una sola Prestadora, la que le pasa `programar` en server.js, con la credencial del
// trabajo de esa Prestadora, que la base acota a ella. Si la Prestadora no la tiene encendida, no
// hace nada.
export async function revisarAusenciasAutomaticas(prestadoraId, ahora = new Date()) {
  exigirLaPrestadora(prestadoraId, 'revisarAusenciasAutomaticas');
  await revisarLasAusenciasDeUnaPrestadora(prestadoraId, ahora);
}

/** Lo de una sola Prestadora, con la credencial del trabajo de esa Prestadora. */
export function revisarLasAusenciasDeUnaPrestadora(prestadoraId, ahora) {
  return enLaPrestadora(prestadoraId, 'revisar las ausencias automáticas', async (db) => {
    const { data: config, error: errorConfig } = await db
      .from('configuracion_ausencia_automatica')
      .select('minutos_tolerancia_checkin')
      .eq('prestadora_id', prestadoraId)
      .eq('activo', true)
      .maybeSingle();

    if (errorConfig) {
      console.error(`Error consultando configuracion_ausencia_automatica (prestadora ${prestadoraId}):`, errorConfig.message);
      return;
    }
    // La Prestadora no la tiene encendida: no se marca a nadie.
    if (!config) return;
    const minutosTolerancia = config.minutos_tolerancia_checkin;

    // La hora del turno es la de la casa del Paciente: se lee en la zona de la Prestadora, no en la
    // del servidor. Sin zona no se marca a nadie, porque se marcaría a deshora.
    let zona;
    try {
      zona = await zonaDeLaPrestadora(db, prestadoraId);
    } catch (e) {
      console.error(`Error leyendo la zona horaria (prestadora ${prestadoraId}):`, e.message);
      return;
    }

    // `.not('asistente_id', 'is', null)` no es un detalle: un turno de guardia sin cubrir también
    // llega a su hora sin que nadie marque llegada, pero eso no es una ausencia — no hay
    // nadie que haya faltado. Sin este filtro, cada hueco de la agenda se marcaría como
    // "Ausente sin relevo previo", que es la alerta más grave del sistema, contra nadie.
    const { data: turnos_guardia, error: errorTurnosGuardia } = await db
      .from('turnos_guardia')
      .select(COLUMNAS_DEL_VIAJE)
      .eq('prestadora_id', prestadoraId)
      .eq('estado', 'programada')
      .not('asistente_id', 'is', null)
      .is('checkin_at', null);

    if (errorTurnosGuardia) {
      console.error(`Error consultando guardias vencidas (prestadora ${prestadoraId}):`, errorTurnosGuardia.message);
      return;
    }

    const vencidos = (turnos_guardia ?? []).filter((turno_guardia) => {
      const inicioEsperado = inicioDeTurnoGuardiaEnLaZona(turno_guardia, zona);
      return ahora >= new Date(inicioEsperado.getTime() + minutosTolerancia * 60_000);
    });
    if (vencidos.length === 0) return;

    // El titular que avisó que se demora no es un ausente: se lo espera el margen de espera que
    // configuró la Prestadora, contado con la cuenta de su viaje desde el último punto conocido.
    // Dentro del margen toma el turno y la base le anota la llegada tarde. Fuera del margen se abre
    // el pedido de relevo sobre el turno, que sigue siendo suyo: si llega antes que el reemplazo,
    // la base cierra el pedido en su check-in. Marcarlo ausente le quitaría esa posibilidad.
    let espera;
    try {
      espera = await laEsperaDeLosQueAvisaron(db, prestadoraId, vencidos);
    } catch (e) {
      console.error(`Error leyendo los avisos de demora (prestadora ${prestadoraId}):`, e.message);
      return;
    }

    for (const turno_guardia of vencidos) {
      if (espera.avisados.has(turno_guardia.id)) {
        // Sin margen configurado no hay espera que dar: el turno ya venció y se busca el relevo,
        // con el turno todavía a nombre del titular por si llega antes que el reemplazo.
        const fuera = espera.minutosTolerados === null || fueraDelMargen({
          inicio: inicioDeTurnoGuardiaEnLaZona(turno_guardia, zona),
          ahora,
          minutosTolerados: espera.minutosTolerados,
          llegadaEstimada: espera.estimadas.get(turno_guardia.id) ?? null,
        });
        if (!fuera) continue;
        // `unaSolaVez`: si quien coordina ya resolvió un pedido de este turno, no se reabre.
        const pedido = await abrirPedidoDeRelevo({ db, turno_guardia, prestadoraId, unaSolaVez: true });
        if (!pedido.ok) {
          console.error(`Error abriendo el pedido de relevo de la guardia demorada ${turno_guardia.id}:`, pedido.motivo);
        }
        continue;
      }

      // Marcar la ausencia y abrir el incidente lo hace `utils/marcarAusente.js`, que es el
      // mismo que usa el botón del Panel. Acá queda sólo la decisión de *cuándo* — el reloj y la
      // tolerancia configurada—, que es lo propio de la detección automática.
      const resultado = await marcarAusenteYCrearIncidente({ db, turno_guardia, prestadoraId });
      if (!resultado.ok) {
        console.error(`Error marcando ausente automático (guardia ${turno_guardia.id}):`, resultado.motivo);
      }
    }
  });
}

/**
 * Cuáles de estos turnos tienen un aviso de demora dado por una persona —el Asistente desde la
 * aplicación o alguien por teléfono—, con el margen de espera de la Prestadora y la llegada
 * estimada de cada uno. Sin ningún aviso no lee nada más. Levanta una excepción si no pudo leer:
 * sin saber quién avisó, marcar ausente a alguien que avisó sería el error que esto evita.
 */
async function laEsperaDeLosQueAvisaron(db, prestadoraId, turnos_guardia) {
  const { data: avisos, error } = await db
    .from('alertas_tempranas_turno_guardia')
    .select('turno_guardia_id')
    .eq('prestadora_id', prestadoraId)
    .in('turno_guardia_id', turnos_guardia.map((t) => t.id))
    .in('fuente', FUENTES_DE_UNA_PERSONA);
  if (error) throw new Error(error.message);

  const avisados = new Set((avisos ?? []).map((a) => a.turno_guardia_id));
  if (avisados.size === 0) return { avisados, minutosTolerados: null, estimadas: new Map() };

  const { data: niveles, error: errorNiveles } = await db
    .from('configuracion_escalada_relevo')
    .select('minutos_demora')
    .eq('prestadora_id', prestadoraId);
  if (errorNiveles) throw new Error(errorNiveles.message);

  const estimadas = await llegadaEstimadaDeTurnosGuardia(
    db,
    prestadoraId,
    turnos_guardia.filter((t) => avisados.has(t.id)).map(desdeElUltimoPunto),
  );
  return { avisados, minutosTolerados: minutosDeDemoraTolerados(niveles), estimadas };
}

import { enLaPrestadora, supabase } from '../db/connection.js';
import { minutosDeDemoraTolerados, llegaTarde } from './llegadaEstimada.js';
import { llegadaEstimadaDeTurnosGuardia, llegadaSiSaleAhoraDeSuCasa } from './estimarLlegadaDeTurnoGuardia.js';
import {
  FUENTE_CALCULO_LLEGADA_TARDIA,
  FUENTE_SIN_AVISO_NI_SALIDA,
  FUENTE_SIN_CONFIRMACION_PREVIA,
} from './fuentesAlertaTemprana.js';
import { faltaLaConfirmacion, minutosDeConfirmacionPrevia } from './confirmacionPrevia.js';
import { diaEnLaZona, inicioDeTurnoGuardiaEnLaZona, zonaDeLaPrestadora } from './relojDeLaPrestadora.js';
import { abrirPedidoDeRelevo } from './marcarAusente.js';
import { avanzarConvocatoria } from './convocatoriaDeRelevo.js';

// Lo que el sistema anota solo cuando nadie apretó nada (pendiente #101).
//
// QUÉ HACE Y QUÉ NO. Anota tres situaciones distintas, cada una con su propio código de origen:
//
//   1. `calculo_llegada_tardia` — hay marca de salida, y la cuenta de la hora estimada de llegada
//      pasa la hora de inicio más el margen que configuró la Prestadora. Es la que da minutos de
//      anticipación de verdad: se detecta apenas la persona sale, mucho antes de la hora de inicio.
//   2. `sin_aviso_ni_salida` — el titular no marcó la salida, y ya no llega a tiempo: saliendo
//      ahora de su casa llegaría después de la hora de inicio más el margen, o esa hora ya pasó.
//   3. `sin_confirmacion_previa` — llegó el plazo que fijó la Prestadora para confirmar y el
//      Asistente no confirmó que va, ni marcó la salida. Se mira hasta la hora de inicio; las
//      fechas salen de `confirmacionPrevia.js`.
//
// NINGUNA DE LAS TRES ES EL AVISO DE UNA PERSONA, y por eso no se guardan con el código de los
// avisos. Quien apretó «voy demorado» hizo algo, y ese acto no se puede confundir después con una
// cuenta que sacó una máquina. Son registros separados que no se mezclan nunca.
//
// QUIEN NO MARCÓ LA SALIDA. La cuenta se hace como si saliera ahora de su casa, el domicilio de su
// Legajo, hasta el domicilio del día del Paciente. Así el Coordinador recibe el preaviso antes de
// la hora de inicio, cuando todavía hay tiempo de mandar a otra persona. Sin domicilio con
// coordenadas no hay cuenta, y decide sólo la hora de inicio más el margen.
//
// UNA SOLA VEZ POR TURNO DE GUARDIA Y POR ORIGEN, y ninguna si ya hay una alerta abierta de ese turno de guardia:
// si alguien ya avisó —por la aplicación o por teléfono—, el Coordinador ya está enterado y
// repetírselo desde otro lado no le agrega nada. La insistencia hasta que se resuelva la maneja
// `revisarNotificacionesCoordinador.js`, que es el único que notifica; acá sólo se detecta.
//
// Corre como tarea programada, adentro del trabajo de una sola Prestadora por vez
// (`paraCadaPrestadora`, en `server.js`): la base no le deja ver ninguna otra.
//
// EL PREAVISO PONE EN MARCHA EL REEMPLAZO. Cuando el titular queda fuera del margen de espera
// —por la cuenta de su viaje o porque pasó la hora sin que llegara—, además de la alerta se abre
// el pedido de relevo sobre el turno todavía programado. Acá no se convoca a nadie: el pedido
// aparece en Continuidad con su lista de candidatos, y la convocatoria automática sigue lo que
// configuró la Prestadora. Si el titular llega antes, el pedido se cierra solo y se les avisa a
// los consultados. El pedido se abre una sola vez por turno: si el Coordinador ya resolvió uno,
// no se vuelve a abrir aunque el titular siga demorado.
//
// LA CUENTA DEL VIAJE. Se hace desde el último punto conocido: la posición en vivo, que sólo se
// guarda si el Asistente dio su consentimiento; si no hay, el punto donde marcó la salida; y si
// no marcó la salida, su casa.

const MS_POR_MINUTO = 60 * 1000;
const MS_POR_HORA = 60 * MS_POR_MINUTO;

// Cuánto hacia atrás se mira. No es una regla de negocio: es el borde de la ventana de búsqueda.
// Un turno de guardia de anteayer ya no se cubre, y anotarle una alerta hoy sería ruido.
const DIAS_HACIA_ATRAS = 1;

export async function revisarLlegadasDemoradas() {
  const { data: prestadoras, error } = await supabase
    .from('prestadoras')
    .select('id, zona_horaria')
    .eq('estado', 'certificada');

  if (error) {
    console.error('Error consultando prestadoras para las llegadas demoradas:', error.message);
    return;
  }

  const ahora = new Date();
  for (const { id: prestadoraId, zona_horaria: zona } of prestadoras ?? []) {
    // La hora del turno es la de la casa del Paciente. Sin la zona de la Prestadora no se anota
    // nada: la alerta saldría horas corrida.
    if (!zona) {
      console.error(`La Prestadora ${prestadoraId} no tiene zona horaria: no se revisan las llegadas demoradas.`);
      continue;
    }
    await revisarPrestadora(prestadoraId, ahora, zona);
  }
}

async function revisarPrestadora(prestadoraId, ahora, zona) {
  // El margen lo decide cada Prestadora en sus niveles de escalada, y no tiene valor de fábrica.
  const { data: niveles, error: errorNiveles } = await supabase
    .from('configuracion_escalada_relevo')
    .select('minutos_demora')
    .eq('prestadora_id', prestadoraId);

  if (errorNiveles) {
    console.error(`Error consultando configuracion_escalada_relevo (prestadora ${prestadoraId}):`, errorNiveles.message);
    return;
  }
  const minutosTolerados = minutosDeDemoraTolerados(niveles);
  // Sin margen configurado la sección de reemplazos está incompleta y la base no deja asignar turnos de guardia:
  // no hay nada que revisar.
  if (minutosTolerados === null) return;

  // Cada una de las tres alertas se enciende o se apaga en la configuración de la Prestadora. Una
  // apagada no se anota y por lo tanto no le avisa a nadie. Si no se pudo leer, se sigue como
  // encendida: la base vuelve a mirar el interruptor al anotar y rechaza la apagada, así que el
  // error no puede hacer que se anote una que la Prestadora apagó.
  const { encendidas, minutosConfirmacion } = await alertasEncendidas(prestadoraId);
  if (encendidas.size === 0) return;

  // El filtro por `fecha` es sólo para no traerse la agenda entera; la cuenta fina se hace
  // después contra la hora de inicio, que la base guarda en otra columna.
  //
  // `.not('asistente_id', 'is', null)` no es un detalle: un turno de guardia sin cubrir también llega a
  // su hora sin que nadie marque nada, pero eso no es una demora de nadie — de los huecos se
  // ocupa `revisarTurnosGuardiaSinCubrir.js`, que es el que sabe en qué punto está la búsqueda.
  const { data: turnos_guardia, error: errorTurnosGuardia } = await supabase
    .from('turnos_guardia')
    .select(COLUMNAS_DEL_VIAJE)
    .eq('prestadora_id', prestadoraId)
    .eq('estado', 'programada')
    .not('asistente_id', 'is', null)
    .is('checkin_at', null)
    .gte('fecha', diaEnLaZona(new Date(ahora.getTime() - DIAS_HACIA_ATRAS * 24 * MS_POR_HORA), zona))
    .lte('fecha', diaEnLaZona(new Date(ahora.getTime() + 24 * MS_POR_HORA), zona));

  if (errorTurnosGuardia) {
    console.error(`Error consultando guardias para las llegadas demoradas (prestadora ${prestadoraId}):`, errorTurnosGuardia.message);
    return;
  }
  if (!turnos_guardia?.length) return;

  let yaAnotadas;
  let estimadas;
  try {
    yaAnotadas = await alertasYaAnotadas(prestadoraId, turnos_guardia.map((g) => g.id));
    estimadas = await llegadaEstimadaDeTurnosGuardia(supabase, prestadoraId, turnos_guardia.map(desdeElUltimoPunto));
    const desdeSuCasa = await llegadaSiSaleAhoraDeSuCasa(supabase, prestadoraId, turnos_guardia, ahora);
    for (const [id, hora] of desdeSuCasa) if (!estimadas.get(id)) estimadas.set(id, hora);
  } catch (e) {
    console.error(`Error preparando la revisión de llegadas demoradas (prestadora ${prestadoraId}):`, e.message);
    return;
  }

  for (const turno_guardia of turnos_guardia) {
    let inicio;
    try {
      inicio = inicioDeTurnoGuardiaEnLaZona(turno_guardia, zona);
    } catch {
      continue;
    }
    // Ya pasó el plazo en que cubrirla servía de algo.
    if (inicio.getTime() < ahora.getTime() - DIAS_HACIA_ATRAS * 24 * MS_POR_HORA) continue;

    const llegadaEstimada = estimadas.get(turno_guardia.id) ?? null;

    // El reemplazo se pone en marcha aunque el titular ya haya avisado: su aviso pudo llegar
    // cuando todavía estaba dentro del margen, y el margen se pasó después.
    if (fueraDelMargen({ inicio, ahora, minutosTolerados, llegadaEstimada })) {
      const pedido = await abrirPedidoDeRelevo({ db: supabase, turno_guardia, prestadoraId, unaSolaVez: true });
      if (!pedido.ok) {
        console.error(`Error abriendo el pedido de relevo de la guardia demorada ${turno_guardia.id}:`, pedido.motivo);
      }
    }

    const anotadas = yaAnotadas.get(turno_guardia.id) ?? { abiertas: 0, fuentes: new Set() };
    // Alguien ya avisó, o el sistema ya anotó algo que sigue sin resolverse: no se agrega nada.
    if (anotadas.abiertas > 0) continue;

    const fuente = queHayQueAnotar({
      turno_guardia,
      inicio,
      ahora,
      minutosTolerados,
      llegadaEstimada,
      minutosConfirmacion,
    });
    if (!fuente || anotadas.fuentes.has(fuente) || !encendidas.has(fuente)) continue;

    const { error: errorInsert } = await supabase.from('alertas_tempranas_turno_guardia').insert({
      prestadora_id: prestadoraId,
      turno_guardia_id: turno_guardia.id,
      fuente,
      // `reportado_por` queda en blanco a propósito: no lo reportó nadie. Poner ahí a la persona
      // del turno de guardia diría que ella avisó, que es justamente lo que no pasó.
      motivo: null,
      detectado_at: ahora.toISOString(),
    });
    if (errorInsert) {
      console.error(`Error anotando la alerta temprana de la guardia ${turno_guardia.id}:`, errorInsert.message);
    }
  }
}

/** Un margen de espera que se puede usar en una cuenta: entero de minutos mayor que cero. */
function margenValido(minutos) {
  return Number.isFinite(minutos) && minutos > 0;
}

/** Lo que hace falta del turno para estimar el viaje desde el último punto conocido. */
export const COLUMNAS_DEL_VIAJE =
  'id, asistente_id, paciente_id, fecha, hora_inicio, salida_checkin_at, salida_lat, salida_lng, ubicacion_actual_lat, ubicacion_actual_lng, ubicacion_actual_at, asistencia_confirmada_at';

/**
 * El turno tal como lo necesita la cuenta del viaje, desde el último punto conocido.
 *
 * La posición en vivo sólo existe si el Asistente dio su consentimiento y va en viaje. Si está,
 * la cuenta arranca de ahí y a la hora en que se tomó. Si no, arranca del punto de salida, que es
 * lo que el sistema hace siempre. Devuelve una copia: el turno original no cambia.
 */
export function desdeElUltimoPunto(turno_guardia) {
  const { ubicacion_actual_lat: lat, ubicacion_actual_lng: lng, ubicacion_actual_at: at } = turno_guardia;
  if (!at || typeof lat !== 'number' || typeof lng !== 'number') return turno_guardia;
  return { ...turno_guardia, salida_checkin_at: at, salida_lat: lat, salida_lng: lng };
}

/**
 * Si el titular ya quedó fuera del margen de espera que configuró la Prestadora.
 *
 * Queda fuera cuando la cuenta de su viaje dice que llega después de la hora de inicio más el
 * margen, o cuando esa hora ya pasó y no llegó. Sin datos para estimar el viaje decide sólo la
 * hora, que es la misma regla de la alerta «sin aviso ni salida».
 */
export function fueraDelMargen({ inicio, ahora, minutosTolerados, llegadaEstimada }) {
  if (!margenValido(minutosTolerados)) return false;
  if (llegaTarde({ llegadaEstimada, inicio, minutosTolerados }) === true) return true;
  return ahora.getTime() >= inicio.getTime() + minutosTolerados * MS_POR_MINUTO;
}

/**
 * El titular avisó desde el teléfono que se demora: si ya está fuera del margen de espera, se
 * abre el pedido de relevo sobre su turno, que sigue programado, y arranca la misma convocatoria
 * que con un ausente. Dentro del margen no se abre nada: el titular toma el turno con la llegada
 * tarde registrada.
 *
 * El aviso no trae minutos. Se decide con la cuenta del viaje desde el último punto conocido, o
 * desde su casa si no marcó la salida, y sin ninguna cuenta posible, con la hora, igual que la revisión programada. Si todavía está dentro del
 * margen, la revisión programada vuelve a mirar el turno y abre el pedido cuando el margen se pase.
 *
 * Devuelve `{ abierto, incidenteId }`. No levanta excepciones: al Asistente que avisó nunca se le
 * contesta con un error por esto.
 */
export async function abrirRelevoPorAvisoDeDemora({ prestadoraId, turnoGuardiaId, ahora = new Date() }) {
  try {
    const pedido = await enLaPrestadora(prestadoraId, 'abrir el relevo por un aviso de demora', async (db) => {
      const { data: turno_guardia, error } = await db
        .from('turnos_guardia')
        .select(`${COLUMNAS_DEL_VIAJE}, estado, checkin_at`)
        .eq('prestadora_id', prestadoraId)
        .eq('id', turnoGuardiaId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!turno_guardia || turno_guardia.estado !== 'programada' || turno_guardia.checkin_at) return null;

      const { data: niveles, error: errorNiveles } = await db
        .from('configuracion_escalada_relevo')
        .select('minutos_demora')
        .eq('prestadora_id', prestadoraId);
      if (errorNiveles) throw new Error(errorNiveles.message);

      const zona = await zonaDeLaPrestadora(db, prestadoraId);
      const estimadas = await llegadaEstimadaDeTurnosGuardia(db, prestadoraId, [desdeElUltimoPunto(turno_guardia)]);
      if (!estimadas.get(turno_guardia.id)) {
        const desdeSuCasa = await llegadaSiSaleAhoraDeSuCasa(db, prestadoraId, [turno_guardia], ahora);
        if (desdeSuCasa.has(turno_guardia.id)) estimadas.set(turno_guardia.id, desdeSuCasa.get(turno_guardia.id));
      }
      const fuera = fueraDelMargen({
        inicio: inicioDeTurnoGuardiaEnLaZona(turno_guardia, zona),
        ahora,
        minutosTolerados: minutosDeDemoraTolerados(niveles),
        llegadaEstimada: estimadas.get(turno_guardia.id) ?? null,
      });
      if (!fuera) return null;

      const abierto = await abrirPedidoDeRelevo({ db, turno_guardia, prestadoraId, unaSolaVez: true });
      if (!abierto.ok) throw new Error(abierto.motivo);
      return abierto;
    });

    if (!pedido?.abierto) return { abierto: false, incidenteId: pedido?.incidenteId ?? null };
    try {
      await avanzarConvocatoria(prestadoraId, pedido.incidenteId);
    } catch (err) {
      // El pedido ya quedó abierto: la revisión programada de la convocatoria lo retoma.
      console.error(`Error convocando el relevo del pedido ${pedido.incidenteId}:`, err?.message);
    }
    return { abierto: true, incidenteId: pedido.incidenteId };
  } catch (err) {
    console.error(`Error abriendo el relevo por el aviso de demora de la guardia ${turnoGuardiaId}:`, err?.message);
    return { abierto: false, incidenteId: null };
  }
}

/**
 * Cuáles de las tres alertas de este proceso tiene encendidas la Prestadora, y su plazo para
 * confirmar. Sin fila, las tres encendidas y el plazo de fábrica.
 */
async function alertasEncendidas(prestadoraId) {
  const { data, error } = await supabase
    .from('configuracion_escalada_coordinador')
    .select('alerta_llegada_tardia_activa, alerta_sin_aviso_ni_salida_activa, alerta_sin_confirmacion_activa, minutos_confirmacion_previa')
    .eq('prestadora_id', prestadoraId)
    .maybeSingle();
  if (error) {
    console.error(`Error consultando qué alertas tempranas están encendidas (prestadora ${prestadoraId}):`, error.message);
  }
  const encendidas = new Set();
  if (error || data?.alerta_llegada_tardia_activa !== false) encendidas.add(FUENTE_CALCULO_LLEGADA_TARDIA);
  if (error || data?.alerta_sin_aviso_ni_salida_activa !== false) encendidas.add(FUENTE_SIN_AVISO_NI_SALIDA);
  if (error || data?.alerta_sin_confirmacion_activa !== false) encendidas.add(FUENTE_SIN_CONFIRMACION_PREVIA);
  return { encendidas, minutosConfirmacion: minutosDeConfirmacionPrevia(data) };
}

/**
 * Cuál de los tres registros corresponde, o ninguno.
 *
 * Los tres resultados son distintos y ninguno se puede leer como otro: un `null` acá es «no hay
 * nada que anotar todavía», nunca «llega bien».
 */
function queHayQueAnotar({ turno_guardia, inicio, ahora, minutosTolerados, llegadaEstimada, minutosConfirmacion }) {
  if (turno_guardia.salida_checkin_at) {
    // Con salida marcada, lo que decide es la cuenta. `llegaTarde` contesta `null` cuando no se
    // sabe —sin punto de salida, o sin coordenadas del domicilio—, y no saber no es llegar tarde.
    return llegaTarde({ llegadaEstimada, inicio, minutosTolerados }) === true
      ? FUENTE_CALCULO_LLEGADA_TARDIA
      : null;
  }

  // Sin salida marcada, la cuenta es desde su casa saliendo ahora: si ya no llega dentro del
  // margen, no está en camino a tiempo. Sin esa cuenta, decide la hora de inicio más el margen.
  if (llegaTarde({ llegadaEstimada, inicio, minutosTolerados }) === true) return FUENTE_SIN_AVISO_NI_SALIDA;
  if (!margenValido(minutosTolerados)) return null;
  const limite = inicio.getTime() + minutosTolerados * MS_POR_MINUTO;
  if (ahora.getTime() >= limite) return FUENTE_SIN_AVISO_NI_SALIDA;

  // Antes de la hora, lo comprobable es si confirmó que va dentro del plazo de la Prestadora.
  return faltaLaConfirmacion({ turno_guardia, inicio, ahora, minutos: minutosConfirmacion })
    ? FUENTE_SIN_CONFIRMACION_PREVIA
    : null;
}

/**
 * Qué alertas tiene ya cada una de estos turnos de guardia: cuántas sin resolver, y con qué orígenes se
 * anotó alguna vez. Devuelve un Map de id de guardia → `{ abiertas, fuentes }`.
 */
async function alertasYaAnotadas(prestadoraId, turnoGuardiaIds) {
  const porTurnoGuardia = new Map();
  if (turnoGuardiaIds.length === 0) return porTurnoGuardia;

  const { data, error } = await supabase
    .from('alertas_tempranas_turno_guardia')
    .select('turno_guardia_id, fuente, resuelto_at')
    .eq('prestadora_id', prestadoraId)
    .in('turno_guardia_id', turnoGuardiaIds);

  if (error) {
    // Sin poder leer lo que ya está, no se anota nada: repetir una alerta que ya existe llena la
    // pantalla del Coordinador de filas iguales, y eso termina en un filtro del correo.
    throw new Error(error.message);
  }

  for (const fila of data ?? []) {
    if (!porTurnoGuardia.has(fila.turno_guardia_id)) porTurnoGuardia.set(fila.turno_guardia_id, { abiertas: 0, fuentes: new Set() });
    const anotadas = porTurnoGuardia.get(fila.turno_guardia_id);
    if (!fila.resuelto_at) anotadas.abiertas += 1;
    if (fila.fuente) anotadas.fuentes.add(fila.fuente);
  }
  return porTurnoGuardia;
}

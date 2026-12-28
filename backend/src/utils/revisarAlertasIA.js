import { randomUUID } from 'node:crypto';
import { supabase } from '../db/connection.js';
import { analizarAlertaIA } from './alertasIA.js';
import { notificarCoordinador } from './whatsapp.js';
import { enviarPushCliente } from './push.js';
import { medicacionVigenteDelPaciente } from './medicacionIndicaciones.js';
import { mensajeDelSistema } from '../i18n/avisos.js';
import { idiomaDeLaPrestadora } from '../i18n/idiomaDeLaPrestadora.js';
import { diaEnLaZona } from './relojDeLaPrestadora.js';

// Lo que vale mientras la Prestadora no haya elegido otra cosa. Son los mismos valores que
// tienen por defecto las columnas de `configuracion_alertas_ia` en la base: están escritos en
// los dos lados a propósito, para que una Prestadora sin fila guardada se comporte igual que
// una que guardó los valores de fábrica, y así no haga falta sembrarle la fila a nadie.
export const VALORES_POR_DEFECTO_ALERTAS_IA = {
  palabras_clave: [],
  reportes_a_analizar: 7,
  roja_avisa_cliente: true,
  amarilla_avisa_cliente: false,
  amarilla_avisa_coordinador: true,
};

// Los mismos topes que la regla de la base (`configuracion_alertas_ia_reportes_a_analizar_check`). Se exponen para que el
// backend rechace el valor antes de que la base lo rechace: así el Panel recibe un mensaje en
// castellano y no el error crudo de Postgres.
export const LIMITES_ALERTAS_IA = {
  reportes_a_analizar_minimo: 1,
  reportes_a_analizar_maximo: 30,
};

// Cómo revisa esta Prestadora: cuánto material mira y a quién le avisa. Si todavía no eligió
// nada, valen los valores de fábrica de acá arriba.
async function configuracionAlertasIA(prestadoraId) {
  const { data, error } = await supabase
    .from('configuracion_alertas_ia')
    .select('reportes_a_analizar, roja_avisa_cliente, amarilla_avisa_cliente, amarilla_avisa_coordinador')
    .eq('prestadora_id', prestadoraId)
    .maybeSingle();
  if (error) throw new Error(error.message);

  return { ...VALORES_POR_DEFECTO_ALERTAS_IA, ...data };
}

// IA Nivel 2 (Alertas por patrones, docs/AI_PROMPTS.md:41-79). Dos disparadores:
// (a) análisis nocturno de todo Paciente con reportes nuevos desde su último análisis,
// (b) análisis inmediato si un reporte recién confirmado contiene una palabra clave crítica
// (configuracion_alertas_ia, nunca hardcodeada — llamado directamente desde
// appAsistentes.js en vez de por este cron, así que analizarPaciente queda exportado).
// Las dos corren adentro del trabajo de una sola Prestadora —la tarea, de a una por vez; el disparo
// inmediato, adentro de `enLaPrestadora`—, así que la base no les deja ver ninguna otra.
//
// La medicación vigente se mira con el día de la Prestadora, en su zona horaria: el servidor cuenta
// en hora universal, y entre las 21 y las 24 de Argentina ya estaría en el día siguiente. Sin la
// zona no se sabe qué día es para ella, y esa Prestadora no se revisa.
export async function revisarAlertasIA(ahora = new Date()) {
  const { data: prestadoras, error } = await supabase
    .from('prestadoras')
    .select('id, zona_horaria')
    .eq('estado', 'certificada');

  if (error) {
    console.error('Error consultando prestadoras para IA Nivel 2:', error.message);
    return;
  }

  for (const { id: prestadoraId, zona_horaria: zona } of prestadoras ?? []) {
    let hoy;
    try {
      if (!zona) throw new Error('no tiene zona horaria');
      hoy = diaEnLaZona(ahora, zona);
    } catch (err) {
      console.error(`IA Nivel 2: la Prestadora ${prestadoraId} no se revisa:`, err.message);
      continue;
    }
    await revisarPrestadora(prestadoraId, hoy);
  }
}

async function revisarPrestadora(prestadoraId, hoy) {
  const { data: pacientes, error } = await supabase
    .from('pacientes')
    .select('id, ultimo_analisis_ia_at')
    .eq('prestadora_id', prestadoraId);

  if (error) {
    console.error(`Error consultando pacientes para IA Nivel 2 (prestadora ${prestadoraId}):`, error.message);
    return;
  }

  for (const paciente of pacientes ?? []) {
    let query = supabase
      .from('reportes')
      .select('id, created_at')
      .eq('prestadora_id', prestadoraId)
      .eq('paciente_id', paciente.id)
      .limit(1);
    if (paciente.ultimo_analisis_ia_at) {
      query = query.gt('created_at', paciente.ultimo_analisis_ia_at);
    }
    const { data: hayNuevos, error: errorNuevos } = await query;
    if (errorNuevos) {
      console.error(`Error consultando reportes nuevos para IA Nivel 2 (paciente ${paciente.id}):`, errorNuevos.message);
      continue;
    }
    if (!hayNuevos?.length) continue;

    // El Paciente que falla queda sin marcar y se revisa en la vuelta siguiente; los demás siguen.
    try {
      await analizarPaciente(paciente.id, prestadoraId, hoy);
    } catch (err) {
      console.error(`Error en la revisión IA Nivel 2 del paciente ${paciente.id}:`, err.message);
    }
  }
}

// Deja anotado hasta cuándo están analizados los reportes de este Paciente.
async function marcarAnalizado(pacienteId, prestadoraId, hasta) {
  const { error } = await supabase
    .from('pacientes')
    .update({ ultimo_analisis_ia_at: hasta })
    .eq('prestadora_id', prestadoraId)
    .eq('id', pacienteId);
  if (error) {
    console.error(`Error anotando el análisis IA Nivel 2 del paciente ${pacienteId}:`, error.message);
  }
}

// Analiza los últimos N reportes de un Paciente y persiste una alerta si corresponde. Se
// reutiliza tanto desde el cron nocturno como desde el disparo inmediato por palabra clave.
// `hoy` es el día de la Prestadora con que se mira la medicación vigente: lo pasa siempre quien
// llama, la tarea nocturna o la ruta del reporte, y sin él corta.
export async function analizarPaciente(pacienteId, prestadoraId, hoy) {
  const { data: paciente, error: errorPaciente } = await supabase
    .from('pacientes')
    .select('cliente_id, salud:informacion_de_salud_del_paciente(patologias)')
    .eq('prestadora_id', prestadoraId)
    .eq('id', pacienteId)
    .maybeSingle();
  if (errorPaciente) throw new Error(errorPaciente.message);
  if (!paciente) return;
  const salud = Array.isArray(paciente.salud) ? paciente.salud[0] : paciente.salud;

  // La IA analiza la medicación vigente real, derivada de indicaciones_medicacion.
  const medicacionVigente = await medicacionVigenteDelPaciente(supabase, prestadoraId, pacienteId, hoy);

  const configuracion = await configuracionAlertasIA(prestadoraId);

  // Los reportes de esta persona, y solo los de esta persona. Antes se llegaba a ellos por los
  // turnos que la cubrieron, y si el turno cubría a dos, la IA leía las dos historias juntas y
  // podía levantar una alerta sobre alguien por lo que le pasaba al otro.
  //
  // La hora se toma antes de leerlos: un reporte que llega durante el análisis queda para la vuelta
  // siguiente.
  const leidosAt = new Date().toISOString();
  const { data: reportes, error: errorReportes } = await supabase
    .from('reportes')
    .select(
      'id, texto_libre, alimentacion, medicacion, signos_vitales, estado_animo, incidentes, observaciones, created_at'
    )
    .eq('prestadora_id', prestadoraId)
    .eq('paciente_id', pacienteId)
    .order('created_at', { ascending: false })
    .limit(configuracion.reportes_a_analizar);

  if (errorReportes) throw new Error(errorReportes.message);
  if (!reportes?.length) return;

  let resultado;
  try {
    resultado = await analizarAlertaIA(
      { patologias: salud?.patologias, medicacionHabitual: medicacionVigente },
      reportes.map((r) => ({
        id: r.id,
        texto_libre: r.texto_libre,
        alimentacion: r.alimentacion,
        medicacion: r.medicacion,
        signos_vitales: r.signos_vitales,
        estado_animo: r.estado_animo,
        incidentes: r.incidentes,
        observaciones: r.observaciones,
        fecha: r.created_at,
      })),
      prestadoraId,
    );
  } catch (err) {
    console.error(`Error analizando IA Nivel 2 para paciente ${pacienteId}:`, err.message);
    return;
  }

  // Sin resultado no hubo análisis: no se marca y se intenta en la vuelta siguiente.
  if (!resultado) return;
  if (resultado.nivel === 'verde') {
    await marcarAnalizado(pacienteId, prestadoraId, leidosAt);
    return;
  }

  // El número se genera acá y no se le pide a la base de vuelta: el trabajo nocturno puede
  // escribir alertas pero no leerlas.
  const alerta = { id: randomUUID() };
  const { error: errorAlerta } = await supabase
    .from('alertas')
    .insert({
      id: alerta.id,
      prestadora_id: prestadoraId,
      paciente_id: pacienteId,
      nivel: resultado.nivel,
      descripcion: resultado.descripcion,
      detalle_coordinador: resultado.detalle_coordinador,
      campos_preocupantes: resultado.campos_preocupantes,
      reportes_relacionados: reportes.map((r) => r.id),
    });
  if (errorAlerta) {
    console.error(`Error insertando alerta IA Nivel 2 para paciente ${pacienteId}:`, errorAlerta.message);
    return;
  }
  // Recién con la alerta guardada: si no se pudo guardar, la vuelta siguiente la vuelve a levantar.
  await marcarAnalizado(pacienteId, prestadoraId, leidosAt);

  // A quién le llega cada nivel lo elige la Prestadora desde el Panel (pendiente #64). Antes
  // estaba escrito acá para todo el mundo: la roja al Coordinador y al Cliente, la amarilla
  // solo al Coordinador. Sigue siendo lo que pasa si nadie eligió otra cosa, pero ya no es una
  // decisión del programa.
  //
  // Lo único que no se configura: una alerta ROJA siempre le llega al Coordinador. Si la
  // revisión encontró algo urgente sobre un Paciente, alguien de la Prestadora tiene que
  // enterarse; ese es el piso del producto.
  const esRoja = resultado.nivel === 'roja';
  const avisarCoordinador = esRoja || configuracion.amarilla_avisa_coordinador;
  const avisarCliente = esRoja ? configuracion.roja_avisa_cliente : configuracion.amarilla_avisa_cliente;

  // Lo que escribió la revisión sale tal como lo escribió: es el detalle de este Paciente, no
  // una frase del producto. El catálogo pone el asunto y, para quien coordina, la frase de
  // reemplazo para cuando la revisión no dejó ninguna.
  const idioma = await idiomaDeLaPrestadora(supabase, prestadoraId);

  if (avisarCoordinador) {
    const textos = mensajeDelSistema('alerta_ia_coordinador', idioma, { esRoja });
    await notificarCoordinador({
      evento: 'alerta_ia_nivel2',
      prestadoraId,
      asunto: textos.asunto,
      texto: resultado.detalle_coordinador || resultado.descripcion || textos.texto,
    });
  }

  if (avisarCliente && paciente.cliente_id) {
    // El mensaje al Cliente se mide según el nivel: la amarilla no es una urgencia y anunciarla
    // con las palabras de la roja asusta sin motivo.
    const textos = mensajeDelSistema('alerta_ia_cliente', idioma, { esRoja });
    enviarPushCliente(prestadoraId, paciente.cliente_id, {
      titulo: textos.titulo,
      // Sin descripción, la notificación lleva sólo el título (decisión del Desarrollador): una frase
      // que remita a la aplicación no agrega nada.
      cuerpo: resultado.descripcion || '',
      url: `/pacientes/${pacienteId}/alertas`,
    }).catch((err) => console.error('Error enviando push de alerta roja a Cliente:', err.message));
  }

  return alerta;
}

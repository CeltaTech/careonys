import { enLaPrestadora } from '../db/connection.js';
import { idiomaDeLaPrestadora } from '../i18n/idiomaDeLaPrestadora.js';
import { IDIOMA_POR_DEFECTO } from '../i18n/idiomas.js';
import { provinciaDeLaEmergencia } from './jurisdiccionDeLaEmergencia.js';

/* Qué contesta sola la respuesta automática de WhatsApp, y qué no.
   ======================================================================================

   LA REGLA, EN UNA LÍNEA: contesta todo menos salud y emergencias, nunca improvisando, y nunca
   donde ya está una persona o quien escribe pide una.

   ACÁ SE DECIDE Y EN NINGÚN OTRO LADO. La pantalla del Panel muestra el banco de respuestas y
   deja aprobarlas; lo que puede salir hacia afuera lo decide esta función. Si la decisión
   viviera en la pantalla, cualquier otro camino hasta el envío —otra pantalla, una ruta escrita
   a mano, un proceso de fondo— la saltearía sin que nadie lo notara.

   LOS SEIS CAMINOS POSIBLES, y no hay un séptimo:

     1. `emergencia`  — el mensaje habla de una emergencia. Se deriva a una persona, como
                        cualquier otro, y además es una alarma: le llega en el momento al
                        Coordinador y a la administración (`emergenciaPorWhatsapp.js`).
     2. `derivar`     — el mensaje toca la salud del Paciente. Siempre, aunque haya una
                        respuesta preparada que parezca servir.
     3. `derivar`     — quien escribe pide hablar con una persona. Se le da, aunque haya una
                        respuesta preparada que sirva.
     4. `derivar`     — la conversación ya está esperando a una persona, o una persona la
                        contestó y todavía no se dio por terminada. El bot no se mete mientras
                        tanto: ayuda, no se queda con la conversación.
     5. `derivar`     — ninguna respuesta aprobada sirve para lo que entró. Ante la duda no
                        contesta.
     6. `responder`   — hay una respuesta aprobada que corresponde, y sale su texto tal cual.

   La emergencia se sigue mirando aunque la conversación ya espere a una persona: es lo único
   que cambia lo que hay que hacer con ella.

   NUNCA SE REDACTA NADA EN EL CAMINO 6. El texto que sale es, letra por letra, el que la
   Prestadora aprobó. No se completa, no se adapta y no se le agrega un saludo: un texto que
   nadie leyó antes de mandarlo es exactamente lo que esta función viene a terminar.

   FALLA CERRADO. Si la lista de palabras de salud no se puede leer, no se contesta nada: se
   deriva todo a una persona. Una clasificación que no se pudo hacer no es una clasificación
   que dio «no es de salud».

   CON QUÉ CREDENCIAL. Todo lo que se lee y se anota acá va con la credencial del trabajo de la
   Prestadora del mensaje, que la base acota a ella. Sin Prestadora no se lee nada, y eso cae en
   el mismo lado que una lista que no se pudo leer: no se contesta.

   QUÉ NO ESTÁ ACÁ. El modelo de IA no interviene en esta decisión ni en el banco de respuestas,
   que se escribe a mano desde el Panel. */

export const RESULTADO_RESPONDIDA = 'respondida';
export const RESULTADO_DERIVADA = 'derivada_a_una_persona';
export const RESULTADO_EMERGENCIA_AVISADA = 'emergencia_avisada';

export const MOTIVO_RESPUESTA_APROBADA = 'respuesta_aprobada';
export const MOTIVO_SIN_RESPUESTA_APROBADA = 'sin_respuesta_aprobada';
export const MOTIVO_TEMA_DE_SALUD = 'tema_de_salud';
export const MOTIVO_EMERGENCIA = 'emergencia';
export const MOTIVO_SIN_TELEFONO_DE_EMERGENCIA = 'sin_telefono_de_emergencia';
export const MOTIVO_NO_SE_PUDO_CLASIFICAR = 'no_se_pudo_clasificar';
export const MOTIVO_ENVIO_FALLIDO = 'envio_fallido';
export const MOTIVO_PIDIO_UNA_PERSONA = 'pidio_una_persona';
export const MOTIVO_LA_ATIENDE_UNA_PERSONA = 'la_atiende_una_persona';

const CLASES_DE_TELEFONO = ['salud', 'bomberos', 'policia'];

/**
 * El texto en condiciones de compararse con una palabra de la lista.
 *
 * NO ES EL MISMO NORMALIZADOR que usan los tipos de Asistente o los nombres de plantilla: esos
 * borran todo lo que no es letra, y acá los espacios tienen que quedar, porque media lista son
 * dos palabras —«no respira», «blood pressure»—. Se deja además un espacio en cada punta para
 * poder preguntar por la palabra entera y que «dolor» no coincida adentro de «indoloro».
 */
export function textoComparable(texto) {
  const limpio = String(texto ?? '')
    .normalize('NFD')
    // El acento se borra, no se reemplaza por un espacio: `NFD` lo deja como una marca aparte
    // detrás de la letra, y cambiarla por un espacio parte «presión» en «presio n», que no
    // coincide con ninguna palabra de la lista.
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return limpio ? ` ${limpio} ` : '';
}

/** Si ese texto contiene esa palabra —o esas dos palabras— como palabra entera. */
function contiene(textoLimpio, termino) {
  const buscado = textoComparable(termino);
  return Boolean(textoLimpio) && Boolean(buscado) && textoLimpio.includes(buscado);
}

/**
 * Las palabras que hacen que un mensaje no se conteste solo.
 *
 * @returns `{ salud, emergencia }` con las palabras de los tres idiomas juntas —quien escribe
 *          por WhatsApp no elige idioma en ningún lado, así que se miran todas—, o `null` si la
 *          lista no se pudo leer, que es el caso en el que no se contesta nada.
 */
export async function terminosDeSaludYEmergencia(prestadoraId) {
  if (!prestadoraId) return null;

  const { data, error } = await enLaPrestadora(prestadoraId, 'palabras de salud y emergencia', (db) =>
    db.from('terminos_de_salud_y_emergencia').select('termino, motivo').eq('activo', true),
  );

  // El texto crudo de la base nombra tablas y columnas, así que no sale de acá (CLAUDE.md §6).
  if (error) {
    console.error('No se pudo leer la lista de palabras de salud y emergencia:', error.message);
    return null;
  }
  if (!data?.length) return null;

  return {
    salud: data.filter((fila) => fila.motivo === 'salud').map((fila) => fila.termino),
    emergencia: data.filter((fila) => fila.motivo === 'emergencia').map((fila) => fila.termino),
  };
}

/**
 * A qué número se avisa una emergencia. Sin decir la clase es el de emergencias médicas, que es el
 * de las que llegan por WhatsApp.
 *
 * Primero se busca la provincia (`jurisdiccionDeLaEmergencia.js`): la del domicilio del Paciente
 * de quien escribe, o la de la Prestadora si todas sus zonas están en una sola. Si esa provincia
 * tiene número cargado, sale ése. Si no se supo la provincia, o la provincia no tiene número, sale
 * el número del país de la Prestadora.
 *
 * Cuando se reconoció la provincia del Paciente y no tiene número, no se usa el de la provincia de
 * la Prestadora: podría ser el de otro lugar. Se usa el del país.
 *
 * **Si no hay fila ni para la provincia ni para el país, devuelve `null` y no se inventa ningún
 * número**: llamar a donde no corresponde es peor que no llamar.
 *
 * @param telefonoDeQuienEscribe  el número del que llegó el mensaje. Sin él, no se busca Paciente.
 * @param clase                   `salud`, `bomberos` o `policia`
 */
export async function telefonoDeEmergencia(prestadoraId, { telefonoDeQuienEscribe = null, clase = 'salud' } = {}) {
  const telefonos = await telefonosPorClase(prestadoraId, [clase], telefonoDeQuienEscribe);
  return telefonos[clase];
}

/**
 * Los tres números de una vez —emergencias médicas, bomberos y policía—, con la misma regla de
 * `telefonoDeEmergencia` para cada uno y buscando la provincia una sola vez.
 *
 * @returns `{ salud, bomberos, policia }`, cada uno el número o `null`. Los tres `null` sin Prestadora.
 */
export async function telefonosDeEmergencia(prestadoraId, { telefonoDeQuienEscribe = null } = {}) {
  return telefonosPorClase(prestadoraId, CLASES_DE_TELEFONO, telefonoDeQuienEscribe);
}

/** El número de cada clase pedida, o `null` en la que no tiene o no se pudo leer. */
async function telefonosPorClase(prestadoraId, clases, telefonoDeQuienEscribe) {
  const ninguno = Object.fromEntries(clases.map((clase) => [clase, null]));
  if (!prestadoraId) return ninguno;

  return enLaPrestadora(prestadoraId, 'teléfono de emergencias', async (db) => {
    const { data: prestadora, error: errorPrestadora } = await db
      .from('prestadoras')
      .select('pais, zona_horaria')
      .eq('id', prestadoraId)
      .maybeSingle();
    if (errorPrestadora || !prestadora?.pais) return ninguno;
    const pais = String(prestadora.pais).trim().toUpperCase();

    const provincia = await provinciaDeLaEmergencia(db, {
      prestadoraId,
      telefonoDeQuienEscribe,
      zonaHoraria: prestadora.zona_horaria,
    });
    // Una provincia de otro país no corresponde a esta Prestadora: se descarta.
    const jurisdicciones = provincia && provincia.startsWith(`${pais}-`) ? [provincia, pais] : [pais];

    const consulta = db
      .from('telefonos_de_emergencia')
      .select('jurisdiccion, clase, telefono')
      .eq('activo', true)
      .in('clase', clases);
    const { data, error } = await (jurisdicciones.length === 1
      ? consulta.eq('jurisdiccion', pais)
      : consulta.in('jurisdiccion', jurisdicciones));
    if (error || !Array.isArray(data)) return ninguno;

    const numeroDe = (clase) => jurisdicciones
      .map((jurisdiccion) => data.find((f) => f.clase === clase && f.jurisdiccion === jurisdiccion && f.telefono))
      .find(Boolean)?.telefono ?? null;
    return Object.fromEntries(clases.map((clase) => [clase, numeroDe(clase)]));
  });
}

/**
 * Las palabras con las que quien escribe pide hablar con una persona, de los tres idiomas juntos.
 *
 * @returns la lista, o `null` si no se pudo leer. Sin la lista no se puede afirmar que no la
 *          pidió, así que quien llama deriva.
 */
export async function terminosParaPedirUnaPersona(prestadoraId) {
  if (!prestadoraId) return null;

  const { data, error } = await enLaPrestadora(prestadoraId, 'palabras para pedir una persona', (db) =>
    db.from('terminos_para_pedir_una_persona').select('termino').eq('activo', true),
  );

  if (error) {
    console.error('No se pudo leer la lista de palabras para pedir una persona:', error.message);
    return null;
  }
  if (!data?.length) return null;

  return data.map((fila) => fila.termino);
}

/**
 * Si una conversación que contestó una persona desde el Panel sigue en sus manos.
 *
 * La conversación se da por terminada cuando pasan sin mensajes las horas que fijó la Prestadora,
 * contadas desde lo último que pasó en ella: el último mensaje o la última respuesta de la persona.
 * Terminada, el mensaje siguiente abre otra, y ésa la atiende el bot.
 *
 * FALLA CERRADO. Sin horas legibles —la fila de configuración no está o no se pudo leer— o con
 * una fecha que no se entiende, la conversación sigue con la persona.
 *
 * @param atendidaAt              cuándo contestó la persona por última vez; sin valor, ninguna contestó
 * @param ultimoMensajeAnterior   el último movimiento de la conversación antes del mensaje que entra
 * @param horas                   las horas sin mensajes que la dan por terminada
 */
export function laConversacionSigueConUnaPersona({ atendidaAt, ultimoMensajeAnterior = null, horas, ahora = new Date() }) {
  if (!atendidaAt) return false;
  if (!Number.isFinite(horas) || horas <= 0) return true;

  const atendida = new Date(atendidaAt).getTime();
  const ultimo = ultimoMensajeAnterior ? new Date(ultimoMensajeAnterior).getTime() : atendida;
  if (!Number.isFinite(atendida) || !Number.isFinite(ultimo)) return true;

  const desde = Math.max(atendida, ultimo);
  return new Date(ahora).getTime() - desde < horas * 60 * 60 * 1000;
}

/** Las respuestas que la Prestadora aprobó y tiene activas. Ninguna otra existe para acá. */
async function respuestasAprobadas(prestadoraId) {
  if (!prestadoraId) return null;

  const { data, error } = await enLaPrestadora(prestadoraId, 'respuestas aprobadas de WhatsApp', (db) =>
    db
      .from('respuestas_preparadas_whatsapp')
      .select('id, nombre_interno, terminos, i18n, toca_salud, aprobada_at, activa')
      .eq('prestadora_id', prestadoraId)
      .eq('activa', true)
      .not('aprobada_at', 'is', null),
  );

  if (error) {
    console.error('No se pudo leer el banco de respuestas preparadas:', error.message);
    return null;
  }

  return data ?? [];
}

/** Cuántas de sus palabras aparecen en el mensaje. Cero significa que esta respuesta no es. */
function cuantoCoincide(respuesta, textoLimpio) {
  const terminos = (respuesta.terminos ?? []).filter(Boolean);
  if (!terminos.length) return 0;
  return terminos.filter((termino) => contiene(textoLimpio, termino)).length;
}

/**
 * Qué hay que hacer con un mensaje que entró.
 *
 * @param laAtiendeUnaPersona  si la conversación ya está esperando a una persona. Entonces no
 *                             se contesta nada, salvo que haya que avisar una emergencia.
 * @returns `{ accion, motivo, respuesta, texto }`, donde `accion` es `responder`, `derivar` o
 *          `emergencia`. `texto` sólo viene con `responder`, y es el texto aprobado tal cual.
 */
export async function resolverRespuestaAutomatica({ prestadoraId, texto, idioma = null, laAtiendeUnaPersona = false }) {
  const textoLimpio = textoComparable(texto);

  // Un mensaje sin palabras que comparar no se contesta solo: puede ser un audio transcripto a
  // la nada, un adjunto sin texto o un signo suelto. Nada de eso se parece a ninguna respuesta.
  if (!textoLimpio) {
    return { accion: 'derivar', motivo: MOTIVO_SIN_RESPUESTA_APROBADA, respuesta: null, texto: null };
  }

  const terminos = await terminosDeSaludYEmergencia(prestadoraId);
  // FALLA CERRADO: sin la lista no se puede afirmar que esto no sea de salud.
  if (!terminos) {
    return { accion: 'derivar', motivo: MOTIVO_NO_SE_PUDO_CLASIFICAR, respuesta: null, texto: null };
  }

  // La emergencia se mira primero: es el caso en el que esperar a una persona cuesta más caro.
  if (terminos.emergencia.some((termino) => contiene(textoLimpio, termino))) {
    return { accion: 'emergencia', motivo: MOTIVO_EMERGENCIA, respuesta: null, texto: null };
  }

  // Y lo clínico se deriva SIEMPRE, antes de mirar el banco: que exista una respuesta preparada
  // que parezca servir no convierte una pregunta sobre la salud del Paciente en una pregunta
  // que pueda contestar un sistema.
  if (terminos.salud.some((termino) => contiene(textoLimpio, termino))) {
    return { accion: 'derivar', motivo: MOTIVO_TEMA_DE_SALUD, respuesta: null, texto: null };
  }

  const pedidoDeUnaPersona = await terminosParaPedirUnaPersona(prestadoraId);
  if (!pedidoDeUnaPersona) {
    return { accion: 'derivar', motivo: MOTIVO_NO_SE_PUDO_CLASIFICAR, respuesta: null, texto: null };
  }
  if (pedidoDeUnaPersona.some((termino) => contiene(textoLimpio, termino))) {
    return { accion: 'derivar', motivo: MOTIVO_PIDIO_UNA_PERSONA, respuesta: null, texto: null };
  }

  // Falla cerrado también acá: sólo un `false` explícito deja contestar.
  if (laAtiendeUnaPersona !== false) {
    return { accion: 'derivar', motivo: MOTIVO_LA_ATIENDE_UNA_PERSONA, respuesta: null, texto: null };
  }

  const aprobadas = await respuestasAprobadas(prestadoraId);
  if (!aprobadas) {
    return { accion: 'derivar', motivo: MOTIVO_NO_SE_PUDO_CLASIFICAR, respuesta: null, texto: null };
  }

  let elegida = null;
  let mejor = 0;
  for (const respuesta of aprobadas) {
    // Segunda red sobre lo clínico. La base ya no deja aprobar una respuesta marcada así, y acá
    // se vuelve a preguntar: una regla que no puede fallar se escribe dos veces.
    if (respuesta.toca_salud) continue;

    const coincidencias = cuantoCoincide(respuesta, textoLimpio);
    if (coincidencias > mejor) {
      mejor = coincidencias;
      elegida = respuesta;
    }
  }

  if (!elegida) {
    return { accion: 'derivar', motivo: MOTIVO_SIN_RESPUESTA_APROBADA, respuesta: null, texto: null };
  }

  const idiomaDelTexto =
    idioma ??
    (await enLaPrestadora(prestadoraId, 'idioma de la Prestadora', (db) => idiomaDeLaPrestadora(db, prestadoraId)));
  const textoAprobado = elegida.i18n?.[idiomaDelTexto] ?? elegida.i18n?.[IDIOMA_POR_DEFECTO];

  // Sin texto en ese idioma no hay nada que mandar, y no se traduce ni se arma uno parecido.
  if (!textoAprobado || !String(textoAprobado).trim()) {
    return { accion: 'derivar', motivo: MOTIVO_SIN_RESPUESTA_APROBADA, respuesta: null, texto: null };
  }

  return {
    accion: 'responder',
    motivo: MOTIVO_RESPUESTA_APROBADA,
    respuesta: elegida,
    texto: String(textoAprobado),
  };
}

/**
 * El servicio de emergencias del lugar donde está el Paciente, para que lo llame una persona.
 *
 * QUÉ HACE. Resuelve el número que corresponde (`telefonoDeEmergencia`) y contesta con él. Si no hay ninguno
 * configurado contesta `null`, **y no inventa ninguno**: el aviso al Coordinador sale igual, sin
 * número. Es el mismo criterio de la advertencia legal: sin documento no hay advertencia.
 *
 * EL HUECO, ESCRITO ACÁ PARA QUE NO SE PIERDA. Lo que corresponde ante una emergencia es una
 * llamada de voz, y este producto no tiene por dónde hacerla: las tres vías que tiene —WhatsApp,
 * mensaje de texto y correo— son de mensaje, y además WhatsApp sólo entrega texto libre adentro
 * de una conversación que abrió la otra persona, cosa que un servicio de emergencias nunca hizo.
 * Hasta que exista una vía de voz, lo que pasa con una emergencia es lo único honesto que se
 * puede hacer: se avisa al Coordinador y a la administración, con el número ya resuelto para que
 * llamen.
 *
 * Y NO SE MANDA EL DETALLE POR NINGÚN MENSAJE. Lo que la persona escribió es información
 * clínica, y eso no viaja en un mensaje (`docs/REGLAS_PRODUCTOS_CAREONYS.md`). El detalle queda
 * en el hilo, que es donde la RLS ya lo cuida, y ahí lo lee quien atiende.
 */
export async function buscarElServicioDeEmergencias({ prestadoraId, telefonoDeQuienEscribe = null }) {
  const telefono = await telefonoDeEmergencia(prestadoraId, { telefonoDeQuienEscribe });

  if (!telefono) {
    console.warn(
      'Emergencia por WhatsApp sin teléfono de emergencias configurado para la jurisdicción de la Prestadora:',
      prestadoraId,
    );
    return { telefono: null, motivo: MOTIVO_SIN_TELEFONO_DE_EMERGENCIA };
  }

  return { telefono, motivo: MOTIVO_EMERGENCIA };
}

/**
 * Deja constancia de qué se hizo con un mensaje entrante.
 *
 * **Nunca lleva contenido**: ni el texto que entró, ni el que salió, ni el teléfono. Van los
 * identificadores y un motivo de lista cerrada. Para leer el contenido se mira el hilo, que es
 * donde vive.
 *
 * No hace fallar a quien la llama: el registro acompaña al trabajo, no lo bloquea.
 */
export async function registrarRespuestaAutomatica({
  prestadoraId,
  conversacionId = null,
  mensajeEntranteId = null,
  mensajeSalienteId = null,
  respuestaPreparadaId = null,
  resultado,
  motivo,
}) {
  if (!prestadoraId || !resultado || !motivo) return;

  const { error } = await enLaPrestadora(prestadoraId, 'registrar la respuesta automática', (db) =>
    db.from('auditoria_respuesta_automatica_whatsapp').insert({
      prestadora_id: prestadoraId,
      conversacion_id: conversacionId,
      mensaje_entrante_id: mensajeEntranteId,
      mensaje_saliente_id: mensajeSalienteId,
      respuesta_preparada_id: respuestaPreparadaId,
      resultado,
      motivo,
    }),
  );

  if (error) console.error('No se pudo registrar la respuesta automática de WhatsApp:', error.message);
}

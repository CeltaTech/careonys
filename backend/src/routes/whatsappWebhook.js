// Punto 6 de docs/PRD_06_WhatsApp_IA.md: mensajes entrantes de WhatsApp de un Asistente.
//
// Pendiente #165 — esta dirección es pública: la llama Meta desde afuera, no un usuario
// logueado. Hasta el 2026-09-08 el backend averiguaba de qué Prestadora era el evento mirando el
// `phone_number_id` que venía adentro del mismo cuerpo del pedido, y no comprobaba nada más.
// Ese identificador no es un secreto —viaja en cada evento y se ve en el panel de Meta—, así
// que cualquiera que lo conociera abría conversaciones, insertaba mensajes y hacía salir un
// WhatsApp de verdad con la cuenta de Meta de esa Prestadora, a un número que él mismo elegía.
//
// La forma correcta ya estaba escrita en la entrada de las pasarelas de pago del Match —hoy en
// el estante, `Codigos-utiles/pasarela-de-pago-de-match/`—, y es la que se copia acá:
//
//   1. **La Prestadora viaja en la dirección, no en el cuerpo.** Una dirección distinta por
//      Prestadora, que ella misma configura en su panel de Meta. Lo que venga adentro del
//      cuerpo no elige a quién se le escribe en la base: a lo sumo se compara con lo
//      configurado, y si no coincide no se procesa.
//   2. **El cuerpo se recibe crudo.** La firma se calcula sobre los bytes exactos que mandó
//      Meta. Si express los convierte a objeto y después alguien los vuelve a convertir a
//      texto, el resultado se parece pero no es igual —un espacio, el orden de dos campos, un
//      acento escapado— y la firma no coincide nunca. Por eso este router trae su propio
//      lector de cuerpo (`express.raw`) y en `server.js` se monta **antes** del
//      `express.json()` general, que si no se lleva el pedido primero.
//   3. **Ante la duda se corta con 401, antes de tocar una sola fila.** No hay configuración
//      de WhatsApp de esa Prestadora, no hay secreto de la aplicación guardado, falta la
//      cabecera, la firma no da: se rechaza. Nunca "se sigue igual".
//   4. **El saludo inicial de Meta se contesta con el token de esa Prestadora**, que se guarda
//      cifrado con la clave de esa Prestadora. Antes era una sola variable de entorno para todo el producto: quien la
//      supiera de una Prestadora la sabía de todas.
//
// Lo que todavía no se probó: el formato real del cuerpo que manda Meta. El parseo de abajo
// sigue la estructura que Meta documenta, pero nunca vio tráfico real porque no hay cuenta de
// Meta conectada. Eso se cierra el día que haya una.
import express, { Router } from 'express';
import { conexionDeLaDireccion, enLaPrestadoraDeLaDireccion } from '../middleware/enLaPrestadoraDeLaDireccion.js';
import { enviarWhatsApp } from '../utils/whatsapp.js';
import { estaEncendida, funcionHabilitada, leerFuncionesHabilitadas } from '../middleware/exigirFuncion.js';
import { claveDeFuncion } from '../config/codigoEnCeltaTech.js';
import { USO, secretoParaComprobar } from '../utils/secretosDeTerceros.js';
import {
  resolverRespuestaAutomatica,
  laConversacionSigueConUnaPersona,
  registrarRespuestaAutomatica,
  RESULTADO_RESPONDIDA,
  RESULTADO_DERIVADA,
  RESULTADO_EMERGENCIA_AVISADA,
  MOTIVO_EMERGENCIA,
  MOTIVO_ENVIO_FALLIDO,
  MOTIVO_SIN_TELEFONO_DE_EMERGENCIA,
} from '../utils/respuestaAutomaticaWhatsapp.js';
import { abrirEmergenciaPorWhatsapp } from '../utils/emergenciaPorWhatsapp.js';
// Cómo se dice del lado de acá lo que Meta contesta sobre una plantilla. Vive junto al alta, y no
// escrito otra vez acá: es la misma cuenta, y dos copias se despegan el día que Meta agregue una
// situación nueva.
import { estadoSegunMeta, motivoDeMeta } from '../utils/plantillasWhatsapp.js';
// La comparación que no filtra por tiempo y el cálculo del HMAC viven en un solo lugar y se
// reusan: son los mismos que usan los cobros que entran por las pasarelas. Escribirlos otra vez
// acá sería la segunda copia de una cuenta que tiene que dar siempre igual.
import { MOTIVO, firmasIguales, hmacHex, secretosIguales } from '../pasarelas/firmaWebhook.js';

export const whatsappWebhookRouter = Router();

/** La Prestadora llega en la dirección, así que lo primero que se mira es que tenga forma de
 *  identificador. Sin esto, cualquier texto suelto se le pasa a la base y el error que vuelve
 *  habla de tipos de columna: ruido en el registro por algo que se contesta acá mismo. */
const FORMA_DE_IDENTIFICADOR = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Motivos propios de esta entrada, que no existen del lado de las pasarelas. Se anotan del
 *  lado del servidor; al que llama se le contesta siempre lo mismo. */
const MOTIVO_WHATSAPP = {
  PRESTADORA_ILEGIBLE: 'prestadora_de_la_direccion_ilegible',
  SIN_CONFIGURACION: 'la_prestadora_no_tiene_whatsapp_configurado',
  TOKEN_DE_SALUDO_AUSENTE: 'token_de_verificacion_no_guardado',
  TOKEN_DE_SALUDO_NO_COINCIDE: 'el_token_de_verificacion_no_coincide',
  FUNCION_NO_CONTRATADA: 'whatsapp_no_contratado',
};

/* SIN WHATSAPP CONTRATADO, ESTA PUERTA NO ATIENDE.
   ------------------------------------------------
   Lo que está encendido se lee con la conexión de la Prestadora de la dirección, que deja
   `enLaPrestadoraDeLaDireccion`. Las dos puertas lo tratan distinto, y a propósito:

   - El saludo contesta 403, igual que con un token equivocado. Así Meta no completa la
     suscripción de una dirección que no va a atender, y quien golpea no distingue una cosa de
     la otra.
   - El aviso, ya comprobada la firma, contesta 200 y no hace nada. Meta reintenta todo aviso
     que no recibe 200, durante días, y termina dando la dirección por caída. Un 403 sería
     pedirle que insista con algo que nunca se va a procesar. Antes de la firma no se mira: al
     que no se autenticó se le contesta 401, como siempre, sin enseñarle qué está encendido. */
const CLAVE_WHATSAPP = claveDeFuncion('whatsapp.habilitado');
const CLAVE_RESPUESTA_CON_IA = claveDeFuncion('whatsapp.respuesta_con_ia');

// El lector del cuerpo crudo viaja con el router y no suelto en `server.js`: quien monte este
// router se lleva el lector puesto, y lo único que hay que recordar afuera es montarlo antes
// del `express.json()` general. Un megabyte es holgado para el evento más grande que manda
// Meta por un mensaje de texto.
whatsappWebhookRouter.use(express.raw({ type: 'application/json', limit: '1mb' }));

// El saludo inicial: Meta pega un GET a la dirección antes de empezar a mandar eventos y
// espera que le devuelvan el desafío tal cual, siempre que el token que trae sea el que la
// Prestadora escribió en su panel de Meta. Ese token se guarda cifrado con la clave de esa
// Prestadora — es la parte del pendiente #165 que hace que conectar la dirección de una no
// sirva para conectarse a la de otra.
whatsappWebhookRouter.get('/:prestadoraId', enLaPrestadoraDeLaDireccion('Saludo de WhatsApp', (res) => res.status(403).send('Verificación fallida')), async (req, res) => {
  const { prestadoraId } = req.params;
  const db = conexionDeLaDireccion(req);

  function rechazar(motivo) {
    // El motivo queda del lado del servidor. Al que golpeó la puerta se le contesta siempre lo
    // mismo: decirle cuál de las comprobaciones falló es enseñarle a pasarla. Meta espera un
    // 403 en el saludo cuando el token no da, no un 401.
    console.warn('Saludo de WhatsApp rechazado:', prestadoraId, motivo);
    return res.status(403).send('Verificación fallida');
  }

  if (!FORMA_DE_IDENTIFICADOR.test(prestadoraId)) return rechazar(MOTIVO_WHATSAPP.PRESTADORA_ILEGIBLE);
  if (!(await funcionHabilitada(req, CLAVE_WHATSAPP))) return rechazar(MOTIVO_WHATSAPP.FUNCION_NO_CONTRATADA);

  const modo = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if (modo !== 'subscribe' || !token) return rechazar(MOTIVO_WHATSAPP.TOKEN_DE_SALUDO_NO_COINCIDE);

  const { texto: tokenGuardado, motivo: motivoDelToken } = await secretoParaComprobar(
    db, prestadoraId, USO.WHATSAPP_TOKEN_DEL_SALUDO);
  if (!tokenGuardado) {
    return rechazar(motivoDelToken === 'secreto_no_cargado' ? MOTIVO_WHATSAPP.TOKEN_DE_SALUDO_AUSENTE : motivoDelToken);
  }
  if (!secretosIguales(token, tokenGuardado)) return rechazar(MOTIVO_WHATSAPP.TOKEN_DE_SALUDO_NO_COINCIDE);

  return res.status(200).send(String(challenge ?? ''));
});

whatsappWebhookRouter.post('/:prestadoraId', enLaPrestadoraDeLaDireccion('Aviso de WhatsApp'), async (req, res) => {
  const { prestadoraId } = req.params;
  const db = conexionDeLaDireccion(req);

  function rechazar(motivo) {
    console.warn('Aviso de WhatsApp rechazado:', prestadoraId, motivo);
    return res.status(401).json({ error: 'Aviso no autenticado' });
  }

  if (!FORMA_DE_IDENTIFICADOR.test(prestadoraId)) return rechazar(MOTIVO_WHATSAPP.PRESTADORA_ILEGIBLE);

  // Si esto no es un Buffer, el lector de cuerpo crudo no corrió: o el router quedó montado
  // después del `express.json()` general, o el que llama mandó un tipo de contenido que no es
  // JSON. En los dos casos no hay con qué comprobar la firma, y sin eso no se sigue.
  const cuerpoCrudo = Buffer.isBuffer(req.body) ? req.body : null;
  if (!cuerpoCrudo) return rechazar(MOTIVO.CUERPO_AUSENTE);

  const { data: configuracion } = await db
    .from('configuracion_whatsapp_prestadora')
    .select('phone_number_id')
    .eq('prestadora_id', prestadoraId)
    .maybeSingle();

  // Sin fila de configuración esa Prestadora no tiene WhatsApp conectado: no hay secreto con
  // qué comprobar nada, y nada que atender. Corta acá, sin leer ningún secreto.
  if (!configuracion) return rechazar(MOTIVO_WHATSAPP.SIN_CONFIGURACION);

  const { texto: appSecret, motivo: motivoDelSecreto } = await secretoParaComprobar(
    db, prestadoraId, USO.WHATSAPP_SECRETO_DE_LA_APLICACION);
  if (!appSecret) {
    return rechazar(motivoDelSecreto === 'secreto_no_cargado' ? MOTIVO.SECRETO_AUSENTE : motivoDelSecreto);
  }

  // Meta firma el cuerpo entero con el secreto de la aplicación y lo escribe como
  // `sha256=<hexadecimal>`. No hay instante adentro —a diferencia de Stripe y Mercado Pago—,
  // así que no hay ventana de vencimiento que comprobar: lo que corta el reenvío de un evento
  // viejo es el identificador de mensaje, más abajo.
  const cabecera = req.get('X-Hub-Signature-256');
  if (!cabecera) return rechazar(MOTIVO.CABECERA_AUSENTE);

  const corte = String(cabecera).indexOf('=');
  const algoritmo = corte > 0 ? String(cabecera).slice(0, corte).trim() : null;
  const firmaRecibida = corte > 0 ? String(cabecera).slice(corte + 1).trim() : null;
  if (algoritmo !== 'sha256' || !firmaRecibida) return rechazar(MOTIVO.CABECERA_ILEGIBLE);

  if (!firmasIguales(firmaRecibida, hmacHex(appSecret, [cuerpoCrudo]))) {
    return rechazar(MOTIVO.FIRMA_NO_COINCIDE);
  }

  let cuerpo;
  try {
    cuerpo = JSON.parse(cuerpoCrudo.toString('utf8'));
  } catch {
    return res.status(400).json({ error: 'Cuerpo ilegible' });
  }

  // El aviso es auténtico. Si la Prestadora no tiene WhatsApp contratado, se le contesta a Meta
  // que llegó y no se procesa (ver arriba por qué no es un 403).
  const funciones = await leerFuncionesHabilitadas(req);
  if (!estaEncendida(funciones, CLAVE_WHATSAPP)) {
    console.warn('Aviso de WhatsApp sin procesar:', prestadoraId, MOTIVO_WHATSAPP.FUNCION_NO_CONTRATADA);
    return res.status(200).json({ ok: true });
  }

  // Recién acá se contesta: Meta reintenta si no recibe 200 a tiempo, y lo que sigue —la
  // llamada al modelo de lenguaje— puede tardar. Lo que no podía esperar es la comprobación de
  // la firma, y esa ya pasó.
  res.status(200).json({ ok: true });

  try {
    await repartirEvento(cuerpo, {
      db,
      prestadoraId,
      phoneNumberIdConfigurado: configuracion.phone_number_id,
      conRespuestaConIa: estaEncendida(funciones, CLAVE_RESPUESTA_CON_IA),
    });
  } catch (err) {
    console.error('Error procesando webhook de WhatsApp:', err.message);
  }
});

// Por esta misma puerta entran dos cosas distintas, y Meta las distingue con el nombre del campo:
// los mensajes que escribe una persona, y el resultado de la revisión de una plantilla. Lo segundo
// es lo que hace que «aprobada» y «rechazada» dejen de depender de que alguien las escriba a mano.
async function repartirEvento(payload, contexto) {
  const cambio = payload?.entry?.[0]?.changes?.[0];
  if (cambio?.field === 'message_template_status_update') {
    return anotarResultadoDePlantilla(contexto.db, cambio.value, contexto.prestadoraId);
  }
  return procesarEventoEntrante(payload, contexto);
}

/** El resultado de la revisión, guardado en la plantilla. La Prestadora es la de la dirección, y
 *  va en el filtro: el identificador que viene adentro del evento no elige fila de otra. */
async function anotarResultadoDePlantilla(db, valor, prestadoraId) {
  const metaTemplateId = valor?.message_template_id;
  if (!metaTemplateId) return;

  await db
    .from('plantillas_whatsapp')
    .update({
      estado: estadoSegunMeta(valor.event),
      motivo_rechazo: motivoDeMeta(valor.event, valor.reason),
      updated_at: new Date().toISOString(),
    })
    .eq('prestadora_id', prestadoraId)
    .eq('meta_template_id', String(metaTemplateId));
}

/**
 * @param payload                    el evento ya comprobado auténtico
 * @param db                         la conexión de la Prestadora de la dirección
 * @param prestadoraId               la Prestadora de la dirección, nunca una sacada del cuerpo
 * @param phoneNumberIdConfigurado   el número que esa Prestadora tiene configurado
 * @param conRespuestaConIa          si la Prestadora tiene contratada la respuesta automática
 */
async function procesarEventoEntrante(payload, { db, prestadoraId, phoneNumberIdConfigurado, conRespuestaConIa }) {
  const cambios = payload?.entry?.[0]?.changes?.[0]?.value;
  const mensaje = cambios?.messages?.[0];
  if (!mensaje || mensaje.type !== 'text') return;

  const telefono = mensaje.from;
  const texto = mensaje.text?.body;
  if (!telefono || !texto) return;

  // El `phone_number_id` del cuerpo ya no elige la Prestadora: eso lo hace la dirección. Lo
  // único que se hace con él es comprobar que el evento hable del número que esta Prestadora
  // tiene configurado. Si no coincide, el evento es auténtico pero no es para esta puerta —una
  // dirección mal copiada en el panel de Meta, por ejemplo—, y no se procesa.
  const phoneNumberId = cambios?.metadata?.phone_number_id;
  if (phoneNumberIdConfigurado && phoneNumberId && phoneNumberId !== phoneNumberIdConfigurado) {
    console.warn('Aviso de WhatsApp de un número que no es el configurado para esta Prestadora:', prestadoraId);
    return;
  }

  // Un mensaje se atiende una sola vez. La firma de Meta no lleva instante, así que un evento
  // auténtico copiado sigue dando firma buena mañana; volver a procesarlo gastaría otra llamada
  // al modelo de lenguaje y haría salir otro WhatsApp. El identificador que Meta le pone a cada
  // mensaje es lo que lo corta, y se pregunta antes de escribir nada.
  if (mensaje.id) {
    const { data: yaAnotado } = await db
      .from('mensajes_whatsapp')
      .select('id')
      .eq('prestadora_id', prestadoraId)
      .eq('meta_message_id', mensaje.id)
      .maybeSingle();
    if (yaAnotado) return;
  }

  // Lo que había antes de este mensaje: si una persona la contestó, y cuándo fue el último
  // movimiento. Se lee antes de anotar el mensaje nuevo, que pisa esa fecha.
  const { data: anterior } = await db
    .from('conversaciones_whatsapp')
    .select('ultimo_mensaje_at, atendida_por_una_persona_at')
    .eq('prestadora_id', prestadoraId)
    .eq('telefono', telefono)
    .maybeSingle();

  let sigueConUnaPersona = false;
  if (anterior?.atendida_por_una_persona_at) {
    const { data: configuracion } = await db
      .from('configuracion_respuesta_automatica_whatsapp')
      .select('horas_sin_mensajes_para_terminar')
      .eq('prestadora_id', prestadoraId)
      .maybeSingle();
    sigueConUnaPersona = laConversacionSigueConUnaPersona({
      atendidaAt: anterior.atendida_por_una_persona_at,
      ultimoMensajeAnterior: anterior.ultimo_mensaje_at,
      horas: configuracion?.horas_sin_mensajes_para_terminar,
    });
  }

  const { data: conversacion } = await db
    .from('conversaciones_whatsapp')
    .upsert(
      {
        prestadora_id: prestadoraId,
        telefono,
        ultimo_mensaje_at: new Date().toISOString(),
        // La conversación que atendió una persona ya se dio por terminada: ésta es otra.
        ...(anterior?.atendida_por_una_persona_at && !sigueConUnaPersona ? { atendida_por_una_persona_at: null } : {}),
      },
      { onConflict: 'prestadora_id,telefono' },
    )
    .select('id, requiere_atencion_coordinador')
    .single();
  if (!conversacion) return;

  const { data: mensajeEntrante } = await db
    .from('mensajes_whatsapp')
    .insert({
      prestadora_id: prestadoraId,
      conversacion_id: conversacion.id,
      direccion: 'entrante',
      texto,
      meta_message_id: mensaje.id,
    })
    .select('id')
    .single();

  // Sin la respuesta automática contratada, todo mensaje va a la bandeja de una persona.
  if (!conRespuestaConIa) {
    await db
      .from('conversaciones_whatsapp')
      .update({ requiere_atencion_coordinador: true })
      .eq('prestadora_id', prestadoraId)
      .eq('id', conversacion.id);
    return;
  }

  /* LO QUE SALE DE ACÁ ES SIEMPRE UN TEXTO QUE LA PRESTADORA APROBÓ, O NO SALE NADA.
     ------------------------------------------------------------------------------
     La decisión entera vive en `utils/respuestaAutomaticaWhatsapp.js` y no en esta ruta: es la
     única forma de que ningún otro camino hasta el envío se la saltee. Acá sólo se ejecuta lo
     que esa función contestó, y no hay ninguna rama que redacte algo. */
  const decision = await resolverRespuestaAutomatica({
    prestadoraId,
    texto,
    // Sólo un `false` leído de la base deja contestar: una columna que no vino no es «nadie la atiende».
    laAtiendeUnaPersona: conversacion.requiere_atencion_coordinador !== false || sigueConUnaPersona,
  });

  const anotar = (resultado, motivo, extra = {}) =>
    registrarRespuestaAutomatica({
      prestadoraId,
      conversacionId: conversacion.id,
      mensajeEntranteId: mensajeEntrante?.id ?? null,
      resultado,
      motivo,
      ...extra,
    });

  // Nunca queda un mensaje sin que el Coordinador se entere (decisión del Desarrollador,
  // punto 2 de docs/PRD_06_WhatsApp_IA.md). Derivar es dejarlo pedido en la bandeja.
  // La Prestadora es la de la dirección que se firmó, y se nombra en la escritura: que la
  // conversación se haya creado recién acá no alcanza para dejarla sin decir.
  const derivarAUnaPersona = () =>
    db
      .from('conversaciones_whatsapp')
      .update({ requiere_atencion_coordinador: true })
      .eq('prestadora_id', prestadoraId)
      .eq('id', conversacion.id);

  // Una emergencia se deriva igual, y además abre una alarma que le llega en el momento al
  // Coordinador que corresponde y a la administración. Queda anotado que se avisó sólo si algún
  // mensaje salió de verdad; si no salió ninguno, queda anotado eso, y la alarma lo vuelve a intentar.
  if (decision.accion === 'emergencia') {
    await derivarAUnaPersona();
    let aviso = { salio: false, yaEstabaAbierta: false, telefono: null };
    try {
      aviso = await abrirEmergenciaPorWhatsapp({
        prestadoraId,
        conversacionId: conversacion.id,
        telefonoDeQuienEscribe: telefono,
      });
    } catch (err) {
      console.error('Error avisando una emergencia por WhatsApp:', err.message);
    }
    if (aviso.salio) {
      await anotar(RESULTADO_EMERGENCIA_AVISADA, aviso.telefono ? MOTIVO_EMERGENCIA : MOTIVO_SIN_TELEFONO_DE_EMERGENCIA);
    } else {
      await anotar(RESULTADO_DERIVADA, aviso.yaEstabaAbierta ? MOTIVO_EMERGENCIA : MOTIVO_ENVIO_FALLIDO);
    }
    return;
  }

  if (decision.accion === 'derivar') {
    await derivarAUnaPersona();
    await anotar(RESULTADO_DERIVADA, decision.motivo);
    return;
  }

  // Y acá, el único envío automático que existe. El texto es el aprobado, tal cual: se guarda en
  // el hilo con el mismo texto que sale, para que lo respondido y lo registrado sean lo mismo.
  const { data: mensajeSaliente } = await db
    .from('mensajes_whatsapp')
    .insert({
      prestadora_id: prestadoraId,
      conversacion_id: conversacion.id,
      direccion: 'saliente',
      texto: decision.texto,
      generado_por_ia: false,
      enviado_automaticamente: false,
    })
    .select('id')
    .single();

  try {
    await enviarWhatsApp({ prestadoraId, telefono, texto: decision.texto });
  } catch (err) {
    console.error('Error enviando la respuesta aprobada, se deriva a una persona:', err.message);
    await derivarAUnaPersona();
    await anotar(RESULTADO_DERIVADA, MOTIVO_ENVIO_FALLIDO, {
      mensajeSalienteId: mensajeSaliente?.id ?? null,
      respuestaPreparadaId: decision.respuesta?.id ?? null,
    });
    return;
  }

  await db
    .from('mensajes_whatsapp')
    .update({ enviado_automaticamente: true })
    .eq('prestadora_id', prestadoraId)
    .eq('id', mensajeSaliente.id);

  await anotar(RESULTADO_RESPONDIDA, decision.motivo, {
    mensajeSalienteId: mensajeSaliente?.id ?? null,
    respuestaPreparadaId: decision.respuesta?.id ?? null,
  });
}

/**
 * Pruebas de qué contesta sola la respuesta automática de WhatsApp.
 *
 * LAS DOS QUE NO PUEDEN FALTAR, y por eso están primeras:
 *   - sin una respuesta aprobada que corresponda, NO contesta: deriva a una persona;
 *   - lo que toca la salud se deriva SIEMPRE, aunque haya una respuesta preparada que sirva.
 *
 * Cada prueba está escrita para ponerse en rojo si se saca la comprobación que afirma. Si el
 * filtro de `aprobada_at` desapareciera, la primera contestaría con un texto sin aprobar; si el
 * corte por salud se mirara después del banco, la segunda contestaría en vez de derivar.
 *
 *   node --test "src/**\/__tests__/*.test.js"
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const PRESTADORA = '11111111-1111-1111-1111-111111111111';

/** Qué contesta la base a cada `MÉTODO /ruta`. Cada prueba prepara lo suyo. */
const respuestas = new Map();
/** Todo lo que el backend le pidió a la base. */
let llamadas = [];

/** Lo que dice adentro una credencial, o `null` si no se puede leer. */
function leerCredencial(autorizacion) {
  try {
    return JSON.parse(Buffer.from(autorizacion.replace('Bearer ', '').split('.')[1], 'base64url').toString());
  } catch {
    return null;
  }
}

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const ruta = new URL(req.url, 'http://interno').pathname;
    const clave = `${req.method} ${ruta}`;
    const cuerpo = crudo ? JSON.parse(crudo) : null;
    llamadas.push({ clave, url: req.url, cuerpo, credencial: leerCredencial(req.headers.authorization ?? '') });

    const preparada = respuestas.get(clave);
    const valor = typeof preparada === 'function' ? preparada({ url: req.url, cuerpo }) : preparada;
    if (valor === undefined) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: `la prueba no preparó respuesta para ${clave}` }));
      return;
    }

    const unoSolo = (req.headers.accept || '').includes('vnd.pgrst.object+json');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(unoSolo && Array.isArray(valor) ? valor[0] ?? null : valor));
  });
});

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;
prepararCredencialDePrueba();

// El import va después de las variables de entorno: la conexión se arma al importar.
const {
  resolverRespuestaAutomatica,
  avisarAlServicioDeEmergencias,
  telefonoDeEmergencia,
  telefonosDeEmergencia,
  registrarRespuestaAutomatica,
  textoComparable,
  laConversacionSigueConUnaPersona,
  MOTIVO_RESPUESTA_APROBADA,
  MOTIVO_SIN_RESPUESTA_APROBADA,
  MOTIVO_TEMA_DE_SALUD,
  MOTIVO_EMERGENCIA,
  MOTIVO_SIN_TELEFONO_DE_EMERGENCIA,
  MOTIVO_NO_SE_PUDO_CLASIFICAR,
  MOTIVO_PIDIO_UNA_PERSONA,
  MOTIVO_LA_ATIENDE_UNA_PERSONA,
  RESULTADO_DERIVADA,
} = await import('../respuestaAutomaticaWhatsapp.js');

// Las advertencias del backend se juntan acá en vez de ensuciar la salida.
const avisarDeVerdad = console.warn;
const errarDeVerdad = console.error;
let anotados = [];
console.warn = (...partes) => anotados.push(partes.join(' '));
console.error = (...partes) => anotados.push(partes.join(' '));

after(() => {
  console.warn = avisarDeVerdad;
  console.error = errarDeVerdad;
  baseFalsa.close();
});

/** Una respuesta del banco, con lo que la prueba quiera cambiarle. Datos inventados. */
function respuestaPreparada(cambios = {}) {
  return {
    id: '44444444-4444-4444-4444-444444444444',
    nombre_interno: 'horario de atencion',
    terminos: ['horario', 'horarios'],
    i18n: {
      'es-AR': 'La oficina atiende de lunes a viernes de 9 a 17.',
      en: 'The office is open Monday to Friday, 9 to 17.',
      'pt-BR': 'O escritório atende de segunda a sexta, das 9 às 17.',
    },
    toca_salud: false,
    aprobada_at: '2026-09-01T10:00:00.000Z',
    activa: true,
    ...cambios,
  };
}

/** La base con la lista de palabras cargada, una Prestadora en Argentina y el banco vacío. */
beforeEach(() => {
  llamadas = [];
  anotados = [];
  respuestas.clear();
  respuestas.set('GET /rest/v1/terminos_de_salud_y_emergencia', () => [
    { termino: 'dolor', motivo: 'salud' },
    { termino: 'fiebre', motivo: 'salud' },
    { termino: 'presion', motivo: 'salud' },
    { termino: 'pain', motivo: 'salud' },
    { termino: 'no respira', motivo: 'emergencia' },
    { termino: 'se cayo', motivo: 'emergencia' },
  ]);
  respuestas.set('GET /rest/v1/terminos_para_pedir_una_persona', () => [
    { termino: 'hablar con una persona' },
    { termino: 'atendente' },
  ]);
  respuestas.set('GET /rest/v1/prestadoras', () => [{ pais: 'AR' }]);
  respuestas.set('GET /rest/v1/respuestas_preparadas_whatsapp', () => []);
  respuestas.set('GET /rest/v1/telefonos_de_emergencia', () => []);
  respuestas.set('POST /rest/v1/auditoria_respuesta_automatica_whatsapp', () => []);
});

describe('sin una respuesta aprobada que corresponda, no contesta', () => {
  it('con el banco vacío deriva a una persona y no devuelve ningún texto', async () => {
    const resultado = await resolverRespuestaAutomatica({
      prestadoraId: PRESTADORA,
      texto: 'Buenas, quería consultar por los horarios.',
    });

    assert.equal(resultado.accion, 'derivar');
    assert.equal(resultado.motivo, MOTIVO_SIN_RESPUESTA_APROBADA);
    assert.equal(resultado.texto, null);
    assert.equal(resultado.respuesta, null);
  });

  it('una respuesta sin aprobar ni siquiera se trae de la base', async () => {
    // Acá está la mitad de la regla: el filtro de la aprobación va en la consulta, así que un
    // texto sin aprobar no llega nunca hasta la elección. Si el filtro se sacara, esta prueba
    // se pone en rojo aunque el resto del camino siga igual.
    await resolverRespuestaAutomatica({ prestadoraId: PRESTADORA, texto: 'consulto horarios' });

    const consulta = llamadas.find((l) => l.clave === 'GET /rest/v1/respuestas_preparadas_whatsapp');
    assert.ok(consulta, 'el banco tiene que consultarse');
    assert.ok(consulta.url.includes('aprobada_at=not.is.null'), consulta.url);
    assert.ok(consulta.url.includes('activa=eq.true'), consulta.url);
    assert.ok(consulta.url.includes(`prestadora_id=eq.${PRESTADORA}`), consulta.url);
  });

  it('con una respuesta aprobada cuyas palabras no aparecen, tampoco contesta', async () => {
    respuestas.set('GET /rest/v1/respuestas_preparadas_whatsapp', () => [respuestaPreparada()]);

    const resultado = await resolverRespuestaAutomatica({
      prestadoraId: PRESTADORA,
      texto: 'Quería avisar que mañana no estamos en casa.',
    });

    assert.equal(resultado.accion, 'derivar');
    assert.equal(resultado.motivo, MOTIVO_SIN_RESPUESTA_APROBADA);
  });

  it('sin el texto en el idioma que corresponde no se improvisa ninguno', async () => {
    respuestas.set('GET /rest/v1/respuestas_preparadas_whatsapp', () => [
      respuestaPreparada({ i18n: { 'es-AR': '   ', en: '', 'pt-BR': '' } }),
    ]);

    const resultado = await resolverRespuestaAutomatica({
      prestadoraId: PRESTADORA,
      texto: 'consulto por los horarios',
    });

    assert.equal(resultado.accion, 'derivar');
    assert.equal(resultado.motivo, MOTIVO_SIN_RESPUESTA_APROBADA);
  });

  it('si el banco no se puede leer, deriva; no da por hecho que esté vacío', async () => {
    respuestas.delete('GET /rest/v1/respuestas_preparadas_whatsapp');

    const resultado = await resolverRespuestaAutomatica({
      prestadoraId: PRESTADORA,
      texto: 'consulto por los horarios',
    });

    assert.equal(resultado.accion, 'derivar');
    assert.equal(resultado.motivo, MOTIVO_NO_SE_PUDO_CLASIFICAR);
  });
});

describe('el bot ayuda, no se queda con la conversación', () => {
  it('quien pide hablar con una persona la tiene, aunque haya una respuesta aprobada que sirva', async () => {
    respuestas.set('GET /rest/v1/respuestas_preparadas_whatsapp', () => [respuestaPreparada()]);

    const resultado = await resolverRespuestaAutomatica({
      prestadoraId: PRESTADORA,
      texto: 'Consulto los horarios, pero quiero hablar con una persona.',
    });

    assert.equal(resultado.accion, 'derivar');
    assert.equal(resultado.motivo, MOTIVO_PIDIO_UNA_PERSONA);
    assert.equal(resultado.texto, null);
  });

  it('el pedido se reconoce en cualquiera de los tres idiomas', async () => {
    const resultado = await resolverRespuestaAutomatica({
      prestadoraId: PRESTADORA,
      texto: 'Quero falar com um ATENDENTE.',
    });

    assert.equal(resultado.motivo, MOTIVO_PIDIO_UNA_PERSONA);
  });

  it('si esa lista no se puede leer, no se contesta nada', async () => {
    respuestas.delete('GET /rest/v1/terminos_para_pedir_una_persona');
    respuestas.set('GET /rest/v1/respuestas_preparadas_whatsapp', () => [respuestaPreparada()]);

    const resultado = await resolverRespuestaAutomatica({ prestadoraId: PRESTADORA, texto: 'consulto horarios' });

    assert.equal(resultado.accion, 'derivar');
    assert.equal(resultado.motivo, MOTIVO_NO_SE_PUDO_CLASIFICAR);
  });

  it('con la conversación esperando a una persona no contesta, y el banco ni se consulta', async () => {
    respuestas.set('GET /rest/v1/respuestas_preparadas_whatsapp', () => [respuestaPreparada()]);

    const resultado = await resolverRespuestaAutomatica({
      prestadoraId: PRESTADORA,
      texto: 'consulto horarios',
      laAtiendeUnaPersona: true,
    });

    assert.equal(resultado.accion, 'derivar');
    assert.equal(resultado.motivo, MOTIVO_LA_ATIENDE_UNA_PERSONA);
    assert.equal(llamadas.some((l) => l.clave === 'GET /rest/v1/respuestas_preparadas_whatsapp'), false);
  });

  it('sin saber si la atiende una persona, tampoco contesta', async () => {
    respuestas.set('GET /rest/v1/respuestas_preparadas_whatsapp', () => [respuestaPreparada()]);

    const resultado = await resolverRespuestaAutomatica({
      prestadoraId: PRESTADORA,
      texto: 'consulto horarios',
      laAtiendeUnaPersona: null,
    });

    assert.equal(resultado.motivo, MOTIVO_LA_ATIENDE_UNA_PERSONA);
  });

  it('la emergencia se sigue avisando aunque la conversación ya espere a una persona', async () => {
    const resultado = await resolverRespuestaAutomatica({
      prestadoraId: PRESTADORA,
      texto: 'se cayo y no respira',
      laAtiendeUnaPersona: true,
    });

    assert.equal(resultado.accion, 'emergencia');
  });

  it('nadie la atiende y hay respuesta aprobada: contesta', async () => {
    // La contracara: sin esta, las de arriba pasarían igual con un bot que no contesta nunca.
    respuestas.set('GET /rest/v1/respuestas_preparadas_whatsapp', () => [respuestaPreparada()]);

    const resultado = await resolverRespuestaAutomatica({
      prestadoraId: PRESTADORA,
      texto: 'consulto horarios',
      laAtiendeUnaPersona: false,
    });

    assert.equal(resultado.accion, 'responder');
  });
});

describe('la conversación que contestó una persona', () => {
  const AHORA = new Date('2026-10-16T12:00:00.000Z');
  const hace = (horas) => new Date(AHORA.getTime() - horas * 60 * 60 * 1000).toISOString();

  it('si ninguna persona la contestó, el bot no tiene nada que esperar', () => {
    assert.equal(laConversacionSigueConUnaPersona({ atendidaAt: null, horas: 24, ahora: AHORA }), false);
  });

  it('sigue con la persona mientras no pasan las horas sin mensajes', () => {
    assert.equal(
      laConversacionSigueConUnaPersona({ atendidaAt: hace(30), ultimoMensajeAnterior: hace(2), horas: 24, ahora: AHORA }),
      true,
    );
  });

  it('pasadas las horas sin mensajes se da por terminada', () => {
    assert.equal(
      laConversacionSigueConUnaPersona({ atendidaAt: hace(30), ultimoMensajeAnterior: hace(25), horas: 24, ahora: AHORA }),
      false,
    );
  });

  it('cuenta desde la respuesta de la persona si fue lo último que pasó', () => {
    assert.equal(
      laConversacionSigueConUnaPersona({ atendidaAt: hace(1), ultimoMensajeAnterior: hace(30), horas: 24, ahora: AHORA }),
      true,
    );
  });

  it('sin horas configuradas sigue con la persona', () => {
    assert.equal(laConversacionSigueConUnaPersona({ atendidaAt: hace(500), horas: undefined, ahora: AHORA }), true);
  });

  it('con una fecha que no se entiende sigue con la persona', () => {
    assert.equal(laConversacionSigueConUnaPersona({ atendidaAt: 'no es fecha', horas: 24, ahora: AHORA }), true);
  });
});

describe('lo clínico se deriva siempre a una persona', () => {
  it('aunque haya una respuesta aprobada que coincida palabra por palabra', async () => {
    // La respuesta preparada habla de horarios y el mensaje también, así que sin el corte por
    // salud saldría sola. Lleva además una palabra de salud: eso manda.
    respuestas.set('GET /rest/v1/respuestas_preparadas_whatsapp', () => [respuestaPreparada()]);

    const resultado = await resolverRespuestaAutomatica({
      prestadoraId: PRESTADORA,
      texto: 'Consulto por los horarios, y aparte tiene fiebre desde anoche.',
    });

    assert.equal(resultado.accion, 'derivar');
    assert.equal(resultado.motivo, MOTIVO_TEMA_DE_SALUD);
    assert.equal(resultado.texto, null);
  });

  it('el banco ni se consulta cuando el mensaje toca la salud', async () => {
    respuestas.set('GET /rest/v1/respuestas_preparadas_whatsapp', () => [respuestaPreparada()]);

    await resolverRespuestaAutomatica({ prestadoraId: PRESTADORA, texto: 'tiene mucho dolor' });

    assert.equal(
      llamadas.some((l) => l.clave === 'GET /rest/v1/respuestas_preparadas_whatsapp'),
      false,
    );
  });

  it('la palabra de salud se reconoce escrita con acento y en mayúsculas', async () => {
    const resultado = await resolverRespuestaAutomatica({
      prestadoraId: PRESTADORA,
      texto: 'Le subió la PRESIÓN.',
    });

    assert.equal(resultado.motivo, MOTIVO_TEMA_DE_SALUD);
  });

  it('en cualquiera de los tres idiomas, porque quien escribe no elige idioma', async () => {
    const resultado = await resolverRespuestaAutomatica({
      prestadoraId: PRESTADORA,
      texto: 'she says she has pain in her leg',
    });

    assert.equal(resultado.motivo, MOTIVO_TEMA_DE_SALUD);
  });

  it('una respuesta marcada como que toca la salud no se usa ni estando aprobada', async () => {
    // La base ya no deja aprobarla; esta es la segunda red, adentro del backend.
    respuestas.set('GET /rest/v1/respuestas_preparadas_whatsapp', () => [
      respuestaPreparada({ toca_salud: true }),
    ]);

    const resultado = await resolverRespuestaAutomatica({
      prestadoraId: PRESTADORA,
      texto: 'consulto por los horarios',
    });

    assert.equal(resultado.accion, 'derivar');
    assert.equal(resultado.motivo, MOTIVO_SIN_RESPUESTA_APROBADA);
  });

  it('si la lista de palabras no se puede leer, no se contesta nada', async () => {
    respuestas.delete('GET /rest/v1/terminos_de_salud_y_emergencia');
    respuestas.set('GET /rest/v1/respuestas_preparadas_whatsapp', () => [respuestaPreparada()]);

    const resultado = await resolverRespuestaAutomatica({
      prestadoraId: PRESTADORA,
      texto: 'consulto por los horarios',
    });

    assert.equal(resultado.accion, 'derivar');
    assert.equal(resultado.motivo, MOTIVO_NO_SE_PUDO_CLASIFICAR);
  });

  it('con la lista vacía tampoco se da por hecho que nada sea de salud', async () => {
    respuestas.set('GET /rest/v1/terminos_de_salud_y_emergencia', () => []);

    const resultado = await resolverRespuestaAutomatica({
      prestadoraId: PRESTADORA,
      texto: 'consulto por los horarios',
    });

    assert.equal(resultado.motivo, MOTIVO_NO_SE_PUDO_CLASIFICAR);
  });
});

describe('con una respuesta aprobada que corresponde', () => {
  beforeEach(() => {
    respuestas.set('GET /rest/v1/respuestas_preparadas_whatsapp', () => [respuestaPreparada()]);
  });

  it('sale el texto aprobado, letra por letra', async () => {
    const resultado = await resolverRespuestaAutomatica({
      prestadoraId: PRESTADORA,
      texto: 'Hola, ¿cuáles son los horarios?',
    });

    assert.equal(resultado.accion, 'responder');
    assert.equal(resultado.motivo, MOTIVO_RESPUESTA_APROBADA);
    assert.equal(resultado.texto, respuestaPreparada().i18n['es-AR']);
    assert.equal(resultado.respuesta.id, respuestaPreparada().id);
  });

  it('en el idioma que se le pida, sin traducir nada', async () => {
    const resultado = await resolverRespuestaAutomatica({
      prestadoraId: PRESTADORA,
      texto: 'what are the horarios',
      idioma: 'pt-BR',
    });

    assert.equal(resultado.texto, respuestaPreparada().i18n['pt-BR']);
  });

  it('una palabra que aparece adentro de otra no cuenta', async () => {
    // «horario» está adentro de «antihorario», y eso no es una consulta por los horarios.
    const resultado = await resolverRespuestaAutomatica({
      prestadoraId: PRESTADORA,
      texto: 'gira en sentido antihorario',
    });

    assert.equal(resultado.accion, 'derivar');
  });

  it('un mensaje sin ninguna palabra que comparar no se contesta solo', async () => {
    const resultado = await resolverRespuestaAutomatica({ prestadoraId: PRESTADORA, texto: '   ' });

    assert.equal(resultado.accion, 'derivar');
    assert.equal(resultado.motivo, MOTIVO_SIN_RESPUESTA_APROBADA);
    // Ni siquiera se sale a preguntarle nada a la base.
    assert.equal(llamadas.length, 0);
  });
});

describe('la emergencia', () => {
  it('se reconoce y no la contesta ninguna respuesta preparada', async () => {
    respuestas.set('GET /rest/v1/respuestas_preparadas_whatsapp', () => [respuestaPreparada()]);

    const resultado = await resolverRespuestaAutomatica({
      prestadoraId: PRESTADORA,
      texto: 'Vengan, no respira, los horarios no importan.',
    });

    assert.equal(resultado.accion, 'emergencia');
    assert.equal(resultado.motivo, MOTIVO_EMERGENCIA);
    assert.equal(resultado.texto, null);
  });

  it('el número sale de la jurisdicción configurada de la Prestadora', async () => {
    respuestas.set('GET /rest/v1/telefonos_de_emergencia', () => [{ jurisdiccion: 'AR', clase: 'salud', telefono: '911' }]);

    const derivacion = await avisarAlServicioDeEmergencias({ prestadoraId: PRESTADORA });

    assert.equal(derivacion.telefono, '911');
    assert.equal(derivacion.motivo, MOTIVO_EMERGENCIA);
    const consulta = llamadas.find((l) => l.clave === 'GET /rest/v1/telefonos_de_emergencia');
    assert.ok(consulta.url.includes('jurisdiccion=eq.AR'), consulta.url);
  });

  it('sin número configurado no se inventa ninguno, y queda dicho el motivo', async () => {
    const derivacion = await avisarAlServicioDeEmergencias({ prestadoraId: PRESTADORA });

    assert.equal(derivacion.telefono, null);
    assert.equal(derivacion.motivo, MOTIVO_SIN_TELEFONO_DE_EMERGENCIA);
  });
});

describe('lo que queda registrado', () => {
  it('lleva identificadores y motivo, y ningún contenido', async () => {
    await registrarRespuestaAutomatica({
      prestadoraId: PRESTADORA,
      conversacionId: '55555555-5555-5555-5555-555555555555',
      mensajeEntranteId: '66666666-6666-6666-6666-666666666666',
      resultado: RESULTADO_DERIVADA,
      motivo: MOTIVO_TEMA_DE_SALUD,
    });

    const anotacion = llamadas.find(
      (l) => l.clave === 'POST /rest/v1/auditoria_respuesta_automatica_whatsapp',
    );
    assert.equal(anotacion.cuerpo.prestadora_id, PRESTADORA);
    assert.equal(anotacion.cuerpo.resultado, RESULTADO_DERIVADA);
    assert.equal(anotacion.cuerpo.motivo, MOTIVO_TEMA_DE_SALUD);

    // Lo que no puede estar: nada que se parezca a un texto ni a un teléfono.
    const escrito = JSON.stringify(anotacion.cuerpo);
    for (const prohibido of ['texto', 'mensaje_texto', 'telefono', 'contenido', 'cuerpo']) {
      assert.equal(escrito.includes(`"${prohibido}"`), false, `no puede ir ${prohibido}`);
    }
  });

  it('sin resultado o sin motivo no se anota nada a medias', async () => {
    await registrarRespuestaAutomatica({ prestadoraId: PRESTADORA, resultado: RESULTADO_DERIVADA });

    assert.equal(llamadas.length, 0);
  });
});

describe('el texto que se compara', () => {
  it('queda con un espacio en cada punta para poder buscar la palabra entera', () => {
    assert.equal(textoComparable('Hola'), ' hola ');
  });

  it('un texto sin letras ni números queda vacío', () => {
    assert.equal(textoComparable('¿¡...!?'), '');
  });

  it('las dos palabras de un término siguen separadas por un espacio', () => {
    assert.equal(textoComparable('No  Respira!'), ' no respira ');
  });
});

describe('con qué credencial', () => {
  /** Cada pedido a la base fue con la credencial del trabajo de la Prestadora del mensaje. */
  function todasDentroDeLaPrestadora() {
    assert.ok(llamadas.length > 0, 'tendría que haber consultado la base');
    for (const llamada of llamadas) {
      assert.equal(llamada.credencial?.role, 'trabajo_sin_persona', `${llamada.clave} fue con otra credencial`);
      assert.equal(llamada.credencial.prestadora_id, PRESTADORA, `${llamada.clave} fue fuera de la Prestadora`);
    }
  }

  it('contestar lee la lista, el banco y el idioma adentro de la Prestadora', async () => {
    respuestas.set('GET /rest/v1/respuestas_preparadas_whatsapp', () => [respuestaPreparada()]);

    const resultado = await resolverRespuestaAutomatica({ prestadoraId: PRESTADORA, texto: 'consulto horarios' });

    assert.equal(resultado.motivo, MOTIVO_RESPUESTA_APROBADA);
    const consultadas = llamadas.map((l) => l.clave);
    for (const clave of [
      'GET /rest/v1/terminos_de_salud_y_emergencia',
      'GET /rest/v1/respuestas_preparadas_whatsapp',
      'GET /rest/v1/prestadoras',
    ]) {
      assert.ok(consultadas.includes(clave), `tendría que haber pedido ${clave}`);
    }
    todasDentroDeLaPrestadora();
  });

  it('el teléfono de emergencias y el registro, también', async () => {
    respuestas.set('GET /rest/v1/telefonos_de_emergencia', () => [{ jurisdiccion: 'AR', clase: 'salud', telefono: '911' }]);

    await avisarAlServicioDeEmergencias({ prestadoraId: PRESTADORA });
    await registrarRespuestaAutomatica({
      prestadoraId: PRESTADORA,
      resultado: RESULTADO_DERIVADA,
      motivo: MOTIVO_EMERGENCIA,
    });

    assert.ok(llamadas.some((l) => l.clave === 'POST /rest/v1/auditoria_respuesta_automatica_whatsapp'));
    todasDentroDeLaPrestadora();
  });

  it('sin Prestadora no se lee nada y no se contesta', async () => {
    const resultado = await resolverRespuestaAutomatica({ prestadoraId: null, texto: 'consulto horarios' });

    assert.equal(resultado.accion, 'derivar');
    assert.equal(resultado.motivo, MOTIVO_NO_SE_PUDO_CLASIFICAR);
    assert.equal(llamadas.length, 0);
  });
});

describe('el número de emergencias de la provincia', () => {
  // Datos inventados.
  const TELEFONO = '+54 9 11 0000-0000';
  const CUENTA = '77777777-7777-7777-7777-777777777777';
  const CLIENTE = '88888888-8888-8888-8888-888888888888';
  const PACIENTE_1 = '99999999-9999-9999-9999-999999999991';
  const PACIENTE_2 = '99999999-9999-9999-9999-999999999992';
  const LUGAR_CIUDAD = 'aaaaaaaa-0000-0000-0000-000000000001';
  const LUGAR_CORDOBA = 'aaaaaaaa-0000-0000-0000-000000000002';
  const LUGAR_SANTA_FE = 'aaaaaaaa-0000-0000-0000-000000000003';
  const LUGAR_ROSARIO = 'aaaaaaaa-0000-0000-0000-000000000004';
  const LUGAR_SIN_PROVINCIA = 'aaaaaaaa-0000-0000-0000-000000000005';
  const ZONA = 'bbbbbbbb-0000-0000-0000-000000000001';

  /** Qué provincia tiene cada lugar, como la contesta la base. */
  const provinciaDelLugar = {
    [LUGAR_CIUDAD]: 'AR-C',
    [LUGAR_CORDOBA]: 'AR-X',
    [LUGAR_SANTA_FE]: 'AR-S',
    [LUGAR_ROSARIO]: 'AR-S',
    [LUGAR_SIN_PROVINCIA]: null,
  };

  /** Los números cargados: el del país y los de algunas provincias. Córdoba no tiene. */
  const telefonosCargados = [
    { jurisdiccion: 'AR', clase: 'bomberos', telefono: '100' },
    { jurisdiccion: 'AR', clase: 'policia', telefono: '999' },
    { jurisdiccion: 'AR', clase: 'salud', telefono: '911' },
    { jurisdiccion: 'AR-C', clase: 'policia', telefono: '102' },
    { jurisdiccion: 'AR-C', clase: 'salud', telefono: '107' },
    { jurisdiccion: 'AR-S', clase: 'salud', telefono: '107' },
  ];

  /** Los que pidió la consulta, como los filtraría la base. */
  function telefonosPedidos({ url }) {
    const filtro = new URL(url, 'http://interno').searchParams.get('jurisdiccion') ?? '';
    const pedidas = filtro.startsWith('eq.') ? [filtro.slice(3)] : filtro.replace(/^in\.\(|\)$/g, '').split(',');
    const clases = (new URL(url, 'http://interno').searchParams.get('clase') ?? '').replace(/^in\.\(|\)$/g, '').split(',');
    return telefonosCargados.filter((t) => pedidas.includes(t.jurisdiccion) && clases.includes(t.clase));
  }

  /** Qué jurisdicciones pidió la consulta de teléfonos, en el orden en que las pidió. */
  function jurisdiccionesPedidas() {
    const consulta = llamadas.find((l) => l.clave === 'GET /rest/v1/telefonos_de_emergencia');
    return new URL(consulta.url, 'http://interno').searchParams.get('jurisdiccion');
  }

  /** Quien escribe es la cuenta de un Cliente con esos Pacientes, domiciliados en esos lugares. */
  function escribeElCliente(domicilios) {
    respuestas.set('GET /rest/v1/usuarios', () => [{ id: CUENTA }]);
    respuestas.set('GET /rest/v1/personas_autorizadas', () => []);
    respuestas.set('GET /rest/v1/clientes', () => [{ id: CLIENTE }]);
    respuestas.set('GET /rest/v1/pacientes', () => Object.keys(domicilios).map((id) => ({ id })));
    respuestas.set('POST /rest/v1/rpc/domicilios_de_pacientes_en', () =>
      Object.entries(domicilios).map(([paciente_id, lugar_id]) => ({ paciente_id, lugar_id })));
  }

  /** Las zonas activas de la Prestadora cubren esos lugares. */
  function laPrestadoraCubre(lugares) {
    respuestas.set('GET /rest/v1/zonas_cobertura', () => [{ id: ZONA }]);
    respuestas.set('GET /rest/v1/zona_lugares', () => lugares.map((lugar_id) => ({ lugar_id })));
  }

  const avisar = () => avisarAlServicioDeEmergencias({ prestadoraId: PRESTADORA, telefonoDeQuienEscribe: TELEFONO });

  beforeEach(() => {
    respuestas.set('GET /rest/v1/prestadoras', () => [{ pais: 'AR', zona_horaria: 'America/Argentina/Buenos_Aires' }]);
    respuestas.set('GET /rest/v1/telefonos_de_emergencia', telefonosPedidos);
    respuestas.set('POST /rest/v1/rpc/provincias_de_los_lugares', ({ cuerpo }) =>
      cuerpo.p_lugares.map((lugar_id) => ({ lugar_id, provincia: provinciaDelLugar[lugar_id] ?? null })));
    // Por defecto nadie reconocido y una Prestadora sin zonas.
    respuestas.set('GET /rest/v1/usuarios', () => []);
    respuestas.set('GET /rest/v1/zonas_cobertura', () => []);
  });

  it('manda la provincia del domicilio del Paciente de quien escribe', async () => {
    escribeElCliente({ [PACIENTE_1]: LUGAR_CIUDAD });
    laPrestadoraCubre([LUGAR_SANTA_FE]);

    const derivacion = await avisar();

    assert.equal(derivacion.telefono, '107');
    assert.equal(derivacion.motivo, MOTIVO_EMERGENCIA);
    assert.equal(jurisdiccionesPedidas(), 'in.(AR-C,AR)');
    // Si se reconoció al Paciente, no se mira dónde trabaja la Prestadora.
    assert.equal(llamadas.some((l) => l.clave === 'GET /rest/v1/zonas_cobertura'), false);
  });

  it('a la base va el identificador de verificación del teléfono, nunca el número', async () => {
    escribeElCliente({ [PACIENTE_1]: LUGAR_CIUDAD });

    await avisar();

    const cuenta = llamadas.find((l) => l.clave === 'GET /rest/v1/usuarios');
    assert.ok(cuenta.url.includes('telefono_comparable=eq.'), cuenta.url);
    assert.ok(cuenta.url.includes('rol=eq.cliente'), cuenta.url);
    assert.ok(cuenta.url.includes('desactivada_en=is.null'), cuenta.url);
    for (const llamada of llamadas) {
      const pedido = `${llamada.url} ${JSON.stringify(llamada.cuerpo)}`;
      assert.equal(pedido.includes('110000'), false, `${llamada.clave} llevó el número`);
    }
  });

  it('el Paciente en una provincia sin número cargado usa el del país, no el de la Prestadora', async () => {
    escribeElCliente({ [PACIENTE_1]: LUGAR_CORDOBA });
    laPrestadoraCubre([LUGAR_SANTA_FE]);

    const derivacion = await avisar();

    assert.equal(jurisdiccionesPedidas(), 'in.(AR-X,AR)');
    assert.equal(derivacion.telefono, '911');
  });

  it('sin reconocer a quien escribe, manda la provincia de la Prestadora', async () => {
    laPrestadoraCubre([LUGAR_SANTA_FE, LUGAR_ROSARIO]);

    const derivacion = await avisar();

    assert.equal(jurisdiccionesPedidas(), 'in.(AR-S,AR)');
    assert.equal(derivacion.telefono, '107');
  });

  it('sin el teléfono de quien escribe no se busca Paciente, y manda la provincia de la Prestadora', async () => {
    laPrestadoraCubre([LUGAR_SANTA_FE]);

    const derivacion = await avisarAlServicioDeEmergencias({ prestadoraId: PRESTADORA });

    assert.equal(llamadas.some((l) => l.clave === 'GET /rest/v1/usuarios'), false);
    assert.equal(derivacion.telefono, '107');
  });

  it('Pacientes en provincias distintas no eligen ninguna: pasa a la de la Prestadora', async () => {
    escribeElCliente({ [PACIENTE_1]: LUGAR_CIUDAD, [PACIENTE_2]: LUGAR_CORDOBA });
    laPrestadoraCubre([LUGAR_SANTA_FE]);

    const derivacion = await avisar();

    assert.equal(jurisdiccionesPedidas(), 'in.(AR-S,AR)');
    assert.equal(derivacion.telefono, '107');
  });

  it('un Paciente sin domicilio deja la duda abierta: pasa a la de la Prestadora', async () => {
    escribeElCliente({ [PACIENTE_1]: LUGAR_CIUDAD, [PACIENTE_2]: null });
    laPrestadoraCubre([LUGAR_SANTA_FE]);

    await avisar();

    assert.equal(jurisdiccionesPedidas(), 'in.(AR-S,AR)');
  });

  it('una Prestadora con zonas en dos provincias usa el número del país', async () => {
    laPrestadoraCubre([LUGAR_CIUDAD, LUGAR_SANTA_FE]);

    const derivacion = await avisar();

    assert.equal(jurisdiccionesPedidas(), 'eq.AR');
    assert.equal(derivacion.telefono, '911');
  });

  it('un lugar de la zona sin provincia conocida no deja adivinar: usa el número del país', async () => {
    laPrestadoraCubre([LUGAR_SANTA_FE, LUGAR_SIN_PROVINCIA]);

    const derivacion = await avisar();

    assert.equal(jurisdiccionesPedidas(), 'eq.AR');
    assert.equal(derivacion.telefono, '911');
  });

  it('si la base no contesta la provincia, falla cerrado y usa el número del país', async () => {
    escribeElCliente({ [PACIENTE_1]: LUGAR_CIUDAD });
    laPrestadoraCubre([LUGAR_SANTA_FE]);
    respuestas.delete('POST /rest/v1/rpc/provincias_de_los_lugares');

    const derivacion = await avisar();

    assert.equal(jurisdiccionesPedidas(), 'eq.AR');
    assert.equal(derivacion.telefono, '911');
  });

  it('sin número de la provincia ni del país no se inventa ninguno', async () => {
    laPrestadoraCubre([LUGAR_CORDOBA]);
    respuestas.set('GET /rest/v1/telefonos_de_emergencia', () => []);

    const derivacion = await avisar();

    assert.equal(derivacion.telefono, null);
    assert.equal(derivacion.motivo, MOTIVO_SIN_TELEFONO_DE_EMERGENCIA);
  });

  it('sin decir la clase es el de salud, y se puede pedir otra', async () => {
    assert.equal(await telefonoDeEmergencia(PRESTADORA), '911');
    assert.equal(await telefonoDeEmergencia(PRESTADORA, { clase: 'bomberos' }), '100');
    assert.equal(await telefonoDeEmergencia(PRESTADORA, { clase: 'policia' }), '999');
  });

  it('los tres de una vez: cada uno de la provincia o, si no tiene, del país, con una sola búsqueda', async () => {
    laPrestadoraCubre([LUGAR_CIUDAD]);

    assert.deepEqual(await telefonosDeEmergencia(PRESTADORA), { salud: '107', bomberos: '100', policia: '102' });

    for (const clave of ['GET /rest/v1/zonas_cobertura', 'GET /rest/v1/telefonos_de_emergencia']) {
      assert.equal(llamadas.filter((l) => l.clave === clave).length, 1, clave);
    }
  });

  it('los tres nulos sin Prestadora, y si la base no los contesta', async () => {
    const ninguno = { salud: null, bomberos: null, policia: null };
    assert.deepEqual(await telefonosDeEmergencia(null), ninguno);
    respuestas.delete('GET /rest/v1/telefonos_de_emergencia');
    assert.deepEqual(await telefonosDeEmergencia(PRESTADORA), ninguno);
  });

  it('todo se lee adentro de la Prestadora, con el rol del trabajo sin persona', async () => {
    escribeElCliente({ [PACIENTE_1]: LUGAR_CIUDAD, [PACIENTE_2]: LUGAR_CORDOBA });
    laPrestadoraCubre([LUGAR_SANTA_FE]);

    await avisar();

    for (const clave of [
      'GET /rest/v1/usuarios',
      'POST /rest/v1/rpc/domicilios_de_pacientes_en',
      'GET /rest/v1/zona_lugares',
      'POST /rest/v1/rpc/provincias_de_los_lugares',
    ]) {
      assert.ok(llamadas.some((l) => l.clave === clave), `tendría que haber pedido ${clave}`);
    }
    for (const llamada of llamadas) {
      assert.equal(llamada.credencial?.role, 'trabajo_sin_persona', `${llamada.clave} fue con otro rol`);
      assert.equal(llamada.credencial.prestadora_id, PRESTADORA, `${llamada.clave} fue fuera de la Prestadora`);
    }
    // Y cada consulta a una tabla nombra además la Prestadora: la segunda pared.
    for (const clave of [
      'GET /rest/v1/usuarios',
      'GET /rest/v1/personas_autorizadas',
      'GET /rest/v1/clientes',
      'GET /rest/v1/pacientes',
      'GET /rest/v1/zonas_cobertura',
      'GET /rest/v1/zona_lugares',
    ]) {
      const consulta = llamadas.find((l) => l.clave === clave);
      assert.ok(consulta?.url.includes(`prestadora_id=eq.${PRESTADORA}`), `${clave} no nombró la Prestadora`);
    }
  });
});

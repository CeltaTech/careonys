/**
 * Pruebas de la entrada de WhatsApp (pendiente #165).
 *
 * Lo que se prueba acá es lo que hacía falta y no estaba: que un evento que no se puede probar
 * auténtico se rechace con 401 **antes de escribir una sola fila**, que la Prestadora salga de
 * la dirección y nunca del cuerpo del pedido, y que el saludo inicial de Meta se conteste con
 * el token de esa Prestadora y no con una variable de entorno única para todo el producto.
 *
 * Cada prueba de rechazo está escrita para fallar si se saca la comprobación: si la firma
 * dejara de mirarse, el evento con firma cambiada contestaría 200 y escribiría, que es
 * exactamente lo que se afirma que no pasa.
 *
 * Se levanta el backend de verdad contra una base de mentira que contesta lo que cada prueba le
 * prepara.
 *
 *   npm test --prefix backend
 */
import { strict as assert } from 'node:assert';
import { after, afterEach, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';
import { quitarClaveDePrueba, respuestaDeSecretosDePrueba, PEDIDO_DE_LA_CLAVE, respuestaDeLaClaveDePrueba } from '../../__tests__/secretosDeTercerosDePrueba.js';

const PRESTADORA = '11111111-1111-1111-1111-111111111111';
const CONVERSACION = '22222222-2222-2222-2222-222222222222';
const MENSAJE = '33333333-3333-3333-3333-333333333333';
const APP_SECRET = 'un_secreto_de_aplicacion_de_mentira';
const TOKEN_DE_SALUDO = 'un-token-de-verificacion-de-mentira';
const NUMERO_CONFIGURADO = '5490000000001';

/** Qué contesta la base a cada `MÉTODO /ruta`. Cada prueba prepara lo suyo. */
const respuestas = new Map();
/** Todo lo que el backend le pidió a la base. */
let llamadas = [];
/** Lo que el backend dejó anotado del lado del servidor. */
let anotados = [];

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const ruta = new URL(req.url, 'http://interno').pathname;
    const clave = `${req.method} ${ruta}`;
    const cuerpo = crudo ? JSON.parse(crudo) : null;
    llamadas.push({ clave, url: req.url, credencial: req.headers.authorization, cuerpo });

    const preparada = respuestas.get(clave);
    // Al preparador se le pasa la dirección entera, no solo el cuerpo: hay dos consultas
    // distintas que caen en `GET /rest/v1/mensajes_whatsapp` —la que pregunta si ese mensaje ya
    // está anotado y la que trae el historial— y lo único que las distingue es el filtro.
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

// La respuesta automática no redacta nada: elige entre los textos que la Prestadora aprobó. Con
// el banco vacío —que es como nace— no hay ninguno que sirva, así que todo mensaje queda esperando
// a una persona. Es lo que se quiere acá: estas pruebas miran quién escribe en la base y con qué
// Prestadora, no qué se contesta. Qué contesta y qué no lo prueba
// `utils/__tests__/respuestaAutomaticaWhatsapp.test.js`.
delete process.env.ANTHROPIC_API_KEY;

// La variable de entorno vieja se deja puesta A PROPÓSITO: una de las pruebas comprueba que ya
// no sirva para nada, que es la mitad del pendiente que hablaba del token único global.
process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN = 'el-token-global-que-ya-no-vale';

// El import va después de dejar puestas las variables de entorno: la conexión a la base se arma
// en el momento en que se importa.
const { default: express } = await import('express');
await import('express-async-errors');
const { whatsappWebhookRouter } = await import('../whatsappWebhook.js');

// Se monta igual que en `server.js`: el router solo, sin `express.json()` delante. El router
// trae adentro su propio lector de cuerpo crudo.
const app = express();
// La Prestadora de la dirección del último aviso. Todo lo que la ruta le pidió a la base tiene que
// haber ido con la credencial del trabajo de esa Prestadora, y de ninguna otra: ni la llave maestra
// ni la de otra Prestadora. Se mira después de cada prueba, sobre todas sus llamadas.
let prestadoraDeLaDireccion = null;
app.use((req, _res, next) => {
  prestadoraDeLaDireccion = req.path.split('/').find((parte) => /^[0-9a-f-]{36}$/i.test(parte)) ?? null;
  next();
});
app.use('/api/whatsapp-webhook', whatsappWebhookRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/whatsapp-webhook`;

// Los rechazos se anotan del lado del servidor; acá se juntan en vez de imprimirse, para que la
// prueba pueda comprobar que quedaron anotados y para no ensuciar la salida.
const avisarDeVerdad = console.warn;
console.warn = (...partes) => anotados.push(partes.join(' '));

after(() => {
  console.warn = avisarDeVerdad;
  backend.close();
  baseFalsa.close();
});

const EVENTO = {
  entry: [
    {
      changes: [
        {
          value: {
            metadata: { phone_number_id: NUMERO_CONFIGURADO },
            messages: [{ id: 'wamid.DEMENTIRA1', from: '5490000000002', type: 'text', text: { body: 'Buenas, consulto por la guardia de mañana.' } }],
          },
        },
      ],
    },
  ],
};
// Con sangría y saltos de línea a propósito: si en el camino alguien rearmara el cuerpo a
// partir del objeto leído, los bytes cambiarían y la firma dejaría de dar.
const CRUDO = Buffer.from(JSON.stringify(EVENTO, null, 2), 'utf8');

function firmaDe(cuerpo, secreto = APP_SECRET) {
  return `sha256=${createHmac('sha256', secreto).update(cuerpo).digest('hex')}`;
}

async function avisar({ cuerpo = CRUDO, firma, tipoDeContenido = 'application/json', prestadora = PRESTADORA } = {}) {
  const respuesta = await fetch(`${DIRECCION}/${prestadora}`, {
    method: 'POST',
    headers: {
      'Content-Type': tipoDeContenido,
      ...(firma === null ? {} : { 'X-Hub-Signature-256': firma ?? firmaDe(cuerpo) }),
    },
    body: cuerpo,
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

async function saludar({ token = TOKEN_DE_SALUDO, modo = 'subscribe', prestadora = PRESTADORA } = {}) {
  const respuesta = await fetch(
    `${DIRECCION}/${prestadora}?hub.mode=${modo}&hub.verify_token=${encodeURIComponent(token)}&hub.challenge=1234567890`,
  );
  return { estado: respuesta.status, cuerpo: await respuesta.text() };
}

/** El backend contesta 200 y sigue trabajando después: lo que escribe en la base no está listo
 *  cuando vuelve la respuesta. Se espera a que pase lo que la prueba está por mirar, en vez de
 *  dormir un rato fijo y esperar que alcance. */
async function esperarA(condicion, { intentos = 200, cada = 10 } = {}) {
  for (let i = 0; i < intentos; i += 1) {
    if (condicion()) return true;
    await new Promise((listo) => setTimeout(listo, cada));
  }
  return false;
}

/** Para afirmar que algo **no** pasó hay que darle tiempo a pasar. Se espera a la última señal
 *  que sí se espera ver y después se deja correr un momento más: si el trabajo siguiera, la
 *  escritura caería adentro de esa ventana y la prueba fallaría, que es lo que se quiere. */
async function dejarTerminar() {
  await new Promise((listo) => setTimeout(listo, 100));
}

/** El backend contesta 200 y recién después sigue trabajando, así que cuando una prueba termina
 *  puede quedar trabajo suyo en el aire. Sin esperarlo, esas escrituras caen adentro de la prueba
 *  siguiente —que ya limpió la lista— y aparecen como filas escritas por un evento que en realidad
 *  se rechazó: la prueba acusa un defecto que está en la prueba anterior, no en el backend. Se
 *  espera a que la base de mentira deje de recibir pedidos. */
async function esperarQuietud({ quieto = 80, tope = 5000 } = {}) {
  const arranque = Date.now();
  let cuantas = -1;
  while (Date.now() - arranque < tope) {
    if (llamadas.length === cuantas) return;
    cuantas = llamadas.length;
    await new Promise((listo) => setTimeout(listo, quieto));
  }
}

/** La base con todo cargado: configuración de WhatsApp de la Prestadora, secreto de la
 *  aplicación, token del saludo y ningún mensaje anotado todavía. */
// Las funciones contratadas de la Prestadora de prueba: todas las que tocan estas rutas.
// Esta prueba contesta `funciones_habilitadas` desde su propia base, y no la de `entradaDePrueba.js`.
globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;

const FUNCIONES_ENCENDIDAS = {
  [claveDeFuncion('whatsapp.habilitado')]: true,
  [claveDeFuncion('whatsapp.respuesta_con_ia')]: true,
};

beforeEach(() => {
  llamadas = [];
  anotados = [];
  respuestas.clear();
  respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => ({ ...FUNCIONES_ENCENDIDAS }));
  respuestas.set('GET /rest/v1/configuracion_whatsapp_prestadora', () => [
    { phone_number_id: NUMERO_CONFIGURADO },
  ]);
  // Los dos secretos, cifrados con la clave de esta Prestadora como los guarda la base.
  respuestas.set(PEDIDO_DE_LA_CLAVE, () => respuestaDeLaClaveDePrueba(PRESTADORA));
  respuestas.set(
    'GET /rest/v1/secretos_de_terceros',
    respuestaDeSecretosDePrueba(PRESTADORA, { whatsapp_app_secret: APP_SECRET, whatsapp_verify_token: TOKEN_DE_SALUDO })
  );
  respuestas.set('GET /rest/v1/mensajes_whatsapp', () => []);
  respuestas.set('GET /rest/v1/conversaciones_whatsapp', () => []);
  respuestas.set('GET /rest/v1/configuracion_respuesta_automatica_whatsapp', () => [{ horas_sin_mensajes_para_terminar: 24 }]);
  respuestas.set('POST /rest/v1/conversaciones_whatsapp', () => [{ id: CONVERSACION, requiere_atencion_coordinador: false }]);
  respuestas.set('POST /rest/v1/mensajes_whatsapp', () => [{ id: MENSAJE }]);
  respuestas.set('PATCH /rest/v1/conversaciones_whatsapp', () => []);
  // La lista de palabras cargada y el banco de respuestas vacío: ningún texto aprobado que
  // mandar, así que el mensaje se deriva y queda anotado que se derivó por eso.
  respuestas.set('GET /rest/v1/terminos_de_salud_y_emergencia', () => [
    { termino: 'dolor', motivo: 'salud' },
    { termino: 'no respira', motivo: 'emergencia' },
  ]);
  respuestas.set('GET /rest/v1/terminos_para_pedir_una_persona', () => [{ termino: 'hablar con una persona' }]);
  respuestas.set('GET /rest/v1/respuestas_preparadas_whatsapp', () => []);
  respuestas.set('POST /rest/v1/auditoria_respuesta_automatica_whatsapp', () => []);
});

// Ninguna prueba le deja trabajo en el aire a la que sigue.
afterEach(esperarQuietud);

afterEach(() => {
  for (const { clave, credencial } of llamadas) {
    const reclamos = credencial
      ? JSON.parse(Buffer.from(credencial.replace('Bearer ', '').split('.')[1], 'base64url').toString())
      : {};
    assert.equal(reclamos.role, 'trabajo_sin_persona', `${clave} no entró con la credencial del trabajo`);
    assert.equal(reclamos.prestadora_id, prestadoraDeLaDireccion, `${clave} entró con la credencial de otra Prestadora`);
  }
});

/** Lo que el backend escribió en la base. Las llamadas a funciones (`/rpc/`) quedan afuera. */
function escrituras() {
  return llamadas.filter((l) => (l.clave.startsWith('POST ') || l.clave.startsWith('PATCH ')) && !l.clave.includes('/rpc/'));
}

function secretosLeidos() {
  return llamadas.filter((l) => l.clave === 'GET /rest/v1/secretos_de_terceros');
}

describe('el pedido de WhatsApp auténtico', () => {
  it('se acepta, anota el mensaje y deja la conversación esperando al Coordinador', async () => {
    const { estado, cuerpo } = await avisar();
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, { ok: true });

    await esperarA(() => escrituras().some((l) => l.clave.startsWith('PATCH ')));

    const entrante = escrituras().find((l) => l.clave === 'POST /rest/v1/mensajes_whatsapp' && l.cuerpo.direccion === 'entrante');
    assert.equal(entrante.cuerpo.prestadora_id, PRESTADORA);
    assert.equal(entrante.cuerpo.meta_message_id, 'wamid.DEMENTIRA1');

    const conversacion = escrituras().find((l) => l.clave === 'PATCH /rest/v1/conversaciones_whatsapp');
    assert.equal(conversacion.cuerpo.requiere_atencion_coordinador, true);
  });

  it('sin ninguna respuesta aprobada no sale ningún mensaje, y queda anotado por qué', async () => {
    // El banco nace vacío. Que no haya nada aprobado no puede terminar en un texto improvisado:
    // termina en una persona. Si algún día se colara una redacción automática, acá aparecería un
    // mensaje saliente y esta prueba se pondría en rojo.
    await avisar();
    await esperarA(() =>
      escrituras().some((l) => l.clave === 'POST /rest/v1/auditoria_respuesta_automatica_whatsapp'),
    );
    await dejarTerminar();

    const saliente = escrituras().find(
      (l) => l.clave === 'POST /rest/v1/mensajes_whatsapp' && l.cuerpo.direccion === 'saliente',
    );
    assert.equal(saliente, undefined);

    const anotacion = escrituras().find(
      (l) => l.clave === 'POST /rest/v1/auditoria_respuesta_automatica_whatsapp',
    );
    assert.equal(anotacion.cuerpo.resultado, 'derivada_a_una_persona');
    assert.equal(anotacion.cuerpo.motivo, 'sin_respuesta_aprobada');
  });

  it('con la conversación esperando a una persona, el bot no contesta aunque tenga con qué', async () => {
    // Hay una respuesta aprobada que coincide con el mensaje, así que sin el corte saldría sola.
    respuestas.set('POST /rest/v1/conversaciones_whatsapp', () => [{ id: CONVERSACION, requiere_atencion_coordinador: true }]);
    respuestas.set('GET /rest/v1/respuestas_preparadas_whatsapp', () => [
      {
        id: '44444444-4444-4444-4444-444444444444',
        nombre_interno: 'guardia',
        terminos: ['guardia'],
        i18n: { 'es-AR': 'Texto aprobado.', en: 'Approved text.', 'pt-BR': 'Texto aprovado.' },
        toca_salud: false,
        aprobada_at: '2026-09-01T10:00:00.000Z',
        activa: true,
      },
    ]);
    respuestas.set('GET /rest/v1/prestadoras', () => [{ idioma: 'es-AR', pais: 'AR' }]);

    await avisar();
    await esperarA(() =>
      escrituras().some((l) => l.clave === 'POST /rest/v1/auditoria_respuesta_automatica_whatsapp'),
    );
    await dejarTerminar();

    const saliente = escrituras().find(
      (l) => l.clave === 'POST /rest/v1/mensajes_whatsapp' && l.cuerpo.direccion === 'saliente',
    );
    assert.equal(saliente, undefined);

    const anotacion = escrituras().find((l) => l.clave === 'POST /rest/v1/auditoria_respuesta_automatica_whatsapp');
    assert.equal(anotacion.cuerpo.motivo, 'la_atiende_una_persona');
  });

  describe('después de que contestó una persona', () => {
    const hace = (horas) => new Date(Date.now() - horas * 60 * 60 * 1000).toISOString();

    // Hay una respuesta aprobada que coincide con el mensaje, así que sin el corte saldría sola.
    beforeEach(() => {
      respuestas.set('GET /rest/v1/respuestas_preparadas_whatsapp', () => [
        {
          id: '44444444-4444-4444-4444-444444444444',
          nombre_interno: 'guardia',
          terminos: ['guardia'],
          i18n: { 'es-AR': 'Texto aprobado.', en: 'Approved text.', 'pt-BR': 'Texto aprovado.' },
          toca_salud: false,
          aprobada_at: '2026-09-01T10:00:00.000Z',
          activa: true,
        },
      ]);
      respuestas.set('GET /rest/v1/prestadoras', () => [{ idioma: 'es-AR', pais: 'AR' }]);
    });

    async function esperarLaAnotacion() {
      await esperarA(() =>
        escrituras().some((l) => l.clave === 'POST /rest/v1/auditoria_respuesta_automatica_whatsapp'),
      );
      await dejarTerminar();
      return escrituras().find((l) => l.clave === 'POST /rest/v1/auditoria_respuesta_automatica_whatsapp');
    }

    const saliente = () =>
      escrituras().find((l) => l.clave === 'POST /rest/v1/mensajes_whatsapp' && l.cuerpo.direccion === 'saliente');

    it('el bot no contesta mientras no pasan las horas sin mensajes', async () => {
      respuestas.set('GET /rest/v1/conversaciones_whatsapp', () => [
        { ultimo_mensaje_at: hace(2), atendida_por_una_persona_at: hace(2) },
      ]);

      await avisar();
      const anotacion = await esperarLaAnotacion();

      assert.equal(saliente(), undefined);
      assert.equal(anotacion.cuerpo.motivo, 'la_atiende_una_persona');
      const conversacion = escrituras().find((l) => l.clave === 'POST /rest/v1/conversaciones_whatsapp');
      assert.equal('atendida_por_una_persona_at' in conversacion.cuerpo, false);
    });

    it('pasadas las horas la conversación se da por terminada y el bot vuelve a contestar', async () => {
      respuestas.set('GET /rest/v1/conversaciones_whatsapp', () => [
        { ultimo_mensaje_at: hace(25), atendida_por_una_persona_at: hace(26) },
      ]);

      await avisar();
      const anotacion = await esperarLaAnotacion();

      assert.notEqual(anotacion.cuerpo.motivo, 'la_atiende_una_persona');
      assert.equal(saliente().cuerpo.texto, 'Texto aprobado.');
      const conversacion = escrituras().find((l) => l.clave === 'POST /rest/v1/conversaciones_whatsapp');
      assert.equal(conversacion.cuerpo.atendida_por_una_persona_at, null);
    });

    it('sin la configuración de horas el bot no se mete', async () => {
      respuestas.set('GET /rest/v1/conversaciones_whatsapp', () => [
        { ultimo_mensaje_at: hace(500), atendida_por_una_persona_at: hace(500) },
      ]);
      respuestas.set('GET /rest/v1/configuracion_respuesta_automatica_whatsapp', () => []);

      await avisar();
      const anotacion = await esperarLaAnotacion();

      assert.equal(saliente(), undefined);
      assert.equal(anotacion.cuerpo.motivo, 'la_atiende_una_persona');
    });
  });

  it('la Prestadora sale de la dirección, no del cuerpo del pedido', async () => {
    await avisar();
    const busqueda = llamadas.find((l) => l.clave === 'GET /rest/v1/configuracion_whatsapp_prestadora');
    assert.ok(busqueda.url.includes(`prestadora_id=eq.${PRESTADORA}`));
    // Esta es la parte del defecto: antes la Prestadora se averiguaba buscando por el
    // `phone_number_id` que venía adentro del cuerpo, o sea que la elegía quien llamaba.
    assert.equal(busqueda.url.includes('phone_number_id=eq.'), false);
  });

  it('todo lo que se escribe queda contra la Prestadora de la dirección', async () => {
    await avisar();
    await esperarA(() => escrituras().some((l) => l.clave.startsWith('PATCH ')));
    for (const escritura of escrituras()) {
      if (escritura.cuerpo && 'prestadora_id' in escritura.cuerpo) {
        assert.equal(escritura.cuerpo.prestadora_id, PRESTADORA);
      }
    }
  });
});

describe('el pedido que no se puede probar auténtico', () => {
  it('con la firma cambiada se rechaza con 401 y no toca ninguna fila', async () => {
    const { estado } = await avisar({ firma: `sha256=${'a'.repeat(64)}` });
    assert.equal(estado, 401);
    await dejarTerminar();
    assert.equal(escrituras().length, 0);
  });

  it('firmado con otro secreto se rechaza con 401 y no toca ninguna fila', async () => {
    const { estado } = await avisar({ firma: firmaDe(CRUDO, 'otro_secreto_cualquiera') });
    assert.equal(estado, 401);
    await dejarTerminar();
    assert.equal(escrituras().length, 0);
  });

  it('sin cabecera de firma se rechaza con 401', async () => {
    const { estado } = await avisar({ firma: null });
    assert.equal(estado, 401);
    await dejarTerminar();
    assert.equal(escrituras().length, 0);
  });

  it('con una cabecera que no se entiende se rechaza con 401', async () => {
    const { estado } = await avisar({ firma: 'sha1=loquesea' });
    assert.equal(estado, 401);
    await dejarTerminar();
    assert.equal(escrituras().length, 0);
  });

  it('sin secreto de la aplicación guardado se rechaza con 401', async () => {
    respuestas.set('GET /rest/v1/secretos_de_terceros', () => null);
    const { estado } = await avisar();
    assert.equal(estado, 401);
    await dejarTerminar();
    assert.equal(escrituras().length, 0);
  });

  it('sin la clave de la Prestadora el secreto no se descifra: se rechaza con 401', async () => {
    const fila = respuestaDeSecretosDePrueba(PRESTADORA, { whatsapp_app_secret: APP_SECRET })();
    respuestas.set('GET /rest/v1/secretos_de_terceros', () => fila);
    quitarClaveDePrueba(PRESTADORA);
    const { estado } = await avisar();
    assert.equal(estado, 401);
    await dejarTerminar();
    assert.equal(escrituras().length, 0);
  });

  it('sin configuración de WhatsApp se corta antes de leer ningún secreto', async () => {
    respuestas.set('GET /rest/v1/configuracion_whatsapp_prestadora', () => []);
    const { estado } = await avisar();
    assert.equal(estado, 401);
    await dejarTerminar();
    assert.equal(secretosLeidos().length, 0);
    assert.equal(escrituras().length, 0);
  });

  it('con una Prestadora que no tiene forma de identificador no se llega ni a mirar la base', async () => {
    const { estado } = await avisar({ prestadora: 'la-prestadora-que-yo-diga' });
    assert.equal(estado, 401);
    await dejarTerminar();
    assert.equal(llamadas.length, 0);
  });

  it('el motivo queda anotado del lado del servidor, y no viaja en la respuesta', async () => {
    const { cuerpo } = await avisar({ firma: null });
    assert.equal(cuerpo.error, 'Aviso no autenticado');
    assert.ok(anotados.some((linea) => linea.includes('cabecera_de_firma_ausente')));
  });
});

describe('el cuerpo crudo del aviso', () => {
  it('llega tal cual se mandó: la firma se calcula sobre esos bytes y coincide', async () => {
    assert.ok(CRUDO.includes('\n'));
    const { estado } = await avisar({ cuerpo: CRUDO });
    assert.equal(estado, 200);
  });

  it('con un tipo de contenido que no es JSON no hay cuerpo crudo, y se rechaza', async () => {
    const { estado } = await avisar({ tipoDeContenido: 'text/plain' });
    assert.equal(estado, 401);
    await dejarTerminar();
    assert.equal(escrituras().length, 0);
  });

  it('un cuerpo firmado pero ilegible se rechaza con 400 sin escribir nada', async () => {
    const basura = Buffer.from('esto no es json', 'utf8');
    const { estado } = await avisar({ cuerpo: basura });
    assert.equal(estado, 400);
    await dejarTerminar();
    assert.equal(escrituras().length, 0);
  });

  it('en server.js el router va montado ANTES del lector de JSON general', () => {
    // Esta es la parte que se rompe en silencio: si algún día alguien mueve esta línea al montón
    // de las demás rutas, `express.json()` se queda con el pedido primero, la ruta nunca vuelve
    // a ver los bytes originales y TODOS los eventos —también los auténticos— pasan a
    // rechazarse. No hay forma de probarlo levantando el servidor de verdad (arranca sus
    // procesos periódicos y se queda escuchando), así que se comprueba el orden escrito.
    const servidor = readFileSync(new URL('../../server.js', import.meta.url), 'utf8');
    const montaje = servidor.indexOf("app.use('/api/whatsapp-webhook'");
    const lectorJson = servidor.indexOf('app.use(express.json())');
    assert.ok(montaje > 0, 'el router de WhatsApp tiene que estar montado en server.js');
    assert.ok(lectorJson > 0, 'el lector de JSON general tiene que estar en server.js');
    assert.ok(montaje < lectorJson, 'el router de WhatsApp va antes del express.json() general');
  });
});

describe('el saludo inicial con el que Meta conecta la dirección', () => {
  it('con el token de esa Prestadora devuelve el desafío', async () => {
    const { estado, cuerpo } = await saludar();
    assert.equal(estado, 200);
    assert.equal(cuerpo, '1234567890');
  });

  it('el token se lee cifrado de esa Prestadora, y se pide por su identificador', async () => {
    await saludar();
    const lectura = llamadas.find((l) => l.clave === 'GET /rest/v1/secretos_de_terceros');
    const filtros = new URL(lectura.url, 'http://interno').searchParams;
    assert.equal(filtros.get('prestadora_id'), `eq.${PRESTADORA}`);
    assert.equal(filtros.get('uso'), 'eq.whatsapp_verify_token');
  });

  it('con otro token se rechaza con 403', async () => {
    const { estado } = await saludar({ token: 'cualquier-otra-cosa' });
    assert.equal(estado, 403);
  });

  it('sin token guardado para esa Prestadora se rechaza con 403', async () => {
    respuestas.set('GET /rest/v1/secretos_de_terceros', () => null);
    const { estado } = await saludar();
    assert.equal(estado, 403);
    assert.ok(anotados.some((linea) => linea.includes('token_de_verificacion_no_guardado')));
  });

  it('el token único global de la variable de entorno ya no sirve', async () => {
    // La mitad del pendiente #165: antes este texto abría la puerta de CUALQUIER Prestadora,
    // porque era uno solo para todo el producto. Si alguien lo vuelve a leer de ahí, esta
    // prueba pasa a contestar 200 y falla.
    const { estado } = await saludar({ token: process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN });
    assert.equal(estado, 403);
  });

  it('con una Prestadora que no tiene forma de identificador no se llega ni a mirar la base', async () => {
    const { estado } = await saludar({ prestadora: 'la-prestadora-que-yo-diga' });
    assert.equal(estado, 403);
    assert.equal(llamadas.length, 0);
  });
});

describe('el aviso auténtico que no corresponde atender', () => {
  it('el mismo mensaje mandado dos veces se anota una sola', async () => {
    // La firma de Meta no lleva instante adentro, así que un evento auténtico copiado sigue
    // dando firma buena. Lo que corta el reenvío es el identificador del mensaje.
    respuestas.set('GET /rest/v1/mensajes_whatsapp', ({ url }) =>
      url.includes('meta_message_id=eq.') ? [{ id: MENSAJE }] : [],
    );
    const { estado } = await avisar();
    assert.equal(estado, 200);

    await esperarA(() => llamadas.some((l) => l.clave === 'GET /rest/v1/mensajes_whatsapp'));
    await dejarTerminar();
    assert.equal(escrituras().length, 0);
  });

  it('un aviso de un número que no es el configurado no se procesa', async () => {
    const otroNumero = {
      entry: [
        {
          changes: [
            {
              value: {
                metadata: { phone_number_id: '5490000000999' },
                messages: [{ id: 'wamid.DEMENTIRA2', from: '5490000000002', type: 'text', text: { body: 'Hola.' } }],
              },
            },
          ],
        },
      ],
    };
    const cuerpo = Buffer.from(JSON.stringify(otroNumero), 'utf8');
    const { estado } = await avisar({ cuerpo });
    assert.equal(estado, 200);

    await esperarA(() => anotados.some((linea) => linea.includes('no es el configurado')));
    await dejarTerminar();
    assert.equal(escrituras().length, 0);
  });
});

/* Por esta misma puerta entra el resultado de la revisión de una plantilla. Hasta que esto
   existió, «aprobada» y «rechazada» sólo cambiaban si alguien los escribía a mano en el Panel: la
   plantilla podía estar aprobada hace una semana y el producto seguirla mostrando como esperando,
   o al revés. */
describe('el aviso de Meta sobre una plantilla', () => {
  /** El evento tal como lo manda Meta cuando termina de revisar. */
  function eventoDePlantilla(valor) {
    return Buffer.from(
      JSON.stringify({
        entry: [{ changes: [{ field: 'message_template_status_update', value: valor }] }],
      }),
      'utf8',
    );
  }

  /** Lo que se le escribió a la plantilla, si se le escribió algo. */
  function guardado() {
    return escrituras().find((l) => l.clave === 'PATCH /rest/v1/plantillas_whatsapp');
  }

  beforeEach(() => {
    respuestas.set('PATCH /rest/v1/plantillas_whatsapp', () => []);
  });

  it('la aprobación queda guardada, y sobre la plantilla de esa Prestadora', async () => {
    const { estado } = await avisar({
      cuerpo: eventoDePlantilla({ event: 'APPROVED', message_template_id: 900000000000009, reason: 'NONE' }),
    });
    assert.equal(estado, 200);

    await esperarA(() => Boolean(guardado()));
    assert.equal(guardado().cuerpo.estado, 'aprobada');
    assert.equal(guardado().cuerpo.motivo_rechazo, null);
    // La Prestadora es la de la dirección, y va en el filtro: el identificador que viene adentro
    // del evento no puede elegir la fila de otra.
    assert.ok(guardado().url.includes(`prestadora_id=eq.${PRESTADORA}`), guardado().url);
    assert.ok(guardado().url.includes('meta_template_id=eq.900000000000009'), guardado().url);
  });

  it('el rechazo guarda además lo que Meta objetó, que es lo que hay que corregir', async () => {
    await avisar({
      cuerpo: eventoDePlantilla({
        event: 'REJECTED',
        message_template_id: 900000000000009,
        reason: 'INVALID_FORMAT',
      }),
    });

    await esperarA(() => Boolean(guardado()));
    assert.equal(guardado().cuerpo.estado, 'rechazada');
    assert.equal(guardado().cuerpo.motivo_rechazo, 'REJECTED: INVALID_FORMAT');
  });

  it('una plantilla que Meta pausó no se sigue mostrando como que va a salir', async () => {
    await avisar({
      cuerpo: eventoDePlantilla({ event: 'PAUSED', message_template_id: 900000000000009 }),
    });

    await esperarA(() => Boolean(guardado()));
    assert.equal(guardado().cuerpo.estado, 'rechazada');
    assert.equal(guardado().cuerpo.motivo_rechazo, 'PAUSED');
  });

  it('un aviso sin identificador de plantilla no escribe nada', async () => {
    const { estado } = await avisar({ cuerpo: eventoDePlantilla({ event: 'APPROVED' }) });
    assert.equal(estado, 200);

    await dejarTerminar();
    assert.equal(escrituras().length, 0);
  });

  it('un aviso de plantilla sin firma se rechaza antes de escribir nada', async () => {
    const { estado } = await avisar({
      cuerpo: eventoDePlantilla({ event: 'APPROVED', message_template_id: 900000000000009 }),
      firma: null,
    });
    assert.equal(estado, 401);

    await dejarTerminar();
    assert.equal(escrituras().length, 0);
  });
});

describe('sin WhatsApp contratado', () => {
  it('el aviso auténtico se contesta 200 y no se procesa, para que Meta no lo reintente', async () => {
    respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => ({}));
    const { estado, cuerpo } = await avisar();
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, { ok: true });
    await dejarTerminar();
    assert.equal(escrituras().length, 0);
  });

  it('el aviso sin firma válida sigue contestando 401, sin decir qué está contratado', async () => {
    respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => ({}));
    const { estado } = await avisar({ firma: firmaDe(CRUDO, 'otro_secreto') });
    assert.equal(estado, 401);
  });

  it('el saludo se rechaza igual que con un token equivocado', async () => {
    respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => ({}));
    const { estado } = await saludar();
    assert.equal(estado, 403);
  });
});

describe('sin la respuesta automática contratada', () => {
  it('el mensaje se anota y va a una persona, sin respuesta automática', async () => {
    respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => ({ [claveDeFuncion('whatsapp.habilitado')]: true }));
    await avisar();
    await esperarA(() => escrituras().some((l) => l.clave === 'PATCH /rest/v1/conversaciones_whatsapp'));
    await dejarTerminar();
    const conversacion = escrituras().find((l) => l.clave === 'PATCH /rest/v1/conversaciones_whatsapp');
    assert.equal(conversacion.cuerpo.requiere_atencion_coordinador, true);
    assert.equal(escrituras().some((l) => l.clave === 'POST /rest/v1/auditoria_respuesta_automatica_whatsapp'), false);
    assert.equal(escrituras().some((l) => l.clave === 'POST /rest/v1/mensajes_whatsapp' && l.cuerpo.direccion === 'saliente'), false);
  });
});

describe('un mensaje de emergencia', () => {
  const EMERGENCIA = '44444444-4444-4444-4444-444444444444';
  const TABLA = '/rest/v1/emergencias_por_whatsapp';
  const crudo = Buffer.from(JSON.stringify(EVENTO).replace('Buenas, consulto por la guardia de mañana.', 'Mi papá no respira'), 'utf8');
  const auditoria = () => escrituras().find((l) => l.clave === 'POST /rest/v1/auditoria_respuesta_automatica_whatsapp');

  beforeEach(() => {
    respuestas.set(`POST ${TABLA}`, () => [{ id: EMERGENCIA }]);
    respuestas.set(`PATCH ${TABLA}`, () => []);
  });

  it('abre la alarma sin lo que escribió ni su teléfono', async () => {
    await avisar({ cuerpo: crudo });
    await esperarA(auditoria);
    const alta = escrituras().find((l) => l.clave === `POST ${TABLA}`);
    assert.equal(alta.cuerpo.prestadora_id, PRESTADORA);
    assert.equal(alta.cuerpo.conversacion_id, CONVERSACION);
    assert.equal(JSON.stringify(alta.cuerpo).includes('respira'), false);
    assert.equal(JSON.stringify(alta.cuerpo).includes('5490000000002'), false);
  });

  it('si no salió ningún mensaje, no queda anotado que se avisó, y la alarma vuelve a intentarlo', async () => {
    await avisar({ cuerpo: crudo });
    await esperarA(auditoria);
    assert.equal(auditoria().cuerpo.resultado, 'derivada_a_una_persona');
    assert.equal(auditoria().cuerpo.motivo, 'envio_fallido');
    const deshecho = escrituras().find((l) => l.clave === `PATCH ${TABLA}`);
    assert.equal(deshecho.cuerpo.ultima_notificacion_at, null);
    assert.equal(deshecho.cuerpo.veces_notificado, 0);
  });

  it('la conversación pasa igual a una persona', async () => {
    await avisar({ cuerpo: crudo });
    await esperarA(auditoria);
    const cambio = escrituras().find((l) => l.clave === 'PATCH /rest/v1/conversaciones_whatsapp' && l.cuerpo.requiere_atencion_coordinador);
    assert.ok(cambio);
  });
});

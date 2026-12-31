/**
 * La emergencia que llega por WhatsApp: a quién se le avisa y qué queda anotado.
 *
 *   npm test --prefix backend
 *
 * Lo que tiene que sostenerse: se avisa al Coordinador de los Servicios de quien escribe; se
 * contesta que salió sólo si algún mensaje salió; y un aviso que no salió no queda anotado, así que
 * la vuelta siguiente lo repite. Datos inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const EMERGENCIA = '11111111-1111-4111-8111-111111111111';
const COORDINADORA = '22222222-2222-4222-8222-222222222222';
const CONVERSACION = '33333333-3333-4333-8333-333333333333';
const CLIENTE = '44444444-4444-4444-8444-444444444444';
const AHORA = new Date('2026-11-08T10:05:00.000Z');

/** Qué contesta la base a cada `MÉTODO /ruta`. Sin preparar, vacío. */
const respuestas = new Map();
let llamadas = [];

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const direccion = new URL(req.url, 'http://interno');
    const clave = `${req.method} ${direccion.pathname}`;
    llamadas.push({ clave, filtros: direccion.searchParams, cuerpo: crudo ? JSON.parse(crudo) : null });

    const preparada = respuestas.get(clave);
    const valor = typeof preparada === 'function' ? preparada(direccion.searchParams) : (preparada ?? []);
    // `{ estado, cuerpo }` es una respuesta con error; cualquier otra cosa, filas.
    const estado = valor?.estado ?? 200;
    const cuerpo = valor?.estado ? valor.cuerpo : valor;

    const unoSolo = (req.headers.accept || '').includes('vnd.pgrst.object+json');
    res.writeHead(estado, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(unoSolo && Array.isArray(cuerpo) ? cuerpo[0] ?? null : cuerpo));
  });
});

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;
prepararCredencialDePrueba();

// El despachante de correo, de mentira: rechaza todo, como con el cupo diario agotado.
process.env.RESEND_API_KEY = 'clave-de-prueba';
process.env.REMITENTE_AVISOS = 'avisos@ejemplo.test';
const fetchDeVerdad = globalThis.fetch;
globalThis.fetch = (url, opciones) => {
  if (String(url).startsWith('https://api.resend.com/')) {
    return Promise.resolve(new Response(JSON.stringify({ name: 'daily_quota_exceeded' }), { status: 429 }));
  }
  return fetchDeVerdad(url, opciones);
};

// El servicio de avisos al teléfono, de mentira: anota lo que se le manda.
const { default: webpush } = await import('web-push');
const vapid = webpush.generateVAPIDKeys();
process.env.VAPID_PUBLIC_KEY = vapid.publicKey;
process.env.VAPID_PRIVATE_KEY = vapid.privateKey;
let avisosAlTelefono = [];
webpush.sendNotification = async (suscripcion, payload) => {
  avisosAlTelefono.push({ endpoint: suscripcion.endpoint, datos: JSON.parse(payload) });
};

// Después de las variables de entorno: la conexión se arma al importar.
const { adentro, PRESTADORA_DE_PRUEBA } = await import('../../__tests__/adentroDeUnaPrestadora.js');
const emergencias = await import('../emergenciaPorWhatsapp.js');
const abrir = adentro(emergencias.abrirEmergenciaPorWhatsapp);
const revisar = adentro(emergencias.revisarEmergenciasPorWhatsapp);

const errorDeVerdad = console.error;
console.error = () => {};

after(() => {
  console.error = errorDeVerdad;
  globalThis.fetch = fetchDeVerdad;
  baseFalsa.close();
});

const TABLA = '/rest/v1/emergencias_por_whatsapp';
const pedidos = (clave) => llamadas.filter((l) => l.clave === clave);
const conTelefonoDeAvisos = () => respuestas.set('GET /rest/v1/push_subscriptions', (filtros) =>
  (filtros.get('usuario_id') === `eq.${COORDINADORA}`
    ? [{ id: 'sus-1', endpoint: 'https://avisos.ejemplo.test/aparato-1', p256dh: 'p', auth: 'a' }]
    : []));

beforeEach(() => {
  respuestas.clear();
  llamadas = [];
  avisosAlTelefono = [];
  respuestas.set(`POST ${TABLA}`, [{ id: EMERGENCIA }]);
});

describe('al llegar el mensaje', () => {
  const abrirla = () => abrir({
    prestadoraId: PRESTADORA_DE_PRUEBA,
    conversacionId: CONVERSACION,
    telefonoDeQuienEscribe: '5491150000002',
    ahora: AHORA,
  });

  beforeEach(() => {
    respuestas.set('GET /rest/v1/usuarios', (filtros) => (filtros.get('rol') === 'eq.cliente' ? [{ id: 'cuenta-1' }] : []));
    respuestas.set('GET /rest/v1/clientes', [{ id: CLIENTE }]);
    respuestas.set('GET /rest/v1/servicios', [{ coordinador_id: COORDINADORA }, { coordinador_id: COORDINADORA }]);
  });

  it('le llega al Coordinador de los Servicios de quien escribe, y al tocarlo abre la conversación', async () => {
    conTelefonoDeAvisos();
    const aviso = await abrirla();
    assert.equal(aviso.salio, true);
    assert.equal(pedidos(`POST ${TABLA}`)[0].cuerpo.coordinador_id, COORDINADORA);
    assert.equal(avisosAlTelefono.length, 1);
    assert.equal(avisosAlTelefono[0].datos.url, `/comunicacion?conversacion=whatsapp%3A${CONVERSACION}`);
    assert.equal(JSON.stringify(avisosAlTelefono[0].datos).includes('5491150000002'), false);
    assert.equal(pedidos(`PATCH ${TABLA}`).length, 0);
  });

  it('con dos Coordinadores distintos no elige ninguno', async () => {
    respuestas.set('GET /rest/v1/servicios', [{ coordinador_id: COORDINADORA }, { coordinador_id: EMERGENCIA }]);
    await abrirla();
    assert.equal(pedidos(`POST ${TABLA}`)[0].cuerpo.coordinador_id, null);
  });

  it('si no salió por ningún canal, contesta que no salió y deshace la anotación', async () => {
    const aviso = await abrirla();
    assert.equal(aviso.salio, false);
    assert.deepEqual(pedidos(`PATCH ${TABLA}`)[0].cuerpo, { ultima_notificacion_at: null, veces_notificado: 0 });
  });

  it('con una emergencia ya abierta en esa conversación, no abre otra ni avisa dos veces', async () => {
    conTelefonoDeAvisos();
    respuestas.set(`POST ${TABLA}`, { estado: 409, cuerpo: { code: '23505', message: 'duplicate key' } });
    const aviso = await abrirla();
    assert.equal(aviso.yaEstabaAbierta, true);
    assert.equal(aviso.salio, false);
    assert.equal(avisosAlTelefono.length, 0);
  });
});

describe('la vuelta de cada minuto', () => {
  const config = { prestadora_id: PRESTADORA_DE_PRUEBA, situaciones: [] };
  const fila = {
    id: EMERGENCIA,
    conversacion_id: CONVERSACION,
    coordinador_id: COORDINADORA,
    reportado_at: '2026-11-08T09:00:00.000Z',
    ultima_notificacion_at: '2026-11-08T09:00:00.000Z',
    veces_notificado: 1,
    conversacion: { telefono: '5491150000002' },
  };
  const unaVuelta = () => revisar(config, AHORA, 'es-AR', { minutos: 30 });

  beforeEach(() => {
    respuestas.set(`GET ${TABLA}`, [fila]);
    respuestas.set(`PATCH ${TABLA}`, [{ id: EMERGENCIA }]);
  });

  it('repite el aviso y lo anota', async () => {
    conTelefonoDeAvisos();
    await unaVuelta();
    assert.equal(avisosAlTelefono.length, 1);
    assert.equal(pedidos(`PATCH ${TABLA}`).length, 1);
    assert.equal(pedidos(`PATCH ${TABLA}`)[0].cuerpo.veces_notificado, 2);
  });

  it('si no salió, la anotación vuelve a como estaba', async () => {
    await unaVuelta();
    assert.deepEqual(pedidos(`PATCH ${TABLA}`)[1].cuerpo, {
      ultima_notificacion_at: fila.ultima_notificacion_at,
      veces_notificado: 1,
    });
  });
});

/**
 * El aviso al teléfono de la persona del Panel: anotar el aparato, darlo de baja y pedir la clave.
 *
 *   npm test --prefix backend
 *
 * Lo que se prueba, con el router de verdad contra una base de mentira:
 *
 * - la persona y la Prestadora salen de la sesión, nunca del pedido, aunque el pedido traiga otras;
 * - la anotación se hace con el trabajo de esa Prestadora, y sólo con la columna de la persona;
 * - un aparato que pasa de una persona a otra deja el rastro del cambio de dueño;
 * - una suscripción incompleta se rechaza sin escribir;
 * - la baja borra sólo el aparato de quien la pide, con su propia sesión.
 *
 * Con el sistema roto —tomar la persona del pedido, no dejar rastro, borrar sin filtrar por la
 * persona— las pruebas dan al revés. Datos inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const PRESTADORA = '11111111-1111-4111-8111-111111111111';
const QUIEN_LLAMA = '22222222-2222-4222-8222-222222222222';
const OTRA_PERSONA = '33333333-3333-4333-8333-333333333333';
const OTRA_PRESTADORA = '44444444-4444-4444-8444-444444444444';
const APARATO = 'https://avisos.ejemplo.test/aparato-1';

let llamadas = [];
/** La anotación que el aparato ya tiene en la Prestadora, o null. */
let anotacionAnterior;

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
    const url = new URL(req.url, 'http://interno');
    const clave = `${req.method} ${url.pathname}`;
    const credencial = leerCredencial(req.headers.authorization ?? '');
    llamadas.push({ clave, url, cuerpo: crudo ? JSON.parse(crudo) : null, credencial });
    const unoSolo = (req.headers.accept || '').includes('vnd.pgrst.object+json');
    let filas = [];
    if (clave === 'GET /auth/v1/user') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: QUIEN_LLAMA, aud: 'authenticated' }));
      return;
    }
    if (clave === 'GET /rest/v1/usuarios') {
      filas = [{ id: QUIEN_LLAMA, rol: 'coordinador', prestadora_id: PRESTADORA, desactivada_en: null }];
    }
    if (clave === 'GET /rest/v1/prestadoras') filas = [{ id: PRESTADORA }];
    if (clave === 'GET /rest/v1/push_subscriptions') filas = anotacionAnterior ? [anotacionAnterior] : [];
    if (clave === 'POST /rest/v1/push_subscriptions') filas = [{ id: 'sus-1' }];
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(unoSolo && Array.isArray(filas) ? (filas[0] ?? null) : filas));
  });
});

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;
process.env.VAPID_PUBLIC_KEY = 'clave-publica-de-prueba';
prepararCredencialDePrueba();

const { default: express } = await import('express');
await import('express-async-errors');
const { panelAvisosAlTelefonoRouter } = await import('../panelAvisosAlTelefono.js');

const app = express();
app.use(express.json());
app.use('/api/panel/avisos-al-telefono', panelAvisosAlTelefonoRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const RAIZ = `http://127.0.0.1:${backend.address().port}/api/panel/avisos-al-telefono`;

const errorDeVerdad = console.error;
console.error = () => {};

after(() => {
  console.error = errorDeVerdad;
  backend.close();
  baseFalsa.close();
});

beforeEach(() => {
  llamadas = [];
  anotacionAnterior = null;
});

async function pedir(metodo, ruta, cuerpo) {
  const respuesta = await fetch(`${RAIZ}${ruta}`, {
    method: metodo,
    headers: { Authorization: sesionDePrueba(QUIEN_LLAMA), 'Content-Type': 'application/json' },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

const pedidos = (clave) => llamadas.filter((l) => l.clave === clave);
const unaFila = (llamada) => (Array.isArray(llamada.cuerpo) ? llamada.cuerpo[0] : llamada.cuerpo);
const SUSCRIPCION = { endpoint: APARATO, keys: { p256dh: 'clave-p', auth: 'clave-a' } };

describe('la clave pública', () => {
  it('devuelve la clave configurada', async () => {
    const { estado, cuerpo } = await pedir('GET', '/clave-publica');
    assert.equal(estado, 200);
    assert.equal(cuerpo.clave_publica, 'clave-publica-de-prueba');
  });
});

describe('anotar el aparato', () => {
  it('se anota a nombre de quien inició sesión y en su Prestadora, aunque el pedido diga otra cosa', async () => {
    const { estado, cuerpo } = await pedir('POST', '/suscripcion', {
      ...SUSCRIPCION,
      usuario_id: OTRA_PERSONA,
      prestadora_id: OTRA_PRESTADORA,
    });
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, { ok: true });

    const [guardada] = pedidos('POST /rest/v1/push_subscriptions');
    assert.equal(guardada.credencial?.role, 'trabajo_sin_persona');
    assert.equal(guardada.credencial?.prestadora_id, PRESTADORA);
    const fila = unaFila(guardada);
    assert.equal(fila.usuario_id, QUIEN_LLAMA);
    assert.equal(fila.prestadora_id, PRESTADORA);
    assert.equal(fila.endpoint, APARATO);
    assert.equal(Object.hasOwn(fila, 'asistente_id'), false);
    assert.equal(Object.hasOwn(fila, 'cliente_id'), false);
    assert.equal(guardada.url.searchParams.get('on_conflict'), 'prestadora_id,endpoint');
    assert.equal(pedidos('POST /rest/v1/auditoria_cambio_dueno_push').length, 0);
  });

  it('un aparato que era de otra persona del Panel deja el rastro del cambio de dueño', async () => {
    anotacionAnterior = { id: 'sus-1', usuario_id: OTRA_PERSONA };
    const { estado } = await pedir('POST', '/suscripcion', SUSCRIPCION);
    assert.equal(estado, 200);
    const [rastro] = pedidos('POST /rest/v1/auditoria_cambio_dueno_push');
    assert.ok(rastro, 'el cambio de dueño tiene que quedar anotado');
    const fila = unaFila(rastro);
    assert.equal(fila.usuario_anterior, OTRA_PERSONA);
    assert.equal(fila.usuario_nuevo, QUIEN_LLAMA);
    assert.equal(fila.rol_anterior, 'usuario_panel');
    assert.equal(fila.prestadora_id, PRESTADORA);
  });

  it('el mismo aparato de la misma persona no deja rastro', async () => {
    anotacionAnterior = { id: 'sus-1', usuario_id: QUIEN_LLAMA };
    await pedir('POST', '/suscripcion', SUSCRIPCION);
    assert.equal(pedidos('POST /rest/v1/auditoria_cambio_dueno_push').length, 0);
  });

  for (const [que, cuerpo] of [
    ['sin aparato', { keys: SUSCRIPCION.keys }],
    ['sin claves', { endpoint: APARATO }],
    ['con una clave vacía', { endpoint: APARATO, keys: { p256dh: 'clave-p', auth: '' } }],
  ]) {
    it(`se rechaza ${que}, sin escribir`, async () => {
      const { estado, cuerpo: respuesta } = await pedir('POST', '/suscripcion', cuerpo);
      assert.equal(estado, 400);
      assert.equal(respuesta.motivo, 'faltan_datos');
      assert.equal(pedidos('POST /rest/v1/push_subscriptions').length, 0);
    });
  }
});

describe('dar de baja el aparato', () => {
  it('borra sólo el aparato de quien lo pide, con su propia sesión', async () => {
    const { estado } = await pedir('DELETE', '/suscripcion', { endpoint: APARATO, usuario_id: OTRA_PERSONA });
    assert.equal(estado, 200);
    const [baja] = pedidos('DELETE /rest/v1/push_subscriptions');
    assert.equal(baja.url.searchParams.get('endpoint'), `eq.${APARATO}`);
    assert.equal(baja.url.searchParams.get('usuario_id'), `eq.${QUIEN_LLAMA}`);
    assert.notEqual(baja.credencial?.role, 'trabajo_sin_persona');
  });

  it('sin aparato se rechaza sin borrar', async () => {
    const { estado } = await pedir('DELETE', '/suscripcion', {});
    assert.equal(estado, 400);
    assert.equal(pedidos('DELETE /rest/v1/push_subscriptions').length, 0);
  });
});

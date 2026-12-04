/**
 * Los pedidos de autorización de ingreso, vistos desde el Panel: que sin el check-in contratado no
 * se llegue a ellos.
 *
 *   npm test --prefix backend
 *
 * Las dos rutas son del check-in. Con la función apagada contestan que no está contratada, y no
 * llegan a leer ni a autorizar ningún pedido. Con la función encendida, la bandeja se lee con la
 * sesión de quien pide.
 *
 * Los datos son inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';

const PRESTADORA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USUARIO = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const COMPROBACION = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

/** Qué contesta la base a cada `MÉTODO /ruta`. Cada prueba prepara lo suyo. */
const respuestas = new Map();
let llamadas = [];
let funciones;

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const ruta = new URL(req.url, 'http://interno').pathname;
    const clave = `${req.method} ${ruta}`;
    llamadas.push({ clave });
    const preparada = respuestas.get(clave);
    const valor = typeof preparada === 'function' ? preparada() : preparada;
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

// Esta prueba contesta `funciones_habilitadas` desde su propia base, y no la de `entradaDePrueba.js`.
globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;

const { default: express } = await import('express');
await import('express-async-errors');
const { panelComprobacionesRouter } = await import('../panelComprobaciones.js');

const app = express();
app.use(express.json());
app.use('/api/panel/comprobaciones', panelComprobacionesRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/panel/comprobaciones`;

after(() => {
  backend.close();
  baseFalsa.close();
});

beforeEach(() => {
  llamadas = [];
  respuestas.clear();
  funciones = { [claveDeFuncion('directa.habilitado')]: true, [claveDeFuncion('directa.check_in')]: true };
  respuestas.set('GET /auth/v1/user', { id: USUARIO, aud: 'authenticated' });
  respuestas.set('GET /rest/v1/usuarios', [{ rol: 'admin_prestadora', prestadora_id: PRESTADORA }]);
  respuestas.set('POST /rest/v1/rpc/tiene_permiso_la_sesion', true);
  respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => funciones);
  respuestas.set('GET /rest/v1/turno_guardia_comprobaciones', []);
});

async function pedir(metodo, ruta, cuerpo) {
  const respuesta = await fetch(`${DIRECCION}${ruta}`, {
    method: metodo,
    headers: { Authorization: sesionDePrueba(USUARIO), 'Content-Type': 'application/json' },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

const tocoLosPedidos = () => llamadas.some((l) => l.clave.includes('turno_guardia_comprobaciones'));

describe('la función contratada', () => {
  it('con el check-in encendido, la bandeja se lee', async () => {
    const { estado, cuerpo } = await pedir('GET', '/pedidos');
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, []);
    assert.equal(tocoLosPedidos(), true);
  });

  it('con el check-in apagado, ninguna de las dos rutas llega a los pedidos', async () => {
    funciones = { [claveDeFuncion('directa.habilitado')]: true };
    for (const [metodo, ruta, cuerpo] of [
      ['GET', '/pedidos'],
      ['POST', `/${COMPROBACION}/autorizar`, {}],
    ]) {
      const { estado, cuerpo: devuelto } = await pedir(metodo, ruta, cuerpo);
      assert.equal(estado, 403, ruta);
      assert.equal(devuelto.motivo, 'funcion_no_contratada', ruta);
    }
    assert.equal(tocoLosPedidos(), false);
  });

  it('si la base no contesta qué está contratado, se niega', async () => {
    respuestas.delete('POST /rest/v1/rpc/funciones_habilitadas');
    const { estado, cuerpo } = await pedir('GET', '/pedidos');
    assert.equal(estado, 403);
    assert.equal(cuerpo.motivo, 'funcion_no_contratada');
    assert.equal(tocoLosPedidos(), false);
  });
});

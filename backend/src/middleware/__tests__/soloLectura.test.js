/**
 * Con la Prestadora suspendida o cancelada, todo se lee y nada se carga. El candado corre adentro
 * de los tres middlewares de rol —Panel, Asistentes y Clientes— y falla cerrado.
 *
 *   node --test src/middleware/__tests__/soloLectura.test.js
 *
 * La base es de mentira: reconoce a la persona, le devuelve su cuenta y contesta
 * `funciones_habilitadas` con lo que pida cada caso. Lo que se prueba es que cada middleware deje
 * pasar o frene según el método, la ruta y lo que contesta la base, y que un pedido que sólo lee no
 * le pregunte nada. Qué contesta la base para cada Prestadora se prueba contra la base.
 *
 * Los datos son inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';

const PERSONA = '44444444-4444-4444-4444-444444444444';
const PRESTADORA = '55555555-5555-5555-5555-555555555555';
const MODO_LECTURA = claveDeFuncion('modo_lectura');
const RPC = '/rest/v1/rpc/funciones_habilitadas';

let llamadas = [];
let rol = 'coordinador';
/** Lo que contesta la base a `funciones_habilitadas`: un objeto, o `{ __estado }` para fallar. */
let funciones = {};

const baseFalsa = createServer((req, res) => {
  const ruta = new URL(req.url, 'http://interno').pathname;
  llamadas.push({ ruta, metodo: req.method, credencial: req.headers.authorization });
  res.setHeader('Content-Type', 'application/json');
  if (ruta === '/auth/v1/user') {
    res.end(JSON.stringify({ id: PERSONA, aud: 'authenticated', role: 'authenticated' }));
    return;
  }
  if (ruta === RPC) {
    if (funciones?.__estado) {
      res.writeHead(funciones.__estado);
      res.end(JSON.stringify({ message: 'falla de mentira' }));
      return;
    }
    res.end(JSON.stringify(funciones));
    return;
  }
  const unaSola = (req.headers.accept ?? '').includes('vnd.pgrst.object');
  const filas = {
    '/rest/v1/usuarios': { rol, prestadora_id: PRESTADORA, desactivada_en: null },
    '/rest/v1/asistentes': { id: 'asistente-1' },
    '/rest/v1/clientes': { id: 'cliente-1' },
  };
  const fila = req.method === 'GET' ? filas[ruta] ?? null : null;
  res.end(JSON.stringify(unaSola ? fila : fila ? [fila] : []));
});

// Esta prueba contesta `funciones_habilitadas` desde su propia base, y no la de `entradaDePrueba.js`.
globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;
process.env.SUPABASE_ANON_KEY = 'clave-publica-de-mentira';

const { sesionDePrueba } = await import('../../__tests__/sesionDePrueba.js');
const { requiereRolPanel } = await import('../requiereRolPanel.js');
const { requiereRolAsistente } = await import('../requiereRolAsistente.js');
const { requiereRolCliente } = await import('../requiereRolCliente.js');
const { MOTIVO_SOLO_LECTURA, sigueAbiertaEnSoloLectura } = await import('../soloLectura.js');

after(() => baseFalsa.close());

beforeEach(() => {
  llamadas = [];
  rol = 'coordinador';
  funciones = {};
});

/** Pasa un pedido por el middleware y devuelve cómo terminó. */
async function pasarPor(middleware, method, originalUrl) {
  const req = { method, originalUrl, headers: { authorization: sesionDePrueba(PERSONA) } };
  let estado = null;
  let cuerpo = null;
  let siguio = false;
  const res = {
    statusCode: 200,
    status(codigo) { estado = codigo; this.statusCode = codigo; return this; },
    json(datos) { cuerpo = datos; return this; },
    on() {},
    once() {},
  };
  await middleware(req, res, () => { siguio = true; });
  return { siguio, estado, motivo: cuerpo?.motivo ?? null };
}

const preguntas = () => llamadas.filter((l) => l.ruta === RPC);

const LOS_TRES = [
  ['el Panel', requiereRolPanel, '/api/panel'],
  ['la aplicación de los Asistentes', requiereRolAsistente, '/api/app-asistentes'],
  ['la aplicación de los Clientes', requiereRolCliente, '/api/app-clientes'],
];

for (const [nombre, middleware, base] of LOS_TRES) {
  describe(`solo lectura en ${nombre}`, () => {
    beforeEach(() => {
      if (middleware === requiereRolAsistente) rol = 'asistente';
      if (middleware === requiereRolCliente) rol = 'cliente';
    });

    it('en solo lectura, lo que escribe se frena con su motivo', async () => {
      funciones = { [MODO_LECTURA]: true };
      for (const metodo of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        const r = await pasarPor(middleware, metodo, `${base}/algo/123`);
        assert.deepEqual(r, { siguio: false, estado: 423, motivo: MOTIVO_SOLO_LECTURA }, metodo);
      }
    });

    it('en solo lectura, lo que sólo lee pasa y no le pregunta a la base', async () => {
      funciones = { [MODO_LECTURA]: true };
      for (const metodo of ['GET', 'HEAD', 'OPTIONS']) {
        const r = await pasarPor(middleware, metodo, `${base}/algo/123`);
        assert.equal(r.siguio, true, metodo);
      }
      assert.equal(preguntas().length, 0);
    });

    it('sin solo lectura, lo que escribe pasa, preguntando con la credencial de la persona', async () => {
      funciones = { [claveDeFuncion('otra.cosa')]: true };
      const r = await pasarPor(middleware, 'POST', `${base}/algo`);
      assert.equal(r.siguio, true);
      assert.equal(preguntas().length, 1);
      assert.equal(preguntas()[0].credencial, sesionDePrueba(PERSONA));
    });

    it('un valor que no es exactamente verdadero no es solo lectura', async () => {
      funciones = { [MODO_LECTURA]: false };
      assert.equal((await pasarPor(middleware, 'POST', `${base}/algo`)).siguio, true);
    });

    it('si no se puede saber el estado, lo que escribe no pasa', async () => {
      funciones = { __estado: 500 };
      const r = await pasarPor(middleware, 'POST', `${base}/algo`);
      assert.equal(r.siguio, false);
      assert.equal(r.estado, 503);
    });

    it('una respuesta sin la forma esperada tampoco deja escribir', async () => {
      funciones = [];
      const r = await pasarPor(middleware, 'POST', `${base}/algo`);
      assert.equal(r.siguio, false);
      assert.equal(r.estado, 503);
    });

    it('entrar, salir y cuidar la propia cuenta siguen abiertos en solo lectura', async () => {
      funciones = { [MODO_LECTURA]: true };
      for (const ruta of ['equipo/reconocer', 'equipo/confirmar', 'cerrar-sesiones', 'fin-de-sesion']) {
        const r = await pasarPor(middleware, 'POST', `${base}/cuenta-segura/${ruta}?x=1`);
        assert.equal(r.siguio, true, ruta);
      }
      assert.equal(preguntas().length, 0);
    });

    it('el teléfono y los demás cambios de la cuenta se frenan en solo lectura', async () => {
      funciones = { [MODO_LECTURA]: true };
      for (const ruta of ['telefono/codigo', 'telefono/confirmar', 'telefono/cambiar']) {
        const r = await pasarPor(middleware, 'POST', `${base}/cuenta-segura/${ruta}`);
        assert.equal(r.estado, 423, ruta);
      }
    });
  });
}

describe('las rutas que siguen abiertas', () => {
  const abierta = (method, originalUrl) => sigueAbiertaEnSoloLectura({ method, originalUrl });

  it('el cambio de la contraseña propia en el Panel', () => {
    assert.equal(abierta('POST', '/api/panel/cuenta-segura/clave'), true);
    assert.equal(abierta('POST', '/api/app-asistentes/cuenta-segura/clave'), false);
  });

  it('el aviso del teléfono de que entró con su llave, y nada más de las llaves', () => {
    assert.equal(abierta('POST', '/api/app-asistentes/llaves/abc/usada'), true);
    assert.equal(abierta('POST', '/api/app-clientes/llaves/abc/usada'), true);
    assert.equal(abierta('POST', '/api/app-clientes/llaves'), false);
    assert.equal(abierta('POST', '/api/app-clientes/llaves/desafio'), false);
    assert.equal(abierta('DELETE', '/api/app-clientes/llaves/abc'), false);
    assert.equal(abierta('POST', '/api/panel/llaves/abc/usada'), false);
  });

  it('no se engaña con una ruta que sólo se parece', () => {
    assert.equal(abierta('POST', '/api/panel/pacientes/cuenta-segura/fin-de-sesion'), false);
    assert.equal(abierta('POST', '/api/panel/cuenta-segura/fin-de-sesion/otra'), false);
    assert.equal(abierta('POST', '/api/panel/cuenta-segura/clave-nueva'), false);
  });
});

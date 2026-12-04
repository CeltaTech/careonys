/**
 * El candado de función contratada pregunta con la credencial de quien pide, lee una sola vez por
 * pedido y niega ante cualquier duda.
 *
 *   node --test src/middleware/__tests__/exigirFuncion.test.js
 *
 * La base es de mentira y anota con qué credencial le llegó cada consulta. Lo que se prueba es que
 * la pregunta salga con la credencial de la persona —nunca con la llave maestra— y que el candado
 * deje pasar sólo cuando la base contesta exactamente `true`. Qué contesta la base para cada
 * Prestadora lo deciden sus funciones, y eso se prueba contra la base.
 *
 * Los datos son inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';

const PERSONA = '44444444-4444-4444-4444-444444444444';
const PRESTADORA = '55555555-5555-5555-5555-555555555555';
const FUNCION = claveDeFuncion('intermediacion.habilitado');
const TOPE = claveDeFuncion('asistentes.maximo');

let llamadas = [];
/** Lo que contesta la base a `funciones_habilitadas`: un objeto, o `{ __estado }` para fallar. */
let respuesta = {};

const baseFalsa = createServer((req, res) => {
  const url = new URL(req.url, 'http://interno');
  res.setHeader('Content-Type', 'application/json');
  if (url.pathname === '/auth/v1/user') {
    res.end(JSON.stringify({ id: PERSONA, aud: 'authenticated', role: 'authenticated' }));
    return;
  }
  llamadas.push({ ruta: url.pathname, metodo: req.method, credencial: req.headers.authorization });
  if (respuesta?.__estado) {
    res.writeHead(respuesta.__estado);
    res.end(JSON.stringify({ message: 'falla de mentira' }));
    return;
  }
  res.end(JSON.stringify(respuesta));
});

// Esta prueba contesta `funciones_habilitadas` desde su propia base, y no la de `entradaDePrueba.js`.
globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;
process.env.SUPABASE_ANON_KEY = 'clave-publica-de-mentira';

const { sesionDePrueba } = await import('../../__tests__/sesionDePrueba.js');
const { abrirSesionDelPedido } = await import('../../db/connection.js');
const {
  exigirFuncion,
  topeDeFuncion,
  leerFuncionesHabilitadas,
  MOTIVO_FUNCION_NO_CONTRATADA,
} = await import('../exigirFuncion.js');

after(() => {
  baseFalsa.close();
});

beforeEach(() => {
  llamadas = [];
  respuesta = {};
});

/** Un pedido de la persona, con la sesión ya abierta, como lo deja el middleware de rol. */
async function pedido({ prestadoraId = PRESTADORA, conSesion = true, quien = 'usuarioPanel' } = {}) {
  const req = { headers: conSesion ? { authorization: sesionDePrueba(PERSONA) } : {}, [quien]: { prestadoraId } };
  if (conSesion) assert.ok(await abrirSesionDelPedido(req), 'la sesión de prueba se abrió');
  return req;
}

/** Corre el candado y devuelve si pasó, con qué estado se cortó y qué cuerpo mandó. */
async function correr(req, clave = FUNCION) {
  let estado = null;
  let cuerpo = null;
  let paso = false;
  const res = {
    status(codigo) {
      estado = codigo;
      return this;
    },
    json(datos) {
      cuerpo = datos;
      return this;
    },
  };
  await exigirFuncion(clave)(req, res, () => {
    paso = true;
  });
  return { paso, estado, motivo: cuerpo?.motivo ?? null };
}

const NEGADO = { paso: false, estado: 403, motivo: MOTIVO_FUNCION_NO_CONTRATADA };

describe('el candado de función contratada', () => {
  it('pregunta con la credencial de quien pide, y no con la llave maestra', async () => {
    respuesta = { [FUNCION]: true };
    const { paso } = await correr(await pedido());
    assert.equal(paso, true);
    assert.equal(llamadas.length, 1);
    assert.equal(llamadas[0].ruta, '/rest/v1/rpc/funciones_habilitadas');
    assert.equal(llamadas[0].credencial, sesionDePrueba(PERSONA));
  });

  it('sirve igual para el Asistente y para el Cliente', async () => {
    respuesta = { [FUNCION]: true };
    assert.equal((await correr(await pedido({ quien: 'usuarioAsistente' }))).paso, true);
    assert.equal((await correr(await pedido({ quien: 'usuarioCliente' }))).paso, true);
  });

  it('una función que no está niega', async () => {
    respuesta = { [claveDeFuncion('otra.cosa')]: true };
    assert.deepEqual(await correr(await pedido()), NEGADO);
  });

  it('cualquier valor que no sea exactamente verdadero niega', async () => {
    for (const valor of [false, 'true', 1, null, {}, []]) {
      respuesta = { [FUNCION]: valor };
      assert.deepEqual(await correr(await pedido()), NEGADO, `con ${JSON.stringify(valor)}`);
    }
  });

  it('una respuesta sin la forma esperada niega', async () => {
    respuesta = [{ [FUNCION]: true }];
    assert.deepEqual(await correr(await pedido()), NEGADO);
  });

  it('si la base falla niega', async () => {
    respuesta = { __estado: 500 };
    assert.deepEqual(await correr(await pedido()), NEGADO);
  });

  it('sin Prestadora niega, y ni siquiera le pregunta a la base', async () => {
    assert.deepEqual(await correr(await pedido({ prestadoraId: null })), NEGADO);
    assert.equal(llamadas.length, 0);
  });

  it('sin sesión de una persona niega, y no cae a la llave maestra', async () => {
    respuesta = { [FUNCION]: true };
    assert.deepEqual(await correr(await pedido({ conSesion: false })), NEGADO);
    assert.equal(llamadas.length, 0);
  });

  it('lee una sola vez por pedido, aunque se pregunte varias veces', async () => {
    respuesta = { [FUNCION]: true, [TOPE]: 3 };
    const req = await pedido();
    await correr(req);
    await correr(req, claveDeFuncion('otra.cosa'));
    await topeDeFuncion(req, TOPE);
    await leerFuncionesHabilitadas(req);
    assert.equal(llamadas.length, 1);
  });

  it('una lectura fallida también queda guardada en el pedido, y sigue negando', async () => {
    respuesta = { __estado: 500 };
    const req = await pedido();
    assert.deepEqual(await correr(req), NEGADO);
    respuesta = { [FUNCION]: true };
    assert.deepEqual(await correr(req), NEGADO);
    assert.equal(llamadas.length, 1);
  });

  it('sin clave no se puede armar', () => {
    assert.throws(() => exigirFuncion(''));
    assert.throws(() => exigirFuncion(undefined));
  });
});

describe('el tope de una función', () => {
  it('devuelve el número que contesta la base', async () => {
    respuesta = { [TOPE]: 25 };
    assert.equal(await topeDeFuncion(await pedido(), TOPE), 25);
  });

  it('cero es cero', async () => {
    respuesta = { [TOPE]: 0 };
    assert.equal(await topeDeFuncion(await pedido(), TOPE), 0);
  });

  it('-1 es sin límite', async () => {
    respuesta = { [TOPE]: -1 };
    assert.equal(await topeDeFuncion(await pedido(), TOPE), Infinity);
  });

  it('una clave que no está vale cero', async () => {
    respuesta = {};
    assert.equal(await topeDeFuncion(await pedido(), TOPE), 0);
  });

  it('un valor que no es un entero de cero para arriba vale cero', async () => {
    for (const valor of ['25', 2.5, -2, true, null]) {
      respuesta = { [TOPE]: valor };
      assert.equal(await topeDeFuncion(await pedido(), TOPE), 0, `con ${JSON.stringify(valor)}`);
    }
  });

  it('si la base falla vale cero', async () => {
    respuesta = { __estado: 500 };
    assert.equal(await topeDeFuncion(await pedido(), TOPE), 0);
  });
});

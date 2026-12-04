/**
 * La interfaz recibe lo que tiene encendido la Prestadora de la sesión, tal cual lo contesta la
 * base, y con la credencial de la persona. Sin sesión no recibe nada, y si la base falla tampoco.
 *
 *   node --test src/routes/__tests__/funcionesHabilitadas.test.js
 *
 * Los datos son inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import express from 'express';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';

const PERSONA = '44444444-4444-4444-4444-444444444444';
const PRESTADORA = '55555555-5555-5555-5555-555555555555';
const RPC = '/rest/v1/rpc/funciones_habilitadas';

let llamadas = [];
let rol = 'coordinador';
let funciones = {};

const baseFalsa = createServer((req, res) => {
  const ruta = new URL(req.url, 'http://interno').pathname;
  llamadas.push({ ruta, credencial: req.headers.authorization });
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
const {
  panelFuncionesHabilitadasRouter,
  appAsistentesFuncionesHabilitadasRouter,
  appClientesFuncionesHabilitadasRouter,
} = await import('../funcionesHabilitadas.js');

const app = express();
app.use('/api/panel/funciones-habilitadas', panelFuncionesHabilitadasRouter);
app.use('/api/app-asistentes/funciones-habilitadas', appAsistentesFuncionesHabilitadasRouter);
app.use('/api/app-clientes/funciones-habilitadas', appClientesFuncionesHabilitadasRouter);
const servidor = app.listen(0, '127.0.0.1');
await new Promise((listo) => servidor.once('listening', listo));
const direccion = `http://127.0.0.1:${servidor.address().port}`;

after(() => {
  servidor.close();
  baseFalsa.close();
});

beforeEach(() => {
  llamadas = [];
  rol = 'coordinador';
  funciones = {};
});

async function pedir(ruta, conSesion = true) {
  const respuesta = await fetch(`${direccion}${ruta}`, {
    headers: conSesion ? { authorization: sesionDePrueba(PERSONA) } : {},
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

const JUEGO = {
  [claveDeFuncion('intermediacion.habilitado')]: true,
  [claveDeFuncion('asistentes.maximo')]: -1,
  [claveDeFuncion('modo_lectura')]: true,
};

describe('lo que tiene encendido la Prestadora, para la interfaz', () => {
  for (const [parte, rolDeLaParte] of [['panel', 'coordinador'], ['app-asistentes', 'asistente'], ['app-clientes', 'cliente']]) {
    it(`${parte}: devuelve lo que contesta la base, con la credencial de la persona`, async () => {
      rol = rolDeLaParte;
      funciones = JUEGO;
      const { estado, cuerpo } = await pedir(`/api/${parte}/funciones-habilitadas`);
      assert.equal(estado, 200);
      assert.deepEqual(cuerpo, JUEGO);
      const preguntas = llamadas.filter((l) => l.ruta === RPC);
      assert.equal(preguntas.length, 1);
      assert.equal(preguntas[0].credencial, sesionDePrueba(PERSONA));
    });
  }

  it('sin sesión contesta 401 y no le pregunta a la base', async () => {
    const { estado } = await pedir('/api/panel/funciones-habilitadas', false);
    assert.equal(estado, 401);
    assert.equal(llamadas.filter((l) => l.ruta === RPC).length, 0);
  });

  it('con el rol de otra parte no contesta', async () => {
    rol = 'asistente';
    const { estado } = await pedir('/api/app-clientes/funciones-habilitadas');
    assert.equal(estado, 403);
  });

  it('si la base falla no devuelve un juego vacío', async () => {
    funciones = { __estado: 500 };
    const { estado, cuerpo } = await pedir('/api/panel/funciones-habilitadas');
    assert.equal(estado, 503);
    assert.equal(cuerpo[claveDeFuncion('modo_lectura')], undefined);
  });
});

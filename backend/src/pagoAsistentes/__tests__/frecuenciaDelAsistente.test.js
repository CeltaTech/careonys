/**
 * El calendario de pago que se arregló con un Asistente en particular.
 *
 *   npm test --prefix backend
 *
 * POR QUÉ EXISTE ESTA PRUEBA. Cuando a un Asistente se le arregló cobrar con otro calendario que
 * el de toda la Prestadora, ese arreglo cambia la fecha en que cobra. Lo que se cuida:
 *
 *  1. Que lo lea sólo quien ve los pagos, y que lo cambie sólo la administración.
 *  2. Que se guarde cada valor arreglado, aunque coincida con el de fábrica: se superpone al de la
 *     Prestadora, y un «por mes» igual al de fábrica igual cuenta si la Prestadora paga por semana.
 *  3. Que guardar un calendario vacío borre la fila, que es volver al de la Prestadora.
 *  4. Que no se le arme un calendario a un Asistente que la base no le deja ver a quien pide.
 *
 * Se levanta la pieza de verdad, por su adaptador, contra una base de mentira. Datos inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';

import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';

const PRESTADORA = '11111111-1111-1111-1111-111111111111';
const USUARIO = '22222222-2222-2222-2222-222222222222';
const ASISTENTE = '33333333-3333-3333-3333-333333333333';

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
    llamadas.push({ clave, filtros: direccion.searchParams, cuerpo: crudo ? JSON.parse(crudo) : null, quien: req.headers.authorization });
    const preparada = respuestas.get(clave);
    const valor = typeof preparada === 'function' ? preparada(direccion.searchParams) : preparada;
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

// El import va después de dejar puesta la dirección de la base: la conexión se arma al importar.
const { default: express } = await import('express');
await import('express-async-errors');
const { montarPagoAsistentes } = await import('../../adaptadores/pagoAsistentes.js');

const app = express();
app.use(express.json());
montarPagoAsistentes(app);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/panel/pago-asistentes/v1/frecuencia-del-asistente/${ASISTENTE}`;

after(() => {
  backend.close();
  baseFalsa.close();
});

async function leer() {
  const respuesta = await fetch(DIRECCION, { headers: { Authorization: sesionDePrueba(USUARIO) } });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

async function guardar(frecuencia_pago) {
  const respuesta = await fetch(DIRECCION, {
    method: 'PUT',
    headers: { Authorization: sesionDePrueba(USUARIO), 'Content-Type': 'application/json' },
    body: JSON.stringify({ frecuencia_pago }),
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

const escrituras = () => llamadas.filter((l) => l.clave === 'POST /rest/v1/frecuencia_pago_asistente');
const borrados = () => llamadas.filter((l) => l.clave === 'DELETE /rest/v1/frecuencia_pago_asistente');

let permisoOtorgado;

beforeEach(() => {
  llamadas = [];
  permisoOtorgado = true;
  respuestas.clear();
  respuestas.set('GET /auth/v1/user', () => ({ id: USUARIO, aud: 'authenticated' }));
  respuestas.set('GET /rest/v1/usuarios', () => [{ rol: 'admin_prestadora', prestadora_id: PRESTADORA }]);
  respuestas.set('GET /rest/v1/prestadoras', () => [{ id: PRESTADORA }]);
  respuestas.set('POST /rest/v1/rpc/tiene_permiso_la_sesion', () => permisoOtorgado);
  respuestas.set('GET /rest/v1/asistentes', () => [{ id: ASISTENTE, nombre: 'Asistente Inventado' }]);
  respuestas.set('GET /rest/v1/frecuencia_pago_asistente', () => []);
  respuestas.set('POST /rest/v1/frecuencia_pago_asistente', () => []);
  respuestas.set('DELETE /rest/v1/frecuencia_pago_asistente', () => []);
});

describe('leer el calendario de pago de un Asistente', () => {
  it('sin nada arreglado contesta vacío, que es el calendario de la Prestadora', async () => {
    const { estado, cuerpo } = await leer();
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, { frecuencia_pago: {} });
  });

  it('contesta lo arreglado, preguntando con la sesión de quien pide y por ese Asistente', async () => {
    respuestas.set('GET /rest/v1/frecuencia_pago_asistente', () => [{ frecuencia_pago: { cada_cuanto: 'mes' } }]);
    const { cuerpo } = await leer();
    assert.deepEqual(cuerpo, { frecuencia_pago: { cada_cuanto: 'mes' } });
    const pregunta = llamadas.find((l) => l.clave === 'GET /rest/v1/frecuencia_pago_asistente');
    assert.equal(pregunta.quien, sesionDePrueba(USUARIO));
    assert.equal(pregunta.filtros.get('asistente_id'), `eq.${ASISTENTE}`);
  });

  it('sin el permiso de ver los pagos no se lee', async () => {
    permisoOtorgado = false;
    const { estado } = await leer();
    assert.equal(estado, 403);
    assert.equal(llamadas.some((l) => l.clave === 'GET /rest/v1/frecuencia_pago_asistente'), false);
  });
});

describe('guardar el calendario de pago de un Asistente', () => {
  it('guarda cada valor arreglado, aunque coincida con el de fábrica', async () => {
    const { estado } = await guardar({ cada_cuanto: 'mes', lo_que_sea: 1 });
    assert.equal(estado, 200);
    assert.equal(escrituras().length, 1);
    const fila = escrituras()[0];
    assert.deepEqual(fila.cuerpo.frecuencia_pago, { cada_cuanto: 'mes' });
    assert.equal(fila.cuerpo.asistente_id, ASISTENTE);
    assert.equal(fila.cuerpo.prestadora_id, PRESTADORA);
    assert.equal(fila.filtros.get('on_conflict'), 'asistente_id');
    assert.equal(fila.quien, sesionDePrueba(USUARIO));
  });

  it('un calendario vacío borra la fila y no escribe', async () => {
    const { estado } = await guardar({});
    assert.equal(estado, 200);
    assert.equal(borrados().length, 1);
    assert.equal(borrados()[0].filtros.get('asistente_id'), `eq.${ASISTENTE}`);
    assert.equal(escrituras().length, 0);
  });

  it('un valor fuera de borde se rechaza sin escribir ni borrar', async () => {
    const { estado, cuerpo } = await guardar({ dias_hasta_el_pago: 600 });
    assert.equal(estado, 400);
    assert.doesNotMatch(String(cuerpo.error), /frecuencia_pago_asistente|asistente_id|PGRST/);
    assert.equal(escrituras().length, 0);
    assert.equal(borrados().length, 0);
  });

  it('a un Asistente que la base no deja ver no se le arma calendario', async () => {
    respuestas.set('GET /rest/v1/asistentes', () => []);
    const { estado } = await guardar({ cada_cuanto: 'mes' });
    assert.equal(estado, 404);
    assert.equal(escrituras().length, 0);
  });

  it('quien ve los pagos pero no es de la administración no lo cambia', async () => {
    respuestas.set('GET /rest/v1/usuarios', () => [{ rol: 'coordinador', prestadora_id: PRESTADORA }]);
    const { estado } = await guardar({ cada_cuanto: 'mes' });
    assert.equal(estado, 403);
    assert.equal(escrituras().length, 0);
    assert.equal(borrados().length, 0);
  });
});

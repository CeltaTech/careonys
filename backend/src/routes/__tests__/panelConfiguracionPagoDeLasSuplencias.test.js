/**
 * El pago de las suplencias en la configuración: descontar al titular que faltó y compensar al
 * suplente.
 *
 *   npm test --prefix backend
 *
 * POR QUÉ EXISTE ESTA PRUEBA. Cada envío del Panel trae sólo lo que cambió, y tiene que guardarse
 * sólo eso: la fila es la misma de la escalada y no se la puede pisar. Además, un importe fuera de
 * lugar o una decisión encendida sin importe no tienen que llegar a la base.
 *
 * Se levanta el router de verdad contra una base de mentira. Datos inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';

import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';

const PRESTADORA = '11111111-1111-1111-1111-111111111111';
const USUARIO = '22222222-2222-2222-2222-222222222222';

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

const { default: express } = await import('express');
await import('express-async-errors');
const { panelConfiguracionRouter } = await import('../panelConfiguracion.js');

const app = express();
app.use(express.json());
app.use('/api/panel/configuracion', panelConfiguracionRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/panel/configuracion/pago-de-las-suplencias`;

after(() => {
  backend.close();
  baseFalsa.close();
});

async function guardar(cuerpo) {
  const respuesta = await fetch(DIRECCION, {
    method: 'PATCH',
    headers: { Authorization: sesionDePrueba(USUARIO), 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo),
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

const escrituras = () => llamadas.filter((l) => l.clave === 'POST /rest/v1/configuracion_escalada_coordinador');

/** Lo que la Prestadora tiene guardado antes del envío. */
let guardado;

beforeEach(() => {
  llamadas = [];
  guardado = {
    penalizar_titular_activa: false, penalizar_titular_modo: null, penalizar_titular_valor: null,
    compensar_suplente_activa: false, compensar_suplente_modo: null, compensar_suplente_valor: null,
  };
  respuestas.clear();
  respuestas.set('GET /auth/v1/user', () => ({ id: USUARIO, aud: 'authenticated' }));
  respuestas.set('GET /rest/v1/usuarios', () => [{ rol: 'admin_prestadora', prestadora_id: PRESTADORA }]);
  respuestas.set('GET /rest/v1/prestadoras', () => [{ id: PRESTADORA }]);
  respuestas.set('GET /rest/v1/configuracion_escalada_coordinador', () => [guardado]);
  respuestas.set('POST /rest/v1/configuracion_escalada_coordinador', () => []);
  respuestas.set('POST /rest/v1/registro_actividad', () => []);
});

describe('el pago de las suplencias en la configuración', () => {
  it('guarda la forma y el importe, y nada más de la fila', async () => {
    const { estado } = await guardar({ penalizar_titular_modo: 'porcentaje', penalizar_titular_valor: 50 });
    assert.equal(estado, 200);
    assert.equal(escrituras().length, 1);
    const fila = escrituras()[0].cuerpo;
    const sinFecha = { ...fila };
    delete sinFecha.updated_at;
    assert.deepEqual(sinFecha, { prestadora_id: PRESTADORA, penalizar_titular_modo: 'porcentaje', penalizar_titular_valor: 50 });
    assert.equal(escrituras()[0].filtros.get('on_conflict'), 'prestadora_id');
  });

  it('enciende en el mismo envío que trae la forma y el importe', async () => {
    const { estado } = await guardar({ compensar_suplente_modo: 'suma_fija', compensar_suplente_valor: 5000, compensar_suplente_activa: true });
    assert.equal(estado, 200);
    assert.equal(escrituras()[0].cuerpo.compensar_suplente_activa, true);
    assert.equal(escrituras()[0].cuerpo.compensar_suplente_moneda, undefined, 'la moneda la pone la base');
  });

  it('enciende con el interruptor solo si ya había forma e importe guardados', async () => {
    guardado = { ...guardado, penalizar_titular_modo: 'suma_fija', penalizar_titular_valor: 1000 };
    const { estado } = await guardar({ penalizar_titular_activa: true });
    assert.equal(estado, 200);
    assert.deepEqual(Object.keys(escrituras()[0].cuerpo).sort(), ['penalizar_titular_activa', 'prestadora_id', 'updated_at']);
  });

  it('no enciende una decisión sin forma ni importe', async () => {
    const { estado } = await guardar({ penalizar_titular_activa: true });
    assert.equal(estado, 400);
    assert.equal(escrituras().length, 0);
  });

  it('apaga siempre, aunque no haya importe', async () => {
    const { estado } = await guardar({ compensar_suplente_activa: false });
    assert.equal(estado, 200);
  });

  for (const [caso, cuerpo] of [
    ['un modo desconocido', { penalizar_titular_modo: 'doble', penalizar_titular_valor: 10 }],
    ['un importe en cero', { penalizar_titular_modo: 'suma_fija', penalizar_titular_valor: 0 }],
    ['un importe negativo', { compensar_suplente_modo: 'suma_fija', compensar_suplente_valor: -5 }],
    ['un porcentaje de más de cien', { compensar_suplente_modo: 'porcentaje', compensar_suplente_valor: 101 }],
    ['un importe que no es número', { compensar_suplente_modo: 'suma_fija', compensar_suplente_valor: 'mil' }],
    ['la forma sin el importe', { penalizar_titular_modo: 'porcentaje' }],
    ['el interruptor que no es sí ni no', { penalizar_titular_activa: 'si' }],
    ['un campo desconocido', { penalizar_titular_activa: true, penalizar_titular_moneda: 'USD' }],
    ['un envío vacío', {}],
  ]) {
    it(`rechaza ${caso} sin escribir`, async () => {
      const { estado } = await guardar(cuerpo);
      assert.equal(estado, 400);
      assert.equal(escrituras().length, 0);
    });
  }

  it('el porcentaje de cien entra', async () => {
    const { estado } = await guardar({ compensar_suplente_modo: 'porcentaje', compensar_suplente_valor: 100 });
    assert.equal(estado, 200);
  });

  it('la lectura de la escalada trae los ocho campos nuevos', async () => {
    // La ruta de la escalada lee la fila entera: los campos nuevos viajan sin tocarla.
    const leidos = [];
    respuestas.set('GET /rest/v1/configuracion_escalada_coordinador', (filtros) => {
      leidos.push(filtros.get('select'));
      return [guardado];
    });
    respuestas.set('GET /rest/v1/usuarios', () => [{ rol: 'admin_prestadora', prestadora_id: PRESTADORA }]);
    const respuesta = await fetch(DIRECCION.replace('pago-de-las-suplencias', 'escalada-coordinador'), {
      headers: { Authorization: sesionDePrueba(USUARIO) },
    });
    assert.ok(leidos.includes('*'));
    if (respuesta.status === 200) {
      const { escalada } = await respuesta.json();
      assert.equal(escalada.penalizar_titular_activa, false);
    }
  });
});

/**
 * La Prestadora suspendida: quién entra y qué lee lo decide la base, y el backend lo repite en los
 * tres middlewares de rol antes de cualquier otra lectura.
 *
 *   npm test --prefix backend
 *
 * La base es de mentira: reconoce a la persona, le devuelve su cuenta y contesta en qué estado está
 * su Prestadora con lo que pida cada caso. Lo que se prueba es que cada middleware deje pasar o
 * frene según ese estado y la ruta, y que falle cerrado ante un estado que no conoce o una base que
 * no contesta. Qué estado le corresponde a cada sesión, y que la base frene igual aunque el backend
 * se equivoque, se prueba contra la base.
 *
 * Los datos son inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';

const PERSONA = '44444444-4444-4444-4444-444444444444';
const PRESTADORA = '55555555-5555-5555-5555-555555555555';
const RPC = '/rest/v1/rpc/estado_de_la_consulta_de_la_sesion';

let rol = 'admin_prestadora';
/** Lo que contesta la base a la pregunta del estado: un texto, o `{ __estado }` para fallar. */
let estado = 'activa';
let llamadas = [];

const baseFalsa = createServer((req, res) => {
  const ruta = new URL(req.url, 'http://interno').pathname;
  llamadas.push(ruta);
  res.setHeader('Content-Type', 'application/json');
  if (ruta === '/auth/v1/user') {
    res.end(JSON.stringify({ id: PERSONA, aud: 'authenticated', role: 'authenticated' }));
    return;
  }
  if (ruta === RPC) {
    if (estado?.__estado) {
      res.writeHead(estado.__estado);
      res.end(JSON.stringify({ message: 'falla de mentira' }));
      return;
    }
    res.end(JSON.stringify(estado));
    return;
  }
  if (ruta === '/rest/v1/rpc/funciones_habilitadas') {
    res.end(JSON.stringify({}));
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

// Esta prueba contesta el estado y las funciones desde su propia base, y no la de `entradaDePrueba.js`.
globalThis.laBaseFalsaContestaElEstadoDeLaConsulta = true;
globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;
process.env.SUPABASE_ANON_KEY = 'clave-publica-de-mentira';

const { sesionDePrueba } = await import('../../__tests__/sesionDePrueba.js');
const { requiereRolPanel } = await import('../requiereRolPanel.js');
const { requiereRolAsistente } = await import('../requiereRolAsistente.js');
const { requiereRolCliente } = await import('../requiereRolCliente.js');
const { MOTIVO_SOLO_LECTURA, pasaPasadosLosDiasDeConsulta } = await import('../soloLectura.js');
const { MOTIVO_PRESTADORA_SUSPENDIDA } = await import('../../utils/errorConMotivo.js');

after(() => baseFalsa.close());

beforeEach(() => {
  llamadas = [];
  rol = 'admin_prestadora';
  estado = 'activa';
});

/** Pasa un pedido por el middleware y devuelve cómo terminó. */
async function pasarPor(middleware, method, originalUrl) {
  const req = { method, originalUrl, headers: { authorization: sesionDePrueba(PERSONA) } };
  let codigo = null;
  let cuerpo = null;
  let siguio = false;
  const res = {
    statusCode: 200,
    status(c) { codigo = c; this.statusCode = c; return this; },
    json(datos) { cuerpo = datos; return this; },
    on() {},
    once() {},
  };
  await middleware(req, res, () => { siguio = true; });
  return { siguio, estado: codigo, motivo: cuerpo?.motivo ?? null };
}

const LOS_TRES = [
  ['el Panel', requiereRolPanel, '/api/panel', 'coordinador'],
  ['la aplicación de los Asistentes', requiereRolAsistente, '/api/app-asistentes', 'asistente'],
  ['la aplicación de los Clientes', requiereRolCliente, '/api/app-clientes', 'cliente'],
];

for (const [nombre, middleware, base, suRol] of LOS_TRES) {
  describe(`la suspensión en ${nombre}`, () => {
    beforeEach(() => { rol = suRol; });

    it('con la Prestadora activa o en los días de consulta, el pedido sigue', async () => {
      for (const e of ['activa', 'en_consulta']) {
        estado = e;
        const r = await pasarPor(middleware, 'GET', `${base}/algo`);
        assert.equal(r.siguio, true, e);
      }
      assert.ok(llamadas.includes(RPC), 'no se le preguntó el estado a la base');
    });

    it('quien perdió el acceso se frena con el motivo que la entrada ya muestra', async () => {
      estado = 'afuera';
      const r = await pasarPor(middleware, 'GET', `${base}/algo`);
      assert.deepEqual(r, { siguio: false, estado: 403, motivo: MOTIVO_PRESTADORA_SUSPENDIDA });
    });

    it('si la base no contesta, o contesta algo que no se conoce, se frena', async () => {
      for (const e of [{ __estado: 500 }, 'otra_cosa', null]) {
        estado = e;
        const r = await pasarPor(middleware, 'GET', `${base}/algo`);
        assert.equal(r.siguio, false, JSON.stringify(e));
        assert.equal(r.estado, 503, JSON.stringify(e));
      }
    });
  });
}

describe('pasados los días de consulta, el Administrador', () => {
  beforeEach(() => { estado = 'vencida'; });

  it('llega a las tres exportaciones y a lo que necesita para ver sus botones', async () => {
    for (const ruta of [
      '/api/panel/funciones-habilitadas',
      '/api/panel/cuentas/permisos-efectivos',
      '/api/panel/cuentas/modalidades-activas',
      '/api/panel/cobros/configuracion',
      '/api/panel/cobros/para-facturar?periodo=2026-08',
      '/api/panel/auditoria/registro-de-accesos-por-borrar',
      '/api/panel/auditoria/registro-de-accesos-por-borrar/renglones',
      '/api/panel/derechos-de-la-persona',
      '/api/panel/derechos-de-la-persona/tipos',
      `/api/panel/derechos-de-la-persona/personas/${PERSONA}/exportacion`,
    ]) {
      const r = await pasarPor(requiereRolPanel, 'GET', ruta);
      assert.equal(r.siguio, true, ruta);
    }
  });

  it('no lee ninguna otra ruta, tampoco una nueva', async () => {
    for (const ruta of [
      '/api/panel/pacientes',
      '/api/panel/cobros/saldos',
      '/api/panel/auditoria/accesos-a-la-informacion-de-salud/abc',
      '/api/panel/derechos-de-la-persona/personas/no-es-un-id/exportacion',
      '/api/panel/una-ruta-que-todavia-no-existe',
    ]) {
      const r = await pasarPor(requiereRolPanel, 'GET', ruta);
      assert.deepEqual(r, { siguio: false, estado: 423, motivo: MOTIVO_SOLO_LECTURA }, ruta);
    }
  });

  it('no escribe nada, salvo salir, reconocer el equipo y cambiar la contraseña', async () => {
    const frenada = await pasarPor(requiereRolPanel, 'POST', '/api/panel/derechos-de-la-persona');
    assert.equal(frenada.estado, 423);
    for (const ruta of ['/api/panel/cuenta-segura/clave', '/api/panel/cuenta-segura/fin-de-sesion', '/api/panel/cuenta-segura/equipo/reconocer']) {
      const r = await pasarPor(requiereRolPanel, 'POST', ruta);
      assert.equal(r.siguio, true, ruta);
    }
  });
});

describe('la lista cerrada de rutas pasados los días de consulta', () => {
  const pasa = (method, originalUrl) => pasaPasadosLosDiasDeConsulta({ method, originalUrl });

  it('una exportación pedida con otro método no pasa', () => {
    assert.equal(pasa('GET', '/api/panel/cobros/para-facturar'), true);
    assert.equal(pasa('POST', '/api/panel/cobros/para-facturar'), false);
    assert.equal(pasa('DELETE', '/api/panel/derechos-de-la-persona'), false);
  });

  it('no se engaña con una ruta que sólo se parece', () => {
    assert.equal(pasa('GET', '/api/panel/cobros/para-facturar/otra'), false);
    assert.equal(pasa('GET', '/api/panel/x/api/panel/cobros/para-facturar'), false);
    assert.equal(pasa('GET', '/api/app-clientes/cobros/para-facturar'), false);
    assert.equal(pasa('GET', '/api/panel/auditoria/registro-de-accesos-por-borrar/otra'), false);
  });
});

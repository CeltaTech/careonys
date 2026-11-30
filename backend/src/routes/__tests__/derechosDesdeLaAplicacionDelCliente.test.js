/**
 * Pedir un derecho sobre los datos desde la aplicación del Cliente, y ver lo pedido.
 *
 *   npm test --prefix backend
 *
 * La base es de mentira y contesta por HTTP como la de verdad. Lo que se sostiene: todo va con la
 * credencial de quien pide; la solicitud se carga por la función de la base, que es la que decide
 * por qué personas se puede pedir; la Prestadora y la fecha no salen del pedido; la lista de
 * derechos es la misma que usa el Panel. Qué personas acepta la función, el vencimiento y el
 * renglón del registro de actividad no los ve esta prueba: los hace la base. Datos inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';

const PRESTADORA = '11111111-1111-1111-1111-111111111111';
const USUARIO = '22222222-2222-2222-2222-222222222222';
const PERSONA = '33333333-3333-4333-8333-333333333333';
const PACIENTE = '44444444-4444-4444-8444-444444444444';
const CLIENTE = '55555555-5555-4555-8555-555555555555';
const SOLICITUD = '66666666-6666-4666-8666-666666666666';
const PERSONA_PACIENTE = '77777777-7777-4777-8777-777777777777';

const respuestas = new Map();
let llamadas = [];

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => { crudo += parte; });
  req.on('end', () => {
    const ruta = new URL(req.url, 'http://interno').pathname;
    const clave = `${req.method} ${ruta}`;
    const cuerpo = crudo ? JSON.parse(crudo) : null;
    llamadas.push({ clave, url: decodeURIComponent(req.url), credencial: req.headers.authorization, cuerpo });

    const preparada = respuestas.get(clave);
    const valor = typeof preparada === 'function' ? preparada(cuerpo) : preparada ?? [];
    if (valor?.__estado) {
      res.writeHead(valor.__estado, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(valor.cuerpo));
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
const { appClientesDerechosRouter } = await import('../appClientesDerechos.js');
const { sembrarMensajesDelSistema } = await import('../../i18n/mensajesDelSistema.js');

const app = express();
app.use(express.json());
app.use('/api/app-clientes/derechos', appClientesDerechosRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/app-clientes/derechos`;

const errorDeVerdad = console.error;
console.error = () => {};

after(() => {
  console.error = errorDeVerdad;
  backend.close();
  baseFalsa.close();
});

sembrarMensajesDelSistema([
  { clave: 'derechos_de_la_persona.derecho.acceso', i18n: { 'es-AR': 'acceso a los datos', en: 'access to data', 'pt-BR': 'acesso aos dados' } },
  { clave: 'derechos_de_la_persona.derecho.supresion', i18n: { 'es-AR': 'supresión de datos', en: 'erasure of data', 'pt-BR': 'eliminação de dados' } },
]);

let esTitular = true;

beforeEach(() => {
  llamadas = [];
  esTitular = true;
  respuestas.clear();
  respuestas.set('GET /auth/v1/user', () => ({ id: USUARIO, aud: 'authenticated' }));
  respuestas.set('GET /rest/v1/usuarios', () => [{ rol: 'cliente', prestadora_id: PRESTADORA, desactivada_en: null }]);
  respuestas.set('GET /rest/v1/clientes', () => (esTitular
    ? [{ id: CLIENTE, contratante_persona_id: PERSONA, prestadora_id: PRESTADORA }]
    : []));
  respuestas.set('GET /rest/v1/personas_autorizadas', () => (esTitular
    ? []
    : [{ cliente_id: CLIENTE, persona_id: PERSONA, clientes: { prestadora_id: PRESTADORA } }]));
  respuestas.set('GET /rest/v1/pacientes', () => [
    { id: PACIENTE, persona_id: PERSONA_PACIENTE, cliente_id: CLIENTE, prestadora_id: PRESTADORA },
  ]);
  respuestas.set('GET /rest/v1/personas', () => [
    { id: PERSONA, nombre_visible: 'Ana Inventada' },
    { id: PERSONA_PACIENTE, nombre_visible: 'Beto Inventado' },
  ]);
  respuestas.set('POST /rest/v1/rpc/pedir_derecho_sobre_los_datos', (cuerpo) => [{
    id: SOLICITUD, tipo: cuerpo.p_tipo, recibida_en: '2026-11-30T12:00:00Z', vence_en: '2026-12-10T12:00:00Z', estado: 'pendiente',
  }]);
});

async function pedir(ruta, { metodo = 'GET', cuerpo } = {}) {
  const respuesta = await fetch(`${DIRECCION}${ruta}`, {
    method: metodo,
    headers: { Authorization: sesionDePrueba(USUARIO), 'Content-Type': 'application/json' },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

const llamadasA = (clave) => llamadas.filter((l) => l.clave === clave);

describe('pedir un derecho desde la aplicación del Cliente', () => {
  it('sin persona, el pedido es para quien usa la aplicación, y va por la función de la base con su credencial', async () => {
    const { estado, cuerpo } = await pedir('/solicitudes?idioma=es-AR', { metodo: 'POST', cuerpo: { tipo: 'acceso' } });
    assert.equal(estado, 201, JSON.stringify(cuerpo));
    const [alta] = llamadasA('POST /rest/v1/rpc/pedir_derecho_sobre_los_datos');
    assert.deepEqual(alta.cuerpo, { p_persona: PERSONA, p_tipo: 'acceso' });
    assert.equal(alta.credencial, sesionDePrueba(USUARIO));
    assert.equal(cuerpo.vence_en, '2026-12-10T12:00:00Z');
    assert.equal(cuerpo.nombre, 'acceso a los datos');
  });

  it('el titular pide para uno de sus Pacientes', async () => {
    const { estado } = await pedir('/solicitudes', { metodo: 'POST', cuerpo: { tipo: 'supresion', persona_id: PERSONA_PACIENTE } });
    assert.equal(estado, 201);
    assert.equal(llamadasA('POST /rest/v1/rpc/pedir_derecho_sobre_los_datos')[0].cuerpo.p_persona, PERSONA_PACIENTE);
  });

  it('la Prestadora y la fecha no salen del pedido: no viajan a la base', async () => {
    await pedir('/solicitudes', {
      metodo: 'POST',
      cuerpo: { tipo: 'acceso', prestadora_id: '99999999-9999-4999-8999-999999999999', recibida_en: '2020-01-01' },
    });
    const [alta] = llamadasA('POST /rest/v1/rpc/pedir_derecho_sobre_los_datos');
    assert.deepEqual(Object.keys(alta.cuerpo).sort(), ['p_persona', 'p_tipo']);
  });

  it('un derecho que no existe no llega a la base', async () => {
    const { estado } = await pedir('/solicitudes', { metodo: 'POST', cuerpo: { tipo: 'inventado' } });
    assert.equal(estado, 400);
    assert.equal(llamadasA('POST /rest/v1/rpc/pedir_derecho_sobre_los_datos').length, 0);
  });

  it('una persona por la que no puede pedir se contesta como inexistente', async () => {
    respuestas.set('POST /rest/v1/rpc/pedir_derecho_sobre_los_datos', () => ({
      __estado: 404, cuerpo: { code: 'P0002', message: 'no_encontrado' },
    }));
    const { estado, cuerpo } = await pedir('/solicitudes', {
      metodo: 'POST', cuerpo: { tipo: 'acceso', persona_id: '88888888-8888-4888-8888-888888888888' },
    });
    assert.equal(estado, 404);
    assert.equal(cuerpo.motivo, 'no_encontrado');
  });

  it('la persona sin documento se dice con su motivo', async () => {
    respuestas.set('POST /rest/v1/rpc/pedir_derecho_sobre_los_datos', () => ({
      __estado: 400, cuerpo: { code: 'P0001', message: 'la_persona_no_tiene_documento' },
    }));
    const { estado, cuerpo } = await pedir('/solicitudes', { metodo: 'POST', cuerpo: { tipo: 'acceso' } });
    assert.equal(estado, 409);
    assert.equal(cuerpo.motivo, 'la_persona_no_tiene_documento');
  });
});

describe('quién accedió a la información de salud', () => {
  it('por dónde entró se dice por la parte del producto, sin la ruta interna', async () => {
    respuestas.set('POST /rest/v1/rpc/accesos_a_la_informacion_de_salud_del_paciente', () => [
      { momento: '2026-11-30T10:00:00Z', quien: 'Coordinadora inventada', rol: 'coordinador', origen: 'GET /api/panel/reportes/:id', categorias: ['reportes'] },
      { momento: '2026-11-29T10:00:00Z', quien: null, rol: null, origen: 'tarea programada', categorias: ['alertas'] },
    ]);
    const { estado, cuerpo } = await pedir(`/pacientes/${PACIENTE}/accesos`);
    assert.equal(estado, 200, JSON.stringify(cuerpo));
    assert.deepEqual(cuerpo.map((a) => a.lugar), ['panel', 'sistema']);
    assert.ok(cuerpo.every((a) => !('origen' in a)));
  });
});

describe('ver lo pedido', () => {
  it('el titular ve sus solicitudes y las de sus Pacientes, con las personas por las que puede pedir', async () => {
    respuestas.set('GET /rest/v1/solicitudes_de_derechos', () => [
      { id: SOLICITUD, persona_id: PERSONA, tipo: 'acceso', recibida_en: '2026-11-30T12:00:00Z', vence_en: '2026-12-10T12:00:00Z', estado: 'pendiente', respondida_en: null },
    ]);
    const { estado, cuerpo } = await pedir('/solicitudes?idioma=en');
    assert.equal(estado, 200, JSON.stringify(cuerpo));
    assert.deepEqual(cuerpo.personas, [
      { id: PERSONA, nombre: 'Ana Inventada', propia: true },
      { id: PERSONA_PACIENTE, nombre: 'Beto Inventado', propia: false },
    ]);
    assert.equal(cuerpo.solicitudes[0].nombre, 'access to data');
    const [lectura] = llamadasA('GET /rest/v1/solicitudes_de_derechos');
    assert.match(lectura.url, new RegExp(`prestadora_id=eq\\.${PRESTADORA}`));
    assert.match(lectura.url, new RegExp(`persona_id=in\\.\\(${PERSONA},${PERSONA_PACIENTE}\\)`));
    assert.equal(lectura.credencial, sesionDePrueba(USUARIO));
  });

  it('la persona autorizada pide y ve sólo lo suyo', async () => {
    esTitular = false;
    respuestas.set('GET /rest/v1/solicitudes_de_derechos', () => []);
    const { estado, cuerpo } = await pedir('/solicitudes');
    assert.equal(estado, 200, JSON.stringify(cuerpo));
    assert.deepEqual(cuerpo.personas.map((p) => p.id), [PERSONA]);
    assert.equal(llamadasA('GET /rest/v1/pacientes').length, 0);
  });

  it('los derechos que se pueden pedir son los mismos que en el Panel, en el idioma pedido', async () => {
    respuestas.set('GET /rest/v1/catalogo_derechos_de_la_persona', () => [
      { clave: 'acceso', orden: 1 }, { clave: 'supresion', orden: 4 }, { clave: 'desconocido', orden: 9 },
    ]);
    const { estado, cuerpo } = await pedir('/tipos?idioma=pt-BR');
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, [
      { clave: 'acceso', nombre: 'acesso aos dados' },
      { clave: 'supresion', nombre: 'eliminação de dados' },
    ]);
  });
});

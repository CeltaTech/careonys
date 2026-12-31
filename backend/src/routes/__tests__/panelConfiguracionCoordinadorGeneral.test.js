/**
 * El Coordinador general, en Configuración, en Servicios.
 *
 *   npm test --prefix backend
 *
 * Hay que sostener cuatro cosas: que sin elección rija el Administrador, que elegirlo a él se guarde
 * vacío, que el cambio lo escriba la sesión de quien pide y quede registrado, y que un Coordinador
 * no llegue. Se levanta el router de verdad contra una base de mentira. Datos inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const PRESTADORA = '11111111-1111-1111-1111-111111111111';
const ADMIN = '22222222-2222-2222-2222-222222222222';
const COORDINADORA = '44444444-4444-4444-4444-444444444444';
const AJENA = '99999999-9999-4999-8999-999999999999';

const respuestas = new Map();
let llamadas = [];
let rol;

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => { crudo += parte; });
  req.on('end', () => {
    const direccion = new URL(req.url, 'http://interno');
    const clave = `${req.method} ${direccion.pathname}`;
    llamadas.push({ clave, cuerpo: crudo ? JSON.parse(crudo) : null, sesion: req.headers.authorization });
    const valor = respuestas.get(clave)?.(direccion.searchParams);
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
prepararCredencialDePrueba();

const { default: express } = await import('express');
await import('express-async-errors');
const { panelConfiguracionRouter } = await import('../panelConfiguracion.js');
const app = express();
app.use(express.json());
app.use('/configuracion', panelConfiguracionRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));

after(() => {
  backend.close();
  baseFalsa.close();
});

async function pedir(metodo, cuerpo) {
  const respuesta = await fetch(`http://127.0.0.1:${backend.address().port}/configuracion/coordinador-general`, {
    method: metodo,
    headers: { Authorization: sesionDePrueba(ADMIN), 'Content-Type': 'application/json' },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}
const ESCRITURA = 'POST /rest/v1/configuracion_coordinacion';
const escritura = () => llamadas.find((l) => l.clave === ESCRITURA);

beforeEach(() => {
  rol = 'admin_prestadora';
  llamadas = [];
  respuestas.clear();
  respuestas.set('GET /auth/v1/user', () => ({ id: ADMIN, aud: 'authenticated' }));
  respuestas.set('GET /rest/v1/usuarios', () => [
    { id: ADMIN, nombre: 'Administradora inventada', rol, prestadora_id: PRESTADORA },
    { id: COORDINADORA, nombre: 'Coordinadora inventada', rol: 'coordinador', prestadora_id: PRESTADORA },
  ]);
  respuestas.set('GET /rest/v1/prestadoras', () => [{ id: PRESTADORA }]);
  respuestas.set('GET /rest/v1/permisos_de_acceso', () => []);
  respuestas.set('GET /rest/v1/configuracion_coordinacion', () => []);
  respuestas.set(ESCRITURA, () => []);
});

describe('el Coordinador general en la configuración', () => {
  it('sin elección es el Administrador', async () => {
    const { estado, cuerpo } = await pedir('GET');
    assert.equal(estado, 200, JSON.stringify(cuerpo));
    assert.equal(cuerpo.coordinador_general_id, ADMIN);
    assert.deepEqual(cuerpo.personas.map((p) => p.id), [ADMIN, COORDINADORA]);
  });

  it('se guarda con la sesión de quien pide y queda registrado', async () => {
    const { estado, cuerpo } = await pedir('PUT', { coordinador_general_id: COORDINADORA });
    assert.equal(estado, 200, JSON.stringify(cuerpo));
    assert.equal(escritura().cuerpo.coordinador_general_id, COORDINADORA);
    assert.equal(escritura().cuerpo.prestadora_id, PRESTADORA);
    assert.equal(escritura().sesion, sesionDePrueba(ADMIN));
    assert.ok(llamadas.some((l) => JSON.stringify(l.cuerpo ?? '').includes('coordinador_general_anterior')), 'no quedó registrado');
  });

  it('elegir al Administrador se guarda vacío', async () => {
    assert.equal((await pedir('PUT', { coordinador_general_id: ADMIN })).estado, 200);
    assert.equal(escritura().cuerpo.coordinador_general_id, null);
  });

  it('una persona de afuera no se guarda', async () => {
    assert.equal((await pedir('PUT', { coordinador_general_id: AJENA })).estado, 400);
    assert.equal(escritura(), undefined);
  });

  it('un Coordinador no lo cambia', async () => {
    rol = 'coordinador';
    assert.equal((await pedir('PUT', { coordinador_general_id: ADMIN })).estado, 403);
    assert.equal(escritura(), undefined);
  });
});

/**
 * El Asistente confirma desde la aplicación que vuelve de sus vacaciones.
 *
 *   npm test --prefix backend
 *
 * Lo que tiene que garantizar: que todo vaya con la credencial de quien pide, que sin la función
 * contratada no haya nada que confirmar, y que unas vacaciones ajenas contesten que no existen. De
 * quién son las vacaciones lo decide la base (`scripts/probar_vuelta_de_ausencias.mjs`).
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';

const PRESTADORA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const USUARIO = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const LEGAJO = 'bbbbbbbb-bbbb-bbbb-bbbb-b0000000000b';
const AUSENCIA = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const LEER = 'POST /rest/v1/rpc/mi_vuelta_de_vacaciones';
const CONFIRMAR = 'POST /rest/v1/rpc/confirmar_mi_vuelta';

globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;

const respuestas = new Map();
let llamadas = [];

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const clave = `${req.method} ${new URL(req.url, 'http://interno').pathname}`;
    llamadas.push({ clave, cuerpo: crudo ? JSON.parse(crudo) : null, credencial: req.headers.authorization });
    const { estado = 200, valor } = respuestas.get(clave) ?? { estado: 400, valor: { message: `sin respuesta para ${clave}` } };
    const unoSolo = (req.headers.accept || '').includes('vnd.pgrst.object+json');
    res.writeHead(estado, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(unoSolo && Array.isArray(valor) ? valor[0] ?? null : valor));
  });
});

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;
prepararCredencialDePrueba();

const { default: express } = await import('express');
await import('express-async-errors');
const { appAsistentesVueltaRouter } = await import('../appAsistentesVuelta.js');

const app = express();
app.use(express.json());
app.use('/vuelta', appAsistentesVueltaRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));

after(() => {
  backend.close();
  baseFalsa.close();
});

const CREDENCIAL = sesionDePrueba(USUARIO);

async function pedir(metodo, ruta = '') {
  const respuesta = await fetch(`http://127.0.0.1:${backend.address().port}/vuelta${ruta}`, {
    method: metodo,
    headers: { Authorization: CREDENCIAL },
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

const conFuncion = (encendida) =>
  respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', { valor: { [claveDeFuncion('directa.ausencias')]: encendida } });

beforeEach(() => {
  llamadas = [];
  respuestas.clear();
  respuestas.set('GET /auth/v1/user', { valor: { id: USUARIO, aud: 'authenticated' } });
  respuestas.set('GET /rest/v1/usuarios', { valor: [{ rol: 'asistente', prestadora_id: PRESTADORA }] });
  respuestas.set('GET /rest/v1/asistentes', { valor: [{ id: LEGAJO, prestadora_id: PRESTADORA }] });
  conFuncion(true);
});

describe('la vuelta de vacaciones que falta confirmar', () => {
  it('contesta la que dice la base, pedida con la credencial del Asistente', async () => {
    const vuelta = { ausencia_id: AUSENCIA, vuelve_el: '2026-03-04' };
    respuestas.set(LEER, { valor: [vuelta] });
    assert.deepEqual(await pedir('GET'), { estado: 200, cuerpo: { vuelta } });
    assert.equal(llamadas.find((l) => l.clave === LEER).credencial, CREDENCIAL);
  });

  it('sin vacaciones por confirmar contesta vacío', async () => {
    respuestas.set(LEER, { valor: [] });
    assert.deepEqual(await pedir('GET'), { estado: 200, cuerpo: { vuelta: null } });
  });

  it('sin la función contratada contesta vacío y no le pregunta a la base', async () => {
    conFuncion(false);
    assert.deepEqual(await pedir('GET'), { estado: 200, cuerpo: { vuelta: null } });
    assert.ok(!llamadas.some((l) => l.clave === LEER));
  });
});

describe('confirmar la vuelta', () => {
  it('confirma con la credencial del Asistente y devuelve el día', async () => {
    respuestas.set(CONFIRMAR, { valor: '2026-03-04' });
    assert.deepEqual(await pedir('POST', `/${AUSENCIA}`), { estado: 200, cuerpo: { vuelve_el: '2026-03-04' } });
    const llamada = llamadas.find((l) => l.clave === CONFIRMAR);
    assert.equal(llamada.credencial, CREDENCIAL);
    assert.deepEqual(llamada.cuerpo, { p_ausencia: AUSENCIA });
  });

  it('unas vacaciones ajenas contestan que no existen', async () => {
    respuestas.set(CONFIRMAR, { estado: 400, valor: { code: 'P0001', message: 'no_encontrado' } });
    const { estado, cuerpo } = await pedir('POST', `/${AUSENCIA}`);
    assert.equal(estado, 404);
    assert.equal(cuerpo.motivo, 'no_encontrado');
  });

  it('un número mal escrito no llega a la base', async () => {
    assert.equal((await pedir('POST', '/cualquiera')).estado, 404);
    assert.ok(!llamadas.some((l) => l.clave === CONFIRMAR));
  });

  it('sin la función contratada no confirma', async () => {
    conFuncion(false);
    assert.equal((await pedir('POST', `/${AUSENCIA}`)).estado, 403);
    assert.ok(!llamadas.some((l) => l.clave === CONFIRMAR));
  });
});

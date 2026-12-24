/**
 * El delegado de protección de datos, en la configuración de la Prestadora.
 *
 *   npm test --prefix backend
 *
 * Con el router de verdad contra una base de mentira: se lee y se guarda sólo en los países que
 * nombran al delegado, cada dato se guarda sin pisar al otro, los dos pueden quedar vacíos, el
 * correo mal escrito no se guarda, todo cambio queda auditado y un Coordinador no llega.
 * Datos inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const PRESTADORA = '11111111-1111-4111-8111-111111111111';
const QUIEN_LLAMA = '22222222-2222-4222-8222-222222222222';

let llamadas = [];
let rolDeQuienLlama;
let pais;
let delegado;

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const url = new URL(req.url, 'http://interno');
    const clave = `${req.method} ${url.pathname}`;
    llamadas.push({ clave, url, cuerpo: crudo ? JSON.parse(crudo) : null });
    const unoSolo = (req.headers.accept || '').includes('vnd.pgrst.object+json');
    let filas = [];
    if (clave === 'GET /auth/v1/user') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: QUIEN_LLAMA, aud: 'authenticated' }));
      return;
    }
    if (clave === 'GET /rest/v1/usuarios') {
      filas = [{ id: QUIEN_LLAMA, rol: rolDeQuienLlama, prestadora_id: PRESTADORA, desactivada_en: null }];
    }
    if (clave === 'GET /rest/v1/prestadoras') filas = [{ id: PRESTADORA, pais }];
    if (clave === 'GET /rest/v1/delegado_de_proteccion_de_datos_por_pais') {
      filas = url.searchParams.get('pais') === 'eq.EC' ? [{ exigido: true }] : [{ exigido: false }];
    }
    if (clave === 'GET /rest/v1/delegado_de_proteccion_de_datos') filas = delegado ? [delegado] : [];
    if (clave === 'POST /rest/v1/rpc/tiene_permiso_la_sesion') filas = true;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(unoSolo && Array.isArray(filas) ? (filas[0] ?? null) : filas));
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
app.use('/api/panel/configuracion', panelConfiguracionRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const RAIZ = `http://127.0.0.1:${backend.address().port}/api/panel/configuracion/delegado-de-proteccion-de-datos`;

after(() => {
  backend.close();
  baseFalsa.close();
});

beforeEach(() => {
  llamadas = [];
  rolDeQuienLlama = 'admin_prestadora';
  pais = 'EC';
  delegado = null;
});

async function pedir(metodo, cuerpo) {
  const respuesta = await fetch(RAIZ, {
    method: metodo,
    headers: { Authorization: sesionDePrueba(QUIEN_LLAMA), 'Content-Type': 'application/json' },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

const unaFila = (llamada) => (Array.isArray(llamada.cuerpo) ? llamada.cuerpo[0] : llamada.cuerpo);
// La primera llamada de la sesión anota la entrada al Panel: eso no es parte de lo que se prueba.
const escrituras = (tabla) =>
  llamadas.filter((l) => ['POST', 'PATCH', 'DELETE'].includes(l.clave.split(' ')[0])
    && l.clave.endsWith(`/${tabla}`)
    && unaFila(l)?.accion !== 'entrada_al_panel');

const TABLA = 'delegado_de_proteccion_de_datos';

describe('el delegado de protección de datos', () => {
  it('sin nada cargado, contesta que aplica y con los dos datos vacíos', async () => {
    const { estado, cuerpo } = await pedir('GET');
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, { aplica: true, delegado: { nombre: null, correo: null } });
  });

  it('trae los datos guardados de la Prestadora de la sesión', async () => {
    delegado = { nombre: 'Delia Prueba', correo: 'delegado@ejemplo.test' };
    const { cuerpo } = await pedir('GET');
    assert.deepEqual(cuerpo.delegado, delegado);
    const lectura = llamadas.find((l) => l.clave === `GET /rest/v1/${TABLA}`);
    assert.equal(lectura.url.searchParams.get('prestadora_id'), `eq.${PRESTADORA}`);
  });

  for (const sinObligacion of ['AR', 'CL']) it(`en un país que no exige el delegado no hay nada que leer ni que guardar (${sinObligacion})`, async () => {
    pais = sinObligacion;
    assert.deepEqual((await pedir('GET')).cuerpo, { aplica: false });
    assert.equal((await pedir('PUT', { nombre: 'Delia Prueba' })).estado, 404);
    assert.equal(escrituras(TABLA).length, 0);
  });

  it('guarda un dato sin mandar el otro, y lo audita', async () => {
    assert.equal((await pedir('PUT', { correo: ' delegado@ejemplo.test ' })).estado, 200);
    const fila = unaFila(escrituras(TABLA)[0]);
    assert.equal(fila.prestadora_id, PRESTADORA);
    assert.equal(fila.correo, 'delegado@ejemplo.test');
    assert.equal(fila.actualizado_por, QUIEN_LLAMA);
    assert.equal('nombre' in fila, false);
    assert.equal(llamadas.some((l) => l.clave.startsWith('POST') && unaFila(l)?.tabla_afectada === TABLA), true);
  });

  it('un dato vaciado queda sin dato', async () => {
    assert.equal((await pedir('PUT', { nombre: '  ' })).estado, 200);
    assert.equal(unaFila(escrituras(TABLA)[0]).nombre, null);
  });

  it('rechaza sin escribir el correo mal escrito, el pedido vacío y lo que no es texto', async () => {
    for (const cuerpo of [{ correo: 'delegado@' }, {}, { nombre: 7 }]) {
      assert.equal((await pedir('PUT', cuerpo)).estado, 400);
    }
    assert.equal(escrituras(TABLA).length, 0);
  });

  it('un Coordinador no llega', async () => {
    rolDeQuienLlama = 'coordinador';
    assert.equal((await pedir('GET')).estado, 403);
    assert.equal((await pedir('PUT', { nombre: 'Delia Prueba' })).estado, 403);
    assert.equal(escrituras(TABLA).length, 0);
  });
});

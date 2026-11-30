/**
 * Cuántos minutos vale un acceso de emergencia a la información de salud: con qué sesión se lee
 * y se cambia, qué bordes se aceptan y que el cambio queda anotado.
 *
 *   node --test src/routes/__tests__/panelConfiguracionDuracionDelAccesoDeEmergencia.test.js
 *
 * Las dos cosas van con la sesión de quien pide, nunca con el trabajo de la Prestadora: quién
 * puede cambiarlo lo decide la RLS de la configuración de HCE. El valor de fábrica no lo pone el
 * backend: si falta la fila, se le pide a la base que la cree y se lee lo que ella puso.
 *
 * Se levanta el router de verdad contra una base de mentira que contesta por HTTP como la de
 * verdad. Con el sistema roto —otra credencial, otra Prestadora o el rechazo de la base tapado—
 * las pruebas dan al revés.
 *
 * Datos inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const PRESTADORA = '11111111-1111-4111-8111-111111111111';
const QUIEN_LLAMA = '22222222-2222-4222-8222-222222222222';
const MENSAJE_CRUDO = 'minutos_de_acceso_de_emergencia violates check on configuracion_de_hce';
// Lo que la base de mentira pone de fábrica al crear la fila. No es el número de la base de
// verdad a propósito: si el backend escribiera el suyo, la prueba lo notaría.
const MINUTOS_DE_FABRICA_DE_LA_BASE = 77;

let llamadas = [];
let laBaseRechaza = false;
let filaDeHce = null;

function leerCredencial(autorizacion) {
  try {
    return JSON.parse(Buffer.from(autorizacion.replace('Bearer ', '').split('.')[1], 'base64url').toString());
  } catch {
    return null;
  }
}

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const url = new URL(req.url, 'http://interno');
    const clave = `${req.method} ${url.pathname}`;
    llamadas.push({ clave, url, cuerpo: crudo, credencial: req.headers.authorization, prefer: req.headers.prefer ?? '' });
    const unoSolo = (req.headers.accept || '').includes('vnd.pgrst.object+json');
    let filas = [];
    if (clave === 'GET /auth/v1/user') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: QUIEN_LLAMA, aud: 'authenticated' }));
      return;
    }
    if (clave === 'POST /rest/v1/configuracion_de_hce' && laBaseRechaza) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ code: '23514', message: MENSAJE_CRUDO }));
      return;
    }
    if (clave === 'POST /rest/v1/configuracion_de_hce') {
      const pedido = JSON.parse(crudo || '{}');
      const fila = Array.isArray(pedido) ? pedido[0] : pedido;
      if (!filaDeHce) filaDeHce = { minutos_de_acceso_de_emergencia: MINUTOS_DE_FABRICA_DE_LA_BASE };
      if (fila.minutos_de_acceso_de_emergencia !== undefined) filaDeHce.minutos_de_acceso_de_emergencia = fila.minutos_de_acceso_de_emergencia;
    }
    if (clave === 'GET /rest/v1/configuracion_de_hce' && filaDeHce) filas = [filaDeHce];
    if (clave === 'GET /rest/v1/usuarios') filas = [{ id: QUIEN_LLAMA, rol: 'admin_prestadora', prestadora_id: PRESTADORA }];
    if (clave === 'GET /rest/v1/prestadoras') filas = [{ id: PRESTADORA }];
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(unoSolo ? (filas[0] ?? null) : filas));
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
const RAIZ = `http://127.0.0.1:${backend.address().port}/api/panel/configuracion`;

after(() => {
  backend.close();
  baseFalsa.close();
});

beforeEach(() => {
  llamadas = [];
  laBaseRechaza = false;
  filaDeHce = null;
});

async function pedir(metodo, ruta, cuerpo) {
  const respuesta = await fetch(`${RAIZ}${ruta}`, {
    method: metodo,
    headers: { Authorization: sesionDePrueba(QUIEN_LLAMA), 'Content-Type': 'application/json' },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

function conLaSesionDeQuienPide(llamada) {
  const credencial = leerCredencial(llamada.credencial ?? '');
  assert.equal(credencial?.sub, QUIEN_LLAMA, `${llamada.clave} no fue con la sesión de quien pide`);
  assert.notEqual(credencial.role, 'trabajo_sin_persona', `${llamada.clave} fue con el trabajo de la Prestadora`);
}

function unaSola(clave) {
  const encontradas = llamadas.filter((l) => l.clave === clave);
  assert.equal(encontradas.length, 1, `${clave} no se pidió una vez`);
  return encontradas[0];
}

const { MINUTOS_DE_ACCESO_DE_EMERGENCIA } = await import('../../utils/duracionDelAccesoDeEmergencia.js');
const RUTA = '/duracion-del-acceso-de-emergencia';

function cuantas(clave) {
  return llamadas.filter((l) => l.clave === clave).length;
}

describe('cuántos minutos vale un acceso de emergencia', () => {
  it('se lee con la sesión de quien pide, con los bordes de lo que se puede guardar', async () => {
    filaDeHce = { minutos_de_acceso_de_emergencia: 90 };
    const { estado, cuerpo } = await pedir('GET', RUTA);
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, { minutos: 90, bordes: MINUTOS_DE_ACCESO_DE_EMERGENCIA });
    conLaSesionDeQuienPide(unaSola('GET /rest/v1/configuracion_de_hce'));
    assert.equal(cuantas('POST /rest/v1/configuracion_de_hce'), 0, 'escribió sin hacer falta');
  });

  it('sin fila, la crea la base con su valor de fábrica y se muestra ese', async () => {
    const { estado, cuerpo } = await pedir('GET', RUTA);
    assert.equal(estado, 200);
    assert.equal(cuerpo.minutos, MINUTOS_DE_FABRICA_DE_LA_BASE);
    const alta = unaSola('POST /rest/v1/configuracion_de_hce');
    conLaSesionDeQuienPide(alta);
    assert.match(alta.prefer, /resolution=ignore-duplicates/);
    assert.deepEqual(JSON.parse(alta.cuerpo), { prestadora_id: PRESTADORA });
  });

  it('se cambia con la sesión de quien pide, en la fila de la Prestadora que la base le deja ver, y queda anotado', async () => {
    const { estado } = await pedir('PATCH', RUTA, { minutos: 30 });
    assert.equal(estado, 200);
    const cambio = unaSola('POST /rest/v1/configuracion_de_hce');
    conLaSesionDeQuienPide(cambio);
    assert.match(cambio.prefer, /resolution=merge-duplicates/);
    assert.deepEqual(JSON.parse(cambio.cuerpo), { prestadora_id: PRESTADORA, minutos_de_acceso_de_emergencia: 30 });
    const anotado = JSON.parse(unaSola('POST /rest/v1/registro_actividad').cuerpo);
    const renglon = Array.isArray(anotado) ? anotado[0] : anotado;
    assert.equal(renglon.prestadora_id, PRESTADORA);
    assert.equal(renglon.usuario_id, QUIEN_LLAMA);
    assert.equal(renglon.accion, 'modificacion_critica');
    assert.equal(renglon.tabla_afectada, 'configuracion_de_hce');
    assert.deepEqual(renglon.campos_cambiados, ['minutos_de_acceso_de_emergencia']);
  });

  it('acepta los dos bordes', async () => {
    for (const minutos of [MINUTOS_DE_ACCESO_DE_EMERGENCIA.minimo, MINUTOS_DE_ACCESO_DE_EMERGENCIA.maximo]) {
      const { estado } = await pedir('PATCH', RUTA, { minutos });
      assert.equal(estado, 200, `no aceptó ${minutos}`);
    }
  });

  it('no se cambia fuera de los bordes ni con algo que no sea un número entero', async () => {
    const { minimo, maximo } = MINUTOS_DE_ACCESO_DE_EMERGENCIA;
    for (const minutos of [undefined, null, '60', minimo - 1, maximo + 1, 60.5, 0, -10]) {
      llamadas = [];
      const { estado } = await pedir('PATCH', RUTA, { minutos });
      assert.equal(estado, 400, `pasó con ${minutos}`);
      assert.equal(cuantas('POST /rest/v1/configuracion_de_hce'), 0);
      assert.equal(cuantas('POST /rest/v1/registro_actividad'), 0);
    }
  });

  it('si la base no lo deja, no se da por cambiado, no se anota ni se muestra su texto', async () => {
    laBaseRechaza = true;
    const { estado, cuerpo } = await pedir('PATCH', RUTA, { minutos: 30 });
    assert.ok(estado >= 400, `contestó ${estado}`);
    assert.ok(!JSON.stringify(cuerpo).includes(MENSAJE_CRUDO), 'filtró el texto de la base');
    assert.equal(cuantas('POST /rest/v1/registro_actividad'), 0);
  });
});

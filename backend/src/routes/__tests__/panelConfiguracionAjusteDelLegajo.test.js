/**
 * El ajuste por índice del valor del Legajo, en la configuración.
 *
 *   npm test --prefix backend
 *
 * POR QUÉ EXISTE ESTA PRUEBA. De estas tres decisiones sale cuánto cobra cada Asistente cuando sube
 * un índice de precios: con qué índice, cada cuántos meses, y si el valor nuevo se aplica solo o
 * queda propuesto. Lo que se cuida:
 *
 *  1. Que se guarde sólo lo que difiere de fábrica. Guardado entero, quien abrió la pantalla y
 *     guardó sin tocar nada se queda con el valor viejo el día que el de fábrica cambie.
 *  2. Que un valor fuera de lo permitido no llegue a la base, y que el rechazo no la describa.
 *  3. Que las demás condiciones de cobro al Cliente no entren por acá.
 *
 * Se levanta el router de verdad contra una base de mentira. Datos inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';

import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';

// Sale de fábrica sin índice, mensual y con revisión.
const AJUSTE_DE_FABRICA = {
  indice_de_actualizacion: null,
  meses_entre_actualizaciones: 1,
  ajuste_por_indice: 'revision_previa',
};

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
const { panelConfiguracionRouter } = await import('../panelConfiguracion.js');

const app = express();
app.use(express.json());
app.use('/api/panel/configuracion', panelConfiguracionRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/panel/configuracion/ajuste-del-legajo`;

after(() => {
  backend.close();
  baseFalsa.close();
});

async function leer() {
  const respuesta = await fetch(DIRECCION, { headers: { Authorization: sesionDePrueba(USUARIO) } });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

async function guardar(condiciones) {
  const respuesta = await fetch(DIRECCION, {
    method: 'PUT',
    headers: { Authorization: sesionDePrueba(USUARIO), 'Content-Type': 'application/json' },
    body: JSON.stringify({ condiciones }),
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

/** Lo que el backend escribió, o `undefined` si no escribió nada. */
function loEscrito() {
  return llamadas.find((l) => l.clave === 'POST /rest/v1/configuracion_ajuste_del_legajo');
}

beforeEach(() => {
  llamadas = [];
  respuestas.clear();
  respuestas.set('GET /auth/v1/user', () => ({ id: USUARIO, aud: 'authenticated' }));
  respuestas.set('GET /rest/v1/usuarios', () => [{ rol: 'admin_prestadora', prestadora_id: PRESTADORA }]);
  respuestas.set('GET /rest/v1/prestadoras', () => [{ id: PRESTADORA }]);
  respuestas.set('GET /rest/v1/configuracion_ajuste_del_legajo', () => []);
  respuestas.set('POST /rest/v1/configuracion_ajuste_del_legajo', () => []);
});

describe('leer el ajuste del valor del Legajo', () => {
  it('sin nada guardado, contesta los valores de fábrica', async () => {
    const { estado, cuerpo } = await leer();
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, { condiciones: AJUSTE_DE_FABRICA });
  });

  it('lo guardado manda, y lo no guardado sale de fábrica', async () => {
    respuestas.set('GET /rest/v1/configuracion_ajuste_del_legajo', () => [
      { condiciones: { indice_de_actualizacion: 'ipc', meses_entre_actualizaciones: 3 } },
    ]);
    const { cuerpo } = await leer();
    assert.deepEqual(cuerpo.condiciones, {
      indice_de_actualizacion: 'ipc',
      meses_entre_actualizaciones: 3,
      ajuste_por_indice: 'revision_previa',
    });
  });

  it('pregunta con la sesión de quien pide, y la base acota a su Prestadora', async () => {
    await leer();
    const pregunta = llamadas.find((l) => l.clave === 'GET /rest/v1/configuracion_ajuste_del_legajo');
    assert.equal(pregunta.quien, sesionDePrueba(USUARIO));
  });

  it('quien no es de la administración no lo lee', async () => {
    respuestas.set('GET /rest/v1/usuarios', () => [{ rol: 'coordinador', prestadora_id: PRESTADORA }]);
    const { estado } = await leer();
    assert.equal(estado, 403);
  });
});

describe('guardar el ajuste del valor del Legajo', () => {
  it('guarda las tres claves para esta Prestadora', async () => {
    const { estado, cuerpo } = await guardar({
      indice_de_actualizacion: 'ipc',
      meses_entre_actualizaciones: 6,
      ajuste_por_indice: 'automatico',
    });
    assert.equal(estado, 200);
    assert.equal(cuerpo.ok, true);
    const escrito = loEscrito();
    assert.deepEqual(escrito.cuerpo.condiciones, {
      indice_de_actualizacion: 'ipc',
      meses_entre_actualizaciones: 6,
      ajuste_por_indice: 'automatico',
    });
    assert.equal(escrito.cuerpo.prestadora_id, PRESTADORA);
    assert.equal(escrito.filtros.get('on_conflict'), 'prestadora_id');
    assert.equal(escrito.quien, sesionDePrueba(USUARIO));
  });

  it('lo que llega como texto de un casillero se lee igual', async () => {
    await guardar({ meses_entre_actualizaciones: '3' });
    assert.deepEqual(loEscrito().cuerpo.condiciones, { meses_entre_actualizaciones: 3 });
  });

  it('guardar los valores de fábrica no congela nada', async () => {
    await guardar({ ...AJUSTE_DE_FABRICA, indice_de_actualizacion: '' });
    assert.deepEqual(loEscrito().cuerpo.condiciones, {});
  });

  it('una forma de ajuste que no existe se rechaza y no escribe nada', async () => {
    const { estado, cuerpo } = await guardar({ ajuste_por_indice: 'cuando_quiera' });
    assert.equal(estado, 400);
    assert.equal(cuerpo.motivo, 'dato_invalido');
    assert.equal(cuerpo.clave, 'ajuste_por_indice');
    assert.equal(loEscrito(), undefined, 'dijo que no y guardó igual');
    assert.doesNotMatch(
      String(cuerpo.error),
      /configuracion_ajuste_del_legajo|prestadora_id|jsonb|constraint|select|column|relation|PGRST/i
    );
  });

  it('cada cuántos meses sólo acepta mensual, trimestral o semestral', async () => {
    const { estado, cuerpo } = await guardar({ meses_entre_actualizaciones: 2 });
    assert.equal(estado, 400);
    assert.equal(cuerpo.clave, 'meses_entre_actualizaciones');
    assert.equal(loEscrito(), undefined);
  });

  it('las demás condiciones de cobro al Cliente no entran por acá', async () => {
    const { estado } = await guardar({ forma_de_precio: 'lista', medicion: 'hora' });
    assert.equal(estado, 200);
    assert.deepEqual(loEscrito().cuerpo.condiciones, {});
  });
});

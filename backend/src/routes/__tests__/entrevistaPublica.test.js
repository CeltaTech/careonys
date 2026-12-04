/**
 * `/api/entrevista/:prestadora/:llave` — la puerta del postulante para su entrevista.
 *
 *   npm test --prefix backend
 *
 * POR QUÉ EXISTE ESTA PRUEBA. La puerta no tiene sesión: la abre la llave del correo. Lo que se
 * prueba es que respete lo que la Prestadora tiene contratado:
 *
 *   1. SIN RECLUTAMIENTO CONTRATADO, LA LLAVE NO ABRE NADA: 403, sin buscar la entrevista.
 *   2. SIN VIDEOLLAMADA CONTRATADA, LA CITA SE VE IGUAL, PERO SIN SALA NI DIRECCIÓN.
 *
 * Qué daría con el sistema roto: si se cayera el candado, la puerta contesta 200; si la sala
 * saliera igual, la prueba de la videollamada apagada encuentra la dirección.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';
import { olvidarPedidos } from '../../middleware/topeDePedidos.js';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const PRESTADORA = '11111111-1111-1111-1111-111111111111';
const POSTULACION = '33333333-3333-3333-3333-333333333333';
const ENTREVISTA = '44444444-4444-4444-4444-444444444444';
const SALAS = 'https://salas.invalid';

const respuestas = new Map();
let llamadas = [];

// Lo que la prueba no preparó: una lectura vuelve vacía y una función de la base vuelve nula.
const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const ruta = new URL(req.url, 'http://interno').pathname;
    const clave = `${req.method} ${ruta}`;
    llamadas.push({ clave, url: req.url, cuerpo: crudo ? JSON.parse(crudo) : null });

    const preparada = respuestas.get(clave);
    let valor = typeof preparada === 'function' ? preparada({ url: req.url }) : preparada;
    if (valor === undefined && req.method === 'GET' && ruta.startsWith('/rest/v1/')) valor = [];
    if (valor === undefined && ruta.startsWith('/rest/v1/rpc/')) valor = null;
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
const { entrevistaPublicaRouter } = await import('../entrevistaPublica.js');

const app = express();
app.use(express.json());
app.use('/api/entrevista', entrevistaPublicaRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/entrevista/inventada/llave-inventada`;

after(() => {
  backend.close();
  baseFalsa.close();
});

async function abrir() {
  const respuesta = await fetch(DIRECCION);
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

const buscoLaEntrevista = () => llamadas.some((l) => l.clave === 'GET /rest/v1/entrevistas_postulacion');

// Esta prueba contesta `funciones_habilitadas` desde su propia base, y no la de `entradaDePrueba.js`.
globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;

const FUNCIONES_ENCENDIDAS = {
  [claveDeFuncion('reclutamiento.habilitado')]: true,
  [claveDeFuncion('reclutamiento.entrevista_por_videollamada')]: true,
};

beforeEach(() => {
  llamadas = [];
  respuestas.clear();
  olvidarPedidos();
  respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => ({ ...FUNCIONES_ENCENDIDAS }));
  respuestas.set('POST /rest/v1/rpc/prestadora_de_la_direccion', () => PRESTADORA);
  respuestas.set('GET /rest/v1/configuracion_prestadora', () => [{ prestadora_id: PRESTADORA, dominio: 'inventada' }]);
  // La entrevista es ahora: la sala sólo sale a la hora.
  respuestas.set('GET /rest/v1/entrevistas_postulacion', () => [{
    id: ENTREVISTA,
    prestadora_id: PRESTADORA,
    postulacion_id: POSTULACION,
    estado: 'agendada',
    agendada_para: new Date().toISOString(),
    sala_videollamada: 'sala-inventada',
    llave_publica: 'llave-inventada',
  }]);
  respuestas.set('GET /rest/v1/prestadoras', () => [{ nombre_fantasia: 'Cuidados Inventados', logo_url: null, videollamada_base_url: SALAS }]);
});

describe('con el reclutamiento y la videollamada contratados', () => {
  it('la cita sale con la dirección de la sala', async () => {
    const { estado, cuerpo } = await abrir();
    assert.equal(estado, 200);
    assert.equal(cuerpo.momento, 'ahora');
    assert.equal(cuerpo.hay_videollamada, true);
    assert.equal(cuerpo.url, `${SALAS}/sala-inventada`);
  });
});

describe('sin la videollamada contratada', () => {
  it('la cita se ve igual, sin sala ni dirección', async () => {
    respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => ({ [claveDeFuncion('reclutamiento.habilitado')]: true }));
    const { estado, cuerpo } = await abrir();
    assert.equal(estado, 200);
    assert.equal(cuerpo.momento, 'ahora');
    assert.equal(cuerpo.hay_videollamada, false);
    assert.equal(cuerpo.url, null);
  });
});

describe('sin reclutamiento contratado', () => {
  it('la llave no abre nada y la entrevista no se busca', async () => {
    respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => ({}));
    const { estado, cuerpo } = await abrir();
    assert.equal(estado, 403);
    assert.equal(cuerpo.motivo, 'funcion_no_contratada');
    assert.equal(buscoLaEntrevista(), false);
  });
});

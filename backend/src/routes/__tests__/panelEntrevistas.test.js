/**
 * `/api/panel/entrevistas` — la entrevista de una postulación, desde el Panel.
 *
 *   npm test --prefix backend
 *
 * POR QUÉ EXISTE ESTA PRUEBA. La entrevista es parte del reclutamiento, que es una función
 * contratada, y la sala de videollamada es otra. Eso es lo que se prueba:
 *
 *   1. SIN RECLUTAMIENTO CONTRATADO, NINGUNA RUTA ATIENDE: contesta 403 y no lee ni escribe
 *      ninguna entrevista.
 *   2. SIN VIDEOLLAMADA CONTRATADA, LA ENTREVISTA SE VE IGUAL, PERO SIN SALA.
 *
 * Qué daría con el sistema roto: si se cayera el candado del reclutamiento, la lectura contesta
 * 200 y la base recibe la consulta de entrevistas; si la sala saliera igual, la prueba de la
 * videollamada apagada la encuentra.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';
import { olvidarPedidos } from '../../middleware/topeDePedidos.js';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const PRESTADORA = '11111111-1111-1111-1111-111111111111';
const USUARIO = '22222222-2222-2222-2222-222222222222';
const POSTULACION = '33333333-3333-3333-3333-333333333333';
const ENTREVISTA = '44444444-4444-4444-4444-444444444444';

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
const { panelEntrevistasRouter } = await import('../panelEntrevistas.js');

const app = express();
app.use(express.json());
app.use('/api/panel/entrevistas', panelEntrevistasRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/panel/entrevistas`;

after(() => {
  backend.close();
  baseFalsa.close();
});

async function llamar(camino, opciones = {}) {
  const respuesta = await fetch(`${DIRECCION}${camino}`, {
    ...opciones,
    headers: {
      Authorization: sesionDePrueba(USUARIO),
      ...(opciones.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

const tocoLasEntrevistas = () => llamadas.some((l) => l.clave.endsWith(' /rest/v1/entrevistas_postulacion'));

function unaEntrevista() {
  return {
    id: ENTREVISTA,
    prestadora_id: PRESTADORA,
    postulacion_id: POSTULACION,
    estado: 'agendada',
    agendada_para: '2030-01-01T12:00:00Z',
    entrevistador_id: USUARIO,
    sala_videollamada: 'sala-inventada',
    llave_publica: 'llave-inventada',
  };
}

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
  respuestas.set('GET /auth/v1/user', () => ({ id: USUARIO, aud: 'authenticated' }));
  respuestas.set('GET /rest/v1/usuarios', () => [{ id: USUARIO, nombre: 'Persona inventada', rol: 'admin_prestadora', prestadora_id: PRESTADORA }]);
  respuestas.set('POST /rest/v1/rpc/tiene_permiso_la_sesion', () => true);
  respuestas.set('GET /rest/v1/entrevistas_postulacion', () => [unaEntrevista()]);
  respuestas.set('POST /rest/v1/registro_actividad', () => []);
});

describe('con el reclutamiento y la videollamada contratados', () => {
  it('la entrevista sale con su sala', async () => {
    const { estado, cuerpo } = await llamar(`/${POSTULACION}`);
    assert.equal(estado, 200);
    assert.equal(cuerpo.entrevistas[0].sala_videollamada, 'sala-inventada');
  });
});

describe('sin la videollamada contratada', () => {
  it('la entrevista se ve igual, pero sin sala', async () => {
    respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => ({ [claveDeFuncion('reclutamiento.habilitado')]: true }));
    const { estado, cuerpo } = await llamar(`/${POSTULACION}`);
    assert.equal(estado, 200);
    assert.equal(cuerpo.entrevistas.length, 1);
    assert.equal(cuerpo.entrevistas[0].sala_videollamada, null);
    assert.equal(cuerpo.entrevistas[0].estado, 'agendada');
  });
});

describe('sin reclutamiento contratado', () => {
  beforeEach(() => {
    respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => ({}));
  });

  it('no se lee ninguna entrevista', async () => {
    const { estado, cuerpo } = await llamar(`/${POSTULACION}`);
    assert.equal(estado, 403);
    assert.equal(cuerpo.motivo, 'funcion_no_contratada');
    assert.equal(tocoLasEntrevistas(), false);
  });

  it('no se agenda, no se mueve, no se cancela ni se carga el informe', async () => {
    const pedidos = [
      ['POST', `/${POSTULACION}`, { agendada_para: '2030-01-01T12:00:00Z' }],
      ['PATCH', `/${POSTULACION}`, { agendada_para: '2030-01-02T12:00:00Z' }],
      ['PATCH', `/${POSTULACION}/entrevistador`, { entrevistador_id: USUARIO }],
      ['POST', `/${POSTULACION}/informe`, { informe: 'Informe inventado' }],
      ['POST', `/${POSTULACION}/cancelacion`, { observaciones: null }],
    ];
    for (const [method, camino, cuerpo] of pedidos) {
      const respuesta = await llamar(camino, { method, body: JSON.stringify(cuerpo) });
      assert.equal(respuesta.estado, 403, `${method} ${camino}`);
      assert.equal(respuesta.cuerpo.motivo, 'funcion_no_contratada');
    }
    assert.equal(tocoLasEntrevistas(), false);
  });
});

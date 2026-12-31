/**
 * La dirección de videollamada, en Configuración, en Reclutamiento.
 *
 *   npm test --prefix backend
 *
 * Hay que sostener cuatro cosas: que se lea con la sesión de quien pide, que una dirección que no es
 * https no llegue a la base, que se escriba sólo en la fila de esa Prestadora con la credencial de su
 * trabajo, y que quien no es de la administración no la toque.
 *
 * Se levanta el router de verdad contra una base de mentira. Datos inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';

import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';

const PRESTADORA = '11111111-1111-1111-1111-111111111111';
const USUARIO = '22222222-2222-2222-2222-222222222222';

/** Qué contesta la base a cada `MÉTODO /ruta`. Cada prueba prepara lo suyo. */
const respuestas = new Map();
/** Todo lo que el backend le pidió a la base. */
let llamadas = [];

/** Lo que dice adentro una credencial, o `null` si no se puede leer. */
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
    const direccion = new URL(req.url, 'http://interno');
    const clave = `${req.method} ${direccion.pathname}`;
    llamadas.push({
      clave,
      filtros: direccion.searchParams,
      cuerpo: crudo ? JSON.parse(crudo) : null,
      credencial: leerCredencial(req.headers.authorization ?? ''),
    });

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

// El import va después de dejar puestas las variables de entorno: la conexión a la base se arma
// en el momento en que se importa, y con la dirección que haya en ese instante.
const { default: express } = await import('express');
await import('express-async-errors');
const { panelConfiguracionRouter } = await import('../panelConfiguracion.js');

const app = express();
app.use(express.json());
app.use('/api/panel/configuracion', panelConfiguracionRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/panel/configuracion/reclutamiento`;

after(() => {
  backend.close();
  baseFalsa.close();
});

async function pedir(metodo, camino = '', cuerpo) {
  const respuesta = await fetch(`${DIRECCION}${camino}`, {
    method: metodo,
    headers: { Authorization: sesionDePrueba(USUARIO), 'Content-Type': 'application/json' },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}
const guardar = (direccion) => pedir('PUT', '/videollamada', { videollamada_base_url: direccion });
const escrituras = () => llamadas.filter((l) => l.clave === 'PATCH /rest/v1/prestadoras');

globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;
let rol;

beforeEach(() => {
  rol = 'admin_prestadora';
  llamadas = [];
  respuestas.clear();
  respuestas.set('GET /auth/v1/user', () => ({ id: USUARIO, aud: 'authenticated' }));
  respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => ({ [claveDeFuncion('reclutamiento.habilitado')]: true }));
  respuestas.set('GET /rest/v1/usuarios', () => [{ id: USUARIO, nombre: 'Persona Inventada', rol, prestadora_id: PRESTADORA, activo: true }]);
  respuestas.set('GET /rest/v1/prestadoras', () => [{ id: PRESTADORA, videollamada_base_url: 'https://antes.ejemplo.com' }]);
  respuestas.set('GET /rest/v1/configuracion_reclutamiento', () => []);
  respuestas.set('PATCH /rest/v1/prestadoras', () => [{ videollamada_base_url: 'https://salas.ejemplo.com' }]);
  respuestas.set('POST /rest/v1/log_actividad', () => []);
});

describe('la dirección de videollamada en la configuración', () => {
  it('se lee junto con el Responsable, con la sesión de quien pide y de su Prestadora', async () => {
    const { estado, cuerpo } = await pedir('GET');
    assert.equal(estado, 200, JSON.stringify(cuerpo));
    assert.equal(cuerpo.videollamada_base_url, 'https://antes.ejemplo.com');
    const lectura = llamadas.find((l) => l.clave === 'GET /rest/v1/prestadoras' && l.filtros.get('select') === 'videollamada_base_url');
    assert.equal(lectura.filtros.get('id'), `eq.${PRESTADORA}`);
    assert.equal(lectura.credencial?.role, 'authenticated');
  });

  it('se guarda sólo en la fila de esa Prestadora, con la credencial de su trabajo, y queda registrada', async () => {
    const { estado, cuerpo } = await guardar('https://salas.ejemplo.com/');
    assert.equal(estado, 200, JSON.stringify(cuerpo));
    assert.deepEqual(cuerpo, { videollamada_base_url: 'https://salas.ejemplo.com' });
    assert.equal(escrituras().length, 1);
    const [escritura] = escrituras();
    assert.deepEqual(escritura.cuerpo, { videollamada_base_url: 'https://salas.ejemplo.com' });
    assert.equal(escritura.filtros.get('id'), `eq.${PRESTADORA}`);
    assert.equal(escritura.credencial?.role, 'trabajo_sin_persona');
    assert.equal(escritura.credencial.prestadora_id, PRESTADORA);
    const registro = llamadas.find((l) => l.clave.startsWith('POST') && JSON.stringify(l.cuerpo ?? '').includes('direccion_anterior'));
    assert.ok(registro, 'el cambio no quedó registrado');
  });

  it('vacía se guarda como nula', async () => {
    assert.equal((await guardar('')).estado, 200);
    assert.deepEqual(escrituras()[0].cuerpo, { videollamada_base_url: null });
  });

  it('una dirección que no es https no llega a la base', async () => {
    const { estado, cuerpo } = await guardar('http://salas.ejemplo.com');
    assert.equal(estado, 400);
    assert.equal(cuerpo.motivo, 'enlace_invalido');
    assert.equal(escrituras().length, 0);
  });

  it('un Coordinador no la cambia', async () => {
    rol = 'coordinador';
    assert.equal((await guardar('https://salas.ejemplo.com')).estado, 403);
    assert.equal(escrituras().length, 0);
  });
});

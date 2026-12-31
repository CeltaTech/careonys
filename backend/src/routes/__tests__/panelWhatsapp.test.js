/**
 * `/api/panel/whatsapp` — la bandeja de WhatsApp del Panel.
 *
 *   npm test --prefix backend
 *
 * POR QUÉ EXISTE ESTA PRUEBA. Responder y descartar son de la función de WhatsApp, que es
 * contratada. Lo que se prueba es que, sin ella, la bandeja no envía ni anota nada.
 *
 * Qué daría con el sistema roto: si se cayera el candado, descartar contesta 200 y la base recibe
 * la escritura de la conversación.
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
const CONVERSACION = '55555555-5555-5555-5555-555555555555';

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
const { panelWhatsappRouter } = await import('../panelWhatsapp.js');

const app = express();
app.use(express.json());
app.use('/api/panel/whatsapp', panelWhatsappRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/panel/whatsapp`;

after(() => {
  backend.close();
  baseFalsa.close();
});

async function enviar(camino, cuerpo = {}) {
  const respuesta = await fetch(`${DIRECCION}${camino}`, {
    method: 'POST',
    headers: { Authorization: sesionDePrueba(USUARIO), 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo),
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

// La entrada al Panel anota su propio renglón; lo que importa son las escrituras de la bandeja.
const escrituras = () => llamadas.filter((l) => ['POST', 'PATCH'].includes(l.clave.split(' ')[0])
  && !l.clave.includes('/rpc/') && !l.clave.endsWith('/registro_actividad'));
const tocoLasConversaciones = () => llamadas.some((l) => l.clave.endsWith('/rest/v1/conversaciones_whatsapp'));

// Esta prueba contesta `funciones_habilitadas` desde su propia base, y no la de `entradaDePrueba.js`.
globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;

const FUNCIONES_ENCENDIDAS = {
  [claveDeFuncion('whatsapp.habilitado')]: true,
};

beforeEach(() => {
  llamadas = [];
  respuestas.clear();
  olvidarPedidos();
  respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => ({ ...FUNCIONES_ENCENDIDAS }));
  respuestas.set('GET /auth/v1/user', () => ({ id: USUARIO, aud: 'authenticated' }));
  respuestas.set('GET /rest/v1/usuarios', () => [{ id: USUARIO, rol: 'admin_prestadora', prestadora_id: PRESTADORA }]);
  respuestas.set('POST /rest/v1/rpc/tiene_permiso_la_sesion', () => true);
  respuestas.set('GET /rest/v1/conversaciones_whatsapp', () => [{ id: CONVERSACION, telefono: '+5400000000', prestadora_id: PRESTADORA }]);
  respuestas.set('PATCH /rest/v1/conversaciones_whatsapp', () => [{ id: CONVERSACION }]);
  respuestas.set('POST /rest/v1/registro_actividad', () => []);
});

describe('con WhatsApp contratado', () => {
  it('descartar da la conversación por atendida', async () => {
    const { estado, cuerpo } = await enviar(`/conversaciones/${CONVERSACION}/descartar`);
    assert.equal(estado, 200);
    assert.equal(cuerpo.ok, true);
    const cambio = llamadas.find((l) => l.clave === 'PATCH /rest/v1/conversaciones_whatsapp');
    assert.equal(cambio.cuerpo.requiere_atencion_coordinador, false);
  });
});

describe('sin WhatsApp contratado', () => {
  beforeEach(() => {
    respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => ({}));
  });

  it('no se responde: nada sale ni se anota', async () => {
    const { estado, cuerpo } = await enviar(`/conversaciones/${CONVERSACION}/responder`, { texto: 'Respuesta inventada' });
    assert.equal(estado, 403);
    assert.equal(cuerpo.motivo, 'funcion_no_contratada');
    assert.equal(tocoLasConversaciones(), false);
    assert.equal(escrituras().length, 0);
  });

  it('no se descarta: la conversación queda como estaba', async () => {
    const { estado, cuerpo } = await enviar(`/conversaciones/${CONVERSACION}/descartar`);
    assert.equal(estado, 403);
    assert.equal(cuerpo.motivo, 'funcion_no_contratada');
    assert.equal(tocoLasConversaciones(), false);
    assert.equal(escrituras().length, 0);
  });
});

describe('la emergencia de una conversación', () => {
  const CLAVE = 'PATCH /rest/v1/emergencias_por_whatsapp';

  it('queda atendida a nombre de quien la marcó, y la conversación deja de pedir atención', async () => {
    respuestas.set(CLAVE, () => [{ id: 'una' }]);
    const { estado } = await enviar(`/conversaciones/${CONVERSACION}/emergencia-atendida`);
    assert.equal(estado, 200);
    const cierre = llamadas.find((l) => l.clave === CLAVE);
    assert.equal(cierre.cuerpo.atendida_por, USUARIO);
    assert.ok(cierre.cuerpo.atendida_at);
    const cambio = llamadas.find((l) => l.clave === 'PATCH /rest/v1/conversaciones_whatsapp');
    assert.equal(cambio.cuerpo.requiere_atencion_coordinador, false);
  });

  it('si no hay ninguna abierta a su alcance, no toca la conversación', async () => {
    respuestas.set(CLAVE, () => []);
    const { estado } = await enviar(`/conversaciones/${CONVERSACION}/emergencia-atendida`);
    assert.equal(estado, 404);
    assert.equal(llamadas.some((l) => l.clave === 'PATCH /rest/v1/conversaciones_whatsapp'), false);
  });
});

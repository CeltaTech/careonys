/**
 * Pedir una medicación desde la aplicación del Cliente, y lo que queda abierto aunque no esté
 * contratado.
 *
 *   npm test --prefix backend
 *
 * Dos errores:
 *
 *   1. QUE SIN EL PEDIDO DE MEDICACIÓN CONTRATADO SE PUEDA CARGAR UNA INDICACIÓN. Las vías, los
 *      tipos, el consentimiento y la carga se cierran, antes de recibir la receta.
 *   2. QUE SE ESCONDA HISTORIA CLÍNICA. La medicación ya indicada del Paciente se sigue viendo.
 *
 * Los datos son inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';

const PRESTADORA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USUARIO = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CLIENTE = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const PACIENTE = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const VIA = 'ffffffff-ffff-4fff-8fff-ffffffffffff';

const respuestas = new Map();
let llamadas = [];
let funciones;

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const ruta = new URL(req.url, 'http://interno').pathname;
    const clave = `${req.method} ${ruta}`;
    llamadas.push({ clave });
    const preparada = respuestas.get(clave);
    const valor = typeof preparada === 'function' ? preparada() : preparada;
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

// Esta prueba contesta `funciones_habilitadas` desde su propia base, y no la de `entradaDePrueba.js`.
globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;

const { default: express } = await import('express');
await import('express-async-errors');
const { appClientesMedicacionRouter } = await import('../appClientesMedicacion.js');

const app = express();
app.use(express.json());
app.use('/api/app-clientes/medicacion', appClientesMedicacionRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/app-clientes/medicacion`;

after(() => {
  backend.close();
  baseFalsa.close();
});

beforeEach(() => {
  llamadas = [];
  respuestas.clear();
  funciones = {
    [claveDeFuncion('directa.habilitado')]: true,
    [claveDeFuncion('directa.medicacion')]: true,
    [claveDeFuncion('directa.pedido_de_medicacion')]: true,
  };
  // El titular del Cliente, que ve todo: sin configuración de visibilidad ni accesos repartidos.
  respuestas.set('GET /auth/v1/user', { id: USUARIO });
  respuestas.set('GET /rest/v1/usuarios', [{ rol: 'cliente', prestadora_id: PRESTADORA }]);
  respuestas.set('GET /rest/v1/clientes', [{ id: CLIENTE }]);
  respuestas.set('GET /rest/v1/personas_autorizadas', []);
  respuestas.set('GET /rest/v1/configuracion_visibilidad_app', []);
  respuestas.set('GET /rest/v1/permisos_personas_autorizadas', []);
  respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => funciones);
  respuestas.set('GET /rest/v1/vias_administracion', [{ id: VIA, clave: 'oral' }]);
  respuestas.set('GET /rest/v1/pacientes', [{ id: PACIENTE, prestadora_id: PRESTADORA, cliente_id: CLIENTE }]);
  respuestas.set('GET /rest/v1/indicaciones_medicacion', []);
  respuestas.set('POST /rest/v1/rpc/leer_informacion_de_salud', []);
  respuestas.set('POST /rest/v1/registro_actividad', []);
});

async function pedir(metodo, ruta) {
  const respuesta = await fetch(`${DIRECCION}${ruta}`, {
    method: metodo,
    headers: { Authorization: sesionDePrueba(USUARIO) },
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

async function cargarIndicacion() {
  const cuerpo = new FormData();
  cuerpo.append('medicamento', 'Medicamento de prueba');
  cuerpo.append('prescripcion', new Blob([new Uint8Array([0x25, 0x50, 0x44, 0x46])], { type: 'application/pdf' }), 'receta.pdf');
  const respuesta = await fetch(`${DIRECCION}/${PACIENTE}`, {
    method: 'POST',
    headers: { Authorization: sesionDePrueba(USUARIO) },
    body: cuerpo,
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

const apagarElPedido = () => {
  funciones = { [claveDeFuncion('directa.habilitado')]: true, [claveDeFuncion('directa.medicacion')]: true };
};

describe('la función contratada', () => {
  it('con el pedido de medicación encendido, las vías se leen', async () => {
    const { estado, cuerpo } = await pedir('GET', '/vias');
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, { vias: [{ id: VIA, clave: 'oral' }] });
  });

  it('con el pedido de medicación apagado, pedir una medicación contesta que no está contratado', async () => {
    apagarElPedido();
    const resultados = [
      await pedir('GET', '/vias'),
      await pedir('GET', `/vias/${VIA}/tipos`),
      await pedir('GET', '/consentimiento'),
      await cargarIndicacion(),
    ];
    for (const { estado, cuerpo } of resultados) {
      assert.equal(estado, 403);
      assert.equal(cuerpo.motivo, 'funcion_no_contratada');
    }
    assert.equal(llamadas.some((l) => l.clave === 'GET /rest/v1/vias_administracion'), false);
    assert.equal(llamadas.some((l) => l.clave.startsWith('POST /storage/v1/')), false);
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/indicaciones_medicacion'), false);
  });
});

describe('la historia clínica no se esconde por la función contratada', () => {
  it('la medicación ya indicada del Paciente se ve con el pedido de medicación apagado', async () => {
    apagarElPedido();
    const { estado, cuerpo } = await pedir('GET', `/${PACIENTE}`);
    assert.notEqual(cuerpo.motivo, 'funcion_no_contratada');
    assert.equal(estado, 200);
  });
});

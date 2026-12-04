/**
 * La bandeja del pedido de medicación en el Panel, y lo que queda abierto aunque no esté contratado.
 *
 *   npm test --prefix backend
 *
 * Dos errores, y los dos se pagan caro:
 *
 *   1. QUE SIN EL PEDIDO DE MEDICACIÓN CONTRATADO SE PUEDA REVISAR UNA INDICACIÓN. La bandeja,
 *      aceptar, rechazar, imprimir para firmar y subir el documento firmado se cierran.
 *   2. QUE SE ESCONDA HISTORIA CLÍNICA. El documento firmado que ya está guardado y la receta ya
 *      cargada son historia clínica del Paciente: la Prestadora los ve siempre, tenga o no la
 *      función.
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
const INDICACION = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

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
    let valor;
    if (ruta.startsWith('/storage/v1/object/sign/')) {
      valor = { signedURL: `${ruta.replace('/storage/v1', '')}?token=enlace-de-mentira` };
    } else {
      const preparada = respuestas.get(clave);
      valor = typeof preparada === 'function' ? preparada() : preparada;
    }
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
const { panelMedicacionRouter } = await import('../panelMedicacion.js');

const app = express();
app.use(express.json());
app.use('/api/panel/medicacion', panelMedicacionRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/panel/medicacion`;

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
  respuestas.set('GET /auth/v1/user', { id: USUARIO, aud: 'authenticated' });
  respuestas.set('GET /rest/v1/usuarios', [{ rol: 'admin_prestadora', prestadora_id: PRESTADORA }]);
  respuestas.set('POST /rest/v1/rpc/tiene_permiso_la_sesion', true);
  respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => funciones);
  respuestas.set('GET /rest/v1/indicaciones_medicacion', []);
  respuestas.set('POST /rest/v1/rpc/leer_informacion_de_salud', []);
  respuestas.set('POST /rest/v1/registro_actividad', []);
  respuestas.set('GET /rest/v1/consentimientos_medicacion', [
    { archivo_firmado_url: `${PRESTADORA}/consentimientos/${INDICACION}.pdf` },
  ]);
});

async function pedir(metodo, ruta, cuerpo) {
  const respuesta = await fetch(`${DIRECCION}${ruta}`, {
    method: metodo,
    headers: { Authorization: sesionDePrueba(USUARIO), 'Content-Type': 'application/json' },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

async function subirFirmado() {
  const cuerpo = new FormData();
  cuerpo.append('archivo', new Blob([new Uint8Array([0x25, 0x50, 0x44, 0x46])], { type: 'application/pdf' }), 'firmado.pdf');
  const respuesta = await fetch(`${DIRECCION}/${INDICACION}/documento-firmado`, {
    method: 'POST',
    headers: { Authorization: sesionDePrueba(USUARIO) },
    body: cuerpo,
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

/** Si la ruta llegó a leer las indicaciones, directo o por la lectura de información de salud. */
const leyoLasIndicaciones = () => llamadas.some((l) =>
  l.clave.includes('indicaciones_medicacion') || l.clave === 'POST /rest/v1/rpc/leer_informacion_de_salud');

const apagarElPedido = () => {
  funciones = { [claveDeFuncion('directa.habilitado')]: true, [claveDeFuncion('directa.medicacion')]: true };
};

describe('la función contratada', () => {
  it('con el pedido de medicación encendido, la bandeja se lee', async () => {
    const { estado, cuerpo } = await pedir('GET', '/pendientes');
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, { pendientes: [] });
    assert.equal(leyoLasIndicaciones(), true);
  });

  it('con el pedido de medicación apagado, la bandeja y cada acción contestan que no está contratado', async () => {
    apagarElPedido();
    const resultados = [
      await pedir('GET', '/pendientes'),
      await pedir('POST', `/${INDICACION}/aceptar`, {}),
      await pedir('POST', `/${INDICACION}/rechazar`, { motivo: 'otro' }),
      await pedir('GET', `/${INDICACION}/para-firmar`),
      await subirFirmado(),
    ];
    for (const { estado, cuerpo } of resultados) {
      assert.equal(estado, 403);
      assert.equal(cuerpo.motivo, 'funcion_no_contratada');
    }
    assert.equal(leyoLasIndicaciones(), false);
    assert.equal(llamadas.some((l) => l.clave.startsWith('POST /storage/v1/')), false);
    assert.equal(llamadas.some((l) => l.clave.startsWith('POST /rest/v1/rpc/revisar')), false);
  });
});

describe('la historia clínica no se esconde por la función contratada', () => {
  it('el documento firmado ya guardado se ve con el pedido de medicación apagado', async () => {
    apagarElPedido();
    const { estado, cuerpo } = await pedir('GET', `/${INDICACION}/documento-firmado`);
    assert.equal(estado, 200);
    assert.ok(cuerpo.url.includes(`/object/sign/prescripciones-medicacion/${PRESTADORA}/`));
  });

  it('la receta ya cargada se ve con el pedido de medicación apagado', async () => {
    apagarElPedido();
    const ruta = `${PRESTADORA}/receta.pdf`;
    const { estado, cuerpo } = await pedir('GET', `/archivo-url?ruta=${encodeURIComponent(ruta)}`);
    assert.equal(estado, 200);
    assert.ok(cuerpo.url.includes(`/object/sign/prescripciones-medicacion/${ruta}`));
  });
});

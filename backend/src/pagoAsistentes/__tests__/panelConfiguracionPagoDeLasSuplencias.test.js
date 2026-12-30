/**
 * El pago de las suplencias en la configuración: descontar al titular que faltó y compensar al
 * suplente.
 *
 *   npm test --prefix backend
 *
 * POR QUÉ EXISTE ESTA PRUEBA. Cada envío del Panel trae sólo lo que cambió, y tiene que guardarse
 * sólo eso: la fila es la misma de la regla y el calendario de pago, y no se la puede pisar. Además, un importe fuera de
 * lugar o una decisión encendida sin importe no tienen que llegar a la base.
 *
 * Se levanta el router de verdad contra una base de mentira. Datos inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';

import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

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
prepararCredencialDePrueba();

const { default: express } = await import('express');
await import('express-async-errors');
const { montarPagoAsistentes } = await import('../../adaptadores/pagoAsistentes.js');

const app = express();
app.use(express.json());
montarPagoAsistentes(app);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/panel/pago-asistentes/v1/suplencias`;

after(() => {
  backend.close();
  baseFalsa.close();
});

async function guardar(cuerpo) {
  const respuesta = await fetch(DIRECCION, {
    method: 'PATCH',
    headers: { Authorization: sesionDePrueba(USUARIO), 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo),
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

const escrituras = () => llamadas.filter((l) => l.clave === 'POST /rest/v1/configuracion_pago_asistentes');

/** Lo que la Prestadora tiene guardado antes del envío. */
let guardado;

beforeEach(() => {
  llamadas = [];
  guardado = {
    penalizar_titular_activa: false, penalizar_titular_modo: null, penalizar_titular_valor: null,
    compensar_suplente_activa: false, compensar_suplente_modo: null, compensar_suplente_valor: null,
    compensar_reemplazo_cancelado_activa: false, compensar_reemplazo_cancelado_modo: null, compensar_reemplazo_cancelado_valor: null,
  };
  respuestas.clear();
  respuestas.set('GET /auth/v1/user', () => ({ id: USUARIO, aud: 'authenticated' }));
  respuestas.set('GET /rest/v1/usuarios', () => [{ rol: 'admin_prestadora', prestadora_id: PRESTADORA }]);
  respuestas.set('GET /rest/v1/prestadoras', () => [{ id: PRESTADORA, pais: 'AR' }]);
  respuestas.set('GET /rest/v1/configuracion_pago_asistentes', () => [guardado]);
  respuestas.set('POST /rest/v1/configuracion_pago_asistentes', () => []);
  respuestas.set('POST /rest/v1/registro_actividad', () => []);
  respuestas.set('GET /rest/v1/advertencias_legales', () => [
    { funcion_clave: 'penalizacion_inasistencias', texto_advertencia: 'Texto inventado.' },
  ]);
  respuestas.set('POST /rest/v1/auditoria_advertencias_legales', () => []);
});

describe('la advertencia legal del descuento al titular', () => {
  const registros = () => llamadas.filter((l) => l.clave === 'POST /rest/v1/auditoria_advertencias_legales');
  const ENCENDER = { penalizar_titular_modo: 'suma_fija', penalizar_titular_valor: 1000, penalizar_titular_activa: true };

  it('al encenderlo queda registrado quién fue y qué texto se le mostró', async () => {
    const { estado } = await guardar(ENCENDER);
    assert.equal(estado, 200);
    assert.deepEqual(registros().map((l) => l.cuerpo), [{
      prestadora_id: PRESTADORA,
      usuario_id: USUARIO,
      funcion_clave: 'penalizacion_inasistencias',
      jurisdiccion: 'AR',
      texto_mostrado: 'Texto inventado.',
    }]);
    const consulta = llamadas.find((l) => l.clave === 'GET /rest/v1/advertencias_legales');
    assert.equal(consulta.filtros.get('funcion_clave'), 'in.(penalizacion_inasistencias)');
  });

  it('apagarlo, cambiar su importe o encender otra decisión no registra ninguna', async () => {
    await guardar({ penalizar_titular_activa: false });
    await guardar({ penalizar_titular_modo: 'suma_fija', penalizar_titular_valor: 2000 });
    await guardar({ compensar_suplente_modo: 'suma_fija', compensar_suplente_valor: 5000, compensar_suplente_activa: true });
    assert.equal(escrituras().length, 3);
    assert.equal(registros().length, 0);
  });

  it('en un país sin documento legal se enciende y no registra ninguna', async () => {
    respuestas.set('GET /rest/v1/advertencias_legales', () => []);
    const { estado } = await guardar(ENCENDER);
    assert.equal(estado, 200);
    assert.equal(registros().length, 0);
  });

  it('si el descuento no se guarda, no registra ninguna', async () => {
    respuestas.delete('POST /rest/v1/configuracion_pago_asistentes');
    const { estado } = await guardar(ENCENDER);
    assert.notEqual(estado, 200);
    assert.equal(registros().length, 0);
  });

  it('si el registro falla, el descuento se guarda igual', async () => {
    respuestas.delete('POST /rest/v1/auditoria_advertencias_legales');
    const { estado } = await guardar(ENCENDER);
    assert.equal(estado, 200);
    assert.equal(escrituras().length, 1);
  });
});

describe('el pago de las suplencias en la configuración', () => {
  it('guarda la forma y el importe, y nada más de la fila', async () => {
    const { estado } = await guardar({ penalizar_titular_modo: 'porcentaje', penalizar_titular_valor: 50 });
    assert.equal(estado, 200);
    assert.equal(escrituras().length, 1);
    const fila = escrituras()[0].cuerpo;
    const sinFecha = { ...fila };
    delete sinFecha.updated_at;
    assert.deepEqual(sinFecha, { prestadora_id: PRESTADORA, penalizar_titular_modo: 'porcentaje', penalizar_titular_valor: 50 });
    assert.equal(escrituras()[0].filtros.get('on_conflict'), 'prestadora_id');
  });

  it('enciende en el mismo envío que trae la forma y el importe', async () => {
    const { estado } = await guardar({ compensar_suplente_modo: 'suma_fija', compensar_suplente_valor: 5000, compensar_suplente_activa: true });
    assert.equal(estado, 200);
    assert.equal(escrituras()[0].cuerpo.compensar_suplente_activa, true);
    assert.equal(escrituras()[0].cuerpo.compensar_suplente_moneda, undefined, 'la moneda la pone la base');
  });

  it('enciende con el interruptor solo si ya había forma e importe guardados', async () => {
    guardado = { ...guardado, penalizar_titular_modo: 'suma_fija', penalizar_titular_valor: 1000 };
    const { estado } = await guardar({ penalizar_titular_activa: true });
    assert.equal(estado, 200);
    assert.deepEqual(Object.keys(escrituras()[0].cuerpo).sort(), ['penalizar_titular_activa', 'prestadora_id', 'updated_at']);
  });

  it('no enciende una decisión sin forma ni importe', async () => {
    const { estado } = await guardar({ penalizar_titular_activa: true });
    assert.equal(estado, 400);
    assert.equal(escrituras().length, 0);
  });

  it('guarda la compensación al reemplazo cancelado, encendida con su forma y su importe', async () => {
    const { estado } = await guardar({
      compensar_reemplazo_cancelado_modo: 'porcentaje', compensar_reemplazo_cancelado_valor: 25, compensar_reemplazo_cancelado_activa: true,
    });
    assert.equal(estado, 200);
    const fila = escrituras()[0].cuerpo;
    assert.equal(fila.compensar_reemplazo_cancelado_activa, true);
    assert.equal(fila.compensar_reemplazo_cancelado_modo, 'porcentaje');
    assert.equal(fila.compensar_reemplazo_cancelado_valor, 25);
    assert.equal(fila.compensar_reemplazo_cancelado_moneda, undefined, 'la moneda la pone la base');
  });

  it('no enciende la compensación al reemplazo cancelado sin forma ni importe', async () => {
    const { estado } = await guardar({ compensar_reemplazo_cancelado_activa: true });
    assert.equal(estado, 400);
    assert.equal(escrituras().length, 0);
  });

  it('apaga siempre, aunque no haya importe', async () => {
    const { estado } = await guardar({ compensar_suplente_activa: false });
    assert.equal(estado, 200);
  });

  for (const [caso, cuerpo] of [
    ['un modo desconocido', { penalizar_titular_modo: 'doble', penalizar_titular_valor: 10 }],
    ['un importe en cero', { penalizar_titular_modo: 'suma_fija', penalizar_titular_valor: 0 }],
    ['un importe negativo', { compensar_suplente_modo: 'suma_fija', compensar_suplente_valor: -5 }],
    ['un porcentaje de más de cien', { compensar_suplente_modo: 'porcentaje', compensar_suplente_valor: 101 }],
    ['un porcentaje de más de cien al reemplazo cancelado', { compensar_reemplazo_cancelado_modo: 'porcentaje', compensar_reemplazo_cancelado_valor: 101 }],
    ['la moneda del reemplazo cancelado', { compensar_reemplazo_cancelado_moneda: 'USD' }],
    ['un importe que no es número', { compensar_suplente_modo: 'suma_fija', compensar_suplente_valor: 'mil' }],
    ['la forma sin el importe', { penalizar_titular_modo: 'porcentaje' }],
    ['el interruptor que no es sí ni no', { penalizar_titular_activa: 'si' }],
    ['el descuento al titular que avisó que no es sí ni no', { penalizar_titular_que_aviso: 'no' }],
    ['un campo desconocido', { penalizar_titular_activa: true, penalizar_titular_moneda: 'USD' }],
    ['un envío vacío', {}],
  ]) {
    it(`rechaza ${caso} sin escribir`, async () => {
      const { estado } = await guardar(cuerpo);
      assert.equal(estado, 400);
      assert.equal(escrituras().length, 0);
    });
  }

  it('guarda si al titular que avisó su demora se le descuenta', async () => {
    const { estado } = await guardar({ penalizar_titular_que_aviso: false });
    assert.equal(estado, 200);
    assert.equal(escrituras()[0].cuerpo.penalizar_titular_que_aviso, false);
  });

  it('el porcentaje de cien entra', async () => {
    const { estado } = await guardar({ compensar_suplente_modo: 'porcentaje', compensar_suplente_valor: 100 });
    assert.equal(estado, 200);
  });

  it('escribe con el trabajo de la Prestadora y deja constancia del cambio', async () => {
    await guardar({ compensar_suplente_activa: false });
    assert.notEqual(escrituras()[0].quien, sesionDePrueba(USUARIO));
    const constancia = llamadas.find((l) => l.clave === 'POST /rest/v1/registro_actividad');
    assert.ok(constancia, 'no quedó constancia del cambio');
  });
});

describe('leer el pago de las suplencias', () => {
  async function leer() {
    const respuesta = await fetch(DIRECCION, { headers: { Authorization: sesionDePrueba(USUARIO) } });
    return { estado: respuesta.status, cuerpo: await respuesta.json() };
  }

  it('sin nada guardado, las tres decisiones están apagadas y sin importe', async () => {
    respuestas.set('GET /rest/v1/configuracion_pago_asistentes', () => []);
    const { estado, cuerpo } = await leer();
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, {
      penalizar_titular_activa: false, penalizar_titular_modo: null, penalizar_titular_valor: null, penalizar_titular_moneda: null,
      compensar_suplente_activa: false, compensar_suplente_modo: null, compensar_suplente_valor: null, compensar_suplente_moneda: null,
      compensar_reemplazo_cancelado_activa: false, compensar_reemplazo_cancelado_modo: null,
      compensar_reemplazo_cancelado_valor: null, compensar_reemplazo_cancelado_moneda: null,
      penalizar_titular_que_aviso: true,
    });
  });

  it('contesta si al titular que avisó su demora se le descuenta', async () => {
    respuestas.set('GET /rest/v1/configuracion_pago_asistentes', () => [{ ...guardado, penalizar_titular_que_aviso: false }]);
    const { cuerpo } = await leer();
    assert.equal(cuerpo.penalizar_titular_que_aviso, false);
  });

  it('contesta la compensación al reemplazo cancelado con su moneda', async () => {
    respuestas.set('GET /rest/v1/configuracion_pago_asistentes', () => [{
      ...guardado,
      compensar_reemplazo_cancelado_activa: true, compensar_reemplazo_cancelado_modo: 'suma_fija',
      compensar_reemplazo_cancelado_valor: 3000, compensar_reemplazo_cancelado_moneda: 'ARS',
    }]);
    const { cuerpo } = await leer();
    assert.equal(cuerpo.compensar_reemplazo_cancelado_activa, true);
    assert.equal(cuerpo.compensar_reemplazo_cancelado_valor, 3000);
    assert.equal(cuerpo.compensar_reemplazo_cancelado_moneda, 'ARS');
    const pregunta = llamadas.find((l) => l.clave === 'GET /rest/v1/configuracion_pago_asistentes');
    assert.match(pregunta.filtros.get('select'), /compensar_reemplazo_cancelado_moneda/);
  });

  it('contesta lo guardado, con la moneda, y sólo los trece campos', async () => {
    respuestas.set('GET /rest/v1/configuracion_pago_asistentes', () => [{
      ...guardado,
      penalizar_titular_activa: true, penalizar_titular_modo: 'suma_fija', penalizar_titular_valor: 1000, penalizar_titular_moneda: 'ARS',
    }]);
    const { cuerpo } = await leer();
    assert.equal(cuerpo.penalizar_titular_activa, true);
    assert.equal(cuerpo.penalizar_titular_valor, 1000);
    assert.equal(cuerpo.penalizar_titular_moneda, 'ARS');
    assert.equal(Object.keys(cuerpo).length, 13);
    const pregunta = llamadas.find((l) => l.clave === 'GET /rest/v1/configuracion_pago_asistentes');
    assert.equal(pregunta.quien, sesionDePrueba(USUARIO));
    assert.doesNotMatch(pregunta.filtros.get('select'), /regla|frecuencia/);
  });

  it('quien no es de la administración no la lee', async () => {
    respuestas.set('GET /rest/v1/usuarios', () => [{ rol: 'coordinador', prestadora_id: PRESTADORA }]);
    const { estado } = await leer();
    assert.equal(estado, 403);
  });
});

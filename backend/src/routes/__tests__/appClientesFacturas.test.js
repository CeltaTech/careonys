/**
 * La ventanilla de la factura: qué ve el Cliente de lo que se le cobra.
 *
 *   npm test --prefix backend
 *
 * ACÁ SE PRUEBA UNA PANTALLA QUE MUESTRA PLATA DE OTROS, así que los casos están escritos por el
 * error que evitan, y son cinco:
 *
 *   1. QUE UN CLIENTE VEA LA FACTURA DE OTRA. Estas consultas entran a la base con la credencial
 *      de la persona, y es la protección por fila la que separa a un Cliente de otro. Si una
 *      volviera a la llave maestra, se saltearía esa protección sin que nada fallara: por eso se
 *      comprueba con qué credencial sale cada una.
 *   2. QUE EL TOTAL LLEGUE SIN DECIR DE QUÉ ES. Un importe sin desglose no se puede comprobar ni
 *      discutir, y quien paga tiene que poder hacer las dos cosas.
 *   3. QUE UN COBRO ANULADO DESAPAREZCA. Anular no es borrar: un pago que se anotó y después se
 *      dio de baja, sacado de la pantalla, es indistinguible de uno que nunca existió.
 *   4. QUE SE ENTRE POR UNA PUERTA QUE NO ES LA DE SIEMPRE. Las dos que ya existen son el
 *      interruptor de la Prestadora y el acceso que el titular reparte, y esto no agrega ninguna.
 *   5. QUE HAYA DOS NÚMEROS PARA LA MISMA PREGUNTA. Con un software de cobranzas conectado, cuánto
 *      debe el Cliente lo sabe él; la resta de este lado no se entrega, y tampoco se manda un cero
 *      en su lugar, que se leería como que no debe nada.
 *
 * Los datos son inventados.
 */
import { strict as assert } from 'node:assert';
import { beforeEach, describe, it, after } from 'node:test';
import { createServer } from 'node:http';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const PRESTADORA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USUARIO = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CLIENTE = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const FACTURA = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const PACIENTE = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

/** Qué contesta la base a cada `MÉTODO /ruta`. Cada prueba prepara lo suyo. */
const respuestas = new Map();
/** Todo lo que el backend le pidió a la base, con la dirección entera: los filtros van ahí. */
let llamadas = [];

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const ruta = new URL(req.url, 'http://interno').pathname;
    const clave = `${req.method} ${ruta}`;
    llamadas.push({ clave, url: req.url, autorizacion: req.headers.authorization });

    const preparada = respuestas.get(clave);
    const valor = typeof preparada === 'function' ? preparada({ url: req.url }) : preparada;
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

// La base de mentira contesta qué funciones tiene encendidas la Prestadora.
globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;
prepararCredencialDePrueba();

const { default: express } = await import('express');
await import('express-async-errors');
const { appClientesRouter } = await import('../appClientes.js');

const app = express();
app.use(express.json());
app.use('/api/app-clientes', appClientesRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/app-clientes`;

after(() => {
  backend.close();
  baseFalsa.close();
});

/** La credencial de la persona de la prueba. La de la llave maestra es otra: `clave-de-mentira`. */
let credencial;

async function pedir(ruta) {
  credencial = sesionDePrueba(USUARIO);
  const respuesta = await fetch(`${DIRECCION}${ruta}`, {
    headers: { Authorization: credencial },
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

/**
 * La sesión de una persona autorizada: quién es, qué muestra la Prestadora y qué le dieron.
 *
 * Se prepara como titular por defecto —que ve todo— y cada prueba cambia lo suyo.
 */
function sesionDelCliente({
  visibilidad = null,
  accesos = null,
  titular = true,
  sigueLaCobranza = true,
  entregaLaFactura = true,
} = {}) {
  respuestas.set('GET /auth/v1/user', { id: USUARIO });
  respuestas.set('GET /rest/v1/usuarios', [{ rol: 'cliente', prestadora_id: PRESTADORA }]);
  respuestas.set('GET /rest/v1/clientes', titular ? [{ id: CLIENTE }] : []);
  respuestas.set('GET /rest/v1/personas_autorizadas', titular ? [] : [{ cliente_id: CLIENTE }]);
  respuestas.set('GET /rest/v1/configuracion_visibilidad_app', visibilidad ?? []);
  respuestas.set('GET /rest/v1/permisos_personas_autorizadas', accesos ?? []);
  // Quién lleva la cobranza y quién reparte la factura. Sin fila configurada las lleva este
  // sistema, que es como nace: sólo se guarda lo apagado.
  const regla = {};
  if (!sigueLaCobranza) regla.sigue_la_cobranza = false;
  if (!entregaLaFactura) regla.entrega_la_factura = false;
  respuestas.set(
    'GET /rest/v1/configuracion_facturacion_clientes',
    Object.keys(regla).length === 0 ? [] : [{ regla }]
  );
  // Cuáles facturas tienen el comprobante guardado. Ninguna, que es como nacen.
  respuestas.set('GET /rest/v1/facturas_cliente', []);
  // Lo que la Prestadora tiene contratado: las facturas para la familia, encendidas.
  respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', {
    [claveDeFuncion('directa.habilitado')]: true,
    [claveDeFuncion('directa.facturacion')]: true,
    [claveDeFuncion('directa.facturas_para_la_familia')]: true,
  });
}

const SALDO = {
  factura_id: FACTURA,
  periodo: '2026-08-01',
  moneda: 'ARS',
  monto_total: '25000.00',
  cobrado: '10000.00',
  saldo: '15000.00',
  estado: 'pendiente',
  fecha_emision: '2026-08-31',
  fecha_vencimiento: '2026-09-10',
};

beforeEach(() => {
  respuestas.clear();
  llamadas = [];
  sesionDelCliente();
});

/** Todas las direcciones con las que se consultó esa tabla en este pedido. */
function consultasA(tabla) {
  return llamadas.filter((l) => l.clave === `GET /rest/v1/${tabla}`).map((l) => l.url);
}

/** Con qué credencial se consultó esa tabla, una por consulta. */
function credencialesDe(tabla) {
  return llamadas.filter((l) => l.clave === `GET /rest/v1/${tabla}`).map((l) => l.autorizacion);
}

describe('la lista de facturas del Cliente', () => {
  it('devuelve lo facturado, lo cobrado y lo que falta, del más nuevo al más viejo', async () => {
    respuestas.set('GET /rest/v1/saldos_cliente', [SALDO]);

    const { estado, cuerpo } = await pedir('/facturas');
    assert.equal(estado, 200);
    assert.equal(cuerpo.facturas.length, 1);
    assert.equal(cuerpo.facturas[0].saldo, '15000.00');

    const [url] = consultasA('saldos_cliente');
    assert.ok(url.includes('order=periodo.desc'), url);
  });

  it('y la consulta lleva el filtro de Cliente y sale con la credencial de la persona', async () => {
    respuestas.set('GET /rest/v1/saldos_cliente', []);
    await pedir('/facturas');

    const [url] = consultasA('saldos_cliente');
    assert.ok(url.includes(`cliente_id=eq.${CLIENTE}`), url);
    assert.deepEqual(credencialesDe('saldos_cliente'), [credencial]);
  });

  it('sin facturas contesta una lista vacía, no un error', async () => {
    respuestas.set('GET /rest/v1/saldos_cliente', []);
    const { estado, cuerpo } = await pedir('/facturas');
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo.facturas, []);
  });
});

describe('el desglose de una factura', () => {
  it('viene con un renglón por lo que se cobró, diciendo de qué es', async () => {
    respuestas.set('GET /rest/v1/saldos_cliente', [SALDO]);
    respuestas.set('GET /rest/v1/facturas_cliente_items', [
      { id: 1, descripcion: 'Acompañamiento — Juana Pérez', monto: '15000.00', moneda: 'ARS', paciente_id: PACIENTE, servicio_id: null },
      { id: 2, descripcion: 'Enfermería — Juana Pérez', monto: '10000.00', moneda: 'ARS', paciente_id: PACIENTE, servicio_id: null },
    ]);
    respuestas.set('GET /rest/v1/cobros_cliente', []);

    const { estado, cuerpo } = await pedir(`/facturas/${FACTURA}`);
    assert.equal(estado, 200);
    assert.equal(cuerpo.renglones.length, 2);
    assert.equal(cuerpo.renglones[0].descripcion, 'Acompañamiento — Juana Pérez');
    assert.equal(cuerpo.factura.monto_total, '25000.00');
  });

  it('el cobro anulado llega igual, marcado, y no desaparece de la pantalla', async () => {
    respuestas.set('GET /rest/v1/saldos_cliente', [SALDO]);
    respuestas.set('GET /rest/v1/facturas_cliente_items', []);
    respuestas.set('GET /rest/v1/cobros_cliente', [
      { id: 1, monto: '10000.00', moneda: 'ARS', fecha_cobro: '2026-09-02', medio: 'transferencia', estado: 'registrado' },
      { id: 2, monto: '5000.00', moneda: 'ARS', fecha_cobro: '2026-09-01', medio: 'efectivo', estado: 'anulado' },
    ]);

    const { cuerpo } = await pedir(`/facturas/${FACTURA}`);
    assert.equal(cuerpo.cobros.length, 2);
    assert.equal(cuerpo.cobros[1].estado, 'anulado');
  });

  it('el motivo de la anulación no viaja: es una nota interna de la Prestadora', async () => {
    respuestas.set('GET /rest/v1/saldos_cliente', [SALDO]);
    respuestas.set('GET /rest/v1/facturas_cliente_items', []);
    respuestas.set('GET /rest/v1/cobros_cliente', []);
    await pedir(`/facturas/${FACTURA}`);

    const [url] = consultasA('cobros_cliente');
    const select = new URL(url, 'http://interno').searchParams.get('select');
    assert.ok(!select.includes('motivo_anulacion'), select);
    assert.ok(!select.includes('observaciones'), select);
  });

  it('la factura de otro Cliente no se encuentra', async () => {
    // La base falsa contesta vacío justamente porque el filtro va puesto. Si el filtro faltara,
    // la consulta traería la factura ajena y esta prueba fallaría con un 200.
    respuestas.set('GET /rest/v1/saldos_cliente', []);
    const { estado } = await pedir(`/facturas/${FACTURA}`);
    assert.equal(estado, 404);
  });

  it('y las tres consultas del desglose salen con la credencial de la persona', async () => {
    respuestas.set('GET /rest/v1/saldos_cliente', [SALDO]);
    respuestas.set('GET /rest/v1/facturas_cliente_items', []);
    respuestas.set('GET /rest/v1/cobros_cliente', []);
    await pedir(`/facturas/${FACTURA}`);

    for (const tabla of ['saldos_cliente', 'facturas_cliente_items', 'cobros_cliente']) {
      const urls = consultasA(tabla);
      assert.equal(urls.length, 1, tabla);
      assert.deepEqual(credencialesDe(tabla), [credencial], tabla);
    }
  });
});

describe('cuando la cobranza la lleva otro software', () => {
  /**
   * Lo que se prueba acá es que no haya un segundo número para la misma pregunta. Con un software
   * de cobranzas conectado, cuánto debe el Cliente lo sabe él; si esta ventanilla entregara igual
   * la resta de este lado, la contradicción la vería justamente quien paga.
   *
   * Y no alcanza con que el número sea cero o vacío: la clave no tiene que estar. Un cero dice que
   * no debe nada, y eso es una afirmación que este sistema ya no puede hacer.
   */
  beforeEach(() => {
    sesionDelCliente({ sigueLaCobranza: false });
  });

  it('la lista no trae ni el saldo, ni lo cobrado, ni el estado', async () => {
    respuestas.set('GET /rest/v1/saldos_cliente', [SALDO]);

    const { estado, cuerpo } = await pedir('/facturas');
    assert.equal(estado, 200);
    assert.equal(cuerpo.sigue_la_cobranza, false);
    for (const calculado of ['saldo', 'cobrado', 'estado']) {
      assert.ok(!(calculado in cuerpo.facturas[0]), `llegó ${calculado}`);
    }
  });

  it('y sigue trayendo el período y lo facturado, que son datos guardados', async () => {
    respuestas.set('GET /rest/v1/saldos_cliente', [SALDO]);

    const { cuerpo } = await pedir('/facturas');
    assert.equal(cuerpo.facturas[0].monto_total, '25000.00');
    assert.equal(cuerpo.facturas[0].moneda, 'ARS');
    assert.equal(cuerpo.facturas[0].periodo, '2026-08-01');
  });

  it('el desglose tampoco los trae', async () => {
    respuestas.set('GET /rest/v1/saldos_cliente', [SALDO]);
    respuestas.set('GET /rest/v1/facturas_cliente_items', []);
    respuestas.set('GET /rest/v1/cobros_cliente', []);

    const { estado, cuerpo } = await pedir(`/facturas/${FACTURA}`);
    assert.equal(estado, 200);
    assert.equal(cuerpo.sigue_la_cobranza, false);
    for (const calculado of ['saldo', 'cobrado', 'estado']) {
      assert.ok(!(calculado in cuerpo.factura), `llegó ${calculado}`);
    }
    assert.equal(cuerpo.factura.monto_total, '25000.00');
  });

  it('y con el seguimiento acá los tres llegan, que es como se venía trabajando', async () => {
    sesionDelCliente({ sigueLaCobranza: true });
    respuestas.set('GET /rest/v1/saldos_cliente', [SALDO]);

    const { cuerpo } = await pedir('/facturas');
    assert.equal(cuerpo.sigue_la_cobranza, true);
    assert.equal(cuerpo.facturas[0].saldo, '15000.00');
    assert.equal(cuerpo.facturas[0].cobrado, '10000.00');
    assert.equal(cuerpo.facturas[0].estado, 'pendiente');
  });

  it('la pregunta lleva el filtro de Prestadora: no se lee la configuración de otra', async () => {
    respuestas.set('GET /rest/v1/saldos_cliente', []);
    await pedir('/facturas');

    const [url] = consultasA('configuracion_facturacion_clientes');
    assert.ok(url.includes(`prestadora_id=eq.${PRESTADORA}`), url);
  });

  it('la pregunta la hace el trabajo de esa Prestadora, no la llave maestra ni el Cliente', async () => {
    respuestas.set('GET /rest/v1/saldos_cliente', []);
    await pedir('/facturas');

    const [autorizacion] = credencialesDe('configuracion_facturacion_clientes');
    const adentro = JSON.parse(Buffer.from(autorizacion.replace('Bearer ', '').split('.')[1], 'base64url').toString());
    assert.equal(adentro.role, 'trabajo_sin_persona');
    assert.equal(adentro.prestadora_id, PRESTADORA);
  });
});

describe('el comprobante de la factura que baja el Cliente', () => {
  /**
   * Lo que se cuida acá es que el comprobante de un Cliente no quede al alcance de otro, y que con el
   * interruptor apagado no se diga ni que existe. Contar que hay un archivo que no se puede bajar
   * es peor que no decir nada.
   */
  it('la lista avisa cuáles tiena mano, sin decir dónde está guardado', async () => {
    respuestas.set('GET /rest/v1/saldos_cliente', [SALDO]);
    respuestas.set('GET /rest/v1/facturas_cliente', [{ id: FACTURA }]);

    const { estado, cuerpo } = await pedir('/facturas');
    assert.equal(estado, 200);
    assert.equal(cuerpo.entrega_la_factura, true);
    assert.equal(cuerpo.facturas[0].tiene_comprobante, true);
    assert.ok(!('comprobante_archivo' in cuerpo.facturas[0]));
  });

  it('y la consulta del comprobante lleva el filtro de Cliente y sale con la credencial de la persona', async () => {
    respuestas.set('GET /rest/v1/saldos_cliente', [SALDO]);
    await pedir('/facturas');

    const [url] = consultasA('facturas_cliente');
    assert.ok(url.includes(`cliente_id=eq.${CLIENTE}`), url);
    assert.deepEqual(credencialesDe('facturas_cliente'), [credencial]);
  });

  it('con la entrega apagada no se dice ni que el comprobante existe', async () => {
    sesionDelCliente({ entregaLaFactura: false });
    respuestas.set('GET /rest/v1/saldos_cliente', [SALDO]);
    respuestas.set('GET /rest/v1/facturas_cliente', [{ id: FACTURA }]);

    const { cuerpo } = await pedir('/facturas');
    assert.equal(cuerpo.entrega_la_factura, false);
    assert.ok(!('tiene_comprobante' in cuerpo.facturas[0]));
  });

  it('la dirección para bajarlo sale con el filtro de Cliente puesto', async () => {
    respuestas.set('GET /rest/v1/facturas_cliente', [{ comprobante_archivo: null }]);
    const { estado } = await pedir(`/facturas/${FACTURA}/comprobante`);
    assert.equal(estado, 404);

    const [url] = consultasA('facturas_cliente');
    assert.ok(url.includes(`cliente_id=eq.${CLIENTE}`), url);
    assert.deepEqual(credencialesDe('facturas_cliente'), [credencial]);
  });

  it('con la entrega apagada, bajarlo tampoco se puede', async () => {
    sesionDelCliente({ entregaLaFactura: false });
    const { estado } = await pedir(`/facturas/${FACTURA}/comprobante`);
    assert.equal(estado, 404);
    assert.equal(consultasA('facturas_cliente').length, 0);
  });
});

describe('quién entra', () => {
  it('la Prestadora que apagó la función corta el pedido, aunque la persona lo tenga', async () => {
    sesionDelCliente({ visibilidad: [{ clave: 'cliente_pagos_y_suscripcion', visible: false }] });
    const { estado, cuerpo } = await pedir('/facturas');
    assert.equal(estado, 403);
    assert.equal(cuerpo.motivo, 'no_disponible');
  });

  it('a quien el titular no le dio el dinero, tampoco', async () => {
    sesionDelCliente({
      titular: false,
      accesos: [{ clave: 'persona_autorizada_dinero', permitido: false }],
    });
    const { estado, cuerpo } = await pedir('/facturas');
    assert.equal(estado, 403);
    assert.equal(cuerpo.motivo, 'sin_acceso');
  });

  it('y quien sí lo tiene entra, sin ser el titular', async () => {
    sesionDelCliente({
      titular: false,
      accesos: [{ clave: 'persona_autorizada_dinero', permitido: true }],
    });
    respuestas.set('GET /rest/v1/saldos_cliente', [SALDO]);
    const { estado } = await pedir('/facturas');
    assert.equal(estado, 200);
  });
});

describe('sin las facturas para la familia contratadas', () => {
  it('las tres direcciones contestan 403 con el motivo de función no contratada, sin leer ninguna factura', async () => {
    respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', { [claveDeFuncion('directa.habilitado')]: true });
    respuestas.set('GET /rest/v1/saldos_cliente', [SALDO]);
    for (const ruta of ['/facturas', `/facturas/${FACTURA}`, `/facturas/${FACTURA}/comprobante`]) {
      llamadas = [];
      const { estado, cuerpo } = await pedir(ruta);
      assert.equal(estado, 403, ruta);
      assert.equal(cuerpo.motivo, 'funcion_no_contratada', ruta);
      assert.equal(consultasA('saldos_cliente').length, 0, ruta);
      assert.equal(consultasA('facturas_cliente').length, 0, ruta);
    }
  });
});

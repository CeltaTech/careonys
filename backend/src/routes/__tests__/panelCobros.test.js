/**
 * Pruebas de los cobros del Cliente y del saldo que sale de restarlos.
 *
 * Usan el banco de pruebas que ya trae Node adentro (`node --test`), sin instalar nada, igual
 * que el resto de las pruebas del backend:
 *
 *   npm test --prefix backend
 *
 * Dos clases de prueba conviven acá. Las comprobaciones sueltas —qué monto se admite, qué
 * medio, cómo se lee un período— se prueban llamando a las funciones directamente. Todo lo
 * demás, que no es una cuenta sino una conversación con la base, se prueba levantando el backend
 * de verdad contra una base de mentira que contesta lo que cada prueba le prepara. Así lo que
 * se comprueba es el camino entero —permiso, filtros, escritura— y no una imitación.
 *
 * Y hay una prueba que mira otra cosa: que cada consulta de la ruta vaya con la credencial de
 * quien pide y no con la llave maestra. Lo que separa la plata de una Prestadora de la de otra es
 * la protección por fila de la base, y esa protección sólo actúa si la base sabe quién pregunta.
 * Lo que esta prueba no puede ver es la protección en sí: la base de mentira no la tiene. Eso lo
 * prueba `scripts/probar_aislamiento.mjs` contra una base de verdad.
 */
import { strict as assert } from 'node:assert';
import { after, afterEach, beforeEach, describe, it, mock } from 'node:test';
import { createServer } from 'node:http';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { diaEnLaZona } from '../../utils/relojDeLaPrestadora.js';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';

// Lo encendido en la Prestadora lo contesta la base de mentira de esta prueba, no la de
// `entradaDePrueba.js`: así cada prueba puede apagar la facturación.
globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;
const FACTURACION = claveDeFuncion('directa.facturacion');
let funcionesEncendidas = {};

// «Hoy» se cuenta en la zona de la Prestadora, como lo cuenta el sistema: en hora universal, a la
// noche de Argentina ya es el día siguiente y la prueba fallaría sin que el sistema esté mal.
const ZONA_DE_LA_PRESTADORA = 'America/Argentina/Buenos_Aires';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

// ---------------------------------------------------------------------------------------
// La base de mentira
// ---------------------------------------------------------------------------------------

const PRESTADORA = '11111111-1111-1111-1111-111111111111';
const USUARIO = '22222222-2222-2222-2222-222222222222';
const FACTURA = '33333333-3333-3333-3333-333333333333';
const CLIENTE = '44444444-4444-4444-4444-444444444444';

/** Qué contesta la base a cada `MÉTODO /ruta`. Cada prueba prepara lo suyo. */
const respuestas = new Map();
/** Todo lo que el backend le pidió a la base, con la dirección entera: los filtros van ahí. */
let llamadas = [];

let rolDelUsuario = 'admin_prestadora';

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const ruta = new URL(req.url, 'http://interno').pathname;
    const clave = `${req.method} ${ruta}`;
    // Lo que se sube al depósito de archivos llega crudo, no como JSON.
    const esJson = (req.headers['content-type'] || '').includes('json');
    const cuerpo = crudo && esJson ? JSON.parse(crudo) : null;
    llamadas.push({
      clave,
      url: req.url,
      cuerpo,
      credencial: req.headers.authorization,
    });

    const preparada = respuestas.get(clave);
    const valor = typeof preparada === 'function'
      ? preparada(cuerpo, new URL(req.url, 'http://interno').searchParams)
      : preparada;
    if (valor === undefined) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: `la prueba no preparó respuesta para ${clave}` }));
      return;
    }

    // Una prueba puede pedir que la base conteste un error, que es como se imita el choque
    // contra el índice único de la referencia externa.
    if (valor && valor.__estado) {
      res.writeHead(valor.__estado, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(valor.__cuerpo));
      return;
    }

    // `.single()` pide una fila sola con este encabezado; `.maybeSingle()` sobre una lectura
    // pide la lista y la achica del lado del backend. Se imita eso y nada más.
    const unoSolo = (req.headers.accept || '').includes('vnd.pgrst.object+json');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(unoSolo && Array.isArray(valor) ? valor[0] ?? null : valor));
  });
});

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;
prepararCredencialDePrueba();

// El import va después de dejar puestas las variables de entorno: la conexión a la base se
// arma en el momento en que se importa, y con la dirección que haya en ese instante.
const { default: express } = await import('express');
await import('express-async-errors');
const {
  panelCobrosRouter,
  aDosDecimales,
  loQueEstaMalEnElCobro,
  primerDiaDelPeriodo,
  ORIGENES_DE_AFUERA,
  TOPE_DEL_LOTE,
} = await import('../panelCobros.js');

const app = express();
app.use(express.json());
app.use('/api/panel/cobros', panelCobrosRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/panel/cobros`;

after(() => {
  backend.close();
  baseFalsa.close();
});

/** La credencial que mandó el último pedido: la base tiene que recibir esa y ninguna otra. */
let credencialEnviada = null;

async function pedir(metodo, ruta, cuerpo) {
  credencialEnviada = sesionDePrueba(USUARIO);
  const respuesta = await fetch(`${DIRECCION}${ruta}`, {
    method: metodo,
    headers: { Authorization: credencialEnviada, 'Content-Type': 'application/json' },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

const FACTURA_EN_LA_BASE = {
  id: FACTURA,
  prestadora_id: PRESTADORA,
  cliente_id: CLIENTE,
  periodo: '2026-08-01',
  periodo_hasta: '2026-08-31',
  monto_total: '100000.00',
  moneda: 'ARS',
  estado: 'pendiente',
  fecha_emision: '2026-08-01',
  fecha_vencimiento: '2026-08-31',
};

function saldoConCobrado(cobrado, estado = 'pendiente', origenes = ['panel'], aCobrar = 100000) {
  return {
    factura_id: FACTURA,
    prestadora_id: PRESTADORA,
    cliente_id: CLIENTE,
    periodo: '2026-08-01',
    moneda: 'ARS',
    monto_total: '100000.00',
    monto_facturado: aCobrar === 100000 ? null : String(aCobrar.toFixed(2)),
    monto_a_cobrar: String(aCobrar.toFixed(2)),
    correcciones_neto: '0.00',
    correcciones_contadas: 0,
    cobrado: String(cobrado.toFixed(2)),
    saldo: String((aCobrar - cobrado).toFixed(2)),
    estado,
    estado_guardado: estado,
    fecha_emision: '2026-08-01',
    fecha_vencimiento: '2026-08-31',
    cobros_contados: cobrado > 0 ? 1 : 0,
    ultimo_cobro_fecha: cobrado > 0 ? '2026-08-10' : null,
    origenes: cobrado > 0 ? origenes : [],
    actualizado_en: '2026-08-10T12:00:00Z',
  };
}

beforeEach(() => {
  llamadas = [];
  rolDelUsuario = 'admin_prestadora';
  respuestas.clear();
  respuestas.set('GET /auth/v1/user', () => ({ id: USUARIO, aud: 'authenticated' }));
  respuestas.set('GET /rest/v1/usuarios', () => [{ rol: rolDelUsuario, prestadora_id: PRESTADORA }]);
  respuestas.set('GET /rest/v1/prestadoras', () => [{ zona_horaria: ZONA_DE_LA_PRESTADORA }]);
  respuestas.set('POST /rest/v1/rpc/tiene_permiso_la_sesion', () => true);
  funcionesEncendidas = { [FACTURACION]: true };
  respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => funcionesEncendidas);
  // Sin ninguna elección guardada rige la de fábrica: se cobran las horas cubiertas.
  respuestas.set('GET /rest/v1/elecciones_de_horas', () => []);
  // De fábrica la cobranza la sigue este sistema, que es lo que hace la mayoría. Las pruebas del
  // caso conectado pisan esta respuesta.
  respuestas.set('GET /rest/v1/configuracion_facturacion_clientes', () => [{ regla: {} }]);
  // La factura como está guardada. Se consulta para saber si ya tiene el comprobante que baja el
  // Cliente; las pruebas que la cambian pisan esta respuesta.
  respuestas.set('GET /rest/v1/facturas_cliente', () => [FACTURA_EN_LA_BASE]);
  // Los ítems de la factura. Las pruebas que miran los ítems pisan esta respuesta.
  respuestas.set('GET /rest/v1/facturas_cliente_items', () => []);
  // Los medios de pago salen de la lista `medios_de_pago_del_cliente` de la base. Acá contesta
  // las seis que siembra la migración, más una propia de esta Prestadora, que es el caso que antes
  // no existía.
  respuestas.set('GET /rest/v1/opciones_de_lista', () =>
    ['transferencia', 'efectivo', 'tarjeta', 'debito_automatico', 'cheque', 'otro', 'billetera_virtual'].map(
      (clave) => ({ clave, prestadora_id: clave === 'billetera_virtual' ? PRESTADORA : null }),
    ),
  );
});

/** Deja a la Prestadora con la cobranza en manos de otro software. */
function laCobranzaEsDeAfuera() {
  respuestas.set('GET /rest/v1/configuracion_facturacion_clientes', () => [
    { regla: { sigue_la_cobranza: false } },
  ]);
}

/**
 * Lo que no hace esta ruta con la credencial de quien pide: la entrada de la persona, que resuelve
 * el middleware; el registro de actividad; quién lleva la cobranza, que lo lee el trabajo de la
 * Prestadora; y las lecturas que la ruta o `utils/` hacen todavía con la llave maestra, cada una
 * con su motivo escrito al lado.
 */
const CON_LA_MAESTRA = [
  '/usuarios',
  '/registro_actividad',
  '/configuracion_facturacion_clientes',
  '/opciones_de_lista',
  '/personas',
];

/** Todas las consultas a la base que hizo la ruta con la credencial de quien pide. */
function consultasDeLaRuta() {
  return llamadas.filter(
    (l) => l.clave.includes(' /rest/v1/') && !CON_LA_MAESTRA.some((t) => l.clave.endsWith(t))
  );
}

/**
 * Cada consulta de la ruta fue con la credencial de quien pide, y ninguna lleva escrito el filtro
 * de la Prestadora de la sesión: qué filas ve lo decide la base.
 */
function todoConLaCredencialDeQuienPide(minimo, { salvo = [] } = {}) {
  const consultas = consultasDeLaRuta().filter((l) => !salvo.some((clave) => l.clave === clave));
  assert.ok(consultas.length >= minimo, 'la ruta tiene que haber consultado la base');
  for (const consulta of consultas) {
    assert.equal(consulta.credencial, credencialEnviada, `${consulta.clave} no fue con la credencial de quien pide`);
    assert.ok(
      !consulta.url.includes(`prestadora_id=eq.${PRESTADORA}`),
      `${consulta.clave} filtró por la Prestadora de la sesión: ${consulta.url}`
    );
  }
}

/** Los Clientes se leyeron, y con la credencial de quien pide: los pendientes de conformidad los esconde la base. */
function clientesConLaCredencialDeQuienPide(lectura = 'POST /rest/v1/rpc/nombres_de_los_clientes') {
  const lecturas = llamadas.filter((l) => l.clave === lectura);
  assert.ok(lecturas.length > 0, 'la ruta tiene que haber leído los Clientes');
  for (const lectura of lecturas) {
    assert.equal(lectura.credencial, credencialEnviada, 'los Clientes no fueron con la credencial de quien pide');
  }
}

// ---------------------------------------------------------------------------------------
// Lo que se comprueba antes de tocar la base
// ---------------------------------------------------------------------------------------

describe('la facturación es una función contratada', () => {
  it('con la función apagada, la lista de saldos contesta que no está contratada', async () => {
    funcionesEncendidas = {};
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(0)]);
    const r = await pedir('GET', '/saldos?desde=2026-08-01&hasta=2026-08-31');
    assert.equal(r.estado, 403);
    assert.equal(r.cuerpo.motivo, 'funcion_no_contratada');
    assert.ok(!llamadas.some((l) => l.clave.endsWith('/saldos_cliente')), 'no se tenía que leer la base');
  });

  it('con otra función encendida y la facturación apagada, tampoco se generan facturas', async () => {
    funcionesEncendidas = { [claveDeFuncion('directa.habilitado')]: true };
    const r = await pedir('POST', '/facturas/generar', { desde: '2026-08-01', hasta: '2026-08-31' });
    assert.equal(r.estado, 403);
    assert.equal(r.cuerpo.motivo, 'funcion_no_contratada');
  });

  it('con la función apagada, marcar a quién se le factura también se niega', async () => {
    funcionesEncendidas = {};
    const r = await pedir('PUT', `/servicios/${CLIENTE}/responsables-de-pagos/${FACTURA}/factura`, { encendida: true });
    assert.equal(r.estado, 403);
    assert.equal(r.cuerpo.motivo, 'funcion_no_contratada');
  });
});

describe('qué cobro se admite', () => {
  // Los medios ya no se escriben en el código: salen de la lista `medios_de_pago_del_cliente` de
  // la base y quien comprueba los recibe. Acá se le pasan a mano los que sembró la migración.
  const ADMITIDOS = ['transferencia', 'efectivo', 'tarjeta', 'debito_automatico', 'cheque', 'otro'];

  it('un monto de cero o negativo no es un cobro', () => {
    assert.ok(loQueEstaMalEnElCobro({ monto: 0, medio: 'efectivo' }, ADMITIDOS));
    assert.ok(loQueEstaMalEnElCobro({ monto: -500, medio: 'efectivo' }, ADMITIDOS));
  });

  it('un medio que no está en la lista se rechaza antes de llegar a la base', () => {
    assert.ok(loQueEstaMalEnElCobro({ monto: 100, medio: 'trueque' }, ADMITIDOS));
    for (const medio of ADMITIDOS) {
      assert.equal(loQueEstaMalEnElCobro({ monto: 100, medio }, ADMITIDOS), null);
    }
  });

  it('una opción propia de la Prestadora se admite igual que una del producto', () => {
    assert.ok(loQueEstaMalEnElCobro({ monto: 100, medio: 'billetera_virtual' }, ADMITIDOS));
    assert.equal(
      loQueEstaMalEnElCobro({ monto: 100, medio: 'billetera_virtual' }, [...ADMITIDOS, 'billetera_virtual']),
      null,
    );
  });

  it('sin lista de medios no se admite ninguno: un control que no supo contra qué comparar niega', () => {
    assert.ok(loQueEstaMalEnElCobro({ monto: 100, medio: 'efectivo' }));
    assert.ok(loQueEstaMalEnElCobro({ monto: 100, medio: 'efectivo' }, null));
    assert.ok(loQueEstaMalEnElCobro({ monto: 100, medio: 'efectivo' }, []));
  });

  it('una fecha que no es una fecha se rechaza', () => {
    assert.ok(loQueEstaMalEnElCobro({ monto: 100, medio: 'efectivo', fecha_cobro: '10/08/2026' }, ADMITIDOS));
    assert.equal(
      loQueEstaMalEnElCobro({ monto: 100, medio: 'efectivo', fecha_cobro: '2026-08-10' }, ADMITIDOS),
      null,
    );
  });

  it('sin fecha también se admite: la de hoy es la que corresponde a un cobro que entra ahora', () => {
    assert.equal(loQueEstaMalEnElCobro({ monto: 100, medio: 'efectivo' }, ADMITIDOS), null);
  });
});

describe('el período', () => {
  it('se lee como el primer día del mes', () => {
    assert.equal(primerDiaDelPeriodo('2026-08'), '2026-08-01');
  });

  it('un mes que no existe no se lee', () => {
    assert.equal(primerDiaDelPeriodo('2026-13'), null);
    assert.equal(primerDiaDelPeriodo('2026-00'), null);
    assert.equal(primerDiaDelPeriodo('agosto'), null);
    assert.equal(primerDiaDelPeriodo(undefined), null);
  });
});

describe('los centavos', () => {
  it('un importe se guarda con dos decimales y no con los que traiga', () => {
    assert.equal(aDosDecimales(1000.005), 1000.01);
    assert.equal(aDosDecimales('2500.4567'), 2500.46);
  });
});

// ---------------------------------------------------------------------------------------
// Los saldos
// ---------------------------------------------------------------------------------------

describe('con un software de cobranzas conectado, acá no se calcula', () => {
  it('la lista de saldos no se entrega, y la resta ni siquiera se consulta', async () => {
    laCobranzaEsDeAfuera();

    const { estado } = await pedir('GET', '/saldos?periodo=2026-08');
    assert.equal(estado, 409);
    assert.ok(!llamadas.some((l) => l.clave === 'GET /rest/v1/saldos_cliente'));
  });

  it('el detalle de una factura tampoco', async () => {
    laCobranzaEsDeAfuera();

    const { estado } = await pedir('GET', `/facturas/${FACTURA}`);
    assert.equal(estado, 409);
    assert.ok(!llamadas.some((l) => l.clave === 'GET /rest/v1/saldos_cliente'));
  });

  it('sin nada conectado no cambia nada: el saldo calculado sigue saliendo', async () => {
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(40000)]);
    respuestas.set('POST /rest/v1/rpc/nombres_de_los_clientes', () => [{ cliente_id: CLIENTE, nombre: 'Prueba, Ana' }]);

    const { estado, cuerpo } = await pedir('GET', '/saldos?periodo=2026-08');
    assert.equal(estado, 200);
    assert.equal(cuerpo[0].saldo, '60000.00');
  });
});

describe('el estado de cuenta que llegó de afuera', () => {
  const ESTADO_QUE_LLEGO = {
    cliente_id: CLIENTE,
    saldo: '48500.50',
    moneda: 'ARS',
    atrasado: true,
    dias_de_atraso: 12,
    vencimiento_mas_antiguo: '2026-08-10',
    fecha_del_estado: '2026-09-17',
    informado_at: '2026-09-17T10:00:00Z',
  };

  it('se entrega tal como llegó, con el nombre del Cliente al lado', async () => {
    respuestas.set('GET /rest/v1/estado_de_cuenta_externo_vigente', () => [ESTADO_QUE_LLEGO]);
    respuestas.set('POST /rest/v1/rpc/nombres_de_los_clientes', () => [{ cliente_id: CLIENTE, nombre: 'Prueba, Ana' }]);

    const { estado, cuerpo } = await pedir('GET', '/estados-de-cuenta');
    assert.equal(estado, 200);
    assert.equal(cuerpo.length, 1);
    assert.equal(cuerpo[0].saldo, '48500.50');
    assert.equal(cuerpo[0].moneda, 'ARS');
    assert.equal(cuerpo[0].atrasado, true);
    assert.equal(cuerpo[0].dias_de_atraso, 12);
    assert.equal(cuerpo[0].cliente_nombre, 'Prueba, Ana');
  });

  it('no se mezcla con la resta de este sistema: esa vista no se consulta', async () => {
    respuestas.set('GET /rest/v1/estado_de_cuenta_externo_vigente', () => [ESTADO_QUE_LLEGO]);
    respuestas.set('POST /rest/v1/rpc/nombres_de_los_clientes', () => [{ cliente_id: CLIENTE, nombre: 'Prueba, Ana' }]);

    await pedir('GET', '/estados-de-cuenta');

    assert.ok(!llamadas.some((l) => l.clave === 'GET /rest/v1/saldos_cliente'));
    assert.ok(!llamadas.some((l) => l.clave === 'GET /rest/v1/cobros_cliente'));
  });

  it('lo que no se informó queda vacío, y no se completa con nada', async () => {
    respuestas.set('GET /rest/v1/estado_de_cuenta_externo_vigente', () => [
      {
        cliente_id: CLIENTE,
        saldo: '-1200.00',
        moneda: 'USD',
        atrasado: false,
        dias_de_atraso: null,
        vencimiento_mas_antiguo: null,
        fecha_del_estado: null,
        informado_at: '2026-09-17T10:00:00Z',
      },
    ]);
    respuestas.set('POST /rest/v1/rpc/nombres_de_los_clientes', () => [{ cliente_id: CLIENTE, nombre: 'Prueba, Ana' }]);

    const { cuerpo } = await pedir('GET', '/estados-de-cuenta');
    assert.equal(cuerpo[0].dias_de_atraso, null);
    assert.equal(cuerpo[0].vencimiento_mas_antiguo, null);
    assert.equal(cuerpo[0].fecha_del_estado, null);
    // Un saldo a favor llega negativo y se entrega negativo.
    assert.equal(cuerpo[0].saldo, '-1200.00');
  });

  it('todo se pide con la credencial de quien llama, y nada con la llave maestra', async () => {
    respuestas.set('GET /rest/v1/estado_de_cuenta_externo_vigente', () => [ESTADO_QUE_LLEGO]);
    respuestas.set('POST /rest/v1/rpc/nombres_de_los_clientes', () => [{ cliente_id: CLIENTE, nombre: 'Prueba, Ana' }]);

    await pedir('GET', '/estados-de-cuenta');

    todoConLaCredencialDeQuienPide(1);
    clientesConLaCredencialDeQuienPide();
  });

  it('sin ningún aviso todavía, la lista viene vacía y no se inventa nada', async () => {
    respuestas.set('GET /rest/v1/estado_de_cuenta_externo_vigente', () => []);

    const { estado, cuerpo } = await pedir('GET', '/estados-de-cuenta');
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, []);
  });
});

// ---------------------------------------------------------------------------------------
// Quién ve cuánto debe cada Cliente
// ---------------------------------------------------------------------------------------

/** Deja a quien mira sin la acción habilitada, que es como nace para quien coordina turnos. */
function sinElPermisoDelEstadoDeCuenta() {
  respuestas.set('POST /rest/v1/rpc/tiene_permiso_la_sesion', () => false);
}

describe('el estado de cuenta lo ve solamente quien tiene la acción habilitada', () => {
  it('sin la acción, los saldos no se entregan y la vista ni se consulta', async () => {
    sinElPermisoDelEstadoDeCuenta();
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(40000)]);

    const { estado } = await pedir('GET', '/saldos?periodo=2026-08');
    assert.equal(estado, 403);
    assert.ok(!llamadas.some((l) => l.clave === 'GET /rest/v1/saldos_cliente'));
  });

  it('sin la acción, tampoco se entrega el que llegó de afuera', async () => {
    sinElPermisoDelEstadoDeCuenta();
    respuestas.set('GET /rest/v1/estado_de_cuenta_externo_vigente', () => [{ cliente_id: CLIENTE }]);

    const { estado } = await pedir('GET', '/estados-de-cuenta');
    assert.equal(estado, 403);
    assert.ok(!llamadas.some((l) => l.clave === 'GET /rest/v1/estado_de_cuenta_externo_vigente'));
  });

  it('sin la acción, el detalle de una factura no se abre', async () => {
    sinElPermisoDelEstadoDeCuenta();
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(40000)]);

    const { estado } = await pedir('GET', `/facturas/${FACTURA}`);
    assert.equal(estado, 403);
    assert.ok(!llamadas.some((l) => l.clave === 'GET /rest/v1/saldos_cliente'));
  });

  it('sin la acción, tampoco se anota ni se anula un cobro', async () => {
    sinElPermisoDelEstadoDeCuenta();

    const anotado = await pedir('POST', `/facturas/${FACTURA}/cobros`, {
      monto: 1000,
      fecha_cobro: '2026-08-10',
      medio: 'transferencia',
    });
    assert.equal(anotado.estado, 403);

    const anulado = await pedir('POST', '/cobros/55555555-5555-5555-5555-555555555555/anular', {
      motivo: 'se cargó dos veces',
    });
    assert.equal(anulado.estado, 403);

    assert.ok(!llamadas.some((l) => l.clave.includes('cobros_cliente')));
  });

  it('lo que sirve para facturar no lleva ese portero: se sigue pudiendo sin la acción', async () => {
    sinElPermisoDelEstadoDeCuenta();
    respuestas.set('GET /rest/v1/restricciones_de_cobranza', () => []);

    const { estado } = await pedir('GET', '/restricciones');
    assert.equal(estado, 200);
  });

  it('la restricción de un Cliente que la base no le deja ver a quien pide no se entrega', async () => {
    const OTRO = '66666666-6666-6666-6666-666666666666';
    respuestas.set('GET /rest/v1/restricciones_de_cobranza', () => [
      { id: 'r1', cliente_id: CLIENTE, restringida: true, motivo: 'atraso', origen: 'api', created_at: '2026-08-02' },
      { id: 'r2', cliente_id: OTRO, restringida: true, motivo: 'atraso', origen: 'api', created_at: '2026-08-01' },
    ]);
    respuestas.set('POST /rest/v1/rpc/nombres_de_los_clientes', () => [{ cliente_id: CLIENTE, nombre: 'Prueba, Ana' }]);

    const { estado, cuerpo } = await pedir('GET', '/restricciones');
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo.map((r) => r.cliente_id), [CLIENTE]);
  });

  it('con la acción habilitada, se entrega como siempre', async () => {
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(40000)]);
    respuestas.set('POST /rest/v1/rpc/nombres_de_los_clientes', () => [{ cliente_id: CLIENTE, nombre: 'Prueba, Ana' }]);

    const { estado, cuerpo } = await pedir('GET', '/saldos?periodo=2026-08');
    assert.equal(estado, 200);
    assert.equal(cuerpo[0].saldo, '60000.00');
  });
});

describe('la lista de saldos', () => {
  it('sin período no se contesta: un saldo siempre es de un mes', async () => {
    const { estado } = await pedir('GET', '/saldos');
    assert.equal(estado, 400);
  });

  it('trae la resta ya hecha, y de qué orígenes salió', async () => {
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(40000, 'pendiente', ['api'])]);
    respuestas.set('POST /rest/v1/rpc/nombres_de_los_clientes', () => [{ cliente_id: CLIENTE, nombre: 'Prueba, Ana' }]);

    const { estado, cuerpo } = await pedir('GET', '/saldos?periodo=2026-08');
    assert.equal(estado, 200);
    assert.equal(cuerpo.length, 1);
    assert.equal(cuerpo[0].saldo, '60000.00');
    assert.deepEqual(cuerpo[0].origenes, ['api']);
    assert.equal(cuerpo[0].cliente_nombre, 'Prueba, Ana');
    assert.ok(cuerpo[0].actualizado_en);
  });

  it('todo se pide con la credencial de quien llama, y nada con la llave maestra', async () => {
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(40000)]);
    respuestas.set('POST /rest/v1/rpc/nombres_de_los_clientes', () => [{ cliente_id: CLIENTE, nombre: 'Prueba, Ana' }]);

    await pedir('GET', '/saldos?periodo=2026-08');

    todoConLaCredencialDeQuienPide(1);
    clientesConLaCredencialDeQuienPide();
  });

  it('quien no es del Panel no entra', async () => {
    rolDelUsuario = 'cliente';
    const { estado } = await pedir('GET', '/saldos?periodo=2026-08');
    assert.equal(estado, 403);
  });
});

describe('el detalle de una factura', () => {
  it('la factura de otra Prestadora no existe para esta', async () => {
    respuestas.set('GET /rest/v1/saldos_cliente', () => []);
    const { estado } = await pedir('GET', `/facturas/${FACTURA}`);
    assert.equal(estado, 404);
  });

  it('trae los cobros, incluidos los anulados: anular no es borrar', async () => {
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(40000)]);
    respuestas.set('POST /rest/v1/rpc/nombres_de_los_clientes', () => [{ cliente_id: CLIENTE, nombre: 'Prueba, Ana' }]);
    respuestas.set('GET /rest/v1/correcciones_factura_cliente', () => []);
    respuestas.set('GET /rest/v1/cobros_cliente', () => [
      { id: 'c-1', monto: '40000.00', estado: 'registrado', origen: 'panel' },
      { id: 'c-2', monto: '10000.00', estado: 'anulado', origen: 'panel', motivo_anulacion: 'cargado dos veces' },
    ]);

    const { estado, cuerpo } = await pedir('GET', `/facturas/${FACTURA}`);
    assert.equal(estado, 200);
    assert.equal(cuerpo.cobros.length, 2);
    assert.equal(cuerpo.cobros[1].estado, 'anulado');
    assert.equal(cuerpo.saldo, '60000.00');
  });

  it('trae también las correcciones, que no son cobros y van aparte', async () => {
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(0)]);
    respuestas.set('POST /rest/v1/rpc/nombres_de_los_clientes', () => [{ cliente_id: CLIENTE, nombre: 'Prueba, Ana' }]);
    respuestas.set('GET /rest/v1/cobros_cliente', () => []);
    respuestas.set('GET /rest/v1/correcciones_factura_cliente', () => [
      { id: 'k-1', sentido: 'resta', monto: '6050.00', comprobante_tipo: 'Nota de crédito A', motivo: 'se facturaron cuatro horas de más' },
    ]);

    const { estado, cuerpo } = await pedir('GET', `/facturas/${FACTURA}`);
    assert.equal(estado, 200);
    assert.equal(cuerpo.correcciones.length, 1);
    assert.equal(cuerpo.correcciones[0].sentido, 'resta');
  });

  it('trae los ítems, y cada descuento con su clase y su valor', async () => {
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(0)]);
    respuestas.set('POST /rest/v1/rpc/nombres_de_los_clientes', () => [{ cliente_id: CLIENTE, nombre: 'Prueba, Ana' }]);
    respuestas.set('GET /rest/v1/cobros_cliente', () => []);
    respuestas.set('GET /rest/v1/correcciones_factura_cliente', () => []);
    respuestas.set('GET /rest/v1/facturas_cliente_items', () => ITEMS_DE_LA_FACTURA);
    respuestas.set('GET /rest/v1/descuentos_del_servicio', () => [
      { id: 'd-1', clase: 'porcentaje', valor: '10', moneda: null },
    ]);

    const { estado, cuerpo } = await pedir('GET', `/facturas/${FACTURA}`);
    assert.equal(estado, 200);
    assert.equal(cuerpo.items.length, 3);
    assert.deepEqual(cuerpo.items[1], {
      id: 'i-2',
      concepto: 'adicional',
      descripcion: 'Guardia adicional',
      cantidad: 2,
      unidad: 'turno_guardia',
      precio_unitario: 4000,
      monto: 8000,
      moneda: 'ARS',
      descuento: null,
    });
    assert.deepEqual(cuerpo.items[2].descuento, { clase: 'porcentaje', valor: 10, moneda: null });
    assert.equal(cuerpo.items[2].monto, -10800);
  });

  it('sin descuentos, ni siquiera se consultan', async () => {
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(0)]);
    respuestas.set('POST /rest/v1/rpc/nombres_de_los_clientes', () => [{ cliente_id: CLIENTE, nombre: 'Prueba, Ana' }]);
    respuestas.set('GET /rest/v1/cobros_cliente', () => []);
    respuestas.set('GET /rest/v1/correcciones_factura_cliente', () => []);
    respuestas.set('GET /rest/v1/facturas_cliente_items', () => ITEMS_DE_LA_FACTURA.slice(0, 2));

    const { estado, cuerpo } = await pedir('GET', `/facturas/${FACTURA}`);
    assert.equal(estado, 200);
    assert.equal(cuerpo.items.length, 2);
    assert.ok(!llamadas.some((l) => l.clave === 'GET /rest/v1/descuentos_del_servicio'));
  });
});

/** Una factura de 100.000 pactados, 2 turnos de guardia adicionales a 4.000 y un descuento del 10 %. */
const ITEMS_DE_LA_FACTURA = [
  { id: 'i-1', descripcion: 'Guardias pactadas', cantidad: '1', unidad: null, precio_unitario: '100000.00', monto: '100000.00', moneda: 'ARS', concepto: 'pactado', descuento_id: null },
  { id: 'i-2', descripcion: 'Guardia adicional', cantidad: '2', unidad: 'turno_guardia', precio_unitario: '4000.00', monto: '8000.00', moneda: 'ARS', concepto: 'adicional', descuento_id: null },
  { id: 'i-3', descripcion: 'Descuento', cantidad: null, unidad: null, precio_unitario: null, monto: '-10800.00', moneda: 'ARS', concepto: 'descuento', descuento_id: 'd-1' },
];

describe('cambiar el precio de un ítem adicional', () => {
  function prepararFactura() {
    respuestas.set('GET /rest/v1/facturas_cliente_items', () => ITEMS_DE_LA_FACTURA);
    respuestas.set('GET /rest/v1/descuentos_del_servicio', () => [
      { id: 'd-1', clase: 'porcentaje', valor: '10', moneda: null, vigente_desde: '2026-01-01', cargado_en: '2026-01-01T00:00:00Z' },
    ]);
    respuestas.set('POST /rest/v1/rpc/fijar_precio_de_item_adicional', () => null);
  }

  const ruta = (item = 'i-2') => `/facturas/${FACTURA}/items/${item}/precio`;

  it('recalcula el descuento sobre el subtotal nuevo y la base guarda todo junto', async () => {
    prepararFactura();

    const { estado, cuerpo } = await pedir('PUT', ruta(), { precio: 5000 });
    assert.equal(estado, 200);
    assert.ok(Array.isArray(cuerpo.items));

    const guardado = llamadas.find((l) => l.clave === 'POST /rest/v1/rpc/fijar_precio_de_item_adicional');
    // 100.000 + 2 × 5.000 = 110.000; el 10 % es 11.000.
    assert.deepEqual(guardado.cuerpo, { p_item: 'i-2', p_precio: 5000, p_descuentos: { 'd-1': 11000 } });
    assert.equal(guardado.credencial, credencialEnviada);
  });

  it('un precio que no es un número, o negativo, no llega a la base', async () => {
    prepararFactura();
    for (const precio of [-1, 'abc', null, '']) {
      const { estado, cuerpo } = await pedir('PUT', ruta(), { precio });
      assert.equal(estado, 400, `precio ${JSON.stringify(precio)}`);
      assert.equal(cuerpo.motivo, 'dato_invalido');
    }
    assert.ok(!llamadas.some((l) => l.clave === 'POST /rest/v1/rpc/fijar_precio_de_item_adicional'));
  });

  it('sólo los ítems adicionales cambian de precio', async () => {
    prepararFactura();
    const { estado } = await pedir('PUT', ruta('i-1'), { precio: 1 });
    assert.equal(estado, 404);
    assert.ok(!llamadas.some((l) => l.clave === 'POST /rest/v1/rpc/fijar_precio_de_item_adicional'));
  });

  it('la factura de otra Prestadora no existe para esta', async () => {
    prepararFactura();
    respuestas.set('GET /rest/v1/facturas_cliente', () => []);
    const { estado } = await pedir('PUT', ruta(), { precio: 5000 });
    assert.equal(estado, 404);
  });

  it('si la base dice que la factura ya se emitió, se contesta dato mal cargado', async () => {
    prepararFactura();
    respuestas.set('POST /rest/v1/rpc/fijar_precio_de_item_adicional', () => ({
      __estado: 400,
      __cuerpo: { code: 'P0001', message: 'dato_invalido' },
    }));
    const { estado, cuerpo } = await pedir('PUT', ruta(), { precio: 5000 });
    assert.equal(estado, 400);
    assert.equal(cuerpo.motivo, 'dato_invalido');
  });

  it('sin el permiso de editar las condiciones comerciales, no entra', async () => {
    prepararFactura();
    respuestas.set('POST /rest/v1/rpc/tiene_permiso_la_sesion', () => false);
    const { estado } = await pedir('PUT', ruta(), { precio: 5000 });
    assert.equal(estado, 403);
    assert.ok(!llamadas.some((l) => l.clave === 'POST /rest/v1/rpc/fijar_precio_de_item_adicional'));
  });
});

describe('subir a mano el comprobante que baja el Cliente', () => {
  /** El archivo viaja crudo, como sale del facturador: un PDF y nada más. */
  async function subir(bytes) {
    const respuesta = await fetch(`${DIRECCION}/facturas/${FACTURA}/comprobante`, {
      method: 'POST',
      headers: { Authorization: sesionDePrueba(USUARIO), 'Content-Type': 'application/pdf' },
      body: bytes,
    });
    return { estado: respuesta.status, cuerpo: await respuesta.json() };
  }

  it('lo que no es un PDF no entra, aunque diga que lo es', async () => {
    const { estado } = await subir(Buffer.from('<html>no soy un PDF</html>', 'ascii'));
    assert.equal(estado, 400);
    assert.ok(!llamadas.some((l) => l.clave.startsWith('POST /storage')));
  });

  it('vacío tampoco', async () => {
    const { estado } = await subir(Buffer.alloc(0));
    assert.equal(estado, 400);
  });

  it('la factura de otra Prestadora no existe para esta, y el comprobante no se guarda', async () => {
    respuestas.set('GET /rest/v1/facturas_cliente', () => []);
    const { estado } = await subir(Buffer.from('%PDF-1.7 de mentira', 'ascii'));
    assert.equal(estado, 404);
    assert.ok(!llamadas.some((l) => l.clave.startsWith('POST /storage')));
  });
});

// ---------------------------------------------------------------------------------------
// Lo que emitió el software de facturación
// ---------------------------------------------------------------------------------------

describe('anotar lo que se emitió por una factura', () => {
  it('el monto emitido pasa a ser el que se reclama, aunque no sea el que se mandó a facturar', async () => {
    respuestas.set('GET /rest/v1/facturas_cliente', () => [FACTURA_EN_LA_BASE]);
    respuestas.set('PATCH /rest/v1/facturas_cliente', () => []);
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(0, 'pendiente', [], 121000)]);

    const { estado, cuerpo } = await pedir('PUT', `/facturas/${FACTURA}/facturado`, {
      monto_facturado: 121000,
      comprobante_tipo: 'Factura B',
      comprobante_numero: '0001-00000123',
    });

    assert.equal(estado, 200);
    assert.equal(cuerpo.saldo.monto_a_cobrar, '121000.00');
    assert.equal(cuerpo.saldo.saldo, '121000.00');

    const anotado = llamadas.find((l) => l.clave === 'PATCH /rest/v1/facturas_cliente');
    assert.equal(anotado.cuerpo.monto_facturado, 121000);
    assert.equal(anotado.cuerpo.comprobante_tipo, 'Factura B');
    assert.equal(anotado.cuerpo.comprobante_numero, '0001-00000123');
    assert.ok(anotado.cuerpo.facturado_at);
    assert.ok(anotado.url.includes(`prestadora_id=eq.${PRESTADORA}`));
    // Lo emitido se escribe con la credencial del trabajo de la Prestadora de la sesión, y con
    // ninguna otra.
    const credencial = JSON.parse(Buffer.from(anotado.credencial.replace('Bearer ', '').split('.')[1], 'base64url').toString());
    assert.equal(credencial.role, 'trabajo_sin_persona', 'lo emitido se escribió con otra credencial');
    assert.equal(credencial.prestadora_id, PRESTADORA, 'lo emitido se escribió fuera de la Prestadora');
  });

  it('sin número de comprobante también se anota: hay formas de facturar que no lo devuelven', async () => {
    respuestas.set('GET /rest/v1/facturas_cliente', () => [FACTURA_EN_LA_BASE]);
    respuestas.set('PATCH /rest/v1/facturas_cliente', () => []);
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(0, 'pendiente', [], 121000)]);

    const { estado } = await pedir('PUT', `/facturas/${FACTURA}/facturado`, {
      monto_facturado: 121000,
      comprobante_tipo: 'Recibo',
    });
    assert.equal(estado, 200);
    const anotado = llamadas.find((l) => l.clave === 'PATCH /rest/v1/facturas_cliente');
    assert.equal(anotado.cuerpo.comprobante_numero, null);
  });

  it('sin tipo de comprobante no se anota: sin eso no se sabe qué se emitió', async () => {
    const { estado } = await pedir('PUT', `/facturas/${FACTURA}/facturado`, { monto_facturado: 121000 });
    assert.equal(estado, 400);
    assert.equal(llamadas.some((l) => l.clave === 'PATCH /rest/v1/facturas_cliente'), false);
  });

  it('si no viene vencimiento queda el que ya tenía, acordado con ese Cliente', async () => {
    respuestas.set('GET /rest/v1/facturas_cliente', () => [FACTURA_EN_LA_BASE]);
    respuestas.set('PATCH /rest/v1/facturas_cliente', () => []);
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(0, 'pendiente', [], 121000)]);

    await pedir('PUT', `/facturas/${FACTURA}/facturado`, { monto_facturado: 121000, comprobante_tipo: 'Factura B' });
    const anotado = llamadas.find((l) => l.clave === 'PATCH /rest/v1/facturas_cliente');
    assert.equal(anotado.cuerpo.fecha_vencimiento, undefined);
  });

  it('la factura de otra Prestadora no existe para esta', async () => {
    respuestas.set('GET /rest/v1/facturas_cliente', () => []);
    const { estado } = await pedir('PUT', `/facturas/${FACTURA}/facturado`, {
      monto_facturado: 121000,
      comprobante_tipo: 'Factura B',
    });
    assert.equal(estado, 404);
  });

  it('quien no es del Panel no anota lo emitido', async () => {
    rolDelUsuario = 'cliente';
    const { estado } = await pedir('PUT', `/facturas/${FACTURA}/facturado`, {
      monto_facturado: 121000,
      comprobante_tipo: 'Factura B',
    });
    assert.equal(estado, 403);
  });
});

describe('queda anotado quién trae lo que emitió el software de facturación', () => {
  /** Las filas que el registro recibió, una por factura marcada. */
  function anotadas() {
    return llamadas.filter((l) => l.clave === 'POST /rest/v1/registro_actividad').map((l) => l.cuerpo);
  }

  beforeEach(() => {
    respuestas.set('POST /rest/v1/registro_actividad', () => []);
    respuestas.set('PATCH /rest/v1/facturas_cliente', () => []);
  });

  it('marcado a mano: quién, sobre qué factura y qué columnas, sin importes', async () => {
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(0, 'pendiente', [], 121000)]);
    const { estado } = await pedir('PUT', `/facturas/${FACTURA}/facturado`, {
      monto_facturado: 121000,
      comprobante_tipo: 'Factura B',
      comprobante_numero: '0001-00000123',
    });
    assert.equal(estado, 200);
    const [fila, ...demas] = anotadas();
    assert.equal(demas.length, 0);
    assert.equal(fila.usuario_id, USUARIO);
    assert.equal(fila.prestadora_id, PRESTADORA);
    assert.equal(fila.tabla_afectada, 'facturas_cliente');
    assert.equal(fila.registro_id, FACTURA);
    assert.deepEqual(fila.detalle, { via: 'a_mano' });
    assert.ok(fila.campos_cambiados.includes('monto_facturado'));
    assert.ok(!JSON.stringify(fila).includes('121000'), 'el registro no lleva importes');
    assert.ok(!JSON.stringify(fila).includes('0001-00000123'), 'el registro no lleva el número del comprobante');
  });

  it('si no se pudo marcar, no queda anotado nada', async () => {
    respuestas.set('GET /rest/v1/facturas_cliente', () => []);
    const { estado } = await pedir('PUT', `/facturas/${FACTURA}/facturado`, {
      monto_facturado: 121000,
      comprobante_tipo: 'Factura B',
    });
    assert.equal(estado, 404);
    assert.equal(anotadas().length, 0);
  });

  it('subido en archivo: una fila por factura marcada, y ninguna por las rechazadas', async () => {
    respuestas.set('GET /rest/v1/facturas_cliente', () => [{ id: FACTURA, facturado_at: null }]);
    const { estado, cuerpo } = await pedir('POST', '/facturado/importar', {
      filas: [
        { factura_id: FACTURA, monto_facturado: '121000', comprobante_tipo: 'Factura B' },
        { factura_id: 'no-es-una-factura', monto_facturado: '5', comprobante_tipo: 'Factura B' },
      ],
    });
    assert.equal(estado, 200, JSON.stringify(cuerpo));
    assert.equal(cuerpo.anotadas, 1);
    const filas = anotadas();
    assert.equal(filas.length, 1);
    assert.equal(filas[0].usuario_id, USUARIO);
    assert.equal(filas[0].registro_id, FACTURA);
    assert.deepEqual(filas[0].detalle, { via: 'archivo' });
    assert.ok(!JSON.stringify(filas[0]).includes('121000'), 'el registro no lleva importes');
  });

  it('el comprobante subido a mano también queda anotado', async () => {
    // El nombre del archivo en el depósito se arma en el momento, así que la base de mentira
    // contesta a cualquier subida a ese depósito.
    const leer = respuestas.get.bind(respuestas);
    respuestas.get = (clave) =>
      clave.startsWith('POST /storage/v1/object/comprobantes-cliente/') ? { Key: 'subido' } : leer(clave);
    try {
      const respuesta = await fetch(`${DIRECCION}/facturas/${FACTURA}/comprobante`, {
        method: 'POST',
        headers: { Authorization: sesionDePrueba(USUARIO), 'Content-Type': 'application/pdf' },
        body: Buffer.from('%PDF-1.7 de mentira', 'ascii'),
      });
      assert.equal(respuesta.status, 200, JSON.stringify(await respuesta.json()));
      const [fila] = anotadas();
      assert.equal(fila.registro_id, FACTURA);
      assert.deepEqual(fila.detalle, { via: 'a_mano' });
      assert.deepEqual(fila.campos_cambiados, ['comprobante_archivo', 'comprobante_subido_at']);
    } finally {
      respuestas.get = leer;
    }
  });
});

// ---------------------------------------------------------------------------------------
// Corregir una factura ya emitida
// ---------------------------------------------------------------------------------------

describe('corregir una factura ya emitida', () => {
  it('lo que se reclama baja, y la factura no se toca', async () => {
    respuestas.set('GET /rest/v1/facturas_cliente', () => [FACTURA_EN_LA_BASE]);
    respuestas.set('POST /rest/v1/correcciones_factura_cliente', (cuerpo) => [{ id: 'k-1', ...cuerpo }]);
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(0, 'pendiente', [], 94000)]);

    const { estado, cuerpo } = await pedir('POST', `/facturas/${FACTURA}/correcciones`, {
      sentido: 'resta',
      monto: 6000,
      comprobante_tipo: 'Nota de crédito A',
      comprobante_numero: '0001-00000045',
      motivo: 'se facturaron cuatro horas de más',
    });

    assert.equal(estado, 200);
    assert.equal(cuerpo.saldo.monto_a_cobrar, '94000.00');
    assert.equal(cuerpo.correccion.sentido, 'resta');
    assert.equal(cuerpo.correccion.registrada_por, USUARIO);
    assert.equal(cuerpo.correccion.prestadora_id, PRESTADORA);
    // La moneda no se manda: la copia de la factura un disparador de la base.
    assert.equal(cuerpo.correccion.moneda, undefined);
    assert.equal(llamadas.some((l) => l.clave.startsWith('PATCH /rest/v1/facturas_cliente')), false);
    assert.equal(llamadas.some((l) => l.clave.startsWith('DELETE ')), false);
  });

  it('una corrección que suma también entra: se facturó de menos', async () => {
    respuestas.set('GET /rest/v1/facturas_cliente', () => [FACTURA_EN_LA_BASE]);
    respuestas.set('POST /rest/v1/correcciones_factura_cliente', (cuerpo) => [{ id: 'k-2', ...cuerpo }]);
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(0, 'pendiente', [], 105000)]);

    const { estado, cuerpo } = await pedir('POST', `/facturas/${FACTURA}/correcciones`, {
      sentido: 'suma',
      monto: 5000,
      comprobante_tipo: 'Nota de débito A',
      motivo: 'faltó una guardia del último fin de semana',
    });
    assert.equal(estado, 200);
    assert.equal(cuerpo.saldo.monto_a_cobrar, '105000.00');
  });

  it('sin motivo no se corrige: se está moviendo plata de un tercero', async () => {
    const { estado } = await pedir('POST', `/facturas/${FACTURA}/correcciones`, {
      sentido: 'resta',
      monto: 6000,
      comprobante_tipo: 'Nota de crédito A',
    });
    assert.equal(estado, 400);
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/correcciones_factura_cliente'), false);
  });

  it('un sentido inventado no llega a la base', async () => {
    const { estado } = await pedir('POST', `/facturas/${FACTURA}/correcciones`, {
      sentido: 'anula',
      monto: 6000,
      comprobante_tipo: 'Nota de crédito A',
      motivo: 'por las dudas',
    });
    assert.equal(estado, 400);
  });

  it('un monto de cero o negativo no es una corrección', async () => {
    for (const monto of [0, -100]) {
      const { estado } = await pedir('POST', `/facturas/${FACTURA}/correcciones`, {
        sentido: 'resta',
        monto,
        comprobante_tipo: 'Nota de crédito A',
        motivo: 'algo',
      });
      assert.equal(estado, 400);
    }
  });

  it('no se corrige una factura que no es de esta Prestadora', async () => {
    respuestas.set('GET /rest/v1/facturas_cliente', () => []);
    const { estado } = await pedir('POST', `/facturas/${FACTURA}/correcciones`, {
      sentido: 'resta',
      monto: 6000,
      comprobante_tipo: 'Nota de crédito A',
      motivo: 'no es mía',
    });
    assert.equal(estado, 404);
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/correcciones_factura_cliente'), false);
  });

  it('quien no es del Panel no corrige facturas', async () => {
    rolDelUsuario = 'asistente';
    const { estado } = await pedir('POST', `/facturas/${FACTURA}/correcciones`, {
      sentido: 'resta',
      monto: 6000,
      comprobante_tipo: 'Nota de crédito A',
      motivo: 'algo',
    });
    assert.equal(estado, 403);
  });
});

// ---------------------------------------------------------------------------------------
// Anotar un cobro
// ---------------------------------------------------------------------------------------

describe('anotar un cobro desde el Panel', () => {
  it('un cobro parcial se anota y el saldo queda con lo que falta', async () => {
    respuestas.set('GET /rest/v1/facturas_cliente', () => [FACTURA_EN_LA_BASE]);
    respuestas.set('POST /rest/v1/cobros_cliente', (cuerpo) => [{ id: 'c-1', ...cuerpo }]);
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(40000)]);

    const { estado, cuerpo } = await pedir('POST', `/facturas/${FACTURA}/cobros`, {
      monto: 40000,
      medio: 'transferencia',
      fecha_cobro: '2026-08-10',
    });

    assert.equal(estado, 200);
    assert.equal(cuerpo.saldo.saldo, '60000.00');
    assert.equal(cuerpo.saldo.estado, 'pendiente');
  });

  it('el cobro anotado acá dice que salió de acá, y quién lo cargó', async () => {
    respuestas.set('GET /rest/v1/facturas_cliente', () => [FACTURA_EN_LA_BASE]);
    respuestas.set('POST /rest/v1/cobros_cliente', (cuerpo) => [{ id: 'c-1', ...cuerpo }]);
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(40000)]);

    await pedir('POST', `/facturas/${FACTURA}/cobros`, { monto: 40000, medio: 'efectivo' });

    const insercion = llamadas.find((l) => l.clave === 'POST /rest/v1/cobros_cliente');
    assert.equal(insercion.cuerpo.origen, 'panel');
    assert.equal(insercion.cuerpo.registrado_por, USUARIO);
    assert.equal(insercion.cuerpo.prestadora_id, PRESTADORA);
    // La moneda no se manda: la copia de la factura un disparador de la base (regla 14).
    assert.equal(insercion.cuerpo.moneda, undefined);
  });

  it('no se anota plata contra una factura que no es de esta Prestadora', async () => {
    respuestas.set('GET /rest/v1/facturas_cliente', () => []);
    const { estado } = await pedir('POST', `/facturas/${FACTURA}/cobros`, { monto: 1000, medio: 'efectivo' });
    assert.equal(estado, 404);
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/cobros_cliente'), false);
  });

  it('un monto que no es plata no llega a la base', async () => {
    const { estado } = await pedir('POST', `/facturas/${FACTURA}/cobros`, { monto: 0, medio: 'efectivo' });
    assert.equal(estado, 400);
    assert.equal(llamadas.some((l) => l.clave.startsWith('POST /rest/v1/cobros_cliente')), false);
  });

  /* Los dos lados del dinero eligen de listas distintas, y el cobro del Cliente le pregunta a la
     suya. Si le preguntara a la del Asistente, las posibilidades de cobranza de la Prestadora
     quedarían reducidas a las de pagarle a una persona. */
  it('el cobro del Cliente le pregunta a la lista de la cobranza, no a la del Asistente', async () => {
    respuestas.set('GET /rest/v1/facturas_cliente', () => [FACTURA_EN_LA_BASE]);
    respuestas.set('POST /rest/v1/cobros_cliente', (cuerpo) => [{ id: 'c-1', ...cuerpo }]);
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(40000)]);

    await pedir('POST', `/facturas/${FACTURA}/cobros`, { monto: 40000, medio: 'tarjeta' });

    const consulta = llamadas.find((l) => l.clave === 'GET /rest/v1/opciones_de_lista');
    assert.ok(consulta, 'no le preguntó a la base por el catálogo de medios');
    assert.ok(consulta.url.includes('medios_de_pago_del_cliente'));
    assert.ok(!consulta.url.includes('medios_de_pago_al_asistente'));
  });

  it('la Coordinadora también puede anotar un cobro, igual que en la base', async () => {
    rolDelUsuario = 'coordinador';
    respuestas.set('GET /rest/v1/facturas_cliente', () => [FACTURA_EN_LA_BASE]);
    respuestas.set('POST /rest/v1/cobros_cliente', (cuerpo) => [{ id: 'c-1', ...cuerpo }]);
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(40000)]);

    const { estado } = await pedir('POST', `/facturas/${FACTURA}/cobros`, { monto: 40000, medio: 'efectivo' });
    assert.equal(estado, 200);
  });
});

// ---------------------------------------------------------------------------------------
// Anular
// ---------------------------------------------------------------------------------------

describe('anular un cobro', () => {
  it('sin motivo no se anula: una plata que se da de baja tiene que decir por qué', async () => {
    const { estado } = await pedir('POST', '/cobros/c-1/anular', {});
    assert.equal(estado, 400);
  });

  it('el cobro no se borra: queda con quién lo anuló y cuándo', async () => {
    respuestas.set('GET /rest/v1/cobros_cliente', () => [{ id: 'c-1', factura_id: FACTURA, estado: 'registrado' }]);
    respuestas.set('PATCH /rest/v1/cobros_cliente', (cuerpo) => [{ id: 'c-1', ...cuerpo }]);
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(0)]);

    const { estado, cuerpo } = await pedir('POST', '/cobros/c-1/anular', { motivo: 'cargado dos veces' });
    assert.equal(estado, 200);
    assert.equal(cuerpo.cobro.estado, 'anulado');
    assert.equal(cuerpo.cobro.anulado_por, USUARIO);
    assert.ok(cuerpo.cobro.anulado_at);
    assert.equal(cuerpo.cobro.motivo_anulacion, 'cargado dos veces');
    assert.equal(llamadas.some((l) => l.clave.startsWith('DELETE ')), false);
  });

  it('un cobro ya anulado no se anula dos veces', async () => {
    respuestas.set('GET /rest/v1/cobros_cliente', () => [{ id: 'c-1', factura_id: FACTURA, estado: 'anulado' }]);
    const { estado } = await pedir('POST', '/cobros/c-1/anular', { motivo: 'otra vez' });
    assert.equal(estado, 400);
  });

  it('el cobro de otra Prestadora no existe para esta', async () => {
    respuestas.set('GET /rest/v1/cobros_cliente', () => []);
    const { estado } = await pedir('POST', '/cobros/c-1/anular', { motivo: 'no es mío' });
    assert.equal(estado, 404);
  });
});

// ---------------------------------------------------------------------------------------
// La puerta de entrada
// ---------------------------------------------------------------------------------------

describe('la puerta de entrada para lo que viene de afuera', () => {
  it('el lote dice de dónde viene, y no admite orígenes inventados', async () => {
    const { estado } = await pedir('POST', '/entrada', { origen: 'telepatia', cobros: [] });
    assert.equal(estado, 400);
    for (const origen of ORIGENES_DE_AFUERA) {
      assert.ok(['importacion', 'api', 'pasarela'].includes(origen));
    }
  });

  it('una migración no puede entrar por acá: eso lo escribe una migración y nadie más', async () => {
    const { estado } = await pedir('POST', '/entrada', { origen: 'migracion', cobros: [{ monto: 1, medio: 'otro' }] });
    assert.equal(estado, 400);
  });

  it('un lote vacío no es un lote', async () => {
    const { estado } = await pedir('POST', '/entrada', { origen: 'api', cobros: [] });
    assert.equal(estado, 400);
  });

  it('un lote más grande que el tope se rechaza entero, para poder reintentarlo por partes', async () => {
    const cobros = Array.from({ length: TOPE_DEL_LOTE + 1 }, () => ({ monto: 1, medio: 'otro', factura_id: FACTURA }));
    const { estado } = await pedir('POST', '/entrada', { origen: 'api', cobros });
    assert.equal(estado, 400);
  });

  it('el mismo envío dos veces no suma plata dos veces', async () => {
    // Lo que ya estaba: un cobro con esa misma referencia.
    respuestas.set('GET /rest/v1/cobros_cliente', () => [
      { id: 'c-1', referencia_externa: 'REC-001', factura_id: FACTURA },
    ]);
    respuestas.set('GET /rest/v1/saldos_cliente', () => []);

    const { estado, cuerpo } = await pedir('POST', '/entrada', {
      origen: 'api',
      cobros: [{ factura_id: FACTURA, monto: 40000, medio: 'transferencia', referencia_externa: 'REC-001' }],
    });

    assert.equal(estado, 200);
    assert.equal(cuerpo.duplicados, 1);
    assert.equal(cuerpo.registrados, 0);
    assert.equal(cuerpo.resultados[0].resultado, 'duplicado');
    assert.equal(cuerpo.resultados[0].cobro_id, 'c-1');
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/cobros_cliente'), false);
  });

  it('la misma referencia repetida dentro del mismo lote entra una sola vez', async () => {
    respuestas.set('GET /rest/v1/cobros_cliente', () => []);
    respuestas.set('GET /rest/v1/facturas_cliente', () => [FACTURA_EN_LA_BASE]);
    respuestas.set('POST /rest/v1/cobros_cliente', () => [{ id: 'c-9', factura_id: FACTURA }]);
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(40000)]);

    const cobro = { factura_id: FACTURA, monto: 40000, medio: 'transferencia', referencia_externa: 'REC-002' };
    const { cuerpo } = await pedir('POST', '/entrada', { origen: 'api', cobros: [cobro, cobro] });

    assert.equal(cuerpo.registrados, 1);
    assert.equal(cuerpo.duplicados, 1);
    assert.equal(llamadas.filter((l) => l.clave === 'POST /rest/v1/cobros_cliente').length, 1);
  });

  it('si dos envíos llegan a la vez, el que choca contra el índice también es un duplicado', async () => {
    respuestas.set('GET /rest/v1/cobros_cliente', () => []);
    respuestas.set('GET /rest/v1/facturas_cliente', () => [FACTURA_EN_LA_BASE]);
    respuestas.set('POST /rest/v1/cobros_cliente', () => ({
      __estado: 409,
      __cuerpo: { code: '23505', message: 'duplicate key value violates unique constraint' },
    }));
    respuestas.set('GET /rest/v1/saldos_cliente', () => []);

    const { cuerpo } = await pedir('POST', '/entrada', {
      origen: 'pasarela',
      cobros: [{ factura_id: FACTURA, monto: 40000, medio: 'tarjeta', referencia_externa: 'PAY-1' }],
    });

    assert.equal(cuerpo.duplicados, 1);
    assert.equal(cuerpo.registrados, 0);
  });

  it('un renglón malo no tira abajo el lote entero', async () => {
    respuestas.set('GET /rest/v1/cobros_cliente', () => []);
    respuestas.set('GET /rest/v1/facturas_cliente', () => [FACTURA_EN_LA_BASE]);
    respuestas.set('POST /rest/v1/cobros_cliente', () => [{ id: 'c-3', factura_id: FACTURA }]);
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(40000, 'pendiente', ['api'])]);

    const { cuerpo } = await pedir('POST', '/entrada', {
      origen: 'api',
      cobros: [
        { factura_id: FACTURA, monto: 40000, medio: 'transferencia', referencia_externa: 'A' },
        { factura_id: FACTURA, monto: -5, medio: 'transferencia', referencia_externa: 'B' },
        { monto: 100, medio: 'transferencia', referencia_externa: 'C' },
      ],
    });

    assert.equal(cuerpo.registrados, 1);
    assert.equal(cuerpo.rechazados, 2);
    assert.equal(cuerpo.resultados[1].resultado, 'rechazado');
    assert.ok(cuerpo.resultados[1].motivo);
    assert.equal(cuerpo.resultados[2].resultado, 'rechazado');
  });

  it('la factura se puede nombrar por Cliente y período, para el sistema que no conoce nuestros identificadores', async () => {
    respuestas.set('GET /rest/v1/cobros_cliente', () => []);
    respuestas.set('GET /rest/v1/facturas_cliente', () => [FACTURA_EN_LA_BASE]);
    respuestas.set('POST /rest/v1/cobros_cliente', () => [{ id: 'c-4', factura_id: FACTURA }]);
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(100000, 'pagada', ['api'])]);

    const { cuerpo } = await pedir('POST', '/entrada', {
      origen: 'importacion',
      cobros: [{ cliente_id: CLIENTE, periodo: '2026-08', monto: 100000, medio: 'transferencia' }],
    });

    assert.equal(cuerpo.registrados, 1);
    assert.equal(cuerpo.saldos[0].estado, 'pagada');
    assert.equal(cuerpo.saldos[0].saldo, '0.00');
  });

  it('nombrada por Cliente y período, se buscan las facturas que tocan ese período, y entre dos no se elige', async () => {
    respuestas.set('GET /rest/v1/cobros_cliente', () => []);
    respuestas.set('GET /rest/v1/facturas_cliente', () => [
      { ...FACTURA_EN_LA_BASE, periodo: '2026-08-01', periodo_hasta: '2026-08-15' },
      { ...FACTURA_EN_LA_BASE, id: '77777777-7777-4777-8777-777777777777', periodo: '2026-08-16', periodo_hasta: '2026-08-31' },
    ]);

    const { cuerpo } = await pedir('POST', '/entrada', {
      origen: 'importacion',
      cobros: [{ cliente_id: CLIENTE, periodo: '2026-08', monto: 100000, medio: 'transferencia' }],
    });

    assert.equal(cuerpo.registrados, 0);
    assert.equal(cuerpo.rechazados, 1);
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/cobros_cliente'), false);
    const busqueda = llamadas.find((l) => l.clave === 'GET /rest/v1/facturas_cliente');
    assert.ok(busqueda.url.includes('periodo=lte.2026-08-31'), busqueda.url);
    assert.ok(busqueda.url.includes('periodo_hasta=gte.2026-08-01'), busqueda.url);
  });

  it('lo que entra por afuera no tiene una persona detrás, y no se le inventa una', async () => {
    respuestas.set('GET /rest/v1/cobros_cliente', () => []);
    respuestas.set('GET /rest/v1/facturas_cliente', () => [FACTURA_EN_LA_BASE]);
    respuestas.set('POST /rest/v1/cobros_cliente', () => [{ id: 'c-5', factura_id: FACTURA }]);
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(40000)]);

    await pedir('POST', '/entrada', {
      origen: 'api',
      cobros: [{ factura_id: FACTURA, monto: 40000, medio: 'transferencia', referencia_externa: 'X-1' }],
    });

    const insercion = llamadas.find((l) => l.clave === 'POST /rest/v1/cobros_cliente');
    assert.equal(insercion.cuerpo.registrado_por, null);
    assert.equal(insercion.cuerpo.origen, 'api');
    assert.equal(insercion.cuerpo.referencia_externa, 'X-1');
  });

  it('todo el lote se pide con la credencial de quien llama, y el cobro nace con la Prestadora de su factura', async () => {
    respuestas.set('GET /rest/v1/cobros_cliente', () => []);
    respuestas.set('GET /rest/v1/facturas_cliente', () => [FACTURA_EN_LA_BASE]);
    respuestas.set('POST /rest/v1/cobros_cliente', () => [{ id: 'c-6', factura_id: FACTURA }]);
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(40000)]);

    await pedir('POST', '/entrada', {
      origen: 'api',
      cobros: [{ cliente_id: CLIENTE, periodo: '2026-08', monto: 40000, medio: 'transferencia', referencia_externa: 'Y-1' }],
    });

    todoConLaCredencialDeQuienPide(4);
    const insercion = llamadas.find((l) => l.clave === 'POST /rest/v1/cobros_cliente');
    assert.equal(insercion.cuerpo.prestadora_id, PRESTADORA);
  });

  it('la Prestadora del cobro sale de la factura que la base dejó ver, no de la sesión', async () => {
    const OTRA = '99999999-9999-9999-9999-999999999999';
    respuestas.set('GET /rest/v1/cobros_cliente', () => []);
    respuestas.set('GET /rest/v1/facturas_cliente', () => [{ ...FACTURA_EN_LA_BASE, prestadora_id: OTRA }]);
    respuestas.set('POST /rest/v1/cobros_cliente', () => [{ id: 'c-7', factura_id: FACTURA }]);
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(40000)]);

    await pedir('POST', '/entrada', {
      origen: 'api',
      cobros: [{ factura_id: FACTURA, monto: 40000, medio: 'transferencia', referencia_externa: 'Y-2' }],
    });

    const insercion = llamadas.find((l) => l.clave === 'POST /rest/v1/cobros_cliente');
    assert.equal(insercion.cuerpo.prestadora_id, OTRA);
  });

  it('quien no es del Panel no entra tampoco por acá', async () => {
    rolDelUsuario = 'asistente';
    const { estado } = await pedir('POST', '/entrada', {
      origen: 'api',
      cobros: [{ factura_id: FACTURA, monto: 1, medio: 'otro' }],
    });
    assert.equal(estado, 403);
  });
});

// ---------------------------------------------------------------------------------------
// Generar las facturas del período
// ---------------------------------------------------------------------------------------

const PACIENTE = '55555555-5555-5555-5555-555555555555';
const OTRA_PERSONA = '77777777-7777-4777-8777-777777777777';
const SERVICIO = '66666666-6666-4666-8666-666666666666';

/**
 * La base contesta con un Cliente, un Servicio suyo, un Paciente y lo que cada prueba le ponga
 * encima. La factura es del Servicio, y el plazo acordado también.
 */
function baseConUnCliente({
  prestaciones = [],
  yaFacturadas = [],
  turnos_guardia = [],
  plazoDeLaPrestadora = null,
  plazoDelCliente = null,
  descuentos = [],
  pagadores = [],
  extensiones = [],
} = {}) {
  respuestas.set('GET /rest/v1/configuracion_facturacion_clientes', () =>
    plazoDeLaPrestadora === null ? [] : [{ regla: { dias_hasta_el_vencimiento: plazoDeLaPrestadora } }]
  );
  respuestas.set('GET /rest/v1/clientes', () => [
    {
      id: CLIENTE,
      prestadora_id: PRESTADORA,
      pacientes: [{ id: PACIENTE, persona: { nombre_visible: 'Juana Pérez' } }],
    },
  ]);
  respuestas.set('GET /rest/v1/servicios', () => [
    { id: SERVICIO, prestadora_id: PRESTADORA, cliente_id: CLIENTE },
  ]);
  respuestas.set('GET /rest/v1/condiciones_comerciales_servicio', () => [
    { servicio_id: SERVICIO, dias_hasta_el_vencimiento: plazoDelCliente },
  ]);
  respuestas.set('GET /rest/v1/descuentos_del_servicio', () => descuentos);
  // Sin ninguna fila, paga quien contrata desde siempre.
  respuestas.set('GET /rest/v1/tramos_de_la_factura_del_servicio', () => pagadores);
  respuestas.set('GET /rest/v1/prestaciones', () => prestaciones);
  // Los turnos de guardia terminados del período: con la medición de fábrica —lo pactado más el
  // excedente— y sin cantidad pactada, no cambian lo que se cobra. La base de mentira aplica los
  // filtros que pide el backend, como la de verdad: sin eso, las dos lecturas de turnos de guardia
  // devolverían los mismos dos veces.
  respuestas.set('GET /rest/v1/turnos_guardia', (_cuerpo, filtros) => turnos_guardia.filter((g) => cumpleLosFiltros(g, filtros)));
  // Las horas en que el Asistente que salía se quedó esperando al relevo.
  respuestas.set('GET /rest/v1/extensiones_de_turno_guardia', (_cuerpo, filtros) => extensiones.filter((e) => cumpleLosFiltros(e, filtros)));
  respuestas.set('GET /rest/v1/facturas_cliente', () => yaFacturadas);
  respuestas.set('POST /rest/v1/facturas_cliente', () => [{ id: FACTURA, prestadora_id: PRESTADORA }]);
  respuestas.set('POST /rest/v1/facturas_cliente_items', () => []);
}

/** Si la fila cumple los filtros de PostgREST que usa la generación de facturas. */
function cumpleLosFiltros(fila, filtros) {
  for (const [columna, condicion] of filtros) {
    if (columna === 'select') continue;
    const [operador, ...resto] = condicion.split('.');
    const esperado = resto.join('.');
    const valor = fila[columna] === null || fila[columna] === undefined ? null : String(fila[columna]);
    const cumple = {
      eq: () => valor === esperado,
      in: () => esperado.replace(/^\(|\)$/g, '').split(',').includes(valor),
      gte: () => valor !== null && valor >= esperado,
      lte: () => valor !== null && valor <= esperado,
      lt: () => valor !== null && valor < esperado,
      not: () => esperado === 'is.null' && valor !== null,
    }[operador];
    if (!cumple) throw new Error(`la base de mentira no conoce el filtro ${operador}`);
    if (!cumple()) return false;
  }
  return true;
}

function unaPrestacion(cambios = {}) {
  return {
    id: 1,
    paciente_id: PACIENTE,
    servicio_id: SERVICIO,
    tipo_servicio: 'Acompañamiento',
    precio_final: '10000.00',
    moneda: 'ARS',
    vigente_desde: '2026-01-01',
    vigente_hasta: null,
    configuracion: {},
    prestacion_anterior_id: null,
    ...cambios,
  };
}

/** Lo que contesta la generación, con los contadores que la prueba no nombra en cero. */
function contadores(nombrados) {
  return {
    generadas: 0,
    sinPrestaciones: 0,
    sinVencimiento: 0,
    sinTerminar: 0,
    turnosGuardiaSinAsignar: 0,
    turnosGuardiaAmbiguos: 0,
    sinPrecio: 0,
    monedasMezcladas: 0,
    ...nombrados,
  };
}

describe('generar las facturas de un período', () => {
  it('si el Responsable de pagos cambia a mitad del período sin recibir la factura, sale una sola a nombre del Contratante', async () => {
    baseConUnCliente({
      prestaciones: [unaPrestacion({ precio_final: '31000.00' })],
      pagadores: [
        { servicio_id: SERVICIO, pagador_persona_id: null, pagador_tipo: null, rige_desde: null, rige_hasta: '2026-08-15', responsable_que_recibe_la_factura: null },
        { servicio_id: SERVICIO, pagador_persona_id: OTRA_PERSONA, pagador_tipo: 'otro', rige_desde: '2026-08-16', rige_hasta: null, responsable_que_recibe_la_factura: null },
      ],
    });

    const { cuerpo } = await pedir('POST', '/facturas/generar', { periodo: '2026-08', fecha_vencimiento: '2026-08-31' });
    assert.deepEqual(cuerpo, contadores({ generadas: 1 }));
    const factura = llamadas.find((l) => l.clave === 'POST /rest/v1/facturas_cliente').cuerpo;
    assert.deepEqual([factura.periodo, factura.periodo_hasta], ['2026-08-01', '2026-08-31']);
    assert.equal(aDosDecimales(Number(factura.monto_total)), 31000);
  });

  it('si desde la mitad del período la factura sale a nombre del Responsable de pagos, salen dos facturas partidas en el día del cambio', async () => {
    baseConUnCliente({
      prestaciones: [unaPrestacion({ precio_final: '31000.00' })],
      pagadores: [
        { servicio_id: SERVICIO, pagador_persona_id: null, pagador_tipo: null, rige_desde: null, rige_hasta: '2026-08-15', responsable_que_recibe_la_factura: null },
        { servicio_id: SERVICIO, pagador_persona_id: OTRA_PERSONA, pagador_tipo: 'otro', rige_desde: '2026-08-16', rige_hasta: null, responsable_que_recibe_la_factura: OTRA_PERSONA },
      ],
    });

    const { cuerpo } = await pedir('POST', '/facturas/generar', { periodo: '2026-08', fecha_vencimiento: '2026-08-31' });
    assert.deepEqual(cuerpo, contadores({ generadas: 2 }));

    const facturas = llamadas.filter((l) => l.clave === 'POST /rest/v1/facturas_cliente').map((l) => l.cuerpo);
    assert.deepEqual(
      facturas.map((f) => [f.periodo, f.periodo_hasta]),
      [['2026-08-01', '2026-08-15'], ['2026-08-16', '2026-08-31']],
    );
    // Cada parte cobra sus días, y entre las dos dan el período entero.
    const total = facturas.reduce((suma, f) => suma + Number(f.monto_total), 0);
    assert.equal(aDosDecimales(total), 31000);
    assert.ok(Number(facturas[0].monto_total) > 0 && Number(facturas[1].monto_total) > 0);
  });

  it('un Responsable de pagos que rige el período entero no parte la factura', async () => {
    baseConUnCliente({
      prestaciones: [unaPrestacion()],
      pagadores: [
        { servicio_id: SERVICIO, pagador_persona_id: null, pagador_tipo: null, rige_desde: null, rige_hasta: '2026-07-31' },
        { servicio_id: SERVICIO, pagador_persona_id: OTRA_PERSONA, pagador_tipo: 'otro', rige_desde: '2026-08-01', rige_hasta: null },
      ],
    });

    const { cuerpo } = await pedir('POST', '/facturas/generar', { periodo: '2026-08', fecha_vencimiento: '2026-08-31' });
    assert.deepEqual(cuerpo, contadores({ generadas: 1 }));
    const factura = llamadas.find((l) => l.clave === 'POST /rest/v1/facturas_cliente').cuerpo;
    assert.deepEqual([factura.periodo, factura.periodo_hasta], ['2026-08-01', '2026-08-31']);
  });

  it('el descuento del Servicio va en un renglón propio, en negativo, y resta del total', async () => {
    baseConUnCliente({
      prestaciones: [unaPrestacion()],
      descuentos: [
        {
          id: 'd1', servicio_id: SERVICIO, clase: 'porcentaje', valor: '10', moneda: null,
          vigente_desde: '2026-08-01', cantidad_de_periodos: 1, vigente_hasta: null,
          cargado_en: '2026-07-20T00:00:00Z', terminado_en: null,
        },
      ],
    });

    const { cuerpo } = await pedir('POST', '/facturas/generar', { periodo: '2026-08', fecha_vencimiento: '2026-08-31' });
    assert.deepEqual(cuerpo, contadores({ generadas: 1 }));

    const factura = llamadas.find((l) => l.clave === 'POST /rest/v1/facturas_cliente');
    assert.equal(Number(factura.cuerpo.monto_total), 9000);
    const renglones = llamadas.find((l) => l.clave === 'POST /rest/v1/facturas_cliente_items').cuerpo;
    const descuento = renglones.find((r) => r.concepto === 'descuento');
    assert.equal(descuento.monto, -1000);
    assert.equal(descuento.descuento_id, 'd1');
  });

  it('un descuento en otra moneda no se aplica', async () => {
    baseConUnCliente({
      prestaciones: [unaPrestacion()],
      descuentos: [
        {
          id: 'd2', servicio_id: SERVICIO, clase: 'monto', valor: '50', moneda: 'USD',
          vigente_desde: '2026-08-01', cantidad_de_periodos: null, vigente_hasta: '2026-12-31',
          cargado_en: '2026-07-20T00:00:00Z', terminado_en: null,
        },
      ],
    });

    const { cuerpo } = await pedir('POST', '/facturas/generar', { periodo: '2026-08', fecha_vencimiento: '2026-08-31' });
    assert.deepEqual(cuerpo, contadores({ generadas: 1 }));
    const factura = llamadas.find((l) => l.clave === 'POST /rest/v1/facturas_cliente');
    assert.equal(Number(factura.cuerpo.monto_total), 10000);
  });

  it('sin período no se genera nada', async () => {
    const { estado } = await pedir('POST', '/facturas/generar', { fecha_vencimiento: '2026-08-31' });
    assert.equal(estado, 400);
  });

  it('sin fecha escrita y sin plazo acordado, ese Cliente no se factura: no se le inventa un vencimiento', async () => {
    baseConUnCliente({ prestaciones: [unaPrestacion()] });

    const { estado, cuerpo } = await pedir('POST', '/facturas/generar', { periodo: '2026-08' });
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, contadores({ sinVencimiento: 1 }));
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/facturas_cliente'), false);
  });

  it('con el plazo que configuró la Prestadora, la factura vence sola', async () => {
    baseConUnCliente({ prestaciones: [unaPrestacion()], plazoDeLaPrestadora: 10 });

    const { cuerpo } = await pedir('POST', '/facturas/generar', { periodo: '2026-08' });
    assert.deepEqual(cuerpo, contadores({ generadas: 1 }));

    const factura = llamadas.find((l) => l.clave === 'POST /rest/v1/facturas_cliente');
    const hoy = diaEnLaZona(new Date(), ZONA_DE_LA_PRESTADORA);
    const esperado = new Date(Date.parse(`${hoy}T00:00:00Z`) + 10 * 86400000).toISOString().slice(0, 10);
    assert.equal(factura.cuerpo.fecha_emision, hoy);
    assert.equal(factura.cuerpo.fecha_vencimiento, esperado);
  });

  it('lo acordado con el Cliente gana sobre lo que configuró la Prestadora', async () => {
    baseConUnCliente({ prestaciones: [unaPrestacion()], plazoDeLaPrestadora: 10, plazoDelCliente: 30 });

    await pedir('POST', '/facturas/generar', { periodo: '2026-08' });

    const factura = llamadas.find((l) => l.clave === 'POST /rest/v1/facturas_cliente');
    const hoy = diaEnLaZona(new Date(), ZONA_DE_LA_PRESTADORA);
    const esperado = new Date(Date.parse(`${hoy}T00:00:00Z`) + 30 * 86400000).toISOString().slice(0, 10);
    assert.equal(factura.cuerpo.fecha_vencimiento, esperado);
  });

  it('la fecha escrita para la tanda pisa cualquier plazo acordado', async () => {
    baseConUnCliente({ prestaciones: [unaPrestacion()], plazoDeLaPrestadora: 10, plazoDelCliente: 30 });

    await pedir('POST', '/facturas/generar', { periodo: '2026-08', fecha_vencimiento: '2026-08-31' });

    const factura = llamadas.find((l) => l.clave === 'POST /rest/v1/facturas_cliente');
    assert.equal(factura.cuerpo.fecha_vencimiento, '2026-08-31');
  });

  it('un plazo fuera de borde se ignora y manda la capa de arriba, en vez de dejar sin factura', async () => {
    baseConUnCliente({ prestaciones: [unaPrestacion()], plazoDeLaPrestadora: 10, plazoDelCliente: 4000 });

    const { cuerpo } = await pedir('POST', '/facturas/generar', { periodo: '2026-08' });
    assert.equal(cuerpo.generadas, 1);

    const factura = llamadas.find((l) => l.clave === 'POST /rest/v1/facturas_cliente');
    const hoy = diaEnLaZona(new Date(), ZONA_DE_LA_PRESTADORA);
    const esperado = new Date(Date.parse(`${hoy}T00:00:00Z`) + 10 * 86400000).toISOString().slice(0, 10);
    assert.equal(factura.cuerpo.fecha_vencimiento, esperado);
  });

  it('la factura lleva lo que corre ese mes, y no lo que dejó de correr', async () => {
    baseConUnCliente({
      prestaciones: [
        unaPrestacion({ id: 1, precio_final: '10000.00' }),
        unaPrestacion({ id: 2, tipo_servicio: 'Enfermería', precio_final: '8000.00', vigente_hasta: '2026-06-30' }),
      ],
    });

    const { estado, cuerpo } = await pedir('POST', '/facturas/generar', { periodo: '2026-08', fecha_vencimiento: '2026-08-31' });
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, contadores({ generadas: 1 }));

    const factura = llamadas.find((l) => l.clave === 'POST /rest/v1/facturas_cliente');
    assert.equal(factura.cuerpo.monto_total, 10000);
    const renglones = llamadas.find((l) => l.clave === 'POST /rest/v1/facturas_cliente_items');
    assert.equal(renglones.cuerpo.length, 1);
    assert.equal(renglones.cuerpo[0].descripcion, 'Acompañamiento — Juana Pérez');
  });

  it('el Servicio que ya tiene la factura del período no recibe otra', async () => {
    baseConUnCliente({ prestaciones: [unaPrestacion()], yaFacturadas: [{ servicio_id: SERVICIO, periodo: '2026-08-01', periodo_hasta: '2026-08-31' }] });

    const { cuerpo } = await pedir('POST', '/facturas/generar', { periodo: '2026-08', fecha_vencimiento: '2026-08-31' });
    assert.deepEqual(cuerpo, contadores({}));
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/facturas_cliente'), false);
  });

  it('el Cliente al que no le corre nada se cuenta aparte, y no se le factura', async () => {
    baseConUnCliente({ prestaciones: [unaPrestacion({ vigente_hasta: '2026-06-30' })] });

    const { cuerpo } = await pedir('POST', '/facturas/generar', { periodo: '2026-08', fecha_vencimiento: '2026-08-31' });
    assert.deepEqual(cuerpo, contadores({ sinPrestaciones: 1 }));
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/facturas_cliente'), false);
  });

  it('si los renglones no entran, la factura no queda sin detalle', async () => {
    baseConUnCliente({ prestaciones: [unaPrestacion()] });
    respuestas.set('POST /rest/v1/facturas_cliente_items', () => ({ __estado: 400, __cuerpo: { message: 'no entró' } }));
    respuestas.set('DELETE /rest/v1/facturas_cliente', () => []);

    const { estado } = await pedir('POST', '/facturas/generar', { periodo: '2026-08', fecha_vencimiento: '2026-08-31' });
    assert.equal(estado, 400);
    const borrado = llamadas.find((l) => l.clave === 'DELETE /rest/v1/facturas_cliente');
    assert.ok(borrado, 'la factura sin renglones tiene que borrarse');
    assert.ok(borrado.url.includes(`id=eq.${FACTURA}`));
    assert.equal(borrado.credencial, credencialEnviada);
  });

  it('todo se pide con la credencial de quien llama, y la factura nace con la Prestadora de su Cliente', async () => {
    baseConUnCliente({ prestaciones: [unaPrestacion()] });

    await pedir('POST', '/facturas/generar', { periodo: '2026-08', fecha_vencimiento: '2026-08-31' });

    // El plazo de cada Servicio es lo comercial, que quien coordina no lee: va con el trabajo de
    // esa sola Prestadora, y sólo por los Servicios que quien pide ya pudo ver.
    // Los descuentos del Servicio también son lo comercial, y van igual.
    const LO_COMERCIAL = 'GET /rest/v1/condiciones_comerciales_servicio';
    const LOS_DESCUENTOS = 'GET /rest/v1/descuentos_del_servicio';
    // Quién pagaba cada día también es lo comercial.
    const LOS_PAGADORES = 'GET /rest/v1/tramos_de_la_factura_del_servicio';
    todoConLaCredencialDeQuienPide(5, { salvo: [LO_COMERCIAL, LOS_DESCUENTOS, LOS_PAGADORES] });
    clientesConLaCredencialDeQuienPide('GET /rest/v1/clientes');
    for (const clave of [LO_COMERCIAL, LOS_DESCUENTOS, LOS_PAGADORES]) {
      const lectura = llamadas.find((l) => l.clave === clave);
      assert.ok(lectura, `${clave} tiene que haberse consultado`);
      assert.notEqual(lectura.credencial, credencialEnviada);
      const contenido = JSON.parse(Buffer.from(lectura.credencial.split('.')[1], 'base64url').toString());
      assert.equal(contenido.role, 'trabajo_sin_persona');
      assert.equal(contenido.prestadora_id, PRESTADORA);
      assert.ok(lectura.url.includes(SERVICIO));
    }
    const factura = llamadas.find((l) => l.clave === 'POST /rest/v1/facturas_cliente');
    assert.equal(factura.cuerpo.prestadora_id, PRESTADORA);
    const renglones = llamadas.find((l) => l.clave === 'POST /rest/v1/facturas_cliente_items');
    assert.equal(renglones.cuerpo[0].prestadora_id, PRESTADORA);
  });

  it('la factura es del Servicio, y la deuda sigue siendo del Cliente', async () => {
    baseConUnCliente({ prestaciones: [unaPrestacion()] });

    await pedir('POST', '/facturas/generar', { periodo: '2026-08', fecha_vencimiento: '2026-08-31' });

    const factura = llamadas.find((l) => l.clave === 'POST /rest/v1/facturas_cliente');
    assert.equal(factura.cuerpo.servicio_id, SERVICIO);
    assert.equal(factura.cuerpo.cliente_id, CLIENTE);
  });

  it('lo que no está en ningún Servicio no se factura', async () => {
    baseConUnCliente({ prestaciones: [unaPrestacion({ servicio_id: null })] });

    const { cuerpo } = await pedir('POST', '/facturas/generar', { periodo: '2026-08', fecha_vencimiento: '2026-08-31' });
    assert.deepEqual(cuerpo, contadores({ sinPrestaciones: 1 }));
  });

  it('un tramo de fechas al revés no se entiende', async () => {
    const { estado } = await pedir('POST', '/facturas/generar', { desde: '2026-08-31', hasta: '2026-08-01' });
    assert.equal(estado, 400);
  });

  it('el período que todavía no terminó no se factura: se cuenta aparte', async () => {
    baseConUnCliente({ prestaciones: [unaPrestacion()] });
    const hoy = diaEnLaZona(new Date(), ZONA_DE_LA_PRESTADORA).slice(0, 7);

    const { cuerpo } = await pedir('POST', '/facturas/generar', { periodo: hoy, fecha_vencimiento: '2099-12-31' });
    assert.deepEqual(cuerpo, contadores({ sinTerminar: 1 }));
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/facturas_cliente'), false);
  });

  it('la factura nace con su período entero y su moneda, y cada renglón dice cuánto y de qué', async () => {
    baseConUnCliente({ prestaciones: [unaPrestacion()] });

    await pedir('POST', '/facturas/generar', { periodo: '2026-08', fecha_vencimiento: '2026-08-31' });

    const factura = llamadas.find((l) => l.clave === 'POST /rest/v1/facturas_cliente');
    assert.equal(factura.cuerpo.periodo, '2026-08-01');
    assert.equal(factura.cuerpo.periodo_hasta, '2026-08-31');
    assert.equal(factura.cuerpo.moneda, 'ARS');
    const renglones = llamadas.find((l) => l.clave === 'POST /rest/v1/facturas_cliente_items');
    assert.equal(renglones.cuerpo[0].cantidad, 1);
    assert.equal(renglones.cuerpo[0].unidad, 'periodo');
    assert.equal(renglones.cuerpo[0].precio_unitario, 10000);
  });

  it('un cambio de precio a mitad del mes se prorratea, y no se cobran los dos precios enteros', async () => {
    baseConUnCliente({
      prestaciones: [
        unaPrestacion({ id: 1, vigente_hasta: '2026-08-10' }),
        unaPrestacion({ id: 2, precio_final: '20000.00', vigente_desde: '2026-08-11', prestacion_anterior_id: 1 }),
      ],
    });

    await pedir('POST', '/facturas/generar', { periodo: '2026-08', fecha_vencimiento: '2026-08-31' });

    const factura = llamadas.find((l) => l.clave === 'POST /rest/v1/facturas_cliente');
    assert.equal(factura.cuerpo.monto_total, 16774.2);
  });

  it('dos monedas en un mismo Servicio no arman factura: se cuenta aparte', async () => {
    baseConUnCliente({
      prestaciones: [unaPrestacion({ id: 1 }), unaPrestacion({ id: 2, tipo_servicio: 'Enfermería', moneda: 'USD' })],
    });

    const { cuerpo } = await pedir('POST', '/facturas/generar', { periodo: '2026-08', fecha_vencimiento: '2026-08-31' });
    assert.deepEqual(cuerpo, contadores({ monedasMezcladas: 1 }));
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/facturas_cliente'), false);
  });

  it('las condiciones del Servicio deciden qué se descuenta, y cada renglón dice qué es', async () => {
    baseConUnCliente({
      prestaciones: [unaPrestacion({ configuracion: { cantidad_turnos_guardia: 4 } })],
      turnos_guardia: [
        { id: 'g1', fecha: '2026-08-03', servicio_id: SERVICIO, estado: 'completada', cancelacion_origen: null, hora_inicio: '08:00', hora_fin: '16:00', dias_hasta_el_fin: 0, horas_extra: 0, turno_guardia_pacientes: [{ paciente_id: PACIENTE }] },
        { id: 'g2', fecha: '2026-08-10', servicio_id: SERVICIO, estado: 'completada', cancelacion_origen: null, hora_inicio: '08:00', hora_fin: '16:00', dias_hasta_el_fin: 0, horas_extra: 0, turno_guardia_pacientes: [{ paciente_id: PACIENTE }] },
        { id: 'g3', fecha: '2026-08-17', servicio_id: SERVICIO, estado: 'ausente', cancelacion_origen: null, hora_inicio: '08:00', hora_fin: '16:00', dias_hasta_el_fin: 0, horas_extra: 0, turno_guardia_pacientes: [{ paciente_id: PACIENTE }] },
        { id: 'g4', fecha: '2026-08-24', servicio_id: SERVICIO, estado: 'cancelada', cancelacion_origen: 'cliente', hora_inicio: '08:00', hora_fin: '16:00', dias_hasta_el_fin: 0, horas_extra: 0, turno_guardia_pacientes: [{ paciente_id: PACIENTE }] },
      ],
    });
    respuestas.set('GET /rest/v1/condiciones_comerciales_servicio', () => [
      { servicio_id: SERVICIO, dias_hasta_el_vencimiento: null, cobra_cancelada_por_el_cliente: false },
    ]);

    await pedir('POST', '/facturas/generar', { periodo: '2026-08', fecha_vencimiento: '2026-08-31' });

    // Las dos lecturas de turnos salen a la vez y pueden llegar en cualquier orden.
    const lecturas = llamadas.filter((l) => l.clave === 'GET /rest/v1/turnos_guardia').map((l) => decodeURIComponent(l.url));
    assert.ok(lecturas.some((url) => url.includes('estado=in.(completada,ausente,cancelada,salida_sin_reporte,cubierta_por_el_coordinador)')));
    const renglones = llamadas.find((l) => l.clave === 'POST /rest/v1/facturas_cliente_items');
    assert.deepEqual(renglones.cuerpo.map((r) => [r.concepto, r.monto]), [
      ['pactado', 10000],
      ['no_prestado', -2500],
      ['cancelado_por_el_cliente', -2500],
    ]);
    const factura = llamadas.find((l) => l.clave === 'POST /rest/v1/facturas_cliente');
    assert.equal(factura.cuerpo.monto_total, 5000);
  });

  it('quien no es del Panel no genera facturas', async () => {
    rolDelUsuario = 'cliente';
    const { estado } = await pedir('POST', '/facturas/generar', { periodo: '2026-08', fecha_vencimiento: '2026-08-31' });
    assert.equal(estado, 403);
  });
});

// ---------------------------------------------------------------------------------------
// El turno de guardia en el que el Asistente salió sin Reporte Diario
// ---------------------------------------------------------------------------------------

describe('el turno de guardia sin Reporte Diario en la factura', () => {
  /** Un turno de guardia de ocho horas del Paciente, con lo que la prueba le cambie. */
  const unTurno = (cambios) => ({
    servicio_id: SERVICIO,
    estado: 'completada',
    cancelacion_origen: null,
    hora_inicio: '08:00',
    hora_fin: '16:00',
    dias_hasta_el_fin: 0,
    horas_extra: 0,
    salio_sin_reporte: false,
    reporte_llego_at: null,
    factura_espera_el_reporte: false,
    turno_guardia_pacientes: [{ paciente_id: PACIENTE }],
    ...cambios,
  });

  /** Se cobra por hora, a 100 la hora: cada turno de guardia de ocho horas suma 800. */
  async function facturarAgosto(turnos_guardia, medicion = 'hora') {
    baseConUnCliente({ prestaciones: [unaPrestacion({ precio_final: '100.00' })], turnos_guardia });
    respuestas.set('GET /rest/v1/condiciones_comerciales_servicio', () => [
      { servicio_id: SERVICIO, dias_hasta_el_vencimiento: null, medicion },
    ]);
    const { cuerpo } = await pedir('POST', '/facturas/generar', { periodo: '2026-08', fecha_vencimiento: '2026-08-31' });
    const factura = llamadas.find((l) => l.clave === 'POST /rest/v1/facturas_cliente');
    return { cuerpo, total: factura?.cuerpo.monto_total ?? null };
  }

  it('se factura como completado cuando la Prestadora no eligió esperar', async () => {
    const { total } = await facturarAgosto([
      unTurno({ id: 'g1', fecha: '2026-08-03' }),
      unTurno({ id: 'g2', fecha: '2026-08-04', estado: 'salida_sin_reporte', salio_sin_reporte: true }),
    ]);
    assert.equal(total, 1600);
  });

  it('no se factura mientras espera el reporte', async () => {
    const { total } = await facturarAgosto([
      unTurno({ id: 'g1', fecha: '2026-08-03' }),
      unTurno({
        id: 'g2',
        fecha: '2026-08-04',
        estado: 'salida_sin_reporte',
        salio_sin_reporte: true,
        factura_espera_el_reporte: true,
      }),
    ]);
    assert.equal(total, 800);
  });

  it('el reporte que llegó en el período siguiente lo deja para la factura de ese período', async () => {
    const { total } = await facturarAgosto([
      unTurno({ id: 'g1', fecha: '2026-08-03' }),
      unTurno({
        id: 'g2',
        fecha: '2026-08-30',
        salio_sin_reporte: true,
        factura_espera_el_reporte: true,
        // El 1 de septiembre a las 10 de la mañana en Buenos Aires.
        reporte_llego_at: '2026-09-01T13:00:00.000Z',
      }),
    ]);
    assert.equal(total, 800);
  });

  it('el turno de un período anterior cuyo reporte llegó en éste entra en esta factura, una sola vez', async () => {
    const { total } = await facturarAgosto([
      unTurno({ id: 'g1', fecha: '2026-08-03' }),
      unTurno({
        id: 'g0',
        fecha: '2026-07-30',
        salio_sin_reporte: true,
        factura_espera_el_reporte: true,
        reporte_llego_at: '2026-08-02T13:00:00.000Z',
      }),
    ]);
    assert.equal(total, 1600);

    // Las continuaciones de los turnos partidos se leen aparte, por el turno del que salen.
    const lecturas = llamadas
      .filter((l) => l.clave === 'GET /rest/v1/turnos_guardia')
      .map((l) => decodeURIComponent(l.url))
      .filter((url) => !url.includes('turno_guardia_origen_id=in.'));
    assert.equal(lecturas.length, 2);
    // Las dos lecturas salen a la vez: la de los reportes tardíos es la que pide los que esperan.
    const tardia = lecturas.find((url) => url.includes('factura_espera_el_reporte=eq.true'));
    assert.ok(tardia);
    assert.ok(tardia.includes('fecha=lt.2026-08-01'));
    // El día empieza a medianoche de Buenos Aires, que son las 3 de la mañana del tiempo universal.
    assert.ok(tardia.includes('reporte_llego_at=gte.2026-08-01T03:00:00.000Z'));
    assert.ok(tardia.includes('reporte_llego_at=lt.2026-09-01T03:00:00.000Z'));
  });

  it('el reporte que llegó en el mismo período deja el turno en su factura', async () => {
    const { total } = await facturarAgosto([
      unTurno({
        id: 'g2',
        fecha: '2026-08-10',
        salio_sin_reporte: true,
        factura_espera_el_reporte: true,
        reporte_llego_at: '2026-08-12T13:00:00.000Z',
      }),
    ]);
    assert.equal(total, 800);
  });

  it('con la medición por lo pactado no espera: ya está adentro del precio del período', async () => {
    const { total } = await facturarAgosto(
      [
        unTurno({
          id: 'g2',
          fecha: '2026-08-04',
          estado: 'salida_sin_reporte',
          salio_sin_reporte: true,
          factura_espera_el_reporte: true,
        }),
        // El de julio no se cuenta otra vez en agosto.
        unTurno({
          id: 'g0',
          fecha: '2026-07-30',
          salio_sin_reporte: true,
          factura_espera_el_reporte: true,
          reporte_llego_at: '2026-08-02T13:00:00.000Z',
        }),
      ],
      'pactado_mas_excedente',
    );
    assert.equal(total, 100);
  });
});

// ---------------------------------------------------------------------------------------
// El turno partido: el titular llegó tarde y se quedó él
// ---------------------------------------------------------------------------------------

describe('el turno partido en la factura', () => {
  // De 8 a 16 en Buenos Aires: de 11 a 19 en hora universal. El reemplazo trabajó de 8 a 10; a
  // las 10 se quedó el titular, en la continuación que conserva el fin programado del original.
  const delReemplazo = {
    id: 'g1',
    fecha: '2026-08-10',
    servicio_id: SERVICIO,
    estado: 'completada',
    cancelacion_origen: null,
    hora_inicio: '08:00',
    hora_fin: '16:00',
    dias_hasta_el_fin: 0,
    horas_extra: 0,
    checkin_at: '2026-08-10T11:00:00.000Z',
    checkout_at: '2026-08-10T13:00:00.000Z',
    turno_guardia_origen_id: null,
    turno_guardia_pacientes: [{ paciente_id: PACIENTE }],
  };
  const delTitular = (cambios = {}) => ({
    ...delReemplazo,
    id: 'g1-continuacion',
    hora_inicio: '10:00',
    checkin_at: '2026-08-10T13:00:00.000Z',
    checkout_at: '2026-08-10T19:00:00.000Z',
    turno_guardia_origen_id: 'g1',
    ...cambios,
  });

  /** Se cobra por hora, a 100 la hora. */
  async function facturarAgosto(turnos_guardia, extensiones = []) {
    baseConUnCliente({ prestaciones: [unaPrestacion({ precio_final: '100.00' })], turnos_guardia, extensiones });
    respuestas.set('GET /rest/v1/condiciones_comerciales_servicio', () => [
      { servicio_id: SERVICIO, dias_hasta_el_vencimiento: null, medicion: 'hora' },
    ]);
    await pedir('POST', '/facturas/generar', { periodo: '2026-08', fecha_vencimiento: '2026-08-31' });
    const factura = llamadas.find((l) => l.clave === 'POST /rest/v1/facturas_cliente');
    const renglones = llamadas.find((l) => l.clave === 'POST /rest/v1/facturas_cliente_items');
    return { total: factura?.cuerpo.monto_total ?? null, renglones: renglones?.cuerpo ?? [] };
  }

  it('se cobra una sola guardia, con las horas cubiertas de los dos pedazos', async () => {
    const { total } = await facturarAgosto([delReemplazo, delTitular()]);
    assert.equal(total, 800);
  });

  it('las horas en que no hubo nadie entre los dos pedazos no se cobran', async () => {
    const { total } = await facturarAgosto([delReemplazo, delTitular({ checkin_at: '2026-08-10T14:00:00.000Z' })]);
    assert.equal(total, 700);
  });

  it('el rato en que estuvieron los dos a la vez se cobra una sola vez', async () => {
    // El reemplazo se quedó hasta las 11 y el titular, que llegó a las 10, se fue a las 15: entre
    // los dos cubrieron de 8 a 15, siete horas, y no las ocho que da sumar tres más cinco.
    const { total } = await facturarAgosto([
      { ...delReemplazo, checkout_at: '2026-08-10T14:00:00.000Z' },
      delTitular({ checkout_at: '2026-08-10T18:00:00.000Z' }),
    ]);
    assert.equal(total, 700);
  });

  it('las horas en que el Asistente anterior esperó al titular son horas de este turno, no se suman encima', async () => {
    // El titular llegó a las 10; de 8 a 10 se quedó el Asistente del turno anterior esperándolo.
    const titularTarde = { ...delReemplazo, checkin_at: '2026-08-10T13:00:00.000Z', checkout_at: '2026-08-10T19:00:00.000Z' };
    const { total } = await facturarAgosto(
      [titularTarde],
      [{ relevo_turno_guardia_id: 'g1', desde_at: '2026-08-10T11:00:00.000Z', hasta_at: '2026-08-10T13:30:00.000Z' }]
    );
    assert.equal(total, 800);
  });

  it('la continuación de un turno de otro período no se cobra sola en éste', async () => {
    const original = { ...delReemplazo, fecha: '2026-07-31' };
    const { total } = await facturarAgosto([original, delTitular({ fecha: '2026-08-01' })]);
    assert.equal(total, null);
  });
});

// ---------------------------------------------------------------------------------------
// El turno cubierto nunca figura ausente: lo cubrió el Coordinador en persona, o el Asistente
// que salía se quedó esperando al relevo que no llegó
// ---------------------------------------------------------------------------------------

describe('el turno cubierto en la factura', () => {
  // De 8 a 16 en Buenos Aires: de 11 a 19 en hora universal.
  const unTurno = (cambios) => ({
    id: 'g1',
    fecha: '2026-08-10',
    servicio_id: SERVICIO,
    estado: 'completada',
    cancelacion_origen: null,
    hora_inicio: '08:00',
    hora_fin: '16:00',
    dias_hasta_el_fin: 0,
    checkin_at: '2026-08-10T11:00:00.000Z',
    checkout_at: '2026-08-10T19:00:00.000Z',
    turno_guardia_origen_id: null,
    salio_sin_reporte: false,
    reporte_llego_at: null,
    factura_espera_el_reporte: false,
    turno_guardia_pacientes: [{ paciente_id: PACIENTE }],
    ...cambios,
  });

  /** Se cobra por hora, a 100 la hora: el turno de ocho horas suma 800. */
  async function facturarAgosto(turnos_guardia, extensiones = []) {
    baseConUnCliente({ prestaciones: [unaPrestacion({ precio_final: '100.00' })], turnos_guardia, extensiones });
    respuestas.set('GET /rest/v1/condiciones_comerciales_servicio', () => [
      { servicio_id: SERVICIO, dias_hasta_el_vencimiento: null, medicion: 'hora' },
    ]);
    await pedir('POST', '/facturas/generar', { periodo: '2026-08', fecha_vencimiento: '2026-08-31' });
    const factura = llamadas.find((l) => l.clave === 'POST /rest/v1/facturas_cliente');
    return factura?.cuerpo.monto_total ?? null;
  }

  it('el turno que cubrió el Coordinador en persona se cobra como prestado, desde el comienzo hasta la hora que él registró', async () => {
    // Llegó cuando faltó el Asistente y registró la salida a las 15.
    const total = await facturarAgosto([
      unTurno({ estado: 'cubierta_por_el_coordinador', checkin_at: null, checkout_at: '2026-08-10T18:00:00.000Z' }),
    ]);
    assert.equal(total, 700);
  });

  it('el turno ausente en el que el Asistente anterior se quedó esperando cobra sólo esas horas', async () => {
    const total = await facturarAgosto(
      [unTurno({ estado: 'ausente', checkin_at: null, checkout_at: null })],
      [{ relevo_turno_guardia_id: 'g1', desde_at: '2026-08-10T11:00:00.000Z', hasta_at: '2026-08-10T13:00:00.000Z' }]
    );
    assert.equal(total, 200);
  });

  it('la espera que terminó antes de que empezara el turno anotado como relevo no se le cobra a ese turno', async () => {
    // Cobrando las horas programadas, un turno que se da por cubierto se cobra entero.
    respuestas.set('GET /rest/v1/elecciones_de_horas', () => [
      { que_se_elige: 'cobro_cliente', opcion: 'programadas', minutos_tolerancia: null, rige_desde: '2026-01-01' },
    ]);
    const total = await facturarAgosto(
      [unTurno({ estado: 'ausente', checkin_at: null, checkout_at: null })],
      [{ relevo_turno_guardia_id: 'g1', desde_at: '2026-08-10T04:00:00.000Z', hasta_at: '2026-08-10T08:00:00.000Z' }]
    );
    assert.equal(total, null);
  });

  it('la espera que sigue abierta todavía no se cobra', async () => {
    const total = await facturarAgosto(
      [unTurno({ estado: 'ausente', checkin_at: null, checkout_at: null })],
      [{ relevo_turno_guardia_id: 'g1', desde_at: '2026-08-10T11:00:00.000Z', hasta_at: null }]
    );
    // Sin horas cubiertas no hay nada que facturar.
    assert.equal(total, null);
  });

  it('las horas adicionales de un turno no se le cobran encima al Cliente', async () => {
    const total = await facturarAgosto([unTurno({ horas_extra: 3 })]);
    assert.equal(total, 800);
  });
});

// ---------------------------------------------------------------------------------------
// Los Responsables de pagos de un Servicio
// ---------------------------------------------------------------------------------------

describe('los Responsables de pagos de un Servicio', () => {
  const RESPONSABLE = '99999999-9999-4999-8999-999999999999';
  const lista = `/servicios/${SERVICIO}/responsables-de-pagos`;
  const hasta = `${lista}/${RESPONSABLE}/hasta`;
  const factura = `${lista}/${RESPONSABLE}/factura`;
  const AGREGAR = 'POST /rest/v1/rpc/agregar_responsable_de_pagos';
  const TERMINAR = 'POST /rest/v1/rpc/terminar_responsable_de_pagos';
  const MARCAR = 'POST /rest/v1/rpc/marcar_factura_al_responsable';
  const LAS_FUNCIONES = [AGREGAR, TERMINAR, MARCAR];

  // Los que siguen rigiendo después de la operación. La lectura de uno solo —el de la dirección—
  // pide por su identificador; la lista, todos los que no terminaron.
  function prepararResponsables({ borradas = [], siguen = [], pendientes = [], esDelServicio = true } = {}) {
    for (const clave of LAS_FUNCIONES) respuestas.set(clave, () => borradas);
    respuestas.set('GET /rest/v1/servicios', () => [{ id: SERVICIO, prestadora_id: PRESTADORA, cliente_id: CLIENTE }]);
    respuestas.set('GET /rest/v1/pagadores_del_servicio', () =>
      (llamadas.at(-1).url.includes(`id=eq.${RESPONSABLE}`)
        ? (esDelServicio ? [{ id: RESPONSABLE }] : [])
        : siguen.map((personaId, i) => ({
          id: `r${i}`, pagador_persona_id: personaId, pagador_tipo: 'otro',
          vigente_desde: '2026-01-01', vigente_hasta: null, factura_al_responsable: false,
        }))));
    respuestas.set('GET /rest/v1/consentimientos_pagador', () => pendientes);
    respuestas.set('PATCH /rest/v1/consentimientos_pagador', () => [{ id: 'anulado' }]);
  }

  it('agregar: la base recibe la persona, la clase y el día, con la credencial de quien pide; sin marca la factura sigue al Contratante', async () => {
    prepararResponsables({ siguen: [OTRA_PERSONA] });
    const { estado, cuerpo } = await pedir('POST', lista, { persona_id: OTRA_PERSONA, tipo: 'otro', desde: '2026-09-10' });
    assert.equal(estado, 200, JSON.stringify(cuerpo));
    assert.deepEqual(cuerpo, { ok: true, regeneradas: 0 });
    const llamada = llamadas.find((l) => l.clave === AGREGAR);
    assert.deepEqual(llamada.cuerpo, {
      p_servicio: SERVICIO, p_persona: OTRA_PERSONA, p_tipo: 'otro', p_desde: '2026-09-10', p_factura_al_responsable: false,
    });
    assert.equal(llamada.credencial, credencialEnviada);
  });

  it('agregar: la marca de facturarle a él llega a la base', async () => {
    prepararResponsables({ siguen: [OTRA_PERSONA] });
    const { estado } = await pedir('POST', lista, {
      persona_id: OTRA_PERSONA, tipo: 'otro', desde: '2026-09-10', factura_al_responsable: true,
    });
    assert.equal(estado, 200);
    assert.equal(llamadas.find((l) => l.clave === AGREGAR).cuerpo.p_factura_al_responsable, true);
  });

  it('agregar: sin persona, con un día que no existe, con una clase desconocida o con una marca que no es sí o no, no llega a la base', async () => {
    prepararResponsables();
    for (const cuerpo of [
      { persona_id: null, tipo: 'otro', desde: '2026-09-10' },
      { persona_id: OTRA_PERSONA, tipo: 'otro', desde: '2026-02-30' },
      { persona_id: OTRA_PERSONA, tipo: 'otro', desde: '' },
      { persona_id: OTRA_PERSONA, tipo: 'paciente', desde: '2026-09-10' },
      { persona_id: OTRA_PERSONA, tipo: 'otro', desde: '2026-09-10', factura_al_responsable: 'si' },
    ]) {
      const { estado, cuerpo: respuesta } = await pedir('POST', lista, cuerpo);
      assert.equal(estado, 400, JSON.stringify(cuerpo));
      assert.equal(respuesta.motivo, 'dato_invalido');
    }
    assert.ok(!llamadas.some((l) => l.clave === AGREGAR));
  });

  it('agregar: la misma persona dos veces en los mismos días, o la marca en dos, se rechaza con su motivo', async () => {
    for (const motivo of ['responsable_de_pagos_repetido', 'responsable_de_pagos_con_otra_marca', 'cambio_de_pagador_con_factura_emitida']) {
      prepararResponsables();
      respuestas.set(AGREGAR, () => ({ __estado: 400, __cuerpo: { code: 'P0001', message: motivo } }));
      const { estado, cuerpo } = await pedir('POST', lista, { persona_id: OTRA_PERSONA, tipo: 'otro', desde: '2026-08-16' });
      assert.equal(estado, 409, motivo);
      assert.equal(cuerpo.motivo, motivo);
    }
  });

  it('terminar: la base recibe el Responsable de pagos y el último día; vacío vuelve a dejarlo sin fin', async () => {
    prepararResponsables();
    const { estado } = await pedir('PUT', hasta, { hasta: '2026-09-30' });
    assert.equal(estado, 200);
    const llamada = llamadas.find((l) => l.clave === TERMINAR);
    assert.deepEqual(llamada.cuerpo, { p_responsable: RESPONSABLE, p_hasta: '2026-09-30' });
    assert.equal(llamada.credencial, credencialEnviada);

    llamadas = [];
    const sinFin = await pedir('PUT', hasta, { hasta: null });
    assert.equal(sinFin.estado, 200);
    assert.equal(llamadas.find((l) => l.clave === TERMINAR).cuerpo.p_hasta, null);
  });

  it('terminar: un día que no existe no llega a la base, y un hasta antes del desde vuelve con su motivo', async () => {
    prepararResponsables();
    const mal = await pedir('PUT', hasta, { hasta: '2026-02-30' });
    assert.equal(mal.estado, 400);
    assert.equal(mal.cuerpo.motivo, 'dato_invalido');
    assert.ok(!llamadas.some((l) => l.clave === TERMINAR));

    respuestas.set(TERMINAR, () => ({
      __estado: 400, __cuerpo: { code: 'P0001', message: 'responsable_de_pagos_hasta_antes_del_desde' },
    }));
    const antes = await pedir('PUT', hasta, { hasta: '2025-12-31' });
    assert.equal(antes.estado, 400);
    assert.equal(antes.cuerpo.motivo, 'responsable_de_pagos_hasta_antes_del_desde');
  });

  it('terminar: el documento pendiente de quien ya no es Responsable de pagos se anula, y el de quien sigue queda', async () => {
    prepararResponsables({
      siguen: [OTRA_PERSONA],
      pendientes: [
        { id: 'del-que-termino', pagador_persona_id: PACIENTE },
        { id: 'del-que-sigue', pagador_persona_id: OTRA_PERSONA },
      ],
    });
    const { estado } = await pedir('PUT', hasta, { hasta: '2026-09-30' });
    assert.equal(estado, 200);
    const anuladas = llamadas.filter((l) => l.clave === 'PATCH /rest/v1/consentimientos_pagador');
    assert.equal(anuladas.length, 1);
    assert.ok(anuladas[0].url.includes('id=eq.del-que-termino'));
    assert.deepEqual(anuladas[0].cuerpo, { estado: 'anulado' });
  });

  it('marcar: la base recibe el Responsable de pagos y si la marca queda encendida', async () => {
    prepararResponsables();
    const { estado } = await pedir('PUT', factura, { encendida: true });
    assert.equal(estado, 200);
    const llamada = llamadas.find((l) => l.clave === MARCAR);
    assert.deepEqual(llamada.cuerpo, { p_responsable: RESPONSABLE, p_encendida: true });
    assert.equal(llamada.credencial, credencialEnviada);
  });

  it('marcar: algo que no es sí o no no llega a la base', async () => {
    prepararResponsables();
    const { estado, cuerpo } = await pedir('PUT', factura, { encendida: 'si' });
    assert.equal(estado, 400);
    assert.equal(cuerpo.motivo, 'dato_invalido');
    assert.ok(!llamadas.some((l) => l.clave === MARCAR));
  });

  it('un Responsable de pagos que no es de este Servicio no se toca', async () => {
    prepararResponsables({ esDelServicio: false });
    for (const [ruta, cuerpo] of [[hasta, { hasta: '2026-09-30' }], [factura, { encendida: true }]]) {
      const { estado, cuerpo: respuesta } = await pedir('PUT', ruta, cuerpo);
      assert.equal(estado, 404, ruta);
      assert.equal(respuesta.motivo, 'no_encontrado');
    }
    assert.ok(!llamadas.some((l) => LAS_FUNCIONES.includes(l.clave)));
  });

  it('las facturas sin emitir que la marca cortó se vuelven a generar, partidas', async () => {
    baseConUnCliente({
      // Regenerar no trae fecha escrita: vence con el plazo acordado con ese Cliente.
      plazoDelCliente: 10,
      prestaciones: [unaPrestacion({ precio_final: '31000.00' })],
      pagadores: [
        { servicio_id: SERVICIO, rige_desde: null, rige_hasta: '2026-08-15', responsable_que_recibe_la_factura: null },
        { servicio_id: SERVICIO, rige_desde: '2026-08-16', rige_hasta: null, responsable_que_recibe_la_factura: OTRA_PERSONA },
      ],
    });
    respuestas.set(MARCAR, () => [{ periodo: '2026-08-01', periodo_hasta: '2026-08-31' }]);
    respuestas.set('GET /rest/v1/pagadores_del_servicio', () =>
      (llamadas.at(-1).url.includes(`id=eq.${RESPONSABLE}`) ? [{ id: RESPONSABLE }] : []));
    respuestas.set('GET /rest/v1/consentimientos_pagador', () => []);
    const { estado, cuerpo } = await pedir('PUT', factura, { encendida: true });
    assert.equal(estado, 200, JSON.stringify(cuerpo));
    assert.equal(cuerpo.regeneradas, 2);
    const facturas = llamadas.filter((l) => l.clave === 'POST /rest/v1/facturas_cliente').map((l) => l.cuerpo);
    assert.deepEqual(
      facturas.map((f) => [f.periodo, f.periodo_hasta]),
      [['2026-08-01', '2026-08-15'], ['2026-08-16', '2026-08-31']],
    );
  });

  it('sin el permiso de editar las condiciones comerciales, no entra', async () => {
    prepararResponsables();
    respuestas.set('POST /rest/v1/rpc/tiene_permiso_la_sesion', () => false);
    for (const [metodo, ruta, cuerpo] of [
      ['POST', lista, { persona_id: OTRA_PERSONA, tipo: 'otro', desde: '2026-09-10' }],
      ['PUT', hasta, { hasta: '2026-09-30' }],
      ['PUT', factura, { encendida: true }],
    ]) {
      const { estado } = await pedir(metodo, ruta, cuerpo);
      assert.equal(estado, 403, ruta);
    }
    assert.ok(!llamadas.some((l) => LAS_FUNCIONES.includes(l.clave)));
  });
});

// ---------------------------------------------------------------------------------------
// A nombre de quién sale lo que se manda a facturar
// ---------------------------------------------------------------------------------------

describe('a nombre de quién sale lo que se manda a facturar', () => {
  const CONTRATANTE = '88888888-8888-4888-8888-888888888888';

  // Los saldos, las facturas y los Clientes los entrega la función de exportación de la base.
  function prepararParaFacturar(tramos) {
    respuestas.set('POST /rest/v1/rpc/exportar_para_facturar', () => ({
      saldos: [{
        factura_id: FACTURA, cliente_id: CLIENTE, periodo: '2026-08-01', periodo_hasta: '2026-08-31',
        moneda: 'ARS', monto_total: '10000.00', fecha_vencimiento: '2026-09-10',
      }],
      facturas: [{ id: FACTURA, servicio_id: SERVICIO, cliente_id: CLIENTE, periodo: '2026-08-01' }],
      clientes: [{ id: CLIENTE, numero_cliente: '17', contratante_persona_id: CONTRATANTE, nombre_visible: 'Juana Pérez' }],
    }));
    respuestas.set('GET /rest/v1/condiciones_comerciales_servicio', () => [
      { servicio_id: SERVICIO, contratante_persona_id: CONTRATANTE },
    ]);
    respuestas.set('GET /rest/v1/tramos_de_la_factura_del_servicio', () => tramos);
    respuestas.set('GET /rest/v1/personas', () => [
      { id: CONTRATANTE, nombre_visible: 'Contratante de prueba' },
      { id: OTRA_PERSONA, nombre_visible: 'Responsable de pagos de prueba' },
    ]);
  }

  it('con un Responsable de pagos sin indicación, la factura sale a nombre del Contratante', async () => {
    prepararParaFacturar([
      { servicio_id: SERVICIO, rige_desde: null, rige_hasta: null, responsable_que_recibe_la_factura: null },
    ]);
    const { estado, cuerpo } = await pedir('GET', '/para-facturar?periodo=2026-08');
    assert.equal(estado, 200, JSON.stringify(cuerpo));
    assert.equal(cuerpo[0].facturar_a_nombre, 'Contratante de prueba');
    assert.equal(cuerpo[0].cliente, 'Juana Pérez');
    assert.equal(cuerpo[0].numero_cliente, '17');
    const exportacion = llamadas.find((l) => l.clave === 'POST /rest/v1/rpc/exportar_para_facturar');
    assert.deepEqual(exportacion.cuerpo, { p_desde: '2026-08-01', p_hasta: '2026-08-31' });
    assert.ok(!llamadas.some((l) => ['GET /rest/v1/saldos_cliente', 'GET /rest/v1/facturas_cliente', 'GET /rest/v1/clientes'].includes(l.clave)),
      'los saldos, las facturas y los Clientes no se leen directo');
    const personas = llamadas.find((l) => l.clave === 'GET /rest/v1/personas');
    assert.ok(personas.url.includes(CONTRATANTE) && !personas.url.includes(OTRA_PERSONA));
  });

  it('con la indicación de la Prestadora, la factura sale a nombre del Responsable de pagos', async () => {
    prepararParaFacturar([
      { servicio_id: SERVICIO, rige_desde: null, rige_hasta: null, responsable_que_recibe_la_factura: OTRA_PERSONA },
    ]);
    const { estado, cuerpo } = await pedir('GET', '/para-facturar?periodo=2026-08');
    assert.equal(estado, 200, JSON.stringify(cuerpo));
    assert.equal(cuerpo[0].facturar_a_nombre, 'Responsable de pagos de prueba');
  });

  it('queda anotado quién bajó lo pendiente de facturar, sin ningún dato de lo que se bajó', async () => {
    prepararParaFacturar([]);
    respuestas.set('POST /rest/v1/registro_actividad', () => []);
    const { estado } = await pedir('GET', '/para-facturar?periodo=2026-08');
    assert.equal(estado, 200);
    const anotada = llamadas.find((l) => l.clave === 'POST /rest/v1/registro_actividad');
    assert.ok(anotada, 'la entrega de los datos tiene que quedar anotada');
    assert.equal(anotada.cuerpo.accion, 'exportacion');
    assert.equal(anotada.cuerpo.usuario_id, USUARIO);
    assert.equal(anotada.cuerpo.detalle.metodo, 'GET');
    assert.ok(anotada.cuerpo.detalle.ruta.includes('/para-facturar'));
    assert.ok(!JSON.stringify(anotada.cuerpo).includes('10000'), 'el registro no lleva importes');
  });

  it('sin Contratante en el Servicio, la factura sale a nombre del Contratante del Cliente', async () => {
    prepararParaFacturar([]);
    respuestas.set('GET /rest/v1/condiciones_comerciales_servicio', () => [
      { servicio_id: SERVICIO, contratante_persona_id: null },
    ]);
    const { estado, cuerpo } = await pedir('GET', '/para-facturar?periodo=2026-08');
    assert.equal(estado, 200, JSON.stringify(cuerpo));
    assert.equal(cuerpo[0].facturar_a_nombre, 'Contratante de prueba');
  });
});

// ---------------------------------------------------------------------------------------
// El día de hoy es el de la Prestadora, no el del reloj del servidor
// ---------------------------------------------------------------------------------------

describe('el día de un cobro o una corrección sin fecha', () => {
  // A las 20 en hora universal del 1 de marzo, en Kiritimati ya es 2 de marzo.
  beforeEach(() => {
    mock.timers.enable({ apis: ['Date'], now: new Date('2026-03-01T20:00:00Z') });
    respuestas.set('GET /rest/v1/prestadoras', () => [{ zona_horaria: 'Pacific/Kiritimati' }]);
    respuestas.set('GET /rest/v1/facturas_cliente', () => [FACTURA_EN_LA_BASE]);
    respuestas.set('POST /rest/v1/cobros_cliente', (cuerpo) => [{ id: 'c-1', ...cuerpo }]);
    respuestas.set('POST /rest/v1/correcciones_factura_cliente', (cuerpo) => [{ id: 'k-1', ...cuerpo }]);
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(40000)]);
    respuestas.set('GET /rest/v1/cobros_cliente', () => []);
  });
  afterEach(() => mock.timers.reset());

  it('un cobro sin fecha queda con el día de la Prestadora', async () => {
    const { estado } = await pedir('POST', `/facturas/${FACTURA}/cobros`, { monto: 40000, medio: 'transferencia' });
    assert.equal(estado, 200);
    const insercion = llamadas.find((l) => l.clave === 'POST /rest/v1/cobros_cliente');
    assert.equal(insercion.cuerpo.fecha_cobro, '2026-03-02');
  });

  it('una corrección sin fecha queda con el día de la Prestadora', async () => {
    const { estado } = await pedir('POST', `/facturas/${FACTURA}/correcciones`, {
      sentido: 'resta',
      monto: 100,
      comprobante_tipo: 'Nota de crédito A',
      motivo: 'error inventado',
    });
    assert.equal(estado, 200);
    const insercion = llamadas.find((l) => l.clave === 'POST /rest/v1/correcciones_factura_cliente');
    assert.equal(insercion.cuerpo.fecha, '2026-03-02');
  });

  it('un cobro que llega en un lote sin fecha queda con el día de la Prestadora', async () => {
    const { estado } = await pedir('POST', '/entrada', {
      origen: 'api',
      cobros: [{ factura_id: FACTURA, monto: 40000, medio: 'transferencia', referencia_externa: 'REC-K1' }],
    });
    assert.equal(estado, 200);
    const insercion = llamadas.find((l) => l.clave === 'POST /rest/v1/cobros_cliente');
    const fila = Array.isArray(insercion.cuerpo) ? insercion.cuerpo[0] : insercion.cuerpo;
    assert.equal(fila.fecha_cobro, '2026-03-02');
  });

  it('sin la zona de la Prestadora no se anota nada y se avisa', async () => {
    respuestas.set('GET /rest/v1/prestadoras', () => [{ zona_horaria: null }]);
    const { estado, cuerpo } = await pedir('POST', `/facturas/${FACTURA}/cobros`, { monto: 40000, medio: 'transferencia' });
    assert.equal(estado, 500);
    assert.equal(cuerpo.error, 'falla_del_sistema');
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/cobros_cliente'), false);
  });

  it('la zona se lee con la sesión de quien pide', async () => {
    await pedir('POST', `/facturas/${FACTURA}/cobros`, { monto: 40000, medio: 'transferencia' });
    const lectura = llamadas.find((l) => l.clave === 'GET /rest/v1/prestadoras');
    assert.ok(lectura, 'no leyó la zona de la Prestadora');
    assert.equal(lectura.credencial, credencialEnviada);
  });
});

// ---------------------------------------------------------------------------------------
// La facturación del Cliente es de quien tiene la acción
// ---------------------------------------------------------------------------------------

/** Deja a quien mira con todas las acciones menos la de la facturación del Cliente. */
function sinLaFacturacion() {
  respuestas.set('POST /rest/v1/rpc/tiene_permiso_la_sesion', (cuerpo) => cuerpo?.p_accion !== 'ver_facturacion_cliente');
}

describe('la facturación del Cliente la ve y la mueve solamente quien tiene la acción', () => {
  const COBRO = '55555555-5555-5555-5555-555555555555';
  const ITEM = '88888888-8888-4888-8888-888888888888';
  const RUTAS_DE_FACTURACION = [
    ['GET', `/facturas/${FACTURA}`],
    ['PUT', `/facturas/${FACTURA}/items/${ITEM}/precio`, { precio_unitario: 1000 }],
    ['POST', '/facturas/generar', { periodo: '2026-08', fecha_vencimiento: '2026-08-31' }],
    ['PUT', `/facturas/${FACTURA}/facturado`, { comprobante_numero: 'A-0001' }],
    ['POST', `/facturas/${FACTURA}/comprobante`, {}],
    ['GET', '/para-facturar?periodo=2026-08'],
    ['POST', '/facturado/importar', { filas: [] }],
    ['POST', `/facturas/${FACTURA}/correcciones`, { sentido: 'resta', monto: 100, motivo: 'error inventado' }],
    ['POST', `/facturas/${FACTURA}/cobros`, { monto: 1000, medio: 'transferencia' }],
    ['POST', `/cobros/${COBRO}/anular`, { motivo: 'cargado dos veces' }],
    ['POST', '/entrada', { origen: 'api', cobros: [] }],
  ];

  it('sin la acción, ninguna ruta de la facturación entra ni toca la base', async () => {
    sinLaFacturacion();
    for (const [metodo, ruta, cuerpo] of RUTAS_DE_FACTURACION) {
      const { estado, cuerpo: respuesta } = await pedir(metodo, ruta, cuerpo);
      assert.equal(estado, 403, `${metodo} ${ruta}`);
      assert.equal(respuesta.error, 'La Prestadora no habilitó esta acción');
    }
    const TABLAS = /\/rest\/v1\/(facturas_cliente|facturas_cliente_items|cobros_cliente|correcciones_factura_cliente|saldos_cliente|prestaciones)$/;
    const tocadas = llamadas.filter((l) => TABLAS.test(l.clave.split(' ')[1]));
    assert.deepEqual(tocadas.map((l) => l.clave), []);
  });

  it('la pregunta por la acción va con la sesión de quien pide', async () => {
    sinLaFacturacion();
    await pedir('POST', '/facturas/generar', { periodo: '2026-08' });
    const preguntas = llamadas.filter((l) => l.clave === 'POST /rest/v1/rpc/tiene_permiso_la_sesion');
    assert.ok(preguntas.some((l) => l.cuerpo?.p_accion === 'ver_facturacion_cliente'));
    for (const l of preguntas) assert.equal(l.credencial, credencialEnviada);
  });

  it('sin la acción, la configuración y las restricciones se siguen entregando', async () => {
    sinLaFacturacion();
    respuestas.set('GET /rest/v1/restricciones_de_cobranza', () => []);
    assert.equal((await pedir('GET', '/configuracion')).estado, 200);
    assert.equal((await pedir('GET', '/restricciones')).estado, 200);
  });

  it('sin la acción, el estado de cuenta se sigue entregando', async () => {
    sinLaFacturacion();
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(40000)]);
    respuestas.set('POST /rest/v1/rpc/nombres_de_los_clientes', () => [{ cliente_id: CLIENTE, nombre: 'Prueba, Ana' }]);
    const { estado } = await pedir('GET', '/saldos?periodo=2026-08');
    assert.equal(estado, 200);
  });

  it('con la acción de facturación pero sin la del estado de cuenta, el detalle de una factura no se abre', async () => {
    respuestas.set('POST /rest/v1/rpc/tiene_permiso_la_sesion', (cuerpo) => cuerpo?.p_accion === 'ver_facturacion_cliente');
    respuestas.set('GET /rest/v1/saldos_cliente', () => [saldoConCobrado(40000)]);
    const { estado } = await pedir('GET', `/facturas/${FACTURA}`);
    assert.equal(estado, 403);
    assert.ok(!llamadas.some((l) => l.clave === 'GET /rest/v1/saldos_cliente'));
  });
});

describe('un Servicio con una prestación sin precio no se factura', () => {
  it('la prestación sin precio deja al Servicio sin factura, y se cuenta el Servicio', async () => {
    baseConUnCliente({ prestaciones: [unaPrestacion({ precio_final: null, forma_de_precio: null })] });
    const { estado, cuerpo } = await pedir('POST', '/facturas/generar', { periodo: '2026-08', fecha_vencimiento: '2026-08-31' });
    assert.equal(estado, 200, JSON.stringify(cuerpo));
    assert.deepEqual(cuerpo, contadores({ sinPrecio: 1 }));
    assert.ok(!llamadas.some((l) => l.clave === 'POST /rest/v1/facturas_cliente'));
  });

  it('con otra prestación que sí tiene precio, el Servicio tampoco se factura: saldría por menos de lo pactado', async () => {
    baseConUnCliente({
      prestaciones: [unaPrestacion({ precio_final: '10000.00' }), unaPrestacion({ id: 2, precio_final: null })],
    });
    const { cuerpo } = await pedir('POST', '/facturas/generar', { periodo: '2026-08', fecha_vencimiento: '2026-08-31' });
    assert.deepEqual(cuerpo, contadores({ sinPrecio: 1 }));
    assert.ok(!llamadas.some((l) => l.clave === 'POST /rest/v1/facturas_cliente'));
  });

  it('dos prestaciones sin precio en el mismo Servicio cuentan un solo Servicio', async () => {
    baseConUnCliente({
      prestaciones: [unaPrestacion({ precio_final: null }), unaPrestacion({ id: 2, precio_final: null })],
    });
    const { cuerpo } = await pedir('POST', '/facturas/generar', { periodo: '2026-08', fecha_vencimiento: '2026-08-31' });
    assert.equal(cuerpo.sinPrecio, 1);
    assert.equal(cuerpo.generadas, 0);
  });

  it('la prestación sin precio que terminó antes del período no frena la factura', async () => {
    baseConUnCliente({
      prestaciones: [
        unaPrestacion({ precio_final: '31000.00' }),
        unaPrestacion({ id: 2, precio_final: null, vigente_desde: '2026-01-01', vigente_hasta: '2026-06-30' }),
      ],
    });
    const { cuerpo } = await pedir('POST', '/facturas/generar', { periodo: '2026-08', fecha_vencimiento: '2026-08-31' });
    assert.deepEqual(cuerpo, contadores({ generadas: 1 }));
  });
});

describe('editar los Responsables de pagos sin la facturación del Cliente', () => {
  const RESPONSABLE = '99999999-9999-4999-8999-999999999999';
  const MARCAR = 'POST /rest/v1/rpc/marcar_factura_al_responsable';

  it('la marca se guarda, pero las facturas borradas no se vuelven a generar', async () => {
    baseConUnCliente({ plazoDelCliente: 10, prestaciones: [unaPrestacion({ precio_final: '31000.00' })] });
    sinLaFacturacion();
    respuestas.set(MARCAR, () => [{ periodo: '2026-08-01', periodo_hasta: '2026-08-31' }]);
    respuestas.set('GET /rest/v1/pagadores_del_servicio', () =>
      (llamadas.at(-1).url.includes(`id=eq.${RESPONSABLE}`) ? [{ id: RESPONSABLE }] : []));
    respuestas.set('GET /rest/v1/consentimientos_pagador', () => []);

    const { estado, cuerpo } = await pedir(
      'PUT',
      `/servicios/${SERVICIO}/responsables-de-pagos/${RESPONSABLE}/factura`,
      { encendida: true },
    );
    assert.equal(estado, 200, JSON.stringify(cuerpo));
    assert.equal(cuerpo.regeneradas, 0);
    assert.ok(llamadas.some((l) => l.clave === MARCAR));
    assert.ok(!llamadas.some((l) => l.clave === 'POST /rest/v1/facturas_cliente'));
  });
});

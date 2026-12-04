/**
 * El descanso adentro del turno de guardia.
 *
 *   npm test --prefix backend
 *
 * En un turno de guardia de 24, 48 o 72 horas la Asistente descansa en el domicilio, generalmente de
 * noche, cuando el Paciente duerme, SIN DEJAR DE ESTAR DISPONIBLE. Los casos están escritos por el
 * error que evitan:
 *
 *   1. QUE EL DESCANSO SE CONVIERTA EN UN DESCUENTO. El turno de guardia se paga por lo que dura. Ninguna
 *      de estas dos rutas toca el turno de guardia, y esta prueba lo comprueba mirando qué se escribió: si
 *      alguien agrega un descuento de horas, deja de pasar.
 *   2. QUE INTERRUMPA EL TURNO. Descansar disponible no es irse: el turno de guardia no se cierra, no se
 *      abre ningún hueco y no se marca ninguna ausencia.
 *   3. QUE QUEDEN DOS DESCANSOS ABIERTOS. Terminar sin haber empezado, o empezar de nuevo sin
 *      haber cerrado, dejaría una pantalla con dos botones y sin saber cuál es cuál.
 *   4. QUE UNA PRESTADORA ALCANCE EL TURNO DE GUARDIA DE OTRA. El turno de guardia se busca con la credencial de
 *      quien pide, y la base le contesta sólo las de su Prestadora; esta base de mentira hace lo
 *      mismo. Y el descanso va con la misma credencial, de punta a punta.
 *   5. QUE SE PIERDA EL MOMENTO EN QUE PASÓ. El aviso puede quedar en la cola sin conexión, y ese
 *      rato es justamente el dato.
 *
 * Los datos son inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';

const PRESTADORA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTRA_PRESTADORA = '99999999-9999-4999-8999-999999999999';
const USUARIO = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
// El Legajo de esa persona en esta Prestadora, que es otro número que el de la cuenta.
const LEGAJO = 'bbbbbbbb-bbbb-4bbb-8bbb-b0000000000b';
const OTRO_ASISTENTE = '88888888-8888-4888-8888-888888888888';
const TURNO_GUARDIA = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const TURNO_GUARDIA_DE_OTRA_PRESTADORA = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const TURNO_GUARDIA_DE_OTRO_ASISTENTE = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const PACIENTE = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const DESCANSO = '22222222-2222-4222-8222-222222222222';

const respuestas = new Map();
let llamadas = [];

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const ruta = new URL(req.url, 'http://interno').pathname;
    const clave = `${req.method} ${ruta}`;
    const cuerpo = crudo ? JSON.parse(crudo) : null;
    const credencial = req.headers.authorization;
    llamadas.push({ clave, url: req.url, cuerpo, credencial });

    const preparada = respuestas.get(clave);
    const valor = typeof preparada === 'function' ? preparada({ cuerpo, url: req.url, credencial }) : preparada;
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

const { default: express } = await import('express');
await import('express-async-errors');
const { appAsistentesRouter } = await import('../appAsistentes.js');

const app = express();
app.use(express.json());
app.use('/api/app-asistentes', appAsistentesRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const RAIZ = `http://127.0.0.1:${backend.address().port}`;

after(() => {
  backend.close();
  baseFalsa.close();
});

/** La credencial que mandó el último pedido: la base tiene que recibir esa, y no la llave de servicio. */
let credencialEnviada = null;

async function pedir(metodo, ruta, cuerpo) {
  credencialEnviada = sesionDePrueba(USUARIO);
  const opciones = {
    method: metodo,
    headers: { Authorization: credencialEnviada, 'Content-Type': 'application/json' },
  };
  if (cuerpo !== undefined) opciones.body = JSON.stringify(cuerpo);
  const respuesta = await fetch(`${RAIZ}${ruta}`, opciones);
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

const empezar = (id, cuerpo) => pedir('POST', `/api/app-asistentes/turnos-guardia/${id}/descanso/empezar`, cuerpo);
const terminar = (id, cuerpo) => pedir('POST', `/api/app-asistentes/turnos-guardia/${id}/descanso/terminar`, cuerpo);

let turnosGuardiaEnLaBase;
let descansosEnLaBase;

function turnoGuardiaDePrueba(extra = {}) {
  return {
    id: TURNO_GUARDIA,
    prestadora_id: PRESTADORA,
    asistente_id: LEGAJO,
    paciente_id: PACIENTE,
    fecha: '2026-09-12',
    hora_inicio: '08:00',
    hora_fin: '08:00',
    dias_hasta_el_fin: 2, // el turno de guardia de fin de semana: sábado a la mañana, lunes a la mañana
    estado: 'programada',
    checkin_at: '2026-09-12T11:00:00Z',
    checkout_at: null,
    ...extra,
  };
}

function filasQuePasanLosFiltros(url, filas) {
  const parametros = new URL(url, 'http://interno').searchParams;
  return filas.filter((fila) =>
    [...parametros.entries()].every(([campo, condicion]) => {
      if (!Object.hasOwn(fila, campo)) return true;
      if (condicion === 'is.null') return fila[campo] === null || fila[campo] === undefined;
      if (condicion === 'not.is.null') return fila[campo] !== null && fila[campo] !== undefined;
      if (condicion.startsWith('eq.')) return String(fila[campo]) === condicion.slice(3);
      return true;
    })
  );
}

/**
 * Lo que la base le deja ver a cada credencial: la llave maestra ve todo; la sesión de una persona,
 * sólo las filas de su Prestadora. Es lo que hace la protección por fila en la base de verdad.
 */
function loQueVeLaCredencial(credencial, filas) {
  if (credencial === 'Bearer clave-de-mentira') return filas;
  return filas.filter((fila) => fila.prestadora_id === PRESTADORA);
}

/** Los descansos que el backend dio de alta en este pedido. */
function descansosAnotados() {
  return llamadas
    .filter((l) => l.clave === 'POST /rest/v1/descansos_turno_guardia')
    .map((l) => (Array.isArray(l.cuerpo) ? l.cuerpo[0] : l.cuerpo));
}

/** Los cierres de descanso de este pedido. */
function cierres() {
  return llamadas.filter((l) => l.clave === 'PATCH /rest/v1/descansos_turno_guardia').map((l) => l.cuerpo);
}

// Lo que CeltaTech le dejó encendido a la Prestadora de la prueba: todas las funciones de la
// aplicación del Asistente. La prueba que apaga una pisa esta respuesta. La contesta la base falsa
// de este archivo, y no la de `entradaDePrueba.js`.
globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;
const FUNCIONES_DE_LA_APLICACION_DEL_ASISTENTE = [
  'directa.habilitado', 'directa.check_in', 'directa.ubicacion', 'directa.mapa', 'directa.llegada_estimada',
  'directa.relevo_automatico', 'directa.ausencias', 'directa.salida_con_el_paciente', 'directa.reporte_por_voz',
  'directa.reporte_con_foto', 'directa.signos_vitales', 'directa.alertas_de_la_ia', 'contenidos.habilitado',
  'calificaciones.habilitado',
];
const funcionesEncendidas = () => Object.fromEntries(FUNCIONES_DE_LA_APLICACION_DEL_ASISTENTE.map((f) => [claveDeFuncion(f), true]));
// Leer lo encendido es una consulta, aunque viaje como POST: no cuenta como escritura.
const esLaLecturaDeFunciones = (l) => l.clave === 'POST /rest/v1/rpc/funciones_habilitadas';

beforeEach(() => {
  llamadas = [];
  respuestas.clear();
  turnosGuardiaEnLaBase = [
    turnoGuardiaDePrueba(),
    turnoGuardiaDePrueba({ id: TURNO_GUARDIA_DE_OTRA_PRESTADORA, prestadora_id: OTRA_PRESTADORA }),
    turnoGuardiaDePrueba({ id: TURNO_GUARDIA_DE_OTRO_ASISTENTE, asistente_id: OTRO_ASISTENTE }),
  ];
  descansosEnLaBase = [];

  respuestas.set('GET /auth/v1/user', () => ({ id: USUARIO, aud: 'authenticated' }));
  respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', funcionesEncendidas);
  respuestas.set('GET /rest/v1/usuarios', () => [{ rol: 'asistente', prestadora_id: PRESTADORA }]);
  // El Legajo con el que entra la sesión: lo busca el middleware por la cuenta y la Prestadora.
  respuestas.set('GET /rest/v1/asistentes', () => [{ id: LEGAJO, prestadora_id: PRESTADORA }]);
  respuestas.set('GET /rest/v1/turnos_guardia', ({ url, credencial }) =>
    filasQuePasanLosFiltros(url, loQueVeLaCredencial(credencial, turnosGuardiaEnLaBase))
  );
  respuestas.set('GET /rest/v1/descansos_turno_guardia', ({ url }) =>
    filasQuePasanLosFiltros(url, descansosEnLaBase)
  );
  respuestas.set('POST /rest/v1/descansos_turno_guardia', ({ cuerpo }) => {
    const fila = Array.isArray(cuerpo) ? cuerpo[0] : cuerpo;
    return [{ id: DESCANSO, inicio_at: fila.inicio_at }];
  });
  respuestas.set('PATCH /rest/v1/descansos_turno_guardia', () => []);
});

describe('empezar un descanso adentro de la guardia', () => {
  it('queda guardado con quién lo cargó y con la Prestadora de la guardia', async () => {
    const { estado, cuerpo } = await empezar(TURNO_GUARDIA);
    assert.equal(estado, 200);
    assert.equal(cuerpo.ok, true);

    const [anotado] = descansosAnotados();
    assert.ok(anotado, 'el descanso tiene que quedar guardado');
    assert.equal(anotado.turno_guardia_id, TURNO_GUARDIA);
    assert.equal(anotado.prestadora_id, PRESTADORA);
    assert.equal(anotado.registrado_por, USUARIO);
    assert.ok(anotado.inicio_at);
    assert.equal(anotado.nota, null);
  });

  // Ésta es la regla de fondo, y la que más fácil se rompe sin darse cuenta: descansar disponible
  // no es irse. Si algún día alguien hace que empezar un descanso toque el turno de guardia —cerrarla,
  // cambiarle el estado, descontarle horas—, esta prueba deja de pasar.
  it('no toca la guardia: ni la cierra, ni le descuenta nada, ni marca una ausencia', async () => {
    await empezar(TURNO_GUARDIA);
    const escrituras = llamadas.filter((l) => (l.clave.startsWith('PATCH') || l.clave.startsWith('POST /rest/v1/')) && !esLaLecturaDeFunciones(l));
    for (const escritura of escrituras) {
      assert.ok(
        escritura.clave.endsWith('/descansos_turno_guardia'),
        `el descanso no puede escribir en ${escritura.clave}`
      );
    }
  });

  it('el momento en que empezó viaja con el aviso: el rato en la cola no se pierde', async () => {
    const hace40 = new Date(Date.now() - 40 * 60 * 1000).toISOString();
    await empezar(TURNO_GUARDIA, { ocurrido_at: hace40 });
    assert.equal(descansosAnotados()[0].inicio_at, hace40);
  });

  it('una hora futura se descarta: es un reloj mal puesto, no un dato', async () => {
    const enUnRato = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    await empezar(TURNO_GUARDIA, { ocurrido_at: enUnRato });
    assert.ok(Date.parse(descansosAnotados()[0].inicio_at) <= Date.now() + 1000);
  });

  it('la nota es opcional y se guarda cuando hay algo que decir', async () => {
    await empezar(TURNO_GUARDIA, { nota: 'La señora se durmió temprano.' });
    assert.equal(descansosAnotados()[0].nota, 'La señora se durmió temprano.');
  });

  it('la guardia de otra Prestadora no existe para esta sesión', async () => {
    const { estado } = await empezar(TURNO_GUARDIA_DE_OTRA_PRESTADORA);
    assert.equal(estado, 404);
    assert.equal(descansosAnotados().length, 0);
  });

  it('la guardia de otra Asistente tampoco', async () => {
    const { estado } = await empezar(TURNO_GUARDIA_DE_OTRO_ASISTENTE);
    assert.equal(estado, 404);
    assert.equal(descansosAnotados().length, 0);
  });
});

describe('terminar el descanso', () => {
  it('cierra el que estaba abierto', async () => {
    descansosEnLaBase = [
      { id: DESCANSO, turno_guardia_id: TURNO_GUARDIA, inicio_at: '2026-09-13T03:00:00.000Z', fin_at: null },
    ];
    const { estado, cuerpo } = await terminar(TURNO_GUARDIA);
    assert.equal(estado, 200);
    assert.ok(cuerpo.finAt);
    assert.equal(cierres().length, 1);
    assert.equal(cierres()[0].fin_at, cuerpo.finAt);
  });

  it('sin ningún descanso abierto no se cierra nada', async () => {
    descansosEnLaBase = [];
    const { estado } = await terminar(TURNO_GUARDIA);
    assert.equal(estado, 404);
    assert.equal(cierres().length, 0);
  });

  // Un fin anterior al inicio rompe la restricción de la base, y el error saldría como falla del
  // sistema delante de alguien que sólo apretó un botón.
  it('un reloj que da un fin anterior al inicio no rompe nada: vale la hora del backend', async () => {
    descansosEnLaBase = [
      { id: DESCANSO, turno_guardia_id: TURNO_GUARDIA, inicio_at: new Date(Date.now() - 60 * 1000).toISOString(), fin_at: null },
    ];
    const hace3horas = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
    const { estado, cuerpo } = await terminar(TURNO_GUARDIA, { ocurrido_at: hace3horas });
    assert.equal(estado, 200);
    assert.ok(cuerpo.finAt > descansosEnLaBase[0].inicio_at);
  });

  it('tampoco toca la guardia al cerrar', async () => {
    descansosEnLaBase = [
      { id: DESCANSO, turno_guardia_id: TURNO_GUARDIA, inicio_at: '2026-09-13T03:00:00.000Z', fin_at: null },
    ];
    await terminar(TURNO_GUARDIA);
    const escrituras = llamadas.filter((l) => (l.clave.startsWith('PATCH') || l.clave.startsWith('POST /rest/v1/')) && !esLaLecturaDeFunciones(l));
    for (const escritura of escrituras) {
      assert.ok(
        escritura.clave.endsWith('/descansos_turno_guardia'),
        `cerrar un descanso no puede escribir en ${escritura.clave}`
      );
    }
  });

  it('la guardia de otra Prestadora no existe para esta sesión', async () => {
    descansosEnLaBase = [
      { id: DESCANSO, turno_guardia_id: TURNO_GUARDIA_DE_OTRA_PRESTADORA, inicio_at: '2026-09-13T03:00:00.000Z', fin_at: null },
    ];
    const { estado } = await terminar(TURNO_GUARDIA_DE_OTRA_PRESTADORA);
    assert.equal(estado, 404);
    assert.equal(cierres().length, 0);
  });
});

// ---------------------------------------------------------------------------
// El reenvío de la cola sin señal
// ---------------------------------------------------------------------------
//
// En un turno de guardia de 72 horas se descansa más de una vez, así que dos filas iguales pueden ser dos
// descansos de verdad: el estado no alcanza para reconocer un reenvío. Lo reconoce el
// identificador que el teléfono pone ANTES del primer intento.
//
// Estas pruebas se rompen a propósito: se manda dos veces el mismo aviso, con el mismo
// identificador, y la segunda vez no puede escribir nada.

const IDENTIFICADOR = '33333333-3333-4333-8333-333333333333';

describe('el descanso va con la credencial de quien lo pide', () => {
  it('empezar y terminar, con el reconocimiento del reenvío, no tocan la llave maestra', async () => {
    const IDENTIFICADOR = '55555555-5555-4555-8555-555555555555';
    await empezar(TURNO_GUARDIA, { clienteUuid: IDENTIFICADOR });
    descansosEnLaBase = [{ id: DESCANSO, prestadora_id: PRESTADORA, turno_guardia_id: TURNO_GUARDIA, inicio_at: '2026-09-12T23:00:00Z', fin_at: null, cliente_uuid: IDENTIFICADOR, cliente_uuid_fin: null }];
    await terminar(TURNO_GUARDIA, { clienteUuid: '44444444-4444-4444-8444-444444444444' });

    const delDescanso = llamadas.filter((l) => l.clave.endsWith('/rest/v1/descansos_turno_guardia'));
    assert.deepEqual(
      [...new Set(delDescanso.map((l) => l.clave))].sort(),
      ['GET /rest/v1/descansos_turno_guardia', 'PATCH /rest/v1/descansos_turno_guardia', 'POST /rest/v1/descansos_turno_guardia'],
    );
    for (const llamada of delDescanso) {
      assert.notEqual(llamada.credencial, 'Bearer clave-de-mentira', `${llamada.clave} fue con la llave maestra`);
      assert.ok(llamada.credencial?.startsWith('Bearer '), `${llamada.clave} fue sin credencial`);
    }
  });
});

describe('un reenvío de la cola no duplica el descanso', () => {
  it('el mismo aviso mandado dos veces escribe un solo descanso', async () => {
    const primero = await empezar(TURNO_GUARDIA, { clienteUuid: IDENTIFICADOR });
    assert.equal(primero.estado, 200);
    assert.equal(descansosAnotados().length, 1);
    assert.equal(descansosAnotados()[0].cliente_uuid, IDENTIFICADOR);

    // Y ahora la base ya tiene esa fila, que es exactamente lo que pasa cuando se perdió la
    // respuesta y no el pedido.
    descansosEnLaBase = [
      { id: DESCANSO, turno_guardia_id: TURNO_GUARDIA, cliente_uuid: IDENTIFICADOR, inicio_at: '2026-09-13T03:00:00.000Z', fin_at: null },
    ];
    llamadas = [];

    const segundo = await empezar(TURNO_GUARDIA, { clienteUuid: IDENTIFICADOR });
    assert.equal(segundo.estado, 200);
    assert.equal(segundo.cuerpo.yaRegistrado, true);
    assert.equal(descansosAnotados().length, 0, 'el reenvío no puede escribir un segundo descanso');
  });

  it('dos descansos distintos de la misma guardia se guardan los dos', async () => {
    // El otro lado de la regla: si esto también se frenara, el turno de guardia largo perdería todos los
    // descansos menos el primero.
    descansosEnLaBase = [
      { id: DESCANSO, turno_guardia_id: TURNO_GUARDIA, cliente_uuid: IDENTIFICADOR, inicio_at: '2026-09-13T03:00:00.000Z', fin_at: '2026-09-13T05:00:00.000Z' },
    ];
    const { estado, cuerpo } = await empezar(TURNO_GUARDIA, { clienteUuid: '44444444-4444-4444-8444-444444444444' });
    assert.equal(estado, 200);
    assert.equal(cuerpo.yaRegistrado, undefined);
    assert.equal(descansosAnotados().length, 1);
  });

  it('el reenvío del cierre no vuelve a escribir la hora de fin ni contesta que no hay descanso', async () => {
    // Sin esto, el cierre que ya llegó encuentra el descanso cerrado y sale por el 404: a quien
    // cerró su descanso se le diría que no había ninguno abierto.
    descansosEnLaBase = [
      {
        id: DESCANSO,
        turno_guardia_id: TURNO_GUARDIA,
        inicio_at: '2026-09-13T03:00:00.000Z',
        fin_at: '2026-09-13T05:00:00.000Z',
        cliente_uuid_fin: IDENTIFICADOR,
      },
    ];
    const { estado, cuerpo } = await terminar(TURNO_GUARDIA, { clienteUuid: IDENTIFICADOR });
    assert.equal(estado, 200);
    assert.equal(cuerpo.yaRegistrado, true);
    assert.equal(cuerpo.finAt, '2026-09-13T05:00:00.000Z');
    assert.equal(cierres().length, 0, 'el reenvío del cierre no puede volver a escribir');
  });

  it('el cierre guarda su propio identificador, que no es el del que abrió', async () => {
    descansosEnLaBase = [
      {
        id: DESCANSO,
        turno_guardia_id: TURNO_GUARDIA,
        cliente_uuid: IDENTIFICADOR,
        cliente_uuid_fin: null,
        inicio_at: '2026-09-13T03:00:00.000Z',
        fin_at: null,
      },
    ];
    const otro = '55555555-5555-4555-8555-555555555555';
    const { estado } = await terminar(TURNO_GUARDIA, { clienteUuid: otro });
    assert.equal(estado, 200);
    assert.equal(cierres()[0].cliente_uuid_fin, otro);
  });

  it('sin identificador el descanso se guarda igual: lo cargado desde el Panel no viene de ningún teléfono', async () => {
    const { estado } = await empezar(TURNO_GUARDIA);
    assert.equal(estado, 200);
    assert.equal(descansosAnotados()[0].cliente_uuid, null);
  });
});

describe('sin la prestación directa encendida', () => {
  const apagar = (...funciones) => respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => ({
    ...funcionesEncendidas(),
    ...Object.fromEntries(funciones.map((f) => [claveDeFuncion(f), false])),
  }));

  it('el descanso no empieza ni termina', async () => {
    apagar('directa.habilitado');
    for (const { estado, cuerpo } of [await empezar(TURNO_GUARDIA, {}), await terminar(TURNO_GUARDIA, {})]) {
      assert.equal(estado, 403);
      assert.equal(cuerpo.motivo, 'funcion_no_contratada');
    }
    assert.equal(llamadas.filter((l) => !l.clave.startsWith('GET ') && !esLaLecturaDeFunciones(l)).length, 0);
  });
});

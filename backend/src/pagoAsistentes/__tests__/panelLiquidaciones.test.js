/**
 * Pruebas de la liquidación del Asistente.
 *
 * Usan el banco de pruebas que ya trae Node adentro (`node --test`), sin instalar nada, igual
 * que el resto de las pruebas del backend:
 *
 *   npm test --prefix backend
 *
 * Dos clases de prueba conviven acá. Las cuentas —horas, base, conceptos, escalas— se prueban
 * llamando a las funciones directamente, sin nada alrededor. Las reglas de acceso y el
 * generar, que no son una cuenta sino una conversación con la base, se prueban levantando el
 * backend de verdad contra una base de mentira que contesta lo que cada prueba le prepara. Así
 * lo que se comprueba es el camino entero —permiso, filtros, escritura— y no una imitación.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';

// ---------------------------------------------------------------------------------------
// La base de mentira
// ---------------------------------------------------------------------------------------

const PRESTADORA = '11111111-1111-1111-1111-111111111111';
const ZONA = 'America/Argentina/Buenos_Aires';
const USUARIO = '22222222-2222-2222-2222-222222222222';

/** Qué contesta la base a cada `MÉTODO /ruta`. Cada prueba prepara lo suyo. */
const respuestas = new Map();
/** Todo lo que el backend le pidió a la base, para poder afirmar que NO pidió algo. */
let llamadas = [];

let rolDelUsuario = 'admin_prestadora';
let permisoOtorgado = true;

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const ruta = new URL(req.url, 'http://interno').pathname;
    const clave = `${req.method} ${ruta}`;
    // La dirección entera, y no sólo el camino: en ella viajan los filtros, y hay pruebas que
    // miran contra qué lista se preguntó.
    llamadas.push({
      clave,
      url: req.url,
      cuerpo: crudo ? JSON.parse(crudo) : null,
      // Con qué credencial llegó: la de la persona o la llave maestra.
      credencial: req.headers.authorization ?? null,
    });

    const preparada = respuestas.get(clave);
    // Los filtros van a la respuesta: la misma tabla se lee con preguntas distintas.
    const valor = typeof preparada === 'function' ? preparada(new URL(req.url, 'http://interno').searchParams) : preparada;
    if (valor === undefined) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: `la prueba no preparó respuesta para ${clave}` }));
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

// El import va después de dejar puestas las variables de entorno: la conexión a la base se
// arma en el momento en que se importa, y con la dirección que haya en ese instante.
const { default: express } = await import('express');
await import('express-async-errors');
const {
  calcularLiquidacion,
  escalasEstablesDelPeriodo,
  esPeriodoValido,
  primerDia,
  ultimoDia,
  vinculoVigenteEnElPeriodo,
} = await import('../index.js');
// Las horas de cada turno de guardia las cuenta Careonys, en el adaptador de la pieza.
const { acumularTurnosGuardia, montarPagoAsistentes } = await import('../../adaptadores/pagoAsistentes.js');

// Las frases de los renglones salen de la siembra de verdad: una clave que el código pide y la base
// no trae rompe acá.
const { sembrarMensajesDelSistema } = await import('../../i18n/mensajesDelSistema.js');
const { filasSembradas } = await import('../../i18n/__tests__/mensajesSembrados.js');
sembrarMensajesDelSistema(filasSembradas());

const app = express();
app.use(express.json());
montarPagoAsistentes(app);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/panel/pago-asistentes/v1/liquidaciones`;

after(() => {
  backend.close();
  baseFalsa.close();
});

/** La credencial que mandó el último pedido. */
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

beforeEach(() => {
  llamadas = [];
  rolDelUsuario = 'admin_prestadora';
  permisoOtorgado = true;
  respuestas.clear();
  respuestas.set('GET /auth/v1/user', () => ({ id: USUARIO, aud: 'authenticated' }));
  respuestas.set('GET /rest/v1/usuarios', () => [{ rol: rolDelUsuario, prestadora_id: PRESTADORA }]);
  respuestas.set('POST /rest/v1/rpc/tiene_permiso_la_sesion', () => permisoOtorgado);
});

// ---------------------------------------------------------------------------------------
// Las cuentas
// ---------------------------------------------------------------------------------------

const ASISTENTE_POR_HORA = {
  id: 'a-1',
  nombre: 'Asistente de prueba',
  relaciones_laborales: { nombre: 'Monotributo' },
  valor_hora: 1500,
};

// Agosto de 2026 tiene 31 días, que es el período de `liquidar`: por semana, 31/7 de 70.000.
const ASISTENTE_POR_SEMANA = {
  id: 'a-2',
  nombre: 'Otra asistente de prueba',
  relaciones_laborales: { nombre: 'Monotributo' },
  unidad_medicion: 'semana',
  valor_semana: 70000,
};

function liquidar(asistente, acumulado, extras = {}) {
  return calcularLiquidacion({
    asistente,
    acumulado,
    conceptos: extras.conceptos ?? [],
    escalasPorTipo: extras.escalasPorTipo ?? new Map(),
    moneda: extras.moneda ?? 'ARS',
    jurisdiccion: 'AR',
    periodo: '2026-08',
    reglaDePago: extras.reglaDePago,
  });
}

describe('las horas del mes', () => {
  // Un turno de guardia cerrado con sus dos marcas. Las horas se dan en hora de Buenos Aires,
  // que está tres horas detrás de la hora universal.
  const cerrado = (desde, hasta, llegada, cierre, extra = {}) => ({
    asistente_id: 'a-1',
    estado: 'completada',
    fecha: '2026-08-10',
    hora_inicio: desde,
    hora_fin: hasta,
    checkin_at: llegada,
    checkout_at: cierre,
    ...extra,
  });

  it('una guardia que cubrió a dos Pacientes se paga una sola vez', () => {
    // Ocho horas trabajadas son ocho, atienda a uno o a cinco. La lista que entra acá es la
    // de guardias y nada más: no trae Pacientes, justamente para que no haya forma de
    // contarlas dos veces.
    const acumulado = acumularTurnosGuardia([cerrado('08:00', '16:00', '2026-08-10T11:00:00Z', '2026-08-10T19:00:00Z')], ZONA);
    assert.equal(acumulado.get('a-1').horas, 8);
    assert.equal(acumulado.get('a-1').turnos_guardia, 1);
  });

  it('la cuenta del Asistente nunca se cruza con la lista de Pacientes', () => {
    // Esta es la prueba de fondo del renglón anterior, y se hace mirando el código: unir
    // `turnos_guardia` con `turno_guardia_pacientes` haría aparecer dos veces el mismo turno de guardia y el
    // Asistente cobraría dieciséis horas por ocho trabajadas.
    const codigo = readFileSync(new URL('../../adaptadores/pagoAsistentes.js', import.meta.url), 'utf8') +
      readFileSync(new URL('../rutas/liquidaciones.js', import.meta.url), 'utf8');
    assert.equal(codigo.includes("from('turno_guardia_pacientes')"), false);
  });

  it('la guardia de noche cuenta las horas de los dos días', () => {
    const acumulado = acumularTurnosGuardia(
      [cerrado('22:00', '06:00', '2026-08-11T01:00:00Z', '2026-08-11T09:00:00Z', { dias_hasta_el_fin: 1 })],
      ZONA
    );
    assert.equal(acumulado.get('a-1').horas, 8);
  });

  it('solo se cuentan las guardias cerradas', () => {
    const acumulado = acumularTurnosGuardia([
      cerrado('08:00', '16:00', '2026-08-10T11:00:00Z', '2026-08-10T19:00:00Z'),
      { ...cerrado('08:00', '16:00', null, null), estado: 'programada' },
      { ...cerrado('08:00', '16:00', null, null), estado: 'cancelada' },
    ], ZONA);
    assert.equal(acumulado.get('a-1').turnos_guardia, 1);
    assert.equal(acumulado.get('a-1').horas, 8);
  });

  it('quien llega tarde cobra desde que llegó, y quien llega antes cobra desde la hora programada', () => {
    const tarde = acumularTurnosGuardia([cerrado('08:00', '16:00', '2026-08-10T11:30:00Z', '2026-08-10T19:00:00Z')], ZONA);
    assert.equal(tarde.get('a-1').horas, 7.5);
    const temprano = acumularTurnosGuardia([cerrado('08:00', '16:00', '2026-08-10T10:00:00Z', '2026-08-10T19:00:00Z')], ZONA);
    assert.equal(temprano.get('a-1').horas, 8);
    assert.equal(temprano.get('a-1').horasExtra, 0);
  });

  it('quien se va antes cobra hasta que se fue', () => {
    const acumulado = acumularTurnosGuardia([cerrado('08:00', '16:00', '2026-08-10T11:00:00Z', '2026-08-10T18:15:00Z')], ZONA);
    assert.equal(acumulado.get('a-1').horas, 7.25);
  });

  it('sin una de las dos marcas no se cuentan horas, y queda dicho', () => {
    const acumulado = acumularTurnosGuardia([cerrado('08:00', '16:00', '2026-08-10T11:00:00Z', null)], ZONA);
    assert.equal(acumulado.get('a-1').horas, 0);
    assert.equal(acumulado.get('a-1').sinMarca, 1);
    assert.equal(acumulado.get('a-1').detalle[0].sin_marca, true);
  });

  it('cada turno de guardia deja su renglón en el detalle', () => {
    const acumulado = acumularTurnosGuardia([cerrado('08:00', '16:00', '2026-08-10T11:05:00Z', '2026-08-10T20:00:00Z', { id: 'g-9' })], ZONA);
    const [renglon] = acumulado.get('a-1').detalle;
    assert.deepEqual(renglon, {
      turno_guardia_id: 'g-9',
      fecha: '2026-08-10',
      programado_desde: '2026-08-10T11:00:00.000Z',
      programado_hasta: '2026-08-10T19:00:00.000Z',
      llegada: '2026-08-10T11:05:00.000Z',
      cierre: '2026-08-10T20:00:00.000Z',
      minutos: 475,
      minutos_extra: 60,
      sin_marca: false,
      eleccion: { opcion: 'reales', minutos_tolerancia: null, rige_desde: null },
    });
  });

  it('las horas programadas se pagan enteras, y sin cierre no se paga nada', () => {
    const elecciones = [{ que_se_elige: 'pago_asistente', opcion: 'programadas', minutos_tolerancia: null, rige_desde: '2026-08-01' }];
    const tarde = cerrado('08:00', '16:00', '2026-08-10T12:00:00Z', '2026-08-10T18:00:00Z');
    assert.equal(acumularTurnosGuardia([tarde], ZONA, {}, elecciones).get('a-1').horas, 8);
    const sinCierre = cerrado('08:00', '16:00', '2026-08-10T11:00:00Z', null);
    const acumulado = acumularTurnosGuardia([sinCierre], ZONA, {}, elecciones).get('a-1');
    assert.equal(acumulado.horas, 0);
    assert.equal(acumulado.sinMarca, 1);
  });

  it('con tolerancia: dentro de ella se pagan las programadas, fuera las reales', () => {
    const elecciones = [{ que_se_elige: 'pago_asistente', opcion: 'programadas_con_tolerancia', minutos_tolerancia: 10, rige_desde: '2026-08-01' }];
    const dentro = cerrado('08:00', '16:00', '2026-08-10T11:08:00Z', '2026-08-10T18:55:00Z');
    assert.equal(acumularTurnosGuardia([dentro], ZONA, {}, elecciones).get('a-1').horas, 8);
    const fuera = cerrado('08:00', '16:00', '2026-08-10T11:30:00Z', '2026-08-10T19:00:00Z');
    assert.equal(acumularTurnosGuardia([fuera], ZONA, {}, elecciones).get('a-1').horas, 7.5);
  });

  it('llegada antes de hora: de fábrica no se paga, y encendida se paga como horas extra', () => {
    const turno = cerrado('08:00', '16:00', '2026-08-10T10:30:00Z', '2026-08-10T19:00:00Z');
    const deFabrica = acumularTurnosGuardia([turno], ZONA, {}).get('a-1');
    assert.equal(deFabrica.horas, 8);
    assert.equal(deFabrica.horasExtra, 0);
    const apagada = acumularTurnosGuardia([turno], ZONA, { pagar_llegada_anticipada: false }).get('a-1');
    assert.equal(apagada.horasExtra, 0);
    const encendida = acumularTurnosGuardia([turno], ZONA, { pagar_llegada_anticipada: true }).get('a-1');
    assert.equal(encendida.horas, 8);
    assert.equal(encendida.horasExtra, 0.5);
  });

  it('llegada antes de hora encendida suma a las horas extra después del fin', () => {
    const turno = cerrado('08:00', '16:00', '2026-08-10T10:30:00Z', '2026-08-10T20:00:00Z');
    const acumulado = acumularTurnosGuardia([turno], ZONA, { pagar_llegada_anticipada: true }).get('a-1');
    assert.equal(acumulado.horasExtra, 1.5);
  });

  it('llegada tarde y salida antes de hora: de fábrica se descuentan', () => {
    const turno = cerrado('08:00', '16:00', '2026-08-10T11:30:00Z', '2026-08-10T18:15:00Z');
    assert.equal(acumularTurnosGuardia([turno], ZONA, {}).get('a-1').horas, 6.75);
    const encendida = acumularTurnosGuardia([turno], ZONA, { descontar_llegada_tarde_y_salida_anticipada: true }).get('a-1');
    assert.equal(encendida.horas, 6.75);
  });

  it('llegada tarde y salida antes de hora apagada: se pagan las horas programadas enteras', () => {
    const turno = cerrado('08:00', '16:00', '2026-08-10T11:30:00Z', '2026-08-10T18:15:00Z');
    const acumulado = acumularTurnosGuardia([turno], ZONA, { descontar_llegada_tarde_y_salida_anticipada: false }).get('a-1');
    assert.equal(acumulado.horas, 8);
    assert.equal(acumulado.horasExtra, 0);
    assert.equal(acumulado.sinMarca, 0);
  });

  it('sin descontar, sin las dos marcas sigue sin contar horas', () => {
    const turno = cerrado('08:00', '16:00', '2026-08-10T11:00:00Z', null);
    const acumulado = acumularTurnosGuardia([turno], ZONA, { descontar_llegada_tarde_y_salida_anticipada: false }).get('a-1');
    assert.equal(acumulado.horas, 0);
    assert.equal(acumulado.sinMarca, 1);
  });

  it('tiempo después del fin: de fábrica se paga como horas extra, y apagado no se cuenta', () => {
    const turno = cerrado('08:00', '16:00', '2026-08-10T11:00:00Z', '2026-08-10T20:30:00Z');
    const deFabrica = acumularTurnosGuardia([turno], ZONA, {}).get('a-1');
    assert.equal(deFabrica.horasExtra, 1.5);
    const encendido = acumularTurnosGuardia([turno], ZONA, { pagar_tiempo_despues_del_fin: true }).get('a-1');
    assert.equal(encendido.horasExtra, 1.5);
    const apagado = acumularTurnosGuardia([turno], ZONA, { pagar_tiempo_despues_del_fin: false }).get('a-1');
    assert.equal(apagado.horas, 8);
    assert.equal(apagado.horasExtra, 0);
  });

  it('un valor que no es sí o no en la regla rige de fábrica', () => {
    const turno = cerrado('08:00', '16:00', '2026-08-10T10:30:00Z', '2026-08-10T20:00:00Z');
    const acumulado = acumularTurnosGuardia([turno], ZONA, { pagar_llegada_anticipada: 'si', pagar_tiempo_despues_del_fin: null }).get('a-1');
    assert.equal(acumulado.horasExtra, 1);
  });

  it('sin la zona horaria de la Prestadora no se cuenta nada', () => {
    assert.throws(() => acumularTurnosGuardia([cerrado('08:00', '16:00', '2026-08-10T11:00:00Z', '2026-08-10T19:00:00Z')]));
  });
});

describe('la base: valor por hora o por semana', () => {
  it('quien cobra por hora: las horas por su valor', () => {
    const { liquidacion, items } = liquidar(ASISTENTE_POR_HORA, { turnos_guardia: 10, horas: 80 });
    assert.equal(liquidacion.base_unidad, 'valor_hora');
    assert.equal(liquidacion.base_valor, 1500);
    assert.equal(liquidacion.bruto, 120000);
    assert.equal(liquidacion.neto, 120000);
    assert.equal(items[0].unidad, 'base');
    assert.equal(items[0].orden, 0);
    assert.equal(items[0].monto, 120000);
  });

  it('quien cobra por semana cobra los días del período, no las horas', () => {
    // El mismo mes con las mismas horas que arriba tiene que dar las semanas y nada más: para
    // esa persona las horas son un control, no la cuenta.
    const { liquidacion } = liquidar(ASISTENTE_POR_SEMANA, { turnos_guardia: 10, horas: 80 });
    assert.equal(liquidacion.base_unidad, 'valor_semana');
    assert.equal(liquidacion.bruto, 310000);
    assert.equal(liquidacion.horas, 80);
  });

  it('la semana se paga aunque no haya hecho ninguna guardia', () => {
    const { liquidacion } = liquidar(ASISTENTE_POR_SEMANA, { turnos_guardia: 0, horas: 0 });
    assert.equal(liquidacion.bruto, 310000);
    assert.equal(liquidacion.turnos_guardia_contados, 0);
  });

  it('sin el dato de base no se liquida nada', () => {
    // No se estima, no se completa con el de otro, no se pone cero: un cero se lee como "no
    // se le paga nada", que es una afirmación distinta de "no sabemos cuánto".
    const resultado = liquidar({ ...ASISTENTE_POR_HORA, valor_hora: null }, { turnos_guardia: 1, horas: 8 });
    assert.equal(resultado.faltaBase, true);
    assert.equal(resultado.liquidacion, undefined);
  });
});

describe('las otras dos unidades de medición: la guardia y la semana', () => {
  // Agosto de 2026 tiene 31 días, que es el período de `liquidar`.
  const POR_TURNO_GUARDIA = { id: 'a-3', nombre: 'Tercera', relaciones_laborales: { nombre: 'Monotributo' }, unidad_medicion: 'turno_guardia', valor_turno_guardia: 50000 };
  const POR_SEMANA = { id: 'a-4', nombre: 'Cuarta', relaciones_laborales: { nombre: 'Monotributo' }, unidad_medicion: 'semana', valor_semana: 70000 };

  it('por guardia se paga lo que hizo, sin mirar cuántas horas duró cada una', () => {
    const { liquidacion } = liquidar(POR_TURNO_GUARDIA, { turnos_guardia: 10, horas: 240 });
    assert.equal(liquidacion.base_unidad, 'valor_turno_guardia');
    assert.equal(liquidacion.bruto, 500000);
  });

  it('por semana, los días del período divididos por siete', () => {
    const { liquidacion } = liquidar(POR_SEMANA, { turnos_guardia: 8, horas: 64 });
    assert.equal(liquidacion.base_unidad, 'valor_semana');
    assert.equal(liquidacion.bruto, 310000);
  });
});

describe('a quien cobra un monto fijo y entró o se fue a mitad de camino', () => {
  const ENTRO_A_MITAD = { ...ASISTENTE_POR_SEMANA, fecha_alta: '2026-08-17' };

  it('de fábrica se le paga la parte de los días que estuvo', () => {
    // Del 17 al 31 hay 15 días, y quince séptimos de 70.000 son 150.000.
    const { liquidacion } = liquidar(ENTRO_A_MITAD, { turnos_guardia: 5, horas: 40 });
    assert.equal(liquidacion.bruto, 150000);
  });

  it('si la Prestadora apagó el prorrateo, cobra el monto entero', () => {
    const { liquidacion } = liquidar(ENTRO_A_MITAD, { turnos_guardia: 5, horas: 40 }, {
      reglaDePago: { prorratear_monto_fijo: false },
    });
    assert.equal(liquidacion.bruto, 310000);
  });

  it('a quien cobra por hora el prorrateo no le cambia nada: cobra lo que hizo', () => {
    const conAlta = { ...ASISTENTE_POR_HORA, fecha_alta: '2026-08-17' };
    assert.equal(liquidar(conAlta, { turnos_guardia: 5, horas: 40 }).liquidacion.bruto, 60000);
    assert.equal(
      liquidar(conAlta, { turnos_guardia: 5, horas: 40 }, { reglaDePago: { prorratear_monto_fijo: false } }).liquidacion.bruto,
      60000
    );
  });
});

describe('las horas de más', () => {
  const CON_VALOR_EXTRA = { ...ASISTENTE_POR_HORA, valor_hora_extra: 2250 };

  it('se suman a la cuenta del mes desde el cierre marcado después del fin programado', () => {
    const turno = (cierre) => ({
      asistente_id: 'a-1', estado: 'completada', fecha: '2026-08-10', hora_inicio: '08:00', hora_fin: '16:00',
      checkin_at: '2026-08-10T11:00:00Z', checkout_at: cierre,
    });
    const acumulado = acumularTurnosGuardia([
      turno('2026-08-10T21:00:00Z'),
      turno('2026-08-10T20:30:00Z'),
      turno('2026-08-10T19:00:00Z'),
    ], ZONA);
    assert.equal(acumulado.get('a-1').horasExtra, 3.5);
    assert.equal(acumulado.get('a-1').horas, 24);
  });

  it('salen en su propio renglón, a su propio valor, y entran al bruto', () => {
    const { liquidacion, items } = liquidar(CON_VALOR_EXTRA, { turnos_guardia: 10, horas: 80, horasExtra: 4 });
    const renglon = items.find((i) => i.unidad === 'horas_extra');
    assert.equal(renglon.valor_aplicado, 2250);
    assert.equal(renglon.monto, 9000);
    assert.equal(liquidacion.horas_extra, 4);
    assert.equal(liquidacion.importe_horas_extra, 9000);
    assert.equal(liquidacion.bruto, 129000);
  });

  // Estimarlas con el valor hora normal sería inventar un número, y pagarlas a cero sería
  // borrarlas en silencio. Se avisa, igual que con un concepto sin escala vigente.
  it('sin el valor cargado no se pagan, y queda dicho por qué', () => {
    const { liquidacion, items, sinEscala } = liquidar(ASISTENTE_POR_HORA, { turnos_guardia: 10, horas: 80, horasExtra: 4 });
    assert.equal(items.some((i) => i.unidad === 'horas_extra'), false);
    assert.equal(liquidacion.importe_horas_extra, 0);
    assert.equal(liquidacion.valor_hora_extra, null);
    assert.equal(liquidacion.bruto, 120000);
    assert.equal(sinEscala.length, 1);
    assert.match(sinEscala[0], /hora extra/);
  });

  it('un mes sin horas de más no agrega ningún renglón', () => {
    const { liquidacion, items, sinEscala } = liquidar(CON_VALOR_EXTRA, { turnos_guardia: 10, horas: 80, horasExtra: 0 });
    assert.equal(items.length, 1);
    assert.equal(liquidacion.horas_extra, 0);
    assert.equal(sinEscala.length, 0);
  });

  it('se le pagan también a quien cobra un monto fijo', () => {
    const { liquidacion } = liquidar(
      { ...ASISTENTE_POR_SEMANA, valor_hora_extra: 3000 },
      { turnos_guardia: 10, horas: 80, horasExtra: 2 }
    );
    assert.equal(liquidacion.bruto, 316000);
  });
});

describe('los conceptos que pone la Prestadora', () => {
  const aporte = {
    id: 'c-1',
    nombre: 'Aporte de prueba',
    signo: 'resta',
    unidad: 'porcentaje',
    origen_valor: 'propio',
    valor: 10,
  };

  it('un porcentaje se aplica sobre el bruto', () => {
    const { liquidacion, items } = liquidar(ASISTENTE_POR_HORA, { turnos_guardia: 10, horas: 80 }, { conceptos: [aporte] });
    assert.equal(liquidacion.bruto, 120000);
    assert.equal(liquidacion.total_restas, 12000);
    assert.equal(liquidacion.total_sumas, 0);
    assert.equal(liquidacion.neto, 108000);
    assert.equal(items[1].descripcion, 'Aporte de prueba');
    assert.equal(items[1].valor_aplicado, 10);
    assert.equal(items[1].monto, 12000);
    assert.equal(items[1].orden, 1);
  });

  it('un monto por hora se aplica sobre las horas, y uno fijo es un importe plano', () => {
    const conceptos = [
      { id: 'c-2', nombre: 'Adicional por hora', signo: 'suma', unidad: 'monto_por_hora', origen_valor: 'propio', valor: 50 },
      { id: 'c-3', nombre: 'Adelanto entregado', signo: 'resta', unidad: 'monto_fijo_mensual', origen_valor: 'propio', valor: 20000 },
    ];
    const { liquidacion } = liquidar(ASISTENTE_POR_HORA, { turnos_guardia: 10, horas: 80 }, { conceptos });
    assert.equal(liquidacion.total_sumas, 4000);
    assert.equal(liquidacion.total_restas, 20000);
    assert.equal(liquidacion.neto, 104000);
  });

  it('el nombre del concepto se copia al renglón, no se busca después', () => {
    const { items } = liquidar(ASISTENTE_POR_HORA, { turnos_guardia: 1, horas: 8 }, { conceptos: [aporte] });
    assert.equal(items[1].descripcion, aporte.nombre);
    assert.equal(items[1].concepto_id, 'c-1');
  });
});

describe('los conceptos que salen de una escala legal', () => {
  const conceptoConEscala = {
    id: 'c-9',
    nombre: 'Concepto atado a escala',
    signo: 'resta',
    unidad: 'porcentaje',
    origen_valor: 'escala_legal',
    escala_tipo: 'aporte_de_prueba',
    valor: null,
  };

  function escalas(filas) {
    return escalasEstablesDelPeriodo(filas, '2026-08', 'AR');
  }

  it('sin la escala cargada, el concepto se saltea y se avisa', () => {
    // Regla 10 de CLAUDE.md §7: un valor legal no se estima ni se inventa. Si no está
    // cargado, el concepto no entra y la Prestadora se entera.
    const { liquidacion, items, sinEscala } = liquidar(
      ASISTENTE_POR_HORA,
      { turnos_guardia: 10, horas: 80 },
      { conceptos: [conceptoConEscala], escalasPorTipo: escalas([]) }
    );
    assert.equal(items.length, 1);
    assert.equal(liquidacion.neto, 120000);
    assert.equal(sinEscala.length, 1);
    assert.match(sinEscala[0], /Concepto atado a escala/);
    assert.match(sinEscala[0], /aporte_de_prueba/);
  });

  it('con la escala cargada, el valor sale de ahí y no del concepto', () => {
    const cargadas = escalas([
      { tipo: 'aporte_de_prueba', categoria: null, valor: 11, unidad: 'porcentaje', moneda: null, jurisdiccion: 'AR', vigencia_desde: '2026-01-01', vigencia_hasta: null },
    ]);
    const { liquidacion, items, sinEscala } = liquidar(
      ASISTENTE_POR_HORA,
      { turnos_guardia: 10, horas: 80 },
      { conceptos: [conceptoConEscala], escalasPorTipo: cargadas }
    );
    assert.equal(sinEscala.length, 0);
    assert.equal(items[1].valor_aplicado, 11);
    assert.equal(items[1].monto, 13200);
    assert.equal(liquidacion.neto, 106800);
  });

  it('una escala en otra moneda no se convierte: se saltea', () => {
    const enOtraMoneda = escalas([
      { tipo: 'piso_de_prueba', categoria: null, valor: 1000, unidad: 'monto_fijo_mensual', moneda: 'BRL', jurisdiccion: 'AR', vigencia_desde: '2026-01-01', vigencia_hasta: null },
    ]);
    const concepto = { ...conceptoConEscala, unidad: 'monto_fijo_mensual', escala_tipo: 'piso_de_prueba' };
    const { items, sinEscala } = liquidar(
      ASISTENTE_POR_HORA,
      { turnos_guardia: 10, horas: 80 },
      { conceptos: [concepto], escalasPorTipo: enOtraMoneda, moneda: 'ARS' }
    );
    assert.equal(items.length, 1);
    assert.match(sinEscala[0], /BRL/);
  });

  it('gana la escala con la vigencia más reciente', () => {
    const resueltas = escalas([
      { tipo: 'aporte_de_prueba', categoria: null, valor: 8, unidad: 'porcentaje', moneda: null, jurisdiccion: 'AR', vigencia_desde: '2025-01-01', vigencia_hasta: null },
      { tipo: 'aporte_de_prueba', categoria: null, valor: 11, unidad: 'porcentaje', moneda: null, jurisdiccion: 'AR', vigencia_desde: '2026-01-01', vigencia_hasta: null },
    ]);
    assert.equal(resueltas.get('aporte_de_prueba').valor, 11);
  });

  it('la escala de otra jurisdicción no se usa', () => {
    const resueltas = escalas([
      { tipo: 'aporte_de_prueba', categoria: null, valor: 8, unidad: 'porcentaje', moneda: null, jurisdiccion: 'BR', vigencia_desde: '2026-01-01', vigencia_hasta: null },
    ]);
    assert.equal(resueltas.size, 0);
  });

  it('una escala que cambia en la mitad del mes no se prorratea sola', () => {
    // El período es un mes entero, no un día. Si la escala cambió adentro, no hay forma de
    // saber cuál corresponde sin inventar un prorrateo, así que no se elige ninguna.
    const resueltas = escalas([
      { tipo: 'aporte_de_prueba', categoria: null, valor: 8, unidad: 'porcentaje', moneda: null, jurisdiccion: 'AR', vigencia_desde: '2026-01-01', vigencia_hasta: null },
      { tipo: 'aporte_de_prueba', categoria: null, valor: 11, unidad: 'porcentaje', moneda: null, jurisdiccion: 'AR', vigencia_desde: '2026-08-15', vigencia_hasta: null },
    ]);
    assert.equal(resueltas.size, 0);
  });
});

describe('el período y el vínculo', () => {
  it('el período viene como AAAA-MM', () => {
    assert.equal(esPeriodoValido('2026-08'), true);
    assert.equal(esPeriodoValido('2026-13'), false);
    assert.equal(esPeriodoValido('2026-8'), false);
    assert.equal(esPeriodoValido(undefined), false);
  });

  it('el último día del mes se saca sin saber cuántos tiene', () => {
    assert.equal(ultimoDia('2026-02'), '2026-02-28');
    assert.equal(ultimoDia('2024-02'), '2024-02-29');
    assert.equal(ultimoDia('2026-08'), '2026-08-31');
    assert.equal(primerDia('2026-08'), '2026-08-01');
  });

  it('no se liquida un mes anterior al ingreso ni posterior a la baja', () => {
    assert.equal(vinculoVigenteEnElPeriodo({ fecha_alta: '2026-09-01', fecha_baja: null }, '2026-08'), false);
    assert.equal(vinculoVigenteEnElPeriodo({ fecha_alta: '2026-08-31', fecha_baja: null }, '2026-08'), true);
    assert.equal(vinculoVigenteEnElPeriodo({ fecha_alta: '2020-01-01', fecha_baja: '2026-07-31' }, '2026-08'), false);
    assert.equal(vinculoVigenteEnElPeriodo({ fecha_alta: '2020-01-01', fecha_baja: '2026-08-01' }, '2026-08'), true);
  });
});

// ---------------------------------------------------------------------------------------
// Las rutas
// ---------------------------------------------------------------------------------------

describe('quién puede mirar y quién puede tocar', () => {
  it('sin el permiso de ver pagos, no se ve nada', async () => {
    permisoOtorgado = false;
    const { estado, cuerpo } = await pedir('GET', '/conceptos');
    assert.equal(estado, 403);
    assert.equal(cuerpo.error, 'La Prestadora no habilitó esta acción');
  });

  it('con el permiso, el catálogo se lee', async () => {
    respuestas.set('GET /rest/v1/conceptos_liquidacion', () => [{ id: 'c-1', nombre: 'Concepto de prueba' }]);
    const { estado, cuerpo } = await pedir('GET', '/conceptos');
    assert.equal(estado, 200);
    assert.equal(cuerpo.length, 1);
  });

  it('un Coordinador con el permiso puede mirar, pero no escribir', async () => {
    // Leer y escribir son dos preguntas distintas: la plata de una persona la toca la
    // administración de la Prestadora, no cualquiera que pueda mirarla.
    rolDelUsuario = 'coordinador';
    const { estado, cuerpo } = await pedir('POST', '/conceptos', {
      nombre: 'Concepto nuevo',
      signo: 'suma',
      unidad: 'porcentaje',
      origen_valor: 'propio',
      valor: 5,
    });
    assert.equal(estado, 403);
    assert.equal(cuerpo.error, 'La Prestadora no habilitó esta acción');
  });
});

describe('generar el mes', () => {
  function prepararLaBase({ liquidacionesExistentes = [], remuneracion, anteriores = [], configuracionPago = [], turnos_guardia, elecciones = [], tiposDeCambio = [], renglonesPagados = [], esperasDelRelevo = [] } = {}) {
    respuestas.set('GET /rest/v1/prestadoras', () => [{ id: PRESTADORA, pais: 'AR', moneda: 'ARS', zona_horaria: ZONA }]);
    // La fecha del turno de guardia importa: desde que el período puede ser una semana, cada uno se
    // queda con los turnos de guardia que caen adentro de sus bordes.
    respuestas.set('GET /rest/v1/turnos_guardia', () => turnos_guardia ?? [
      { id: 'g-1', fecha: '2026-08-10', estado: 'completada', hora_inicio: '08:00:00', hora_fin: '16:00:00', checkin_at: '2026-08-10T11:00:00Z', checkout_at: '2026-08-10T19:00:00Z', asistente_id: 'a-1' },
    ]);
    respuestas.set('GET /rest/v1/asistentes', () => [
      { id: 'a-1', nombre: 'Asistente de prueba', estado: 'activo', relacion_laboral_asistente: { relaciones_laborales: { nombre: 'Monotributo' } }, fecha_alta: '2020-01-01', fecha_baja: null },
    ]);
    respuestas.set('GET /rest/v1/remuneraciones_asistente', () => [
      remuneracion ?? { asistente_id: 'a-1', valor_hora: 1500 },
    ]);
    // La historia del valor del Legajo: vacía salvo en las pruebas que la miran.
    respuestas.set('GET /rest/v1/remuneraciones_asistente_anteriores', () => anteriores);
    // Sin fila: es la configuración de fábrica, que es el caso corriente.
    respuestas.set('GET /rest/v1/configuracion_pago_asistentes', () => configuracionPago);
    // El calendario de pago arreglado con cada persona, si se arregló alguno.
    respuestas.set('GET /rest/v1/frecuencia_pago_asistente', () =>
      remuneracion?.frecuencia_pago ? [{ asistente_id: remuneracion.asistente_id, frecuencia_pago: remuneracion.frecuencia_pago }] : []
    );
    // Qué horas se pagan: sin fila rige la de fábrica, las reales.
    respuestas.set('GET /rest/v1/elecciones_de_horas', () => elecciones);
    // Las esperas del relevo ya terminadas: ninguna, salvo en las pruebas que las miran.
    respuestas.set('GET /rest/v1/extensiones_de_turno_guardia', () => esperasDelRelevo);
    respuestas.set('GET /rest/v1/conceptos_liquidacion', () => []);
    respuestas.set('GET /rest/v1/escalas_legales', () => []);
    respuestas.set('GET /rest/v1/liquidaciones_asistente', () => liquidacionesExistentes);
    respuestas.set('POST /rest/v1/liquidaciones_asistente', () => ({ id: 'liq-nueva', moneda: 'ARS' }));
    respuestas.set('POST /rest/v1/liquidaciones_asistente_items', () => null);
    respuestas.set('DELETE /rest/v1/liquidaciones_asistente', () => null);
    // Los tipos de cambio que cargó la Prestadora, y los renglones convertidos de lo ya pagado.
    respuestas.set('GET /rest/v1/tipos_de_cambio_del_resumen_de_pago', () => tiposDeCambio);
    respuestas.set('GET /rest/v1/liquidaciones_asistente_items', () => renglonesPagados);
    // Sin suplencias: ningún turno cubierto.
    respuestas.set('GET /rest/v1/auditoria_reasignaciones_por_emergencia', () => []);
    respuestas.set('GET /rest/v1/turnos_guardia_cobertura', () => []);
  }

  it('una liquidación vieja da el mismo número después de que cambió la elección de horas', async () => {
    // Llegó una hora tarde y se fue a horario: siete horas reales de ocho programadas.
    const turnos_guardia = [
      { id: 'g-1', fecha: '2026-08-10', estado: 'completada', hora_inicio: '08:00:00', hora_fin: '16:00:00', checkin_at: '2026-08-10T12:00:00Z', checkout_at: '2026-08-10T19:00:00Z', asistente_id: 'a-1' },
    ];
    prepararLaBase({ turnos_guardia });
    await pedir('POST', '/generar', { periodo: '2026-08' });
    const antes = llamadas.find((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente').cuerpo;
    assert.equal(antes.horas, 7);

    // La Prestadora elige pagar las programadas, desde septiembre. Agosto se rehace igual.
    llamadas.length = 0;
    const elecciones = [{ que_se_elige: 'pago_asistente', opcion: 'programadas', minutos_tolerancia: null, rige_desde: '2026-09-01' }];
    prepararLaBase({ turnos_guardia, elecciones });
    await pedir('POST', '/generar', { periodo: '2026-08' });
    const despues = llamadas.find((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente').cuerpo;
    assert.equal(despues.horas, antes.horas);
    assert.equal(despues.bruto, antes.bruto);

    // Con la elección rigiendo desde antes del turno de guardia, se pagan las ocho programadas.
    llamadas.length = 0;
    prepararLaBase({ turnos_guardia, elecciones: [{ ...elecciones[0], rige_desde: '2026-08-01' }] });
    await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(llamadas.find((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente').cuerpo.horas, 8);
  });

  it('cada pedazo de un turno partido se paga por sus horas reales, aunque la elección sea pagar las programadas', async () => {
    // De 8 a 16: el reemplazo trabajó de 8 a 10 y a las 10 se quedó el titular, en la continuación.
    const turnos_guardia = [
      { id: 'g-1', fecha: '2026-08-10', estado: 'completada', hora_inicio: '08:00:00', hora_fin: '16:00:00', checkin_at: '2026-08-10T11:00:00Z', checkout_at: '2026-08-10T13:00:00Z', asistente_id: 'a-1', turno_guardia_origen_id: null },
      { id: 'g-2', fecha: '2026-08-10', estado: 'completada', hora_inicio: '10:00:00', hora_fin: '16:00:00', checkin_at: '2026-08-10T13:00:00Z', checkout_at: '2026-08-10T19:00:00Z', asistente_id: 'a-1', turno_guardia_origen_id: 'g-1' },
    ];
    const elecciones = [{ que_se_elige: 'pago_asistente', opcion: 'programadas', minutos_tolerancia: null, rige_desde: '2026-08-01' }];
    prepararLaBase({ turnos_guardia, elecciones });
    await pedir('POST', '/generar', { periodo: '2026-08' });
    const escritura = llamadas.find((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente').cuerpo;
    // Dos horas del primer pedazo y seis del segundo: ocho, no las catorce de pagar cada uno entero.
    assert.equal(escritura.horas, 8);
    assert.equal(escritura.bruto, 12000);
  });

  it('un mes sin liquidar se genera con los importes de la pantalla', async () => {
    prepararLaBase();
    const { estado, cuerpo } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(estado, 200);
    assert.deepEqual(
      { generadas: cuerpo.generadas, rehechas: cuerpo.rehechas, sin_dato_base: cuerpo.sin_dato_base },
      { generadas: 1, rehechas: 0, sin_dato_base: [] }
    );

    const escritura = llamadas.find((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente');
    assert.equal(escritura.cuerpo.bruto, 12000); // ocho horas por mil quinientos
    assert.equal(escritura.cuerpo.neto, 12000);
    assert.equal(escritura.cuerpo.horas, 8);
    assert.equal(escritura.cuerpo.periodo, '2026-08-01');
  });

  it('la espera del relevo se le paga al Asistente como horas extra', async () => {
    // Le tocaba de 8 a 16 y se quedó hasta las 17 esperando al relevo. La elección es pagar las
    // programadas: aun así la hora de espera se le paga, y como hora extra.
    const turnos_guardia = [
      { id: 'g-1', fecha: '2026-08-10', estado: 'completada', hora_inicio: '08:00:00', hora_fin: '16:00:00', checkin_at: '2026-08-10T11:00:00Z', checkout_at: '2026-08-10T20:00:00Z', asistente_id: 'a-1' },
    ];
    const elecciones = [{ que_se_elige: 'pago_asistente', opcion: 'programadas', minutos_tolerancia: null, rige_desde: '2026-01-01' }];
    const esperasDelRelevo = [{ turno_guardia_id: 'g-1', desde_at: '2026-08-10T19:00:00Z', hasta_at: '2026-08-10T20:00:00Z' }];
    prepararLaBase({ turnos_guardia, elecciones, esperasDelRelevo });
    const { estado } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(estado, 200);
    const escritura = llamadas.find((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente').cuerpo;
    assert.equal(escritura.horas, 8);
    assert.equal(escritura.horas_extra, 1);
    const lectura = llamadas.find((l) => l.clave === 'GET /rest/v1/extensiones_de_turno_guardia');
    assert.match(decodeURIComponent(lectura.url), /hasta_at=not\.is\.null/);
  });

  it('un turno de guardia de intermediación no entra en la liquidación de la Prestadora', async () => {
    // En la intermediación al Asistente le paga el Cliente. La base de mentira hace lo que haría
    // la de verdad con el filtro que le llega en la dirección: si el backend no lo pidiera, el
    // turno de intermediación pasaría y la cuenta daría dieciséis horas.
    const directa = { id: 'g-1', canal_modalidad: 'directa', fecha: '2026-08-10', estado: 'completada', hora_inicio: '08:00:00', hora_fin: '16:00:00', checkin_at: '2026-08-10T11:00:00Z', checkout_at: '2026-08-10T19:00:00Z', asistente_id: 'a-1' };
    const intermediacion = { ...directa, id: 'g-2', canal_modalidad: 'intermediacion', fecha: '2026-08-11', checkin_at: '2026-08-11T11:00:00Z', checkout_at: '2026-08-11T19:00:00Z' };
    prepararLaBase();
    respuestas.set('GET /rest/v1/turnos_guardia', () => {
      const pedido = llamadas.filter((l) => l.clave === 'GET /rest/v1/turnos_guardia').at(-1);
      const filtro = new URL(pedido.url, 'http://interno').searchParams.get('canal_modalidad');
      return [directa, intermediacion].filter((t) => !filtro || filtro === `eq.${t.canal_modalidad}`);
    });
    const { estado } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(estado, 200);
    const lectura = llamadas.find((l) => l.clave === 'GET /rest/v1/turnos_guardia');
    assert.equal(new URL(lectura.url, 'http://interno').searchParams.get('canal_modalidad'), 'eq.directa');
    const escritura = llamadas.find((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente');
    assert.equal(escritura.cuerpo.horas, 8);
    assert.equal(escritura.cuerpo.bruto, 12000);
  });

  it('la regla de pago de la Prestadora decide cómo se cuentan las horas al generar el mes', async () => {
    prepararLaBase({
      configuracionPago: [{ regla: { pagar_tiempo_despues_del_fin: false, descontar_llegada_tarde_y_salida_anticipada: false }, frecuencia_pago: {} }],
      turnos_guardia: [
        { id: 'g-1', fecha: '2026-08-10', estado: 'completada', hora_inicio: '08:00:00', hora_fin: '16:00:00', checkin_at: '2026-08-10T12:00:00Z', checkout_at: '2026-08-10T21:00:00Z', asistente_id: 'a-1' },
      ],
    });
    const { estado } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(estado, 200);
    const escritura = llamadas.find((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente');
    assert.equal(escritura.cuerpo.horas, 8);
    assert.equal(escritura.cuerpo.bruto, 12000);
  });

  it('una liquidación ya pagada no se rehace', async () => {
    // Es el registro de una plata que ya salió: rehacerla sería reescribir lo que se pagó.
    prepararLaBase({ liquidacionesExistentes: [{ id: 'liq-vieja', asistente_id: 'a-1', periodo_desde: '2026-08-01', estado: 'pagada' }] });
    const { estado, cuerpo } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(estado, 200);
    assert.equal(cuerpo.generadas, 0);
    assert.equal(cuerpo.rehechas, 0);
    assert.deepEqual(cuerpo.omitidas_ya_pagadas, ['Asistente de prueba']);
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente'), false);
    assert.equal(llamadas.some((l) => l.clave === 'DELETE /rest/v1/liquidaciones_asistente'), false);
  });

  it('una liquidación pendiente se borra y se rehace', async () => {
    prepararLaBase({ liquidacionesExistentes: [{ id: 'liq-vieja', asistente_id: 'a-1', periodo_desde: '2026-08-01', estado: 'pendiente' }] });
    const { estado, cuerpo } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(estado, 200);
    assert.equal(cuerpo.rehechas, 1);
    assert.equal(cuerpo.generadas, 0);
    assert.equal(llamadas.some((l) => l.clave === 'DELETE /rest/v1/liquidaciones_asistente'), true);
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente'), true);
  });

  it('sin el dato de base no se genera, y el nombre queda en la lista', async () => {
    prepararLaBase();
    respuestas.set('GET /rest/v1/remuneraciones_asistente', () => []);
    const { cuerpo } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(cuerpo.generadas, 0);
    assert.deepEqual(cuerpo.sin_dato_base, ['Asistente de prueba']);
  });

  it('un concepto de escala legal sin escala cargada se saltea y se informa', async () => {
    prepararLaBase();
    respuestas.set('GET /rest/v1/conceptos_liquidacion', () => [
      {
        id: 'c-9',
        nombre: 'Concepto atado a escala',
        signo: 'resta',
        unidad: 'porcentaje',
        origen_valor: 'escala_legal',
        escala_tipo: 'aporte_de_prueba',
        valor: null,
          },
    ]);
    const { cuerpo } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(cuerpo.generadas, 1);
    assert.equal(cuerpo.sin_escala.length, 1);
    assert.match(cuerpo.sin_escala[0], /aporte_de_prueba/);

    // Y el importe queda sin tocar: nunca se completa con un número inventado.
    const escritura = llamadas.find((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente');
    assert.equal(escritura.cuerpo.neto, 12000);
    assert.equal(escritura.cuerpo.total_restas, 0);
  });

  // -------------------------------------------------------------------------------------
  // El turno de guardia en el que el Asistente salió sin Reporte Diario
  // -------------------------------------------------------------------------------------

  describe('el turno de guardia sin Reporte Diario', () => {
    const unTurno = (cambios) => ({
      estado: 'completada',
      hora_inicio: '08:00:00',
      hora_fin: '16:00:00',
      asistente_id: 'a-1',
      salio_sin_reporte: false,
      reporte_llego_at: null,
      ...cambios,
      checkin_at: `${cambios.fecha}T11:00:00Z`,
      checkout_at: `${cambios.fecha}T19:00:00Z`,
    });

    /** La base contesta a la lectura de los reportes tardíos con `tardios`, y al resto con `delTramo`. */
    function conLecturas(delTramo, tardios = []) {
      respuestas.set('GET /rest/v1/turnos_guardia', () => {
        const pedido = llamadas.filter((l) => l.clave === 'GET /rest/v1/turnos_guardia').at(-1);
        const filtros = new URL(pedido.url, 'http://interno').searchParams;
        return filtros.get('salio_sin_reporte') === 'eq.true' ? tardios : delTramo;
      });
    }

    const horasDeAgosto = () => llamadas.find((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente')?.cuerpo.horas ?? 0;

    it('mientras falta el reporte, el turno no se liquida', async () => {
      prepararLaBase();
      conLecturas([
        unTurno({ id: 'g-1', fecha: '2026-08-10' }),
        unTurno({ id: 'g-2', fecha: '2026-08-11', estado: 'salida_sin_reporte', salio_sin_reporte: true }),
      ]);
      const { estado } = await pedir('POST', '/generar', { periodo: '2026-08' });
      assert.equal(estado, 200);
      assert.equal(horasDeAgosto(), 8);
    });

    it('el reporte que llegó en el mes siguiente deja el turno para la liquidación de ese mes', async () => {
      prepararLaBase();
      conLecturas([
        unTurno({ id: 'g-1', fecha: '2026-08-10' }),
        // El 1 de septiembre a las 10 de la mañana en Buenos Aires.
        unTurno({ id: 'g-2', fecha: '2026-08-30', salio_sin_reporte: true, reporte_llego_at: '2026-09-01T13:00:00.000Z' }),
      ]);
      await pedir('POST', '/generar', { periodo: '2026-08' });
      assert.equal(horasDeAgosto(), 8);
    });

    it('el turno de un mes anterior cuyo reporte llegó en éste se liquida en éste, una sola vez', async () => {
      prepararLaBase();
      const deJunio = unTurno({ id: 'g-0', fecha: '2026-06-28', salio_sin_reporte: true, reporte_llego_at: '2026-08-02T13:00:00.000Z' });
      // El de julio vuelve en las dos lecturas: se cuenta una sola vez.
      const deJulio = unTurno({ id: 'g-9', fecha: '2026-07-30', salio_sin_reporte: true, reporte_llego_at: '2026-08-03T13:00:00.000Z' });
      conLecturas([unTurno({ id: 'g-1', fecha: '2026-08-10' }), deJulio], [deJunio, deJulio]);
      const { estado } = await pedir('POST', '/generar', { periodo: '2026-08' });
      assert.equal(estado, 200);
      assert.equal(horasDeAgosto(), 24);

      const tardia = llamadas
        .filter((l) => l.clave === 'GET /rest/v1/turnos_guardia')
        .map((l) => new URL(l.url, 'http://interno').searchParams)
        .find((f) => f.get('salio_sin_reporte') === 'eq.true');
      assert.equal(tardia.get('estado'), 'eq.completada');
      assert.equal(tardia.get('canal_modalidad'), 'eq.directa');
      assert.deepEqual(tardia.getAll('reporte_llego_at'), ['gte.2026-07-02T03:00:00.000Z', 'lt.2026-09-01T03:00:00.000Z']);
    });

    it('el reporte que llegó en el mismo mes deja el turno en su liquidación', async () => {
      prepararLaBase();
      conLecturas([unTurno({ id: 'g-2', fecha: '2026-08-10', salio_sin_reporte: true, reporte_llego_at: '2026-08-12T13:00:00.000Z' })]);
      await pedir('POST', '/generar', { periodo: '2026-08' });
      assert.equal(horasDeAgosto(), 8);
    });
  });

  it('el período mal escrito se rechaza antes de tocar la base', async () => {
    prepararLaBase();
    const { estado } = await pedir('POST', '/generar', { periodo: 'agosto' });
    assert.equal(estado, 400);
    assert.equal(llamadas.some((l) => l.clave === 'GET /rest/v1/turnos_guardia'), false);
  });

  // -------------------------------------------------------------------------------------
  // Cada cuánto cobra cada Asistente
  //
  // Se piden dos fechas, o un mes. Cada persona recibe los períodos suyos que cierran entre
  // ellas: uno solo si cobra por mes, uno por viernes si cobra los viernes, uno por día si
  // cobra por día. El período que todavía no cerró queda para la vez siguiente.
  // -------------------------------------------------------------------------------------

  /** Un turno de guardia de ocho horas, que a mil quinientos la hora da doce mil. */
  const turnoGuardiaDe = (id, fecha) => ({
    id,
    fecha,
    estado: 'completada',
    hora_inicio: '08:00:00',
    hora_fin: '16:00:00',
    // Llegó y cerró a horario: en Buenos Aires las ocho son las once en hora universal.
    checkin_at: `${fecha}T11:00:00Z`,
    checkout_at: `${fecha}T19:00:00Z`,
    asistente_id: 'a-1',
  });

  it('quien cobra por semana recibe una liquidación por cada semana que cierra en el mes', async () => {
    // Agosto de 2026 tiene cuatro viernes. La semana que arranca el sábado 29 cierra en
    // septiembre, y su turno de guardia se paga cuando se liquide septiembre.
    prepararLaBase({
      configuracionPago: [{ regla: null, frecuencia_pago: { cada_cuanto: 'semana' } }],
      turnos_guardia: [
        turnoGuardiaDe('g-1', '2026-08-03'),
        turnoGuardiaDe('g-2', '2026-08-10'),
        turnoGuardiaDe('g-3', '2026-08-18'),
        turnoGuardiaDe('g-4', '2026-08-25'),
        turnoGuardiaDe('g-5', '2026-08-31'),
      ],
    });

    const { estado, cuerpo } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(estado, 200);
    assert.equal(cuerpo.generadas, 4);

    const escrituras = llamadas.filter((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente');
    assert.deepEqual(
      escrituras.map((e) => [e.cuerpo.periodo_desde, e.cuerpo.periodo_hasta]),
      [
        ['2026-08-01', '2026-08-07'],
        ['2026-08-08', '2026-08-14'],
        ['2026-08-15', '2026-08-21'],
        ['2026-08-22', '2026-08-28'],
      ]
    );

    // Y cada semana cobra la suya: ningún turno de guardia se paga dos veces ni se queda sin pagar.
    for (const escritura of escrituras) {
      assert.equal(escritura.cuerpo.horas, 8);
      assert.equal(escritura.cuerpo.bruto, 12000);
    }
  });

  it('quien cobra cada quince días recibe períodos de catorce días que cierran el viernes', async () => {
    prepararLaBase({
      configuracionPago: [{ regla: null, frecuencia_pago: { cada_cuanto: 'quincena' } }],
      turnos_guardia: [turnoGuardiaDe('g-1', '2026-08-10'), turnoGuardiaDe('g-2', '2026-08-20')],
    });

    const { cuerpo } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(cuerpo.generadas, 2);

    const escrituras = llamadas.filter((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente');
    assert.deepEqual(
      escrituras.map((e) => [e.cuerpo.periodo_desde, e.cuerpo.periodo_hasta]),
      [
        ['2026-07-25', '2026-08-07'],
        ['2026-08-08', '2026-08-21'],
      ]
    );
  });

  it('quien cobra por día recibe una liquidación por cada día de las dos fechas', async () => {
    prepararLaBase({
      configuracionPago: [{ regla: null, frecuencia_pago: { cada_cuanto: 'dia' } }],
      turnos_guardia: [turnoGuardiaDe('g-1', '2026-08-10'), turnoGuardiaDe('g-2', '2026-08-11')],
    });

    const { estado, cuerpo } = await pedir('POST', '/generar', { periodo: { desde: '2026-08-10', hasta: '2026-08-11' } });
    assert.equal(estado, 200);
    assert.equal(cuerpo.generadas, 2);

    const escrituras = llamadas.filter((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente');
    assert.deepEqual(
      escrituras.map((e) => [e.cuerpo.periodo_desde, e.cuerpo.periodo_hasta, e.cuerpo.bruto]),
      [
        ['2026-08-10', '2026-08-10', 12000],
        ['2026-08-11', '2026-08-11', 12000],
      ]
    );
  });

  it('un mes que todavía no cerró no se liquida', async () => {
    // Sin frecuencia configurada se cobra por mes, y agosto cierra el 31.
    prepararLaBase();
    const { estado, cuerpo } = await pedir('POST', '/generar', { periodo: { desde: '2026-08-01', hasta: '2026-08-20' } });
    assert.equal(estado, 200);
    assert.equal(cuerpo.generadas, 0);
    assert.equal(llamadas.filter((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente').length, 0);
  });

  it('una semana que cierra el primer día pedido se liquida entera, con los turnos de antes', async () => {
    prepararLaBase({
      configuracionPago: [{ regla: null, frecuencia_pago: { cada_cuanto: 'semana' } }],
      turnos_guardia: [turnoGuardiaDe('g-1', '2026-08-03')],
    });
    const { cuerpo } = await pedir('POST', '/generar', { periodo: { desde: '2026-08-07', hasta: '2026-08-13' } });
    assert.equal(cuerpo.generadas, 1);
    const escritura = llamadas.find((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente');
    assert.equal(escritura.cuerpo.periodo_desde, '2026-08-01');
    assert.equal(escritura.cuerpo.periodo_hasta, '2026-08-07');
    assert.equal(escritura.cuerpo.bruto, 12000);
  });

  it('las fechas al revés se rechazan antes de tocar la base', async () => {
    const { estado } = await pedir('POST', '/generar', { periodo: { desde: '2026-08-20', hasta: '2026-08-01' } });
    assert.equal(estado, 400);
  });

  it('lo que se arregló con la persona pisa lo de la Prestadora', async () => {
    // La Prestadora cierra por semana; con esta persona se arregló el mes entero.
    prepararLaBase({
      configuracionPago: [{ regla: null, frecuencia_pago: { cada_cuanto: 'semana' } }],
      remuneracion: {
        asistente_id: 'a-1',
        valor_hora: 1500,
        frecuencia_pago: { cada_cuanto: 'mes' },
      },
    });

    const { cuerpo } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(cuerpo.generadas, 1);

    const escritura = llamadas.find((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente');
    assert.equal(escritura.cuerpo.periodo_desde, '2026-08-01');
    assert.equal(escritura.cuerpo.periodo_hasta, '2026-08-31');
  });

  it('sin frecuencia configurada todo sale igual que antes: un período, el mes entero', async () => {
    // Es la prueba que sostiene el paso entero. Una Prestadora que no tocó nada no puede notar
    // que esto se construyó.
    prepararLaBase();
    const { cuerpo } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(cuerpo.generadas, 1);

    const escritura = llamadas.find((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente');
    assert.equal(escritura.cuerpo.periodo, '2026-08-01');
    assert.equal(escritura.cuerpo.periodo_desde, '2026-08-01');
    assert.equal(escritura.cuerpo.periodo_hasta, '2026-08-31');
    assert.equal(escritura.cuerpo.bruto, 12000);
  });

  // -------------------------------------------------------------------------------------
  // Con qué valor del Legajo se paga cada turno de guardia
  //
  // El valor cambia con el tiempo, y el anterior queda en la historia. Cada turno se paga con
  // el que regía el día de ese turno, no con el de hoy.
  // -------------------------------------------------------------------------------------

  it('un turno anterior al cambio de valor se paga con el valor de entonces', async () => {
    // Hoy vale 2000 desde septiembre; en agosto valía 1500.
    prepararLaBase({
      remuneracion: { asistente_id: 'a-1', valor_hora: 2000, rige_desde: '2026-09-01' },
      anteriores: [{ asistente_id: 'a-1', valor_hora: 1500, rige_desde: '2026-01-01' }],
    });
    const { cuerpo } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(cuerpo.generadas, 1);
    const escritura = llamadas.find((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente');
    assert.equal(escritura.cuerpo.base_valor, 1500);
    assert.equal(escritura.cuerpo.bruto, 12000);
  });

  it('un turno posterior al cambio se paga con el valor nuevo', async () => {
    prepararLaBase({
      remuneracion: { asistente_id: 'a-1', valor_hora: 2000, rige_desde: '2026-08-01' },
      anteriores: [{ asistente_id: 'a-1', valor_hora: 1500, rige_desde: '2026-01-01' }],
    });
    const { cuerpo } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(cuerpo.generadas, 1);
    const escritura = llamadas.find((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente');
    assert.equal(escritura.cuerpo.bruto, 16000);
  });

  it('la historia se lee una sola vez, no una por turno de guardia', async () => {
    prepararLaBase({
      turnos_guardia: [turnoGuardiaDe('g-1', '2026-08-03'), turnoGuardiaDe('g-2', '2026-08-10'), turnoGuardiaDe('g-3', '2026-08-18')],
    });
    await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(llamadas.filter((l) => l.clave === 'GET /rest/v1/remuneraciones_asistente_anteriores').length, 1);
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/rpc/valor_del_legajo_en'), false);
  });

  it('si el valor cambió en el medio del período, cada turno se paga con el valor de su día', async () => {
    prepararLaBase({
      remuneracion: { asistente_id: 'a-1', valor_hora: 2000, rige_desde: '2026-08-15' },
      anteriores: [{ asistente_id: 'a-1', valor_hora: 1500, rige_desde: '2026-01-01' }],
      turnos_guardia: [turnoGuardiaDe('g-1', '2026-08-10'), turnoGuardiaDe('g-2', '2026-08-20')],
    });
    const { cuerpo } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(cuerpo.generadas, 1);
    assert.equal('cambio_de_valor_en_el_periodo' in cuerpo, false);
    assert.deepEqual(cuerpo.resumenes_en_otra_moneda, []);
    const escritura = llamadas.find((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente');
    // Ocho horas a 1500 antes del cambio y ocho a 2000 después.
    assert.equal(escritura.cuerpo.bruto, 28000);
    assert.equal(escritura.cuerpo.base_valor, 2000);
    assert.equal(escritura.cuerpo.moneda, 'ARS');
    const renglones = llamadas.find((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente_items').cuerpo;
    assert.deepEqual(
      renglones.filter((r) => r.unidad === 'base').map((r) => [r.valor_aplicado, r.monto]),
      [
        [1500, 12000],
        [2000, 16000],
      ]
    );
  });

  // El Legajo cambió de pesos a dólares el 15 de agosto: ocho horas a 1500 pesos el 10 y ocho
  // horas a 20 dólares el 20.
  const DOS_MONEDAS = {
    remuneracion: { asistente_id: 'a-1', valor_hora: 20, moneda: 'USD', rige_desde: '2026-08-15' },
    anteriores: [{ asistente_id: 'a-1', valor_hora: 1500, moneda: 'ARS', rige_desde: '2026-01-01' }],
    turnos_guardia: [turnoGuardiaDe('g-1', '2026-08-10'), turnoGuardiaDe('g-2', '2026-08-20')],
  };
  const cabecerasGuardadas = () => llamadas.filter((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente').map((l) => l.cuerpo);
  const renglonesGuardados = () => llamadas.filter((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente_items').map((l) => l.cuerpo);

  it('con valores en dos monedas dentro del período, cada moneda tiene su resumen de pago y nada queda afuera', async () => {
    prepararLaBase(DOS_MONEDAS);
    const { estado, cuerpo } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(estado, 200);
    assert.equal(cuerpo.generadas, 2);
    const cabeceras = cabecerasGuardadas();
    assert.deepEqual(
      cabeceras.map((c) => [c.moneda, c.neto, c.moneda_del_resumen_principal]),
      [
        ['USD', 160, null],
        ['ARS', 12000, 'USD'],
      ]
    );
    // Generar no es pagar: los dos nacen sin pagar.
    assert.equal(cabeceras.some((c) => c.estado === 'pagada'), false);
    assert.deepEqual(
      cuerpo.resumenes_en_otra_moneda.map((r) => [r.moneda, r.neto, r.moneda_del_resumen_principal]),
      [['ARS', 12000, 'USD']]
    );
  });

  it('con el tipo de cambio que cargó la Prestadora, se suma al principal con el total exacto', async () => {
    const tiposDeCambio = [{ asistente_id: 'a-1', periodo_desde: '2026-08-01', moneda_origen: 'ARS', moneda_destino: 'USD', tipo_de_cambio: 0.001 }];
    prepararLaBase({ ...DOS_MONEDAS, tiposDeCambio });
    const { cuerpo } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(cuerpo.generadas, 1);
    assert.deepEqual(cuerpo.resumenes_en_otra_moneda, []);
    const [cabecera] = cabecerasGuardadas();
    assert.deepEqual([cabecera.moneda, cabecera.bruto, cabecera.total_sumas, cabecera.neto, cabecera.horas], ['USD', 160, 12, 172, 16]);
    const convertidos = renglonesGuardados()[0].filter((r) => r.moneda_original);
    assert.deepEqual(
      convertidos.map((r) => [r.importe_original, r.moneda_original, r.tipo_de_cambio, r.monto]),
      [[12000, 'ARS', 0.001, 12]]
    );

    // Volver a generar da el mismo resultado.
    const antes = { cabecera, renglones: renglonesGuardados()[0] };
    llamadas.length = 0;
    prepararLaBase({ ...DOS_MONEDAS, tiposDeCambio, liquidacionesExistentes: [{ id: 'liq-1', asistente_id: 'a-1', periodo_desde: '2026-08-01', estado: 'pendiente', moneda: 'USD' }] });
    const otra = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(otra.cuerpo.rehechas, 1);
    assert.deepEqual(cabecerasGuardadas()[0], antes.cabecera);
    assert.deepEqual(renglonesGuardados()[0], antes.renglones);
  });

  it('un resumen de pago ya pagado no se toca: la otra moneda sale aparte, sin pagar', async () => {
    prepararLaBase({
      ...DOS_MONEDAS,
      tiposDeCambio: [{ asistente_id: 'a-1', periodo_desde: '2026-08-01', moneda_origen: 'ARS', moneda_destino: 'USD', tipo_de_cambio: 0.001 }],
      liquidacionesExistentes: [{ id: 'liq-pagada', asistente_id: 'a-1', periodo_desde: '2026-08-01', estado: 'pagada', moneda: 'USD' }],
    });
    const { cuerpo } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(llamadas.some((l) => l.clave === 'DELETE /rest/v1/liquidaciones_asistente'), false);
    assert.deepEqual(cuerpo.omitidas_ya_pagadas, ['Asistente de prueba']);
    assert.deepEqual(
      cabecerasGuardadas().map((c) => [c.moneda, c.neto, c.moneda_del_resumen_principal]),
      [['ARS', 12000, null]]
    );
  });

  it('lo que ya se sumó convertido a un resumen pagado no se vuelve a poner en ningún resumen', async () => {
    prepararLaBase({
      ...DOS_MONEDAS,
      liquidacionesExistentes: [{ id: 'liq-pagada', asistente_id: 'a-1', periodo_desde: '2026-08-01', estado: 'pagada', moneda: 'USD' }],
      renglonesPagados: [{ liquidacion_id: 'liq-pagada', moneda_original: 'ARS' }],
    });
    const { cuerpo } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(cuerpo.generadas, 0);
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente'), false);
  });

  it('con cobro semanal, cada semana se paga con el valor de su semana', async () => {
    prepararLaBase({
      configuracionPago: [{ regla: null, frecuencia_pago: { cada_cuanto: 'semana' } }],
      remuneracion: { asistente_id: 'a-1', valor_hora: 2000, rige_desde: '2026-08-15' },
      anteriores: [{ asistente_id: 'a-1', valor_hora: 1500, rige_desde: '2026-01-01' }],
      turnos_guardia: [turnoGuardiaDe('g-1', '2026-08-10'), turnoGuardiaDe('g-2', '2026-08-18')],
    });
    const { cuerpo } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.deepEqual(cuerpo.resumenes_en_otra_moneda, []);
    const brutos = llamadas
      .filter((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente')
      .map((e) => [e.cuerpo.periodo_desde, e.cuerpo.bruto]);
    assert.deepEqual(brutos.find(([d]) => d === '2026-08-08'), ['2026-08-08', 12000]);
    assert.deepEqual(brutos.find(([d]) => d === '2026-08-15'), ['2026-08-15', 16000]);
  });

  it('una frecuencia guardada fuera de borde no rompe la liquidación: vale la de fábrica', async () => {
    // Una liquidación que no se puede generar es peor que una que sale con el valor de fábrica.
    prepararLaBase({ configuracionPago: [{ regla: null, frecuencia_pago: { cada_cuanto: 'cada_luna_llena' } }] });
    const { estado, cuerpo } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(estado, 200);
    assert.equal(cuerpo.generadas, 1);

    const escritura = llamadas.find((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente');
    assert.equal(escritura.cuerpo.periodo_hasta, '2026-08-31');
  });

  describe('el tipo de cambio de un resumen de pago en otra moneda', () => {
    const EN_PESOS = { id: 'liq-ars', estado: 'pendiente', asistente_id: 'a-1', periodo_desde: '2026-08-01', periodo_hasta: '2026-08-31', moneda: 'ARS', moneda_del_resumen_principal: 'USD' };

    /** La base de generar, más las dos lecturas del resumen que pide la ruta. */
    function prepararLaRuta({ resumen = EN_PESOS, principalPagado = null, tiposDeCambio = [] } = {}) {
      prepararLaBase({ ...DOS_MONEDAS, tiposDeCambio, liquidacionesExistentes: [{ ...resumen }, { id: 'liq-usd', asistente_id: 'a-1', periodo_desde: '2026-08-01', estado: 'pendiente', moneda: 'USD' }] });
      respuestas.set('GET /rest/v1/liquidaciones_asistente', (filtros) => {
        if (filtros.has('id')) return resumen ? [resumen] : [];
        if (filtros.get('estado') === 'eq.pagada') return principalPagado ? [principalPagado] : [];
        return [{ ...EN_PESOS }, { id: 'liq-usd', asistente_id: 'a-1', periodo_desde: '2026-08-01', estado: 'pendiente', moneda: 'USD' }];
      });
      respuestas.set('POST /rest/v1/tipos_de_cambio_del_resumen_de_pago', () => ({ id: 'tc-1' }));
      respuestas.set('POST /rest/v1/registro_actividad', () => null);
    }

    it('un tipo de cambio que no es un número mayor que cero no se guarda', async () => {
      prepararLaRuta();
      for (const tipo of [0, -3, 'abc', null]) {
        const { estado } = await pedir('POST', '/liq-ars/tipo-de-cambio', { tipo_de_cambio: tipo });
        assert.equal(estado, 400, String(tipo));
      }
      assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/tipos_de_cambio_del_resumen_de_pago'), false);
    });

    it('un resumen de pago pagado no se toca, y uno que cambió lo dice', async () => {
      const rechazo = async () => {
        const { estado, cuerpo } = await pedir('POST', '/liq-ars/tipo-de-cambio', { tipo_de_cambio: 0.001 });
        return [estado, cuerpo.motivo];
      };
      prepararLaRuta({ resumen: { ...EN_PESOS, estado: 'pagada' } });
      assert.deepEqual(await rechazo(), [409, 'resumen_de_pago_ya_pagado']);
      llamadas.length = 0;
      prepararLaRuta({ principalPagado: { id: 'liq-usd' } });
      assert.deepEqual(await rechazo(), [409, 'resumen_de_pago_ya_pagado']);
      prepararLaRuta({ resumen: { ...EN_PESOS, moneda_del_resumen_principal: null } });
      assert.deepEqual(await rechazo(), [409, 'resumen_de_pago_cambiado']);
      assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/tipos_de_cambio_del_resumen_de_pago'), false);
      assert.equal(llamadas.some((l) => l.clave === 'DELETE /rest/v1/liquidaciones_asistente'), false);
    });

    it('guarda el tipo de cambio y rehace el período con el resumen en pesos sumado al de dólares', async () => {
      const tiposDeCambio = [{ asistente_id: 'a-1', periodo_desde: '2026-08-01', moneda_origen: 'ARS', moneda_destino: 'USD', tipo_de_cambio: 0.001 }];
      prepararLaRuta({ tiposDeCambio });
      const { estado, cuerpo } = await pedir('POST', '/liq-ars/tipo-de-cambio', { tipo_de_cambio: 0.001 });
      assert.equal(estado, 200);
      const guardado = llamadas.find((l) => l.clave === 'POST /rest/v1/tipos_de_cambio_del_resumen_de_pago').cuerpo;
      assert.deepEqual(
        [guardado.asistente_id, guardado.periodo_desde, guardado.moneda_origen, guardado.moneda_destino, guardado.tipo_de_cambio],
        ['a-1', '2026-08-01', 'ARS', 'USD', 0.001]
      );
      // Se borran los dos resúmenes sin pagar y queda uno solo, en dólares, sin pagar.
      assert.equal(llamadas.filter((l) => l.clave === 'DELETE /rest/v1/liquidaciones_asistente').length, 2);
      assert.equal(cuerpo.rehechas, 1);
      const cabeceras = cabecerasGuardadas();
      assert.deepEqual(cabeceras.map((c) => [c.moneda, c.neto, c.estado ?? null]), [['USD', 172, null]]);
    });
  });
});

// ---------------------------------------------------------------------------------------
// El pago de las suplencias
//
// El titular faltó y el suplente hizo su turno de guardia: el turno ya está a nombre del
// suplente. Lo que se prueba es lo que decide la Prestadora sobre ese turno.
// ---------------------------------------------------------------------------------------

describe('el pago de las suplencias al generar el mes', () => {
  const TITULAR = 'a-1';
  const SUPLENTE = 'a-2';
  const REEMPLAZO = 'a-3';
  // Ocho horas, del 10 de agosto, ya a nombre del suplente.
  const CUBIERTO = { id: 'g-1', fecha: '2026-08-10', estado: 'completada', hora_inicio: '08:00:00', hora_fin: '16:00:00', checkin_at: '2026-08-10T11:00:00Z', checkout_at: '2026-08-10T19:00:00Z', asistente_id: SUPLENTE };

  const APAGADA = {
    penalizar_titular_activa: false, penalizar_titular_modo: null, penalizar_titular_valor: null, penalizar_titular_moneda: 'ARS',
    compensar_suplente_activa: false, compensar_suplente_modo: null, compensar_suplente_valor: null, compensar_suplente_moneda: 'ARS',
    compensar_reemplazo_cancelado_activa: false, compensar_reemplazo_cancelado_modo: null, compensar_reemplazo_cancelado_valor: null, compensar_reemplazo_cancelado_moneda: null,
  };

  /**
   * @param {object} opciones
   * @param {object} [opciones.configuracion]  lo que cambia respecto de todo apagado
   * @param {'no_llegada'|'ausencia'} [opciones.camino]
   * @param {string} [opciones.tipoDeAusencia]
   * @param {object[]} [opciones.justificadas]  ausencias justificadas del titular
   * @param {object} [opciones.suplente]  lo que cambia en el Legajo del suplente
   */
  function prepararLaSuplencia({ avisoLaDemora = false, configuracion = {}, camino = 'no_llegada', tipoDeAusencia = 'ausencia_no_justificada', justificadas = [], suplente = {}, viaticos = [], tiposDeCambio = [], cancelados = null, reemplazo = { valor_hora: 1200 } } = {}) {
    respuestas.set('GET /rest/v1/prestadoras', () => [{ id: PRESTADORA, pais: 'AR', moneda: 'ARS', zona_horaria: ZONA }]);
    respuestas.set('GET /rest/v1/turnos_guardia', () => [CUBIERTO]);
    // El reemplazo que aceptó el turno de guardia y se quedó sin él entra sólo en las pruebas de
    // la compensación al reemplazo cancelado.
    const conReemplazo = cancelados !== null;
    respuestas.set('GET /rest/v1/asistentes', () => [
      { id: TITULAR, nombre: 'Titular de prueba', estado: 'activo', relacion_laboral_asistente: null, fecha_alta: '2020-01-01', fecha_baja: null },
      { id: SUPLENTE, nombre: 'Suplente de prueba', estado: 'activo', relacion_laboral_asistente: null, fecha_alta: '2020-01-01', fecha_baja: null },
      ...(conReemplazo ? [{ id: REEMPLAZO, nombre: 'Reemplazo de prueba', estado: 'activo', relacion_laboral_asistente: null, fecha_alta: '2020-01-01', fecha_baja: null }] : []),
    ]);
    respuestas.set('GET /rest/v1/remuneraciones_asistente', () => [
      { asistente_id: TITULAR, valor_hora: 1500, moneda: 'ARS' },
      { asistente_id: SUPLENTE, valor_hora: 1000, moneda: 'ARS', ...suplente },
      ...(conReemplazo ? [{ asistente_id: REEMPLAZO, moneda: 'ARS', ...reemplazo }] : []),
    ]);
    respuestas.set('GET /rest/v1/incidentes_relevo', () => cancelados ?? []);
    respuestas.set('GET /rest/v1/remuneraciones_asistente_anteriores', () => []);
    respuestas.set('GET /rest/v1/configuracion_pago_asistentes', () => [{ regla: null, frecuencia_pago: {}, ...APAGADA, ...configuracion }]);
    respuestas.set('GET /rest/v1/frecuencia_pago_asistente', () => []);
    respuestas.set('GET /rest/v1/elecciones_de_horas', () => []);
    // Las esperas del relevo ya terminadas: ninguna, salvo en las pruebas que las miran.
    respuestas.set('GET /rest/v1/extensiones_de_turno_guardia', () => []);
    respuestas.set('GET /rest/v1/conceptos_liquidacion', () => []);
    respuestas.set('GET /rest/v1/escalas_legales', () => []);
    respuestas.set('GET /rest/v1/liquidaciones_asistente', () => []);
    respuestas.set('POST /rest/v1/liquidaciones_asistente', () => ({ id: 'liq-nueva', moneda: 'ARS' }));
    respuestas.set('POST /rest/v1/liquidaciones_asistente_items', () => null);
    respuestas.set('DELETE /rest/v1/liquidaciones_asistente', () => null);
    respuestas.set('GET /rest/v1/liquidaciones_asistente_items', () => []);
    respuestas.set('GET /rest/v1/tipos_de_cambio_del_resumen_de_pago', () => tiposDeCambio);
    respuestas.set('GET /rest/v1/auditoria_reasignaciones_por_emergencia', () =>
      camino === 'no_llegada' ? [{ turno_guardia_id: 'g-1', asistente_anterior_id: TITULAR, created_at: '2026-08-10T11:30:00Z' }] : []
    );
    // Si el titular había avisado que llegaba tarde lo contesta la base.
    respuestas.set('POST /rest/v1/rpc/turnos_cuyo_titular_aviso_la_demora', () => (avisoLaDemora ? ['g-1'] : []));
    respuestas.set('GET /rest/v1/turnos_guardia_cobertura', () =>
      camino === 'ausencia'
        ? [{ id: 'tc-1', turno_guardia_original_id: 'g-1', ausencia_id: null, cobertura_de_ausencia_id: 'ca-1', asistente_titular_id: TITULAR, asistente_sustituto_id: SUPLENTE, created_at: '2026-08-09T10:00:00Z' }]
        : []
    );
    respuestas.set('GET /rest/v1/viaticos_de_cobertura', () => viaticos.map((v) => ({ turno_guardia_cobertura_id: 'tc-1', ...v })));
    respuestas.set('GET /rest/v1/coberturas_de_ausencia', () => [{ id: 'ca-1', ausencia_id: 'au-1' }]);
    // La misma tabla contesta dos preguntas: el tipo de una ausencia por su id, y las ausencias
    // justificadas de los titulares.
    respuestas.set('GET /rest/v1/ausencias', (filtros) =>
      filtros.has('id') ? [{ id: 'au-1', tipo: tipoDeAusencia }] : justificadas
    );
  }

  /** Cada resumen de pago que se guardó, con su cabecera y sus renglones, en orden. */
  function losResumenes() {
    const cabeceras = llamadas.filter((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente').map((l) => l.cuerpo);
    const renglones = llamadas.filter((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente_items').map((l) => l.cuerpo);
    return cabeceras.map((cabecera, i) => ({ cabecera, renglones: renglones[i] }));
  }

  /** El resumen de pago principal de cada Asistente: el primero que se guardó. */
  function loGuardado() {
    const porAsistente = new Map();
    for (const resumen of losResumenes()) {
      if (!porAsistente.has(resumen.cabecera.asistente_id)) porAsistente.set(resumen.cabecera.asistente_id, resumen);
    }
    return porAsistente;
  }

  const descuentos = (guardado) => guardado.renglones.filter((r) => r.signo === 'resta' && r.concepto_id === null);
  const adicionales = (guardado) => guardado.renglones.filter((r) => r.signo === 'suma' && r.unidad !== 'base' && r.concepto_id === null && r.unidad !== UNIDAD_SUPLENCIA_POR_HORA);
  const UNIDAD_SUPLENCIA_POR_HORA = 'monto_por_hora';

  it('al titular que no llegó se le descuenta la suma fija', async () => {
    prepararLaSuplencia({ configuracion: { penalizar_titular_activa: true, penalizar_titular_modo: 'suma_fija', penalizar_titular_valor: 5000 } });
    const { estado } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(estado, 200);
    const titular = loGuardado().get(TITULAR);
    assert.deepEqual(
      descuentos(titular).map((r) => [r.unidad, r.valor_aplicado, r.monto]),
      [['monto_por_turno_guardia', 5000, 5000]]
    );
    assert.match(descuentos(titular)[0].descripcion, /10\/8\/2026/);
    assert.equal(descuentos(titular)[0].fecha, '2026-08-10', 'la deducción lleva la fecha del turno de guardia');
    assert.equal(titular.cabecera.total_restas, 5000);
    assert.equal(titular.cabecera.neto, titular.cabecera.bruto - 5000);
    assert.equal(descuentos(loGuardado().get(SUPLENTE)).length, 0, 'al suplente no se le descuenta nada');
  });

  it('al titular que avisó su demora se le descuenta mientras la Prestadora no diga lo contrario', async () => {
    prepararLaSuplencia({ avisoLaDemora: true, configuracion: { penalizar_titular_activa: true, penalizar_titular_modo: 'suma_fija', penalizar_titular_valor: 5000 } });
    await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(descuentos(loGuardado().get(TITULAR)).length, 1);
  });

  it('al titular que avisó su demora no se le descuenta si la Prestadora lo decidió así', async () => {
    prepararLaSuplencia({
      avisoLaDemora: true,
      configuracion: { penalizar_titular_activa: true, penalizar_titular_modo: 'suma_fija', penalizar_titular_valor: 5000, penalizar_titular_que_aviso: false },
    });
    const { estado } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(estado, 200);
    assert.equal(descuentos(loGuardado().get(TITULAR)).length, 0);
    const pregunta = llamadas.find((l) => l.clave === 'POST /rest/v1/rpc/turnos_cuyo_titular_aviso_la_demora');
    assert.deepEqual(pregunta.cuerpo, { p_turnos: ['g-1'] });
  });

  it('al titular que no avisó se le descuenta aunque la Prestadora perdone al que avisó', async () => {
    prepararLaSuplencia({
      configuracion: { penalizar_titular_activa: true, penalizar_titular_modo: 'suma_fija', penalizar_titular_valor: 5000, penalizar_titular_que_aviso: false },
    });
    await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(descuentos(loGuardado().get(TITULAR)).length, 1);
  });

  it('el porcentaje se calcula sobre el valor del turno en el Legajo del titular', async () => {
    prepararLaSuplencia({ configuracion: { penalizar_titular_activa: true, penalizar_titular_modo: 'porcentaje', penalizar_titular_valor: 50 } });
    await pedir('POST', '/generar', { periodo: '2026-08' });
    // Ocho horas programadas a 1500 son 12000; la mitad, 6000.
    assert.deepEqual(
      descuentos(loGuardado().get(TITULAR)).map((r) => [r.unidad, r.valor_aplicado, r.monto]),
      [['porcentaje', 50, 6000]]
    );
  });

  it('al titular que faltó sin justificar se le descuenta', async () => {
    prepararLaSuplencia({
      camino: 'ausencia',
      configuracion: { penalizar_titular_activa: true, penalizar_titular_modo: 'suma_fija', penalizar_titular_valor: 5000 },
    });
    await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(descuentos(loGuardado().get(TITULAR)).length, 1);
  });

  it('una ausencia justificada no lleva descuento', async () => {
    prepararLaSuplencia({
      camino: 'ausencia',
      tipoDeAusencia: 'enfermedad_inculpable',
      configuracion: { penalizar_titular_activa: true, penalizar_titular_modo: 'suma_fija', penalizar_titular_valor: 5000 },
    });
    await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(descuentos(loGuardado().get(TITULAR)).length, 0);
  });

  it('la no llegada tapada por una ausencia justificada del titular no lleva descuento', async () => {
    prepararLaSuplencia({
      configuracion: { penalizar_titular_activa: true, penalizar_titular_modo: 'suma_fija', penalizar_titular_valor: 5000 },
      justificadas: [{ asistente_id: TITULAR, fecha_inicio: '2026-08-09', fecha_fin: '2026-08-12', fecha_vuelta_real: null }],
    });
    await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(descuentos(loGuardado().get(TITULAR)).length, 0);
  });

  it('con las dos decisiones apagadas no hay renglones de suplencia ni se leen las ausencias', async () => {
    prepararLaSuplencia();
    await pedir('POST', '/generar', { periodo: '2026-08' });
    const guardado = loGuardado();
    assert.equal(descuentos(guardado.get(TITULAR)).length, 0);
    assert.equal(adicionales(guardado.get(SUPLENTE)).length, 0);
    assert.equal(guardado.get(SUPLENTE).cabecera.bruto, 8000);
    assert.equal(llamadas.some((l) => l.clave === 'GET /rest/v1/ausencias'), false);
    assert.equal(llamadas.some((l) => l.clave === 'GET /rest/v1/incidentes_relevo'), false, 'con la compensación apagada no se leen las cancelaciones');
  });

  // El reemplazo aceptó el turno de guardia del 10 de agosto y el titular llegó y se quedó con él.
  const CANCELACION = { id: 'ir-1', elegido_asistente_id: REEMPLAZO, turno_guardia_entrante_id: 'g-1', reemplazo_cancelado_at: '2026-08-10T11:20:00Z' };
  const compensaciones = (guardado) => (guardado?.renglones ?? []).filter((r) => r.signo === 'suma' && r.concepto_id === null && r.unidad !== 'base');

  it('al reemplazo cancelado se le paga la suma fija, con la fecha del turno de guardia', async () => {
    prepararLaSuplencia({
      cancelados: [CANCELACION],
      configuracion: { compensar_reemplazo_cancelado_activa: true, compensar_reemplazo_cancelado_modo: 'suma_fija', compensar_reemplazo_cancelado_valor: 3000, compensar_reemplazo_cancelado_moneda: 'ARS' },
    });
    const { estado } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(estado, 200);
    const reemplazo = loGuardado().get(REEMPLAZO);
    assert.deepEqual(
      compensaciones(reemplazo).map((r) => [r.unidad, r.valor_aplicado, r.monto, r.fecha]),
      [['monto_por_turno_guardia', 3000, 3000, '2026-08-10']]
    );
    assert.match(compensaciones(reemplazo)[0].descripcion, /compensacion_por_reemplazo_cancelado|10\/8\/2026/);
    assert.equal(reemplazo.cabecera.total_sumas, 3000);
    assert.equal(compensaciones(loGuardado().get(TITULAR)).length, 0, 'al titular no se le compensa nada');
  });

  it('la compensación en porcentaje se calcula sobre el valor del turno en el Legajo del reemplazo', async () => {
    prepararLaSuplencia({
      cancelados: [CANCELACION],
      configuracion: { compensar_reemplazo_cancelado_activa: true, compensar_reemplazo_cancelado_modo: 'porcentaje', compensar_reemplazo_cancelado_valor: 25 },
    });
    await pedir('POST', '/generar', { periodo: '2026-08' });
    // Ocho horas programadas a 1200 son 9600; la cuarta parte, 2400.
    assert.deepEqual(
      compensaciones(loGuardado().get(REEMPLAZO)).map((r) => [r.unidad, r.valor_aplicado, r.monto]),
      [['porcentaje', 25, 2400]]
    );
  });

  it('la misma cancelación anotada dos veces se compensa una sola vez', async () => {
    prepararLaSuplencia({
      cancelados: [CANCELACION, { ...CANCELACION, id: 'ir-2' }],
      configuracion: { compensar_reemplazo_cancelado_activa: true, compensar_reemplazo_cancelado_modo: 'suma_fija', compensar_reemplazo_cancelado_valor: 3000, compensar_reemplazo_cancelado_moneda: 'ARS' },
    });
    await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(compensaciones(loGuardado().get(REEMPLAZO)).length, 1);
  });

  it('la cancelación de un turno de guardia de otro mes no entra en este resumen de pago', async () => {
    prepararLaSuplencia({
      cancelados: [CANCELACION],
      configuracion: { compensar_reemplazo_cancelado_activa: true, compensar_reemplazo_cancelado_modo: 'suma_fija', compensar_reemplazo_cancelado_valor: 3000, compensar_reemplazo_cancelado_moneda: 'ARS' },
    });
    const { estado } = await pedir('POST', '/generar', { periodo: '2026-09' });
    assert.equal(estado, 200);
    assert.equal(compensaciones(loGuardado().get(REEMPLAZO)).length, 0);
  });

  it('el suplente recibe el adicional de suma fija, por cualquier tipo de ausencia', async () => {
    prepararLaSuplencia({
      camino: 'ausencia',
      tipoDeAusencia: 'enfermedad_inculpable',
      configuracion: { compensar_suplente_activa: true, compensar_suplente_modo: 'suma_fija', compensar_suplente_valor: 2000 },
    });
    await pedir('POST', '/generar', { periodo: '2026-08' });
    const suplente = loGuardado().get(SUPLENTE);
    assert.deepEqual(
      adicionales(suplente).map((r) => [r.unidad, r.valor_aplicado, r.monto]),
      [['monto_por_turno_guardia', 2000, 2000]]
    );
    assert.equal(adicionales(suplente)[0].fecha, '2026-08-10', 'el pago por suplencia lleva la fecha del turno de guardia');
    assert.equal(suplente.cabecera.bruto, 8000, 'el turno se le paga con su valor de siempre');
    assert.equal(suplente.cabecera.neto, 10000);
    assert.equal(adicionales(loGuardado().get(TITULAR)).length, 0);
  });

  it('el adicional en porcentaje se calcula sobre el valor del turno en el Legajo del suplente', async () => {
    prepararLaSuplencia({ configuracion: { compensar_suplente_activa: true, compensar_suplente_modo: 'porcentaje', compensar_suplente_valor: 10 } });
    await pedir('POST', '/generar', { periodo: '2026-08' });
    // Ocho horas a 1000 son 8000; el diez por ciento, 800.
    assert.deepEqual(
      adicionales(loGuardado().get(SUPLENTE)).map((r) => [r.unidad, r.valor_aplicado, r.monto]),
      [['porcentaje', 10, 800]]
    );
  });

  it('con el valor de suplencia cargado, el turno se paga a ese valor y no hay adicional', async () => {
    prepararLaSuplencia({
      suplente: { valor_suplencia: 1800 },
      configuracion: { compensar_suplente_activa: true, compensar_suplente_modo: 'suma_fija', compensar_suplente_valor: 2000 },
    });
    await pedir('POST', '/generar', { periodo: '2026-08' });
    const suplente = loGuardado().get(SUPLENTE);
    assert.equal(adicionales(suplente).length, 0);
    const deSuplencia = suplente.renglones.filter((r) => r.unidad === UNIDAD_SUPLENCIA_POR_HORA);
    assert.deepEqual(deSuplencia.map((r) => [r.valor_aplicado, r.monto]), [[1800, 14400]]);
    // Un renglón por turno de guardia, con la fecha del turno al lado.
    assert.equal(deSuplencia[0].fecha, '2026-08-10');
    assert.equal(suplente.cabecera.bruto, 14400);
    // La cabecera guarda el valor del Legajo, nunca el de la suplencia.
    assert.equal(suplente.cabecera.base_unidad, 'valor_hora');
    assert.equal(suplente.cabecera.base_valor, 1000);
  });

  it('quien cobra por turno de guardia cobra el turno cubierto al valor de suplencia por turno', async () => {
    prepararLaSuplencia({ suplente: { unidad_medicion: 'turno_guardia', valor_hora: null, valor_turno_guardia: 9000, valor_suplencia: 11000 } });
    await pedir('POST', '/generar', { periodo: '2026-08' });
    const suplente = loGuardado().get(SUPLENTE);
    assert.deepEqual(
      suplente.renglones.filter((r) => r.unidad === 'monto_por_turno_guardia').map((r) => [r.valor_aplicado, r.monto]),
      [[11000, 11000]]
    );
    assert.equal(suplente.cabecera.bruto, 11000);
  });

  it('quien cobra por mes cobra su mes entero y además el turno cubierto, al valor de suplencia por turno', async () => {
    prepararLaSuplencia({ suplente: { unidad_medicion: 'mes', valor_hora: null, valor_mes: 300000, valor_suplencia: 11000 } });
    await pedir('POST', '/generar', { periodo: '2026-08' });
    const suplente = loGuardado().get(SUPLENTE);
    assert.deepEqual(
      suplente.renglones.filter((r) => r.unidad === 'monto_por_turno_guardia').map((r) => [r.valor_aplicado, r.monto]),
      [[11000, 11000]]
    );
    assert.equal(suplente.cabecera.bruto, 311000);
    assert.equal(suplente.cabecera.base_unidad, 'valor_mes');
  });

  it('una suma fija en otra moneda va a un resumen de pago aparte en esa moneda, sin pagar', async () => {
    prepararLaSuplencia({ configuracion: { compensar_suplente_activa: true, compensar_suplente_modo: 'suma_fija', compensar_suplente_valor: 20, compensar_suplente_moneda: 'USD' } });
    const { cuerpo } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.deepEqual(cuerpo.suplencias_sin_aplicar, []);
    const delSuplente = losResumenes().filter((r) => r.cabecera.asistente_id === SUPLENTE);
    assert.deepEqual(
      delSuplente.map((r) => [r.cabecera.moneda, r.cabecera.neto, r.cabecera.moneda_del_resumen_principal]),
      [
        ['ARS', 8000, null],
        ['USD', 20, 'ARS'],
      ]
    );
    assert.deepEqual(adicionales(delSuplente[1]).map((r) => [r.valor_aplicado, r.monto]), [[20, 20]]);
    assert.equal('moneda' in adicionales(delSuplente[1])[0], false);
    assert.deepEqual(cuerpo.resumenes_en_otra_moneda.map((r) => [r.asistente_nombre, r.moneda, r.neto]), [['Suplente de prueba', 'USD', 20]]);
  });

  it('con un tipo de cambio, la suma fija en otra moneda se convierte y se suma al resumen principal', async () => {
    const tiposDeCambio = [{ asistente_id: SUPLENTE, periodo_desde: '2026-08-01', moneda_origen: 'USD', moneda_destino: 'ARS', tipo_de_cambio: 1234.567 }];
    prepararLaSuplencia({ configuracion: { compensar_suplente_activa: true, compensar_suplente_modo: 'suma_fija', compensar_suplente_valor: 20, compensar_suplente_moneda: 'USD' }, tiposDeCambio });
    const { cuerpo } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.deepEqual(cuerpo.resumenes_en_otra_moneda, []);
    const delSuplente = losResumenes().filter((r) => r.cabecera.asistente_id === SUPLENTE);
    assert.equal(delSuplente.length, 1);
    // 20 dólares a 1234,567 son 24691,34 pesos.
    assert.deepEqual(
      delSuplente[0].renglones.filter((r) => r.moneda_original).map((r) => [r.importe_original, r.moneda_original, r.tipo_de_cambio, r.monto]),
      [[20, 'USD', 1234.567, 24691.34]]
    );
    assert.equal(delSuplente[0].cabecera.neto, 8000 + 24691.34);
  });

  it('cada viático cargado al cubrir el turno es un renglón que se le suma al suplente', async () => {
    prepararLaSuplencia({
      camino: 'ausencia',
      viaticos: [
        { motivo: 'traslado', importe: '1500.00', moneda: 'ARS' },
        { motivo: 'Estacionamiento', importe: '700.50', moneda: 'ARS' },
      ],
    });
    const { estado } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(estado, 200);
    const suplente = loGuardado().get(SUPLENTE);
    const deViatico = adicionales(suplente);
    assert.deepEqual(deViatico.map((r) => [r.unidad, r.valor_aplicado, r.monto, r.fecha]), [
      ['monto_por_turno_guardia', 1500, 1500, '2026-08-10'],
      ['monto_por_turno_guardia', 700.5, 700.5, '2026-08-10'],
    ]);
    // El motivo del catálogo de arranque sale traducido; el que escribió la Prestadora, tal cual.
    assert.match(deViatico[0].descripcion, /^Viático por traslado en el turno de guardia del 10\/8\/2026$/);
    assert.match(deViatico[1].descripcion, /Viático por Estacionamiento/);
    assert.equal(suplente.cabecera.neto, 8000 + 1500 + 700.5);
    assert.equal(adicionales(loGuardado().get(TITULAR)).length, 0, 'el viático no es del titular');
  });

  it('un viático en otra moneda va a un resumen de pago aparte en esa moneda, sin pagar', async () => {
    prepararLaSuplencia({ camino: 'ausencia', viaticos: [{ motivo: 'comida', importe: '20.00', moneda: 'USD' }] });
    const { cuerpo } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.deepEqual(cuerpo.suplencias_sin_aplicar, []);
    const delSuplente = losResumenes().filter((r) => r.cabecera.asistente_id === SUPLENTE);
    assert.deepEqual(
      delSuplente.map((r) => [r.cabecera.moneda, r.cabecera.neto, r.cabecera.moneda_del_resumen_principal]),
      [
        ['ARS', 8000, null],
        ['USD', 20, 'ARS'],
      ]
    );
    assert.match(adicionales(delSuplente[1])[0].descripcion, /Viático por comida/);
    assert.equal(delSuplente.some((r) => r.cabecera.estado === 'pagada'), false);
  });

});

// ---------------------------------------------------------------------------------------
// Con qué se le pagó
// ---------------------------------------------------------------------------------------

/* Antes era texto libre: cada quien lo escribía a su manera y después no se podía contar.
   Ahora es una opción de la lista `medios_de_pago_al_asistente`, que no es la del cobro del
   Cliente —a una persona no se le paga con tarjeta ni con débito automático—, y el backend la
   comprueba contra la base antes de escribir. */
describe('con qué se le pagó al Asistente', () => {
  const LIQUIDACION = '99999999-9999-9999-9999-999999999999';
  const ASISTENTE = '88888888-8888-8888-8888-888888888888';

  /** La lista de medios que contesta la base: las del producto y una propia de esta Prestadora. */
  function elCatalogoContesta() {
    respuestas.set('GET /rest/v1/opciones_de_lista', () =>
      ['transferencia', 'efectivo', 'billetera_virtual'].map(
        (clave) => ({ clave, prestadora_id: clave === 'billetera_virtual' ? PRESTADORA : null }),
      ),
    );
  }

  function laLiquidacionEstaPendiente() {
    respuestas.set('GET /rest/v1/liquidaciones_asistente', () => [
      {
        id: LIQUIDACION,
        estado: 'pendiente',
        asistente_id: ASISTENTE,
        periodo_desde: '2026-08-01',
        periodo_hasta: '2026-08-31',
        prestadora_id: PRESTADORA,
      },
    ]);
    respuestas.set('PATCH /rest/v1/liquidaciones_asistente', () => [{ id: LIQUIDACION, estado: 'pagada' }]);
    // De qué modalidad son los turnos de guardia que esta liquidación paga. Sin esto el backend no puede
    // saber si el medio anotado alcanza, y un control que no supo contra qué comparar niega.
    respuestas.set('GET /rest/v1/turnos_guardia', () => [{ canal_modalidad: 'directa' }]);
  }

  it('un medio que el catálogo no nombra no llega a la base', async () => {
    elCatalogoContesta();
    laLiquidacionEstaPendiente();

    const { estado } = await pedir('POST', `/${LIQUIDACION}/pagar`, {
      fecha_pago: '2026-09-05',
      forma_pago: 'trueque',
    });

    assert.equal(estado, 400);
    assert.ok(!llamadas.some((l) => l.clave === 'PATCH /rest/v1/liquidaciones_asistente'));
  });

  it('una opción que agregó la Prestadora se admite igual que una del producto', async () => {
    elCatalogoContesta();
    laLiquidacionEstaPendiente();

    const { estado } = await pedir('POST', `/${LIQUIDACION}/pagar`, {
      fecha_pago: '2026-09-05',
      forma_pago: 'billetera_virtual',
    });

    assert.equal(estado, 200);
    const escritura = llamadas.find((l) => l.clave === 'PATCH /rest/v1/liquidaciones_asistente');
    assert.equal(escritura.cuerpo.forma_pago, 'billetera_virtual');
  });

  it('anotar con qué se pagó sigue siendo opcional, y en blanco se guarda como nulo', async () => {
    elCatalogoContesta();
    laLiquidacionEstaPendiente();

    const { estado } = await pedir('POST', `/${LIQUIDACION}/pagar`, {
      fecha_pago: '2026-09-05',
      forma_pago: '   ',
    });

    assert.equal(estado, 200);
    const escritura = llamadas.find((l) => l.clave === 'PATCH /rest/v1/liquidaciones_asistente');
    assert.equal(escritura.cuerpo.forma_pago, null);
    // Y sin nada que comprobar, tampoco se le pregunta a la base por el catálogo.
    assert.ok(!llamadas.some((l) => l.clave === 'GET /rest/v1/opciones_de_lista'));
  });

  /* Y le pregunta a la lista de su lado del dinero. Si le preguntara a la de la cobranza, se le
     podría anotar a un Asistente que se le pagó con tarjeta o con débito automático. */
  it('el pago al Asistente le pregunta a su lista, no a la de la cobranza', async () => {
    elCatalogoContesta();
    laLiquidacionEstaPendiente();

    await pedir('POST', `/${LIQUIDACION}/pagar`, {
      fecha_pago: '2026-09-05',
      forma_pago: 'transferencia',
    });

    const consulta = llamadas.find((l) => l.clave === 'GET /rest/v1/opciones_de_lista');
    assert.ok(consulta, 'no le preguntó a la base por el catálogo de medios');
    assert.ok(consulta.url.includes('medios_de_pago_al_asistente'));
    assert.ok(!consulta.url.includes('medios_de_pago_del_cliente'));
  });

  it('si la base no contesta el catálogo, no se escribe nada', async () => {
    // Sin respuesta preparada, la base de mentira contesta un error, que es lo que pasa cuando
    // la de verdad no está. Un control que no supo contra qué comparar tiene que negar.
    laLiquidacionEstaPendiente();

    const { estado } = await pedir('POST', `/${LIQUIDACION}/pagar`, {
      fecha_pago: '2026-09-05',
      forma_pago: 'transferencia',
    });

    assert.notEqual(estado, 200);
    assert.ok(!llamadas.some((l) => l.clave === 'PATCH /rest/v1/liquidaciones_asistente'));
  });
});

// ---------------------------------------------------------------------------------------
// Con qué credencial entra cada ruta
// ---------------------------------------------------------------------------------------

/* Todo va con la credencial de quien pide: la que separa una Prestadora de otra es la protección
   por fila de la base. Con el sistema roto —una consulta con la llave maestra— la prueba falla. Lo
   que esta prueba no ve es la protección por fila en sí: la base de mentira no la tiene. */
describe('con qué credencial entra cada ruta', () => {
  const LLAVE_MAESTRA = 'Bearer clave-de-mentira';
  // Lo que pide `requiereRolPanel` para saber quién es y qué puede: no es de esta ruta.
  const deLaSesion = (l) =>
    l.clave === 'GET /auth/v1/user' ||
    l.clave === 'GET /rest/v1/usuarios' ||
    l.clave.startsWith('POST /rest/v1/rpc/') ||
    l.clave.includes('registro_actividad');

  it('el catálogo de conceptos se lee con la credencial de quien pide', async () => {
    respuestas.set('GET /rest/v1/conceptos_liquidacion', () => []);
    await pedir('GET', '/conceptos');
    const consulta = llamadas.find((l) => l.clave === 'GET /rest/v1/conceptos_liquidacion');
    assert.equal(consulta.credencial, credencialEnviada);
    assert.ok(!consulta.url.includes('prestadora_id='), 'el aislamiento lo hace la base, no un filtro');
  });

  it('un concepto nuevo nace con la Prestadora que la base deja ver', async () => {
    respuestas.set('GET /rest/v1/prestadoras', () => [{ id: PRESTADORA }]);
    respuestas.set('POST /rest/v1/conceptos_liquidacion', () => ({ id: 'c-nuevo' }));
    const { estado } = await pedir('POST', '/conceptos', {
      nombre: 'Concepto nuevo',
      signo: 'suma',
      unidad: 'porcentaje',
      origen_valor: 'propio',
      valor: 5,
    });
    assert.equal(estado, 200);
    const alta = llamadas.find((l) => l.clave === 'POST /rest/v1/conceptos_liquidacion');
    assert.equal(alta.cuerpo.prestadora_id, PRESTADORA);
    assert.equal(alta.credencial, credencialEnviada);
  });

  it('generar el mes va con la credencial de quien pide y sin filtrar por Prestadora', async () => {
    respuestas.set('GET /rest/v1/prestadoras', () => [{ id: PRESTADORA, pais: 'AR', moneda: 'ARS', zona_horaria: ZONA }]);
    respuestas.set('GET /rest/v1/turnos_guardia', () => [
      { id: 'g-1', fecha: '2026-08-10', estado: 'completada', hora_inicio: '08:00:00', hora_fin: '16:00:00', checkin_at: '2026-08-10T11:00:00Z', checkout_at: '2026-08-10T19:00:00Z', asistente_id: 'a-1' },
    ]);
    respuestas.set('GET /rest/v1/asistentes', () => [
      { id: 'a-1', nombre: 'Asistente importado de prueba', estado: 'activo', relacion_laboral_asistente: { relaciones_laborales: { nombre: 'Monotributo' } }, fecha_alta: '2020-01-01', fecha_baja: null },
    ]);
    respuestas.set('GET /rest/v1/remuneraciones_asistente', () => [{ asistente_id: 'a-1', valor_hora: 1500 }]);
    respuestas.set('GET /rest/v1/remuneraciones_asistente_anteriores', () => []);
    respuestas.set('GET /rest/v1/configuracion_pago_asistentes', () => []);
    respuestas.set('GET /rest/v1/elecciones_de_horas', () => []);
    // Las esperas del relevo ya terminadas: ninguna, salvo en las pruebas que las miran.
    respuestas.set('GET /rest/v1/extensiones_de_turno_guardia', () => []);
    respuestas.set('GET /rest/v1/conceptos_liquidacion', () => []);
    respuestas.set('GET /rest/v1/escalas_legales', () => []);
    respuestas.set('GET /rest/v1/liquidaciones_asistente', () => []);
    respuestas.set('POST /rest/v1/liquidaciones_asistente', () => ({ id: 'liq-nueva', moneda: 'ARS' }));
    respuestas.set('POST /rest/v1/liquidaciones_asistente_items', () => null);
    respuestas.set('GET /rest/v1/frecuencia_pago_asistente', () => []);
    respuestas.set('GET /rest/v1/auditoria_reasignaciones_por_emergencia', () => []);
    respuestas.set('GET /rest/v1/turnos_guardia_cobertura', () => []);

    const { estado, cuerpo } = await pedir('POST', '/generar', { periodo: '2026-08' });
    assert.equal(estado, 200);
    assert.equal(cuerpo.generadas, 1);

    const aLaBase = llamadas.filter((l) => l.clave.includes('/rest/v1/') && !deLaSesion(l));
    assert.ok(aLaBase.length >= 8, 'la ruta tiene que haber consultado la base');
    for (const llamada of aLaBase) {
      assert.equal(llamada.credencial, credencialEnviada, `${llamada.clave} no fue con la credencial de quien pide`);
      assert.notEqual(llamada.credencial, LLAVE_MAESTRA);
    }
    for (const tabla of ['turnos_guardia', 'asistentes', 'remuneraciones_asistente', 'remuneraciones_asistente_anteriores', 'configuracion_pago_asistentes', 'elecciones_de_horas', 'conceptos_liquidacion', 'liquidaciones_asistente']) {
      const lectura = llamadas.find((l) => l.clave === `GET /rest/v1/${tabla}`);
      assert.ok(!lectura.url.includes('prestadora_id='), `${tabla}: el aislamiento lo hace la base, no un filtro`);
    }
    const alta = llamadas.find((l) => l.clave === 'POST /rest/v1/liquidaciones_asistente');
    assert.equal(alta.cuerpo.prestadora_id, PRESTADORA);
  });

  it('el detalle de una liquidación va con la credencial de quien pide', async () => {
    respuestas.set('GET /rest/v1/liquidaciones_asistente', () => [
      { id: 'liq-1', estado: 'pendiente', asistente_id: 'a-1', periodo_desde: '2026-08-01', periodo_hasta: '2026-08-31' },
    ]);
    respuestas.set('GET /rest/v1/liquidaciones_asistente_items', () => []);
    respuestas.set('GET /rest/v1/asistentes', () => [{ id: 'a-1', nombre: 'Asistente de prueba' }]);
    respuestas.set('GET /rest/v1/turnos_guardia', () => []);

    const { estado } = await pedir('GET', '/liq-1');
    assert.equal(estado, 200);
    const aLaBase = llamadas.filter((l) => l.clave.includes('/rest/v1/') && !deLaSesion(l));
    assert.ok(aLaBase.length >= 3, 'la ruta tiene que haber consultado la base');
    for (const llamada of aLaBase) {
      assert.equal(llamada.credencial, credencialEnviada, `${llamada.clave} no fue con la credencial de quien pide`);
      assert.ok(!llamada.url.includes('prestadora_id='), `${llamada.clave}: el aislamiento lo hace la base`);
    }
  });

  it('la lista del tramo va con la credencial de quien pide', async () => {
    respuestas.set('GET /rest/v1/liquidaciones_asistente', () => [
      { id: 'liq-1', estado: 'pendiente', asistente_id: 'a-1', periodo_desde: '2026-08-01', periodo_hasta: '2026-08-31' },
    ]);
    respuestas.set('GET /rest/v1/asistentes', () => [{ id: 'a-1', nombre: 'Asistente de prueba' }]);

    const { estado, cuerpo } = await pedir('GET', '/?desde=2026-08-01&hasta=2026-08-31');
    assert.equal(estado, 200);
    assert.equal(cuerpo[0].asistente_nombre, 'Asistente de prueba');
    const aLaBase = llamadas.filter((l) => l.clave.includes('/rest/v1/') && !deLaSesion(l));
    assert.equal(aLaBase.length, 2);
    for (const llamada of aLaBase) {
      assert.equal(llamada.credencial, credencialEnviada, `${llamada.clave} no fue con la credencial de quien pide`);
      assert.ok(!llamada.url.includes('prestadora_id='), `${llamada.clave}: el aislamiento lo hace la base`);
    }
  });
});

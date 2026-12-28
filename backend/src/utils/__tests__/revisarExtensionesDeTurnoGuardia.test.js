/**
 * La tarea que anota a la Asistente que se quedó de más: con qué credencial trabaja y de dónde saca
 * los Pacientes del turno.
 *
 *   npm test --prefix backend
 *
 * POR QUÉ EXISTE ESTA PRUEBA. `../revisarExtensionesDeTurnoGuardia.js` recorre las Prestadoras de a una y
 * en cada una lee los turnos abiertos, busca el relevo, y abre o cierra extensiones. Lo que hay que
 * sostener acá es que todo lo de una Prestadora vaya con la credencial del trabajo de esa
 * Prestadora y con ninguna otra, y que el relevo se busque por todos los Pacientes del turno sin
 * pasar por los datos del Paciente.
 *
 * Con el sistema roto —una consulta con otra credencial, o la credencial de otra Prestadora— la
 * primera prueba da al revés.
 *
 * Se levanta la base de mentira igual que `generacionSeriesTurnoGuardia.test.js`. Datos inventados, como
 * manda CLAUDE.md §6.
 */
// El servidor cuenta en hora universal: la prueba también, para que dé igual en cualquier máquina.
process.env.TZ = 'UTC';

import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const PRESTADORA = '44444444-4444-4444-4444-444444444444';
const TURNO_GUARDIA = '11111111-1111-1111-1111-111111111111';
const TURNO_GUARDIA_VIEJO = '22222222-2222-2222-2222-222222222222';

const TURNOS_GUARDIA = 'GET /rest/v1/turnos_guardia';
const LISTA = 'GET /rest/v1/turno_guardia_pacientes';
const ABIERTAS = 'GET /rest/v1/extensiones_de_turno_guardia';
const ABRIR = 'POST /rest/v1/extensiones_de_turno_guardia';
const CERRAR = 'PATCH /rest/v1/extensiones_de_turno_guardia';
const FICHAS = 'GET /rest/v1/pacientes';
const PRESTADORAS = 'GET /rest/v1/prestadoras';
const ZONA = 'America/Argentina/Buenos_Aires';

/**
 * Qué contesta la base a cada `MÉTODO /ruta`: un valor, o una función que recibe la llamada y
 * devuelve el valor (`undefined` es un error de la base). Cada prueba pisa lo que necesita.
 */
const respuestas = new Map();
/** Todo lo que se le pidió a la base. */
let llamadas = [];
/** Lo que quedó anotado del lado del servidor. Se junta para no ensuciar la salida. */
let anotados = [];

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
  req.on('data', (parte) => (crudo += parte));
  req.on('end', () => {
    const direccion = new URL(req.url, 'http://interno');
    const clave = `${req.method} ${direccion.pathname}`;
    const llamada = {
      clave,
      filtros: direccion.searchParams,
      cuerpo: crudo ? JSON.parse(crudo) : null,
      credencial: leerCredencial(req.headers.authorization ?? ''),
    };
    llamadas.push(llamada);

    const preparada = respuestas.get(clave);
    const valor = typeof preparada === 'function' ? preparada(llamada) : preparada;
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

// El import va después de dejar puestas las variables de entorno: la conexión a la base se arma en
// el momento en que se importa el archivo.
const { revisarLasExtensionesDeUnaPrestadora } = await import('../revisarExtensionesDeTurnoGuardia.js');

const avisarDeVerdad = console.error;
console.error = (...partes) => anotados.push(partes.join(' '));

after(() => {
  console.error = avisarDeVerdad;
  baseFalsa.close();
});

beforeEach(() => {
  respuestas.clear();
  respuestas.set(PRESTADORAS, [{ zona_horaria: ZONA }]);
  llamadas = [];
  anotados = [];
});

// Un día después del turno: el turno ya terminó y nadie lo relevó.
const AHORA = new Date(2026, 2, 2, 12, 0, 0);

/** Un turno con marca de llegada, sin cierre y ya vencido. */
function turnoGuardiaVencido(cambios = {}) {
  return {
    id: TURNO_GUARDIA,
    prestadora_id: PRESTADORA,
    asistente_id: 'asistente-1',
    paciente_id: 'paciente-columna',
    fecha: '2026-03-01',
    hora_inicio: '08:00',
    hora_fin: '16:00',
    dias_hasta_el_fin: 0,
    checkin_at: '2026-03-01T11:00:00Z',
    checkout_at: null,
    ...cambios,
  };
}

/** Las dos consultas a la lista del turno van a la misma ruta: se distinguen por lo que piden. */
function lista({ pacientes, relevos = [] }) {
  return (llamada) =>
    llamada.filtros.get('select').includes('turnos_guardia!inner')
      ? relevos
      : pacientes.map((id) => ({ paciente_id: id }));
}

describe('la revisión de las extensiones de turno', () => {
  it('todo lo de cada Prestadora va con la credencial del trabajo de esa Prestadora', async () => {
    respuestas.set(TURNOS_GUARDIA, [turnoGuardiaVencido()]);
    respuestas.set(LISTA, lista({ pacientes: ['paciente-1'] }));
    respuestas.set(ABIERTAS, [{ id: 'ext-vieja', turno_guardia_id: TURNO_GUARDIA_VIEJO, relevo_turno_guardia_id: null, desde_at: '2026-02-20T19:00:00Z' }]);
    respuestas.set(ABRIR, []);
    respuestas.set(CERRAR, []);

    await revisarLasExtensionesDeUnaPrestadora(PRESTADORA, AHORA);

    assert.deepEqual(
      [...new Set(llamadas.map((l) => l.clave))].sort(),
      [ABIERTAS, ABRIR, CERRAR, LISTA, PRESTADORAS, TURNOS_GUARDIA].sort(),
    );
    for (const llamada of llamadas) {
      assert.equal(llamada.credencial?.role, 'trabajo_sin_persona', `${llamada.clave} fue con otra credencial`);
      assert.equal(llamada.credencial.prestadora_id, PRESTADORA, `${llamada.clave} fue fuera de la Prestadora`);
    }
    assert.equal(llamadas.find((l) => l.clave === ABRIR).cuerpo.turno_guardia_id, TURNO_GUARDIA);
    assert.equal(anotados.length, 0, anotados.join('\n'));
  });

  it('el relevo se busca por todos los Pacientes del turno, sin leer los datos del Paciente', async () => {
    respuestas.set(TURNOS_GUARDIA, [turnoGuardiaVencido()]);
    respuestas.set(LISTA, lista({ pacientes: ['paciente-1', 'paciente-2'] }));
    respuestas.set(ABIERTAS, []);
    respuestas.set(ABRIR, []);

    await revisarLasExtensionesDeUnaPrestadora(PRESTADORA, AHORA);

    assert.ok(!llamadas.some((l) => l.clave === FICHAS), 'leyó los datos del Paciente');
    const relevo = llamadas.find((l) => l.clave === LISTA && l.filtros.get('select').includes('turnos_guardia!inner'));
    assert.equal(relevo.filtros.get('paciente_id'), 'in.(paciente-1,paciente-2)');
  });

  it('un turno sin lista busca el relevo por el Paciente de la columna', async () => {
    respuestas.set(TURNOS_GUARDIA, [turnoGuardiaVencido()]);
    respuestas.set(LISTA, lista({ pacientes: [] }));
    respuestas.set(ABIERTAS, []);
    respuestas.set(ABRIR, []);

    await revisarLasExtensionesDeUnaPrestadora(PRESTADORA, AHORA);

    const relevo = llamadas.find((l) => l.clave === LISTA && l.filtros.get('select').includes('turnos_guardia!inner'));
    assert.equal(relevo.filtros.get('paciente_id'), 'in.(paciente-columna)');
  });
});

// El turno de las 08:00 a las 16:00 del 1 de marzo es de la casa del Paciente, en Argentina: termina
// a las 19:00 en hora universal. Leído con la hora del servidor terminaría tres horas antes.
describe('las horas del turno se leen en la zona de la Prestadora', () => {
  it('a las 14:30 de Argentina el turno de 08:00 a 16:00 todavía no terminó: no se abre extensión', async () => {
    respuestas.set(TURNOS_GUARDIA, [turnoGuardiaVencido()]);
    respuestas.set(LISTA, lista({ pacientes: ['paciente-1'] }));
    respuestas.set(ABIERTAS, []);
    respuestas.set(ABRIR, []);

    await revisarLasExtensionesDeUnaPrestadora(PRESTADORA, new Date('2026-03-01T17:30:00Z'));

    assert.ok(!llamadas.some((l) => l.clave === ABRIR), 'abrió una extensión antes del final del turno');
  });

  it('la extensión empieza a las 16:00 de Argentina, no a las 16:00 de hora universal', async () => {
    respuestas.set(TURNOS_GUARDIA, [turnoGuardiaVencido()]);
    respuestas.set(LISTA, lista({ pacientes: ['paciente-1'] }));
    respuestas.set(ABIERTAS, []);
    respuestas.set(ABRIR, []);

    await revisarLasExtensionesDeUnaPrestadora(PRESTADORA, new Date('2026-03-01T19:30:00Z'));

    assert.equal(llamadas.find((l) => l.clave === ABRIR)?.cuerpo.desde_at, '2026-03-01T19:00:00.000Z');
  });

  it('el relevo que arranca a las 16:00 de Argentina cuenta como relevo', async () => {
    respuestas.set(TURNOS_GUARDIA, [turnoGuardiaVencido()]);
    respuestas.set(
      LISTA,
      lista({
        pacientes: ['paciente-1'],
        relevos: [{ turnos_guardia: { id: 'relevo-1', fecha: '2026-03-01', hora_inicio: '16:00', asistente_id: 'asistente-2', checkin_at: null } }],
      }),
    );
    respuestas.set(ABIERTAS, []);
    respuestas.set(ABRIR, []);

    await revisarLasExtensionesDeUnaPrestadora(PRESTADORA, new Date('2026-03-01T19:30:00Z'));

    assert.equal(llamadas.find((l) => l.clave === ABRIR)?.cuerpo.relevo_turno_guardia_id, 'relevo-1');
  });

  it('a las 22:30 de Argentina los turnos se buscan hasta ese día, no hasta el siguiente', async () => {
    respuestas.set(TURNOS_GUARDIA, []);
    respuestas.set(ABIERTAS, []);

    await revisarLasExtensionesDeUnaPrestadora(PRESTADORA, new Date('2026-03-02T01:30:00Z'));

    // Sin turnos largos se mira un solo día hacia atrás, el margen del turno que quedó abierto ayer.
    const consulta = llamadas.find((l) => l.clave === TURNOS_GUARDIA && l.filtros.get('select') !== 'dias_hasta_el_fin');
    assert.deepEqual(consulta.filtros.getAll('fecha').sort(), ['gte.2026-02-28', 'lte.2026-03-01']);
  });

  it('un turno de cinco días no tiene tope: se mira hacia atrás lo que dura el más largo y un día más', async () => {
    respuestas.set(TURNOS_GUARDIA, (llamada) =>
      llamada.filtros.get('select') === 'dias_hasta_el_fin' ? [{ dias_hasta_el_fin: 5 }] : []);
    respuestas.set(ABIERTAS, []);

    await revisarLasExtensionesDeUnaPrestadora(PRESTADORA, new Date('2026-03-02T01:30:00Z'));

    const consulta = llamadas.find((l) => l.clave === TURNOS_GUARDIA && l.filtros.get('select') !== 'dias_hasta_el_fin');
    assert.deepEqual(consulta.filtros.getAll('fecha').sort(), ['gte.2026-02-23', 'lte.2026-03-01']);
  });

  it('sin la zona de la Prestadora no se revisa nada', async () => {
    respuestas.set(PRESTADORAS, [{ zona_horaria: null }]);
    respuestas.set(TURNOS_GUARDIA, [turnoGuardiaVencido()]);
    respuestas.set(ABIERTAS, []);

    await revisarLasExtensionesDeUnaPrestadora(PRESTADORA, new Date('2026-03-02T12:00:00Z'));

    assert.ok(!llamadas.some((l) => l.clave === TURNOS_GUARDIA), 'revisó los turnos sin saber la zona');
    assert.equal(anotados.length, 1);
  });
});

describe('el relevo y el cierre real de la extensión', () => {
  const porId = (turnos, porIds) => (l) => ((l.filtros.get('id') ?? '').startsWith('in.') ? porIds : turnos);
  const extensiones = (abiertas, cerradas) => (l) =>
    ((l.filtros.get('hasta_at') ?? '').startsWith('gte.') ? cerradas : abiertas);
  const cierres = () => llamadas.filter((l) => l.clave === CERRAR);

  it('la misma Asistente no es su propio relevo', async () => {
    const siguiente = { id: 'el-siguiente', fecha: '2026-03-01', hora_inicio: '16:00', checkin_at: '2026-03-01T19:00:00Z' };
    respuestas.set(TURNOS_GUARDIA, [turnoGuardiaVencido()]);
    respuestas.set(LISTA, lista({ pacientes: ['paciente-1'], relevos: [{ turnos_guardia: { ...siguiente, asistente_id: 'asistente-1' } }] }));
    respuestas.set(ABIERTAS, []);
    respuestas.set(ABRIR, []);
    await revisarLasExtensionesDeUnaPrestadora(PRESTADORA, AHORA);
    assert.equal(llamadas.find((l) => l.clave === ABRIR)?.cuerpo.relevo_turno_guardia_id, null);
  });

  it('si no puede leer el relevo, no toca el turno y lo registra', async () => {
    respuestas.set(TURNOS_GUARDIA, [turnoGuardiaVencido()]);
    respuestas.set(LISTA, (l) => (l.filtros.get('select').includes('turnos_guardia!inner') ? undefined : [{ paciente_id: 'paciente-1' }]));
    respuestas.set(ABIERTAS, []);
    respuestas.set(ABRIR, []);
    await revisarLasExtensionesDeUnaPrestadora(PRESTADORA, AHORA);
    assert.ok(!llamadas.some((l) => l.clave === ABRIR));
    assert.equal(anotados.length, 1);
  });

  it('la extensión vieja se cierra a la hora de la salida real, y sólo si sigue abierta', async () => {
    const vieja = turnoGuardiaVencido({ id: TURNO_GUARDIA_VIEJO, fecha: '2026-02-20', checkin_at: '2026-02-20T11:00:00Z', checkout_at: '2026-02-20T20:30:00Z' });
    respuestas.set(TURNOS_GUARDIA, porId([], [vieja]));
    respuestas.set(ABIERTAS, [{ id: 'ext-vieja', turno_guardia_id: TURNO_GUARDIA_VIEJO, relevo_turno_guardia_id: null, desde_at: '2026-02-20T19:00:00Z' }]);
    respuestas.set(CERRAR, []);
    await revisarLasExtensionesDeUnaPrestadora(PRESTADORA, AHORA);
    assert.equal(cierres().length, 1);
    assert.equal(cierres()[0].cuerpo.hasta_at, '2026-02-20T20:30:00.000Z');
    assert.equal(cierres()[0].filtros.get('hasta_at'), 'is.null');
  });

  it('la extensión vieja queda abierta si no se puede leer su turno', async () => {
    respuestas.set(TURNOS_GUARDIA, porId([], undefined));
    respuestas.set(ABIERTAS, [{ id: 'ext-vieja', turno_guardia_id: TURNO_GUARDIA_VIEJO, relevo_turno_guardia_id: null, desde_at: '2026-02-20T19:00:00Z' }]);
    respuestas.set(CERRAR, []);
    await revisarLasExtensionesDeUnaPrestadora(PRESTADORA, AHORA);
    assert.equal(cierres().length, 0);
    assert.equal(anotados.length, 1);
  });

  for (const [caso, salida, esperado] of [
    ['se recorta a la salida real', '2026-03-01T20:00:00Z', '2026-03-01T20:00:00.000Z'],
    ['nunca termina antes de empezar', '2026-03-01T18:00:00Z', '2026-03-01T19:00:00.000Z'],
    ['no se alarga', '2026-03-01T23:00:00Z', null],
  ]) {
    it(`la extensión ya cerrada de un turno cerrado a mano: ${caso}`, async () => {
      respuestas.set(TURNOS_GUARDIA, [turnoGuardiaVencido({ checkout_at: salida })]);
      respuestas.set(LISTA, lista({ pacientes: ['paciente-1'] }));
      respuestas.set(ABIERTAS, extensiones([], [{ id: 'ext', turno_guardia_id: TURNO_GUARDIA, desde_at: '2026-03-01T19:00:00Z', hasta_at: '2026-03-01T22:00:00Z' }]));
      respuestas.set(CERRAR, []);
      await revisarLasExtensionesDeUnaPrestadora(PRESTADORA, AHORA);
      assert.deepEqual(cierres().map((l) => l.cuerpo.hasta_at), esperado ? [esperado] : []);
    });
  }
});

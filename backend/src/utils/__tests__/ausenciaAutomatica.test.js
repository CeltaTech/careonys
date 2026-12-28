/**
 * La detección automática de ausencia: con qué credencial trabaja y de dónde saca los Pacientes
 * del turno.
 *
 *   npm test --prefix backend
 *
 * POR QUÉ EXISTE ESTA PRUEBA. `../ausenciaAutomatica.js` recorre las Prestadoras que la tienen
 * encendida de a una y en cada una lee su tolerancia, los turnos sin llegada, y marca ausente al
 * que se pasó. Lo que hay que sostener acá es que todo lo de una Prestadora vaya con la credencial
 * del trabajo de esa Prestadora y con ninguna otra, y que el turno de guardia saliente se busque sin pasar
 * por los datos del Paciente.
 *
 * Con el sistema roto —una consulta con otra credencial, o la credencial de otra Prestadora— la
 * primera prueba da al revés.
 *
 * Se levanta la base de mentira igual que `revisarExtensionesDeTurnoGuardia.test.js`. Datos inventados,
 * como manda CLAUDE.md §6.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

// El servidor de verdad cuenta en hora universal. La prueba corre igual, sea cual sea el reloj de
// la máquina, y la Prestadora está en Argentina, tres horas atrás: así se ve si la hora del turno
// se lee en la zona de la Prestadora o en la del servidor.
process.env.TZ = 'UTC';
const ZONA = 'America/Argentina/Buenos_Aires';

const PRESTADORA = '44444444-4444-4444-4444-444444444444';
const TURNO_GUARDIA = '11111111-1111-1111-1111-111111111111';
const TURNO_GUARDIA_ANTERIOR = '22222222-2222-2222-2222-222222222222';

const CONFIGURACION = 'GET /rest/v1/configuracion_ausencia_automatica';
const PRESTADORAS = 'GET /rest/v1/prestadoras';
const TURNOS_GUARDIA = 'GET /rest/v1/turnos_guardia';
const MARCAR = 'PATCH /rest/v1/turnos_guardia';
const LISTA = 'GET /rest/v1/turno_guardia_pacientes';
const INCIDENTE = 'POST /rest/v1/incidentes_relevo';
const FICHAS = 'GET /rest/v1/pacientes';
const AVISOS = 'GET /rest/v1/alertas_tempranas_turno_guardia';
const NIVELES = 'GET /rest/v1/configuracion_escalada_relevo';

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
const { revisarLasAusenciasDeUnaPrestadora } = await import('../ausenciaAutomatica.js');

const avisarDeVerdad = console.error;
console.error = (...partes) => anotados.push(partes.join(' '));

after(() => {
  console.error = avisarDeVerdad;
  baseFalsa.close();
});

beforeEach(() => {
  respuestas.clear();
  llamadas = [];
  anotados = [];
  respuestas.set(PRESTADORAS, [{ zona_horaria: ZONA }]);
  // El turno no tenía ningún pedido de relevo previo: el que se abre es el primero.
  respuestas.set('GET /rest/v1/incidentes_relevo', []);
  // Nadie avisó que se demoraba.
  respuestas.set(AVISOS, []);
});

// Las 09:00 de Argentina: una hora después de que el turno de las 08:00 tenía que empezar. En
// hora universal ya son las 12:00.
const AHORA = new Date('2026-03-01T12:00:00Z');

/** Un turno asignado que a esta hora ya debería tener la llegada marcada. */
const turnoGuardiaSinLlegada = { id: TURNO_GUARDIA, paciente_id: 'paciente-columna', fecha: '2026-03-01', hora_inicio: '08:00' };

/** Las dos consultas a la lista del turno van a la misma ruta: se distinguen por lo que piden. */
function lista({ pacientes, anteriores = [] }) {
  return (llamada) =>
    llamada.filtros.get('select').includes('turnos_guardia!inner')
      ? anteriores
      : pacientes.map((id) => ({ paciente_id: id }));
}

describe('la detección automática de ausencia', () => {
  it('todo lo de cada Prestadora va con la credencial del trabajo de esa Prestadora', async () => {
    respuestas.set(CONFIGURACION, [{ minutos_tolerancia_checkin: 15 }]);
    respuestas.set(TURNOS_GUARDIA, [turnoGuardiaSinLlegada]);
    respuestas.set(MARCAR, [{ id: TURNO_GUARDIA }]);
    respuestas.set(LISTA, lista({
      pacientes: ['paciente-1'],
      anteriores: [{ turnos_guardia: { id: TURNO_GUARDIA_ANTERIOR, fecha: '2026-03-01', hora_inicio: '00:00', hora_fin: '08:00', dias_hasta_el_fin: 0 } }],
    }));
    respuestas.set(INCIDENTE, []);

    await revisarLasAusenciasDeUnaPrestadora(PRESTADORA, AHORA);

    assert.deepEqual(
      [...new Set(llamadas.map((l) => l.clave))].sort(),
      [AVISOS, CONFIGURACION, 'GET /rest/v1/incidentes_relevo', INCIDENTE, LISTA, MARCAR, PRESTADORAS, TURNOS_GUARDIA].sort(),
    );
    for (const llamada of llamadas) {
      assert.equal(llamada.credencial?.role, 'trabajo_sin_persona', `${llamada.clave} fue con otra credencial`);
      assert.equal(llamada.credencial.prestadora_id, PRESTADORA, `${llamada.clave} fue fuera de la Prestadora`);
    }
    const incidente = llamadas.find((l) => l.clave === INCIDENTE).cuerpo;
    assert.equal(incidente.turno_guardia_entrante_id, TURNO_GUARDIA);
    assert.equal(incidente.turno_guardia_saliente_id, TURNO_GUARDIA_ANTERIOR);
    assert.equal(anotados.length, 0, anotados.join('\n'));
  });

  it('la guardia saliente se busca por todos los Pacientes del turno, sin leer los datos del Paciente', async () => {
    respuestas.set(CONFIGURACION, [{ minutos_tolerancia_checkin: 15 }]);
    respuestas.set(TURNOS_GUARDIA, [turnoGuardiaSinLlegada]);
    respuestas.set(MARCAR, [{ id: TURNO_GUARDIA }]);
    respuestas.set(LISTA, lista({ pacientes: ['paciente-1', 'paciente-2'] }));
    respuestas.set(INCIDENTE, []);

    await revisarLasAusenciasDeUnaPrestadora(PRESTADORA, AHORA);

    assert.ok(!llamadas.some((l) => l.clave === FICHAS), 'leyó los datos del Paciente');
    const saliente = llamadas.find((l) => l.clave === LISTA && l.filtros.get('select').includes('turnos_guardia!inner'));
    assert.equal(saliente.filtros.get('paciente_id'), 'in.(paciente-1,paciente-2)');
  });

  // El titular había avisado que se demoraba, o el sistema no lo vio en camino, y la búsqueda del
  // relevo ya estaba abierta sobre el turno programado. Cuando además se lo marca ausente, la
  // búsqueda sigue con ese mismo pedido: abrir otro dejaba dos filas en Continuidad y volvía a
  // consultar desde cero a quienes ya habían contestado.
  it('si el turno ya tenía abierto el pedido de relevo por la demora, lo sigue y no abre otro', async () => {
    respuestas.set(CONFIGURACION, [{ minutos_tolerancia_checkin: 15 }]);
    respuestas.set(TURNOS_GUARDIA, [turnoGuardiaSinLlegada]);
    respuestas.set(MARCAR, [{ id: TURNO_GUARDIA }]);
    respuestas.set(LISTA, lista({ pacientes: ['paciente-1'] }));
    respuestas.set(INCIDENTE, []);
    respuestas.set('GET /rest/v1/incidentes_relevo', [{ id: 'pedido-de-la-demora', resuelto_at: null }]);

    await revisarLasAusenciasDeUnaPrestadora(PRESTADORA, AHORA);

    const marcado = llamadas.find((l) => l.clave === MARCAR);
    assert.deepEqual(marcado.cuerpo, { estado: 'ausente' });
    assert.equal(llamadas.filter((l) => l.clave === INCIDENTE).length, 0, 'abrió un segundo pedido de relevo');
    assert.equal(anotados.length, 0, anotados.join('\n'));
  });

  // El titular avisó que se demoraba. Son las 09:00 y el turno empezó a las 08:00: con un margen
  // de espera de 90 minutos todavía puede llegar y tomar su turno. Con el sistema roto —el aviso
  // no se mira— la prueba ve el turno marcado ausente y un pedido de relevo abierto.
  it('al titular que avisó y está dentro del margen de espera no lo marca ausente ni busca reemplazo', async () => {
    respuestas.set(CONFIGURACION, [{ minutos_tolerancia_checkin: 15 }]);
    respuestas.set(TURNOS_GUARDIA, [turnoGuardiaSinLlegada]);
    respuestas.set(AVISOS, [{ turno_guardia_id: TURNO_GUARDIA }]);
    respuestas.set(NIVELES, [{ minutos_demora: 90 }]);

    await revisarLasAusenciasDeUnaPrestadora(PRESTADORA, AHORA);

    const avisos = llamadas.find((l) => l.clave === AVISOS);
    assert.equal(avisos.filtros.get('fuente'), 'in.(aviso_telefonico,aviso_demora_asistente)');
    assert.equal(avisos.filtros.get('prestadora_id'), `eq.${PRESTADORA}`);
    assert.ok(!llamadas.some((l) => l.clave === MARCAR), 'marcó ausente a quien avisó');
    assert.ok(!llamadas.some((l) => l.clave === INCIDENTE), 'abrió un pedido de relevo dentro del margen');
    assert.equal(anotados.length, 0, anotados.join('\n'));
  });

  // Mismo aviso, con el margen de 10 minutos de la Prestadora ya pasado: se busca reemplazo, pero
  // el turno sigue siendo del titular para que, si llega primero, se quede con él. Con el sistema
  // roto —se lo marca ausente— la prueba ve el cambio de estado. Sin ningún margen cargado pasa lo
  // mismo: no hay margen de fábrica que lo deje esperando.
  for (const [caso, niveles] of [['con margen de 10 minutos', [{ minutos_demora: 10 }]], ['sin margen cargado', []]]) {
  it(`al titular que avisó y quedó fuera del margen le abre el pedido de relevo sin marcarlo ausente (${caso})`, async () => {
    respuestas.set(CONFIGURACION, [{ minutos_tolerancia_checkin: 15 }]);
    respuestas.set(TURNOS_GUARDIA, [turnoGuardiaSinLlegada]);
    respuestas.set(AVISOS, [{ turno_guardia_id: TURNO_GUARDIA }]);
    respuestas.set(NIVELES, niveles);
    respuestas.set(LISTA, lista({ pacientes: ['paciente-1'] }));
    respuestas.set(INCIDENTE, []);

    await revisarLasAusenciasDeUnaPrestadora(PRESTADORA, AHORA);

    assert.ok(!llamadas.some((l) => l.clave === MARCAR), 'marcó ausente a quien avisó');
    const incidente = llamadas.find((l) => l.clave === INCIDENTE);
    assert.ok(incidente, 'no abrió el pedido de relevo');
    assert.equal(incidente.cuerpo.turno_guardia_entrante_id, TURNO_GUARDIA);
    assert.equal(anotados.length, 0, anotados.join('\n'));
  });
  }

  // Un pedido de este turno ya resuelto —quien coordina decidió esperar al titular— no se reabre.
  it('fuera del margen no reabre un pedido que ya se resolvió', async () => {
    respuestas.set(CONFIGURACION, [{ minutos_tolerancia_checkin: 15 }]);
    respuestas.set(TURNOS_GUARDIA, [turnoGuardiaSinLlegada]);
    respuestas.set(AVISOS, [{ turno_guardia_id: TURNO_GUARDIA }]);
    respuestas.set(NIVELES, []);
    respuestas.set('GET /rest/v1/incidentes_relevo', [{ id: 'ya-resuelto', resuelto_at: '2026-03-01T11:20:00Z', titular_llego_at: null, titular_decision: null }]);

    await revisarLasAusenciasDeUnaPrestadora(PRESTADORA, AHORA);

    assert.ok(!llamadas.some((l) => l.clave === MARCAR));
    assert.ok(!llamadas.some((l) => l.clave === INCIDENTE));
  });

  // Sin poder leer los avisos no se marca a nadie: podría ser alguien que avisó.
  it('si no puede leer los avisos de demora, no marca a nadie', async () => {
    respuestas.set(CONFIGURACION, [{ minutos_tolerancia_checkin: 15 }]);
    respuestas.set(TURNOS_GUARDIA, [turnoGuardiaSinLlegada]);
    respuestas.delete(AVISOS);

    await revisarLasAusenciasDeUnaPrestadora(PRESTADORA, AHORA);

    assert.ok(!llamadas.some((l) => l.clave === MARCAR));
    assert.equal(anotados.length, 1);
  });

  it('dentro de la tolerancia no marca a nadie, contada en la hora de la Prestadora', async () => {
    // Allá son las 09:00 y el turno empezó a las 08:00: con 90 minutos de tolerancia, todavía
    // está a tiempo. Leída la hora del turno en la del servidor, ya estaría cuatro horas tarde.
    respuestas.set(CONFIGURACION, [{ minutos_tolerancia_checkin: 90 }]);
    respuestas.set(TURNOS_GUARDIA, [turnoGuardiaSinLlegada]);

    await revisarLasAusenciasDeUnaPrestadora(PRESTADORA, AHORA);

    assert.deepEqual(llamadas.map((l) => l.clave), [CONFIGURACION, PRESTADORAS, TURNOS_GUARDIA]);
  });

  it('sin la zona horaria de la Prestadora no marca a nadie', async () => {
    respuestas.set(CONFIGURACION, [{ minutos_tolerancia_checkin: 15 }]);
    respuestas.set(PRESTADORAS, [{ zona_horaria: null }]);
    respuestas.set(TURNOS_GUARDIA, [turnoGuardiaSinLlegada]);

    await revisarLasAusenciasDeUnaPrestadora(PRESTADORA, AHORA);

    assert.deepEqual(llamadas.map((l) => l.clave), [CONFIGURACION, PRESTADORAS]);
  });

  it('si la Prestadora la apagó, no busca turnos', async () => {
    respuestas.set(CONFIGURACION, []);

    await revisarLasAusenciasDeUnaPrestadora(PRESTADORA, AHORA);

    assert.deepEqual(llamadas.map((l) => l.clave), [CONFIGURACION]);
    assert.equal(anotados.length, 0, anotados.join('\n'));
  });
});

// El turno de las 08:00 pasó a un reemplazo a las 08:40 de Argentina, que indicó 30 minutos: se lo
// espera a las 09:10, más los 15 de tolerancia.
describe('el reemplazo elegido se espera desde que quedó a cargo', () => {
  const PEDIDOS = 'GET /rest/v1/incidentes_relevo';
  const CONSULTAS = 'GET /rest/v1/consultas_de_relevo';
  const ELEGIDO = {
    id: 'pedido-1', turno_guardia_entrante_id: TURNO_GUARDIA, elegido_asistente_id: 'reemplazo',
    resuelto_por_id: 'coordinador', resuelto_at: '2026-03-01T11:40:00Z', titular_llego_at: null, titular_decision: null,
  };

  beforeEach(() => {
    respuestas.set(CONFIGURACION, [{ minutos_tolerancia_checkin: 15 }]);
    respuestas.set(TURNOS_GUARDIA, [{ ...turnoGuardiaSinLlegada, asistente_id: 'reemplazo' }]);
    respuestas.set(MARCAR, [{ id: TURNO_GUARDIA }]);
    respuestas.set(LISTA, lista({ pacientes: ['paciente-1'] }));
    respuestas.set(INCIDENTE, []);
    respuestas.set(NIVELES, []);
    respuestas.set(PEDIDOS, [ELEGIDO]);
    respuestas.set(CONSULTAS, [{ incidente_id: 'pedido-1', asistente_id: 'reemplazo', minutos_que_indica: 30 }]);
  });

  const marco = () => llamadas.some((l) => l.clave === MARCAR);

  it('no queda ausente mientras corren sus minutos', async () => {
    await revisarLasAusenciasDeUnaPrestadora(PRESTADORA, new Date('2026-03-01T12:20:00Z'));
    assert.equal(marco(), false);
    assert.equal(anotados.length, 0, anotados.join('\n'));
  });

  it('pasados sus minutos y la tolerancia, sí queda ausente', async () => {
    await revisarLasAusenciasDeUnaPrestadora(PRESTADORA, new Date('2026-03-01T12:26:00Z'));
    assert.equal(marco(), true);
  });

  it('elegido antes de la hora programada, se lo espera a la hora programada', async () => {
    respuestas.set(PEDIDOS, [{ ...ELEGIDO, resuelto_at: '2026-03-01T09:00:00Z' }]);
    await revisarLasAusenciasDeUnaPrestadora(PRESTADORA, new Date('2026-03-01T11:14:00Z'));
    assert.equal(marco(), false);
    await revisarLasAusenciasDeUnaPrestadora(PRESTADORA, new Date('2026-03-01T11:16:00Z'));
    assert.equal(marco(), true);
  });

  it('el aviso de demora del titular anterior no es del reemplazo', async () => {
    respuestas.set(AVISOS, [{ turno_guardia_id: TURNO_GUARDIA, detectado_at: '2026-03-01T10:50:00Z' }]);
    await revisarLasAusenciasDeUnaPrestadora(PRESTADORA, new Date('2026-03-01T12:26:00Z'));
    assert.equal(marco(), true);
  });

  it('el reemplazo que avisa que se demora y sale del margen vuelve a abrir la búsqueda', async () => {
    respuestas.set(AVISOS, [{ turno_guardia_id: TURNO_GUARDIA, detectado_at: '2026-03-01T12:00:00Z' }]);
    await revisarLasAusenciasDeUnaPrestadora(PRESTADORA, new Date('2026-03-01T12:26:00Z'));
    assert.equal(marco(), false);
    assert.equal(llamadas.filter((l) => l.clave === INCIDENTE).length, 1);
  });

  for (const clave of [PEDIDOS, CONSULTAS]) {
    it(`si no puede leer ${clave}, no marca a nadie y lo registra`, async () => {
      respuestas.delete(clave);
      await revisarLasAusenciasDeUnaPrestadora(PRESTADORA, new Date('2026-03-01T12:26:00Z'));
      assert.equal(marco(), false);
      assert.equal(anotados.length, 1);
    });
  }
});

describe('la llegada que ocurre mientras se marca la ausencia', () => {
  it('sólo se marca el turno programado y sin llegada, y sin fila tocada no se abre pedido', async () => {
    respuestas.set(CONFIGURACION, [{ minutos_tolerancia_checkin: 15 }]);
    respuestas.set(TURNOS_GUARDIA, [{ ...turnoGuardiaSinLlegada, asistente_id: 'titular' }]);
    respuestas.set(LISTA, lista({ pacientes: ['paciente-1'] }));
    respuestas.set(INCIDENTE, []);
    respuestas.set(MARCAR, []);

    await revisarLasAusenciasDeUnaPrestadora(PRESTADORA, AHORA);

    const cambio = llamadas.find((l) => l.clave === MARCAR);
    assert.equal(cambio.filtros.get('estado'), 'eq.programada');
    assert.equal(cambio.filtros.get('checkin_at'), 'is.null');
    assert.equal(cambio.filtros.get('asistente_id'), 'eq.titular');
    assert.ok(!llamadas.some((l) => l.clave === INCIDENTE), 'abrió un pedido por quien ya llegó');
    assert.equal(anotados.length, 0, anotados.join('\n'));
  });
});

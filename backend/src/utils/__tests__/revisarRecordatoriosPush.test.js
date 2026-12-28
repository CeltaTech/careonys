/**
 * La tarea que le manda los avisos de rutina a la Asistente: con qué credencial lee lo de cada
 * Prestadora.
 *
 *   npm test --prefix backend
 *
 * POR QUÉ EXISTE ESTA PRUEBA. `../revisarRecordatoriosPush.js` recorre las Prestadoras de a una y
 * en cada una lee su anticipación, los turnos recién asignados, los mensajes del coordinador, los
 * turnos por empezar y los turnos por terminar sin Reporte Diario. Lo que hay que sostener acá es que todo eso vaya con la credencial del
 * trabajo de esa Prestadora y con ninguna otra.
 *
 * Con el sistema roto —una consulta con otra credencial, o la credencial de otra Prestadora— la
 * prueba da al revés. El envío al celular no se prueba acá: sale por `push.js`, que tiene sus
 * propias pruebas.
 *
 * Se levanta la base de mentira igual que `revisarExtensionesDeTurnoGuardia.test.js`. Datos inventados,
 * como manda CLAUDE.md §6.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

// El servidor de verdad cuenta en hora universal y la Prestadora está en Argentina, tres horas
// atrás: así se ve si la hora del turno se lee en la zona de la Prestadora o en la del servidor.
process.env.TZ = 'UTC';
const ZONA = 'America/Argentina/Buenos_Aires';

const PRESTADORA = '44444444-4444-4444-4444-444444444444';

const PRESTADORAS = 'GET /rest/v1/prestadoras';
const TURNOS_GUARDIA = 'GET /rest/v1/turnos_guardia';
const MENSAJES = 'GET /rest/v1/mensajes_asistente';
const PACIENTES_DEL_TURNO = 'GET /rest/v1/turno_guardia_pacientes';
const REPORTES = 'GET /rest/v1/reportes';
const MARCAR_TURNO = 'PATCH /rest/v1/turnos_guardia';
const CONFIGURACION = 'GET /rest/v1/configuracion_escalada_coordinador';
const AUSENCIAS = 'GET /rest/v1/ausencias';
const LEER_ASISTENTE = 'GET /rest/v1/asistentes';
const SUSCRIPCIONES = 'GET /rest/v1/push_subscriptions';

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
const { revisarLosRecordatoriosDeUnaPrestadora } = await import('../revisarRecordatoriosPush.js');
const { sembrarMensajesDelSistema } = await import('../../i18n/mensajesDelSistema.js');
const { filasSembradas } = await import('../../i18n/__tests__/mensajesSembrados.js');
sembrarMensajesDelSistema(filasSembradas());

const avisarDeVerdad = console.error;
console.error = (...partes) => anotados.push(partes.join(' '));

after(() => {
  console.error = avisarDeVerdad;
  baseFalsa.close();
});

beforeEach(() => {
  respuestas.clear();
  // El plazo para confirmar que se va al turno de guardia: el de fábrica, salvo que la prueba lo pise.
  respuestas.set(CONFIGURACION, [{ minutos_confirmacion_previa: 120 }]);
  llamadas = [];
  anotados = [];
});

describe('los avisos de rutina a la Asistente', () => {
  it('todo lo de cada Prestadora se lee con la credencial del trabajo de esa Prestadora', async () => {
    respuestas.set(PRESTADORAS, [{ minutos_aviso_previo_turno_guardia: 30, zona_horaria: ZONA }]);
    respuestas.set(TURNOS_GUARDIA, []);
    respuestas.set(MENSAJES, []);

    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, new Date('2026-03-01T12:00:00Z'));

    assert.deepEqual(
      llamadas.map((l) => l.clave),
      [PRESTADORAS, TURNOS_GUARDIA, MENSAJES, TURNOS_GUARDIA, TURNOS_GUARDIA, TURNOS_GUARDIA, CONFIGURACION, TURNOS_GUARDIA],
    );
    for (const llamada of llamadas) {
      assert.equal(llamada.credencial?.role, 'trabajo_sin_persona', `${llamada.clave} fue con otra credencial`);
      assert.equal(llamada.credencial.prestadora_id, PRESTADORA, `${llamada.clave} fue fuera de la Prestadora`);
    }
    assert.equal(anotados.length, 0, anotados.join('\n'));
  });

  it('si no puede leer la anticipación, no sigue', async () => {
    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, new Date('2026-03-01T12:00:00Z'));

    assert.deepEqual(llamadas.map((l) => l.clave), [PRESTADORAS]);
    assert.equal(anotados.length, 1);
  });
});

describe('el recordatorio de turno próximo se mide en la hora de la Prestadora', () => {
  /** Un turno de las 08:00 de Argentina, que en hora universal empieza a las 11:00. */
  const turnoDeLasOcho = {
    id: '11111111-1111-1111-1111-111111111111',
    asistente_id: '55555555-5555-5555-5555-555555555555',
    fecha: '2026-03-01',
    hora_inicio: '08:00',
    hora_fin: '16:00',
    dias_hasta_el_fin: 0,
    estado: 'programada',
    checkin_at: null,
  };

  /** Las dos lecturas de turnos van a la misma ruta: el recordatorio es la que mira su marca. */
  function turnosParaElRecordatorio(turnos) {
    return (llamada) => (llamada.filtros.has('push_recordatorio_enviado_at') ? turnos : []);
  }

  it('a las 04:45 de Argentina el turno de las 08:00 todavía no entra en la anticipación', async () => {
    // En hora universal son las 07:45. Leída la hora del turno en la del servidor, el turno
    // empezaría en 15 minutos y saldría el recordatorio tres horas antes de tiempo.
    respuestas.set(PRESTADORAS, [{ minutos_aviso_previo_turno_guardia: 30, zona_horaria: ZONA }]);
    respuestas.set(TURNOS_GUARDIA, turnosParaElRecordatorio([turnoDeLasOcho]));
    respuestas.set(MENSAJES, []);

    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, new Date('2026-03-01T07:45:00Z'));

    assert.deepEqual(llamadas.map((l) => l.clave), [PRESTADORAS, TURNOS_GUARDIA, MENSAJES, TURNOS_GUARDIA, TURNOS_GUARDIA, TURNOS_GUARDIA, CONFIGURACION, TURNOS_GUARDIA]);
  });

  it('a las 07:45 de Argentina el turno de las 08:00 entra en la anticipación', async () => {
    // En hora universal son las 10:45. Leída la hora del turno en la del servidor, el turno
    // ya habría empezado y el recordatorio no saldría nunca.
    respuestas.set(PRESTADORAS, [{ minutos_aviso_previo_turno_guardia: 30, zona_horaria: ZONA }]);
    respuestas.set(TURNOS_GUARDIA, turnosParaElRecordatorio([turnoDeLasOcho]));
    respuestas.set(MENSAJES, []);

    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, new Date('2026-03-01T10:45:00Z'));

    // Pasado el filtro, sigue a buscar las licencias y el idioma antes de mandar: alcanza con ver
    // que siguió más allá de las ocho lecturas de siempre.
    assert.ok(llamadas.length > 8, `no siguió hacia el envío: ${llamadas.map((l) => l.clave).join(', ')}`);
  });

  it('sin la zona horaria de la Prestadora no manda recordatorios de turno próximo', async () => {
    respuestas.set(PRESTADORAS, [{ minutos_aviso_previo_turno_guardia: 30, zona_horaria: null }]);
    respuestas.set(TURNOS_GUARDIA, turnosParaElRecordatorio([turnoDeLasOcho]));
    respuestas.set(MENSAJES, []);

    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, new Date('2026-03-01T10:45:00Z'));

    assert.deepEqual(llamadas.map((l) => l.clave), [PRESTADORAS, TURNOS_GUARDIA, MENSAJES, TURNOS_GUARDIA]);
    assert.equal(anotados.length, 1);
  });
});

describe('el recordatorio del Reporte Diario antes del fin del turno de guardia', () => {
  const PACIENTE = '66666666-6666-6666-6666-666666666666';
  const OTRO_PACIENTE = '77777777-7777-7777-7777-777777777777';

  /** Un turno en curso que termina a las 16:00 de Argentina, que en hora universal son las 19:00. */
  const turnoEnCurso = {
    id: '22222222-2222-2222-2222-222222222222',
    asistente_id: '55555555-5555-5555-5555-555555555555',
    paciente_id: PACIENTE,
    fecha: '2026-03-01',
    hora_inicio: '08:00',
    hora_fin: '16:00',
    dias_hasta_el_fin: 0,
  };

  /** A las 15:40 de Argentina: faltan 20 minutos para el fin. */
  const VEINTE_ANTES_DEL_FIN = new Date('2026-03-01T18:40:00Z');

  /** Prepara la base: el turno en curso, sus Pacientes y los reportes ya presentados. */
  function prepararBase({ minutos, pacientes = [PACIENTE], reportes = [] }) {
    respuestas.set(PRESTADORAS, [{
      minutos_aviso_previo_turno_guardia: 60,
      minutos_recordatorio_reporte: minutos,
      zona_horaria: ZONA,
      pais: 'AR',
    }]);
    respuestas.set(TURNOS_GUARDIA, (llamada) =>
      (llamada.filtros.has('push_recordatorio_reporte_enviado_at') ? [turnoEnCurso] : []));
    respuestas.set(MENSAJES, []);
    respuestas.set(PACIENTES_DEL_TURNO, pacientes.map((id) => ({ turno_guardia_id: turnoEnCurso.id, pacientes: { id } })));
    respuestas.set(REPORTES, reportes.map((paciente_id) => ({ turno_guardia_id: turnoEnCurso.id, paciente_id })));
    respuestas.set(MARCAR_TURNO, []);
  }

  const marcas = () => llamadas.filter((l) => l.clave === MARCAR_TURNO);

  it('si la marca no se puede guardar, el aviso no sale: se intenta en la vuelta siguiente', async () => {
    prepararBase({ minutos: 30 });
    respuestas.delete(MARCAR_TURNO);

    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, VEINTE_ANTES_DEL_FIN);

    assert.equal(marcas().length, 1);
    assert.equal(llamadas.some((l) => l.clave === LEER_ASISTENTE), false, 'siguió hacia el envío sin la marca');
  });

  it('si el aviso no puede salir, la marca se suelta y sale en la vuelta siguiente', async () => {
    prepararBase({ minutos: 30 });
    respuestas.set(MARCAR_TURNO, [{ id: turnoEnCurso.id }]);
    // El teléfono para el respaldo no se puede leer.
    respuestas.delete(LEER_ASISTENTE);

    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, VEINTE_ANTES_DEL_FIN);

    assert.equal(marcas().length, 2);
    assert.ok(marcas()[0].cuerpo.push_recordatorio_reporte_enviado_at);
    assert.equal(marcas()[1].cuerpo.push_recordatorio_reporte_enviado_at, null);
  });

  it('con el aviso mandado, la marca queda puesta', async () => {
    prepararBase({ minutos: 30 });
    respuestas.set(MARCAR_TURNO, [{ id: turnoEnCurso.id }]);
    respuestas.set(LEER_ASISTENTE, [{ telefono: null }]);

    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, VEINTE_ANTES_DEL_FIN);

    assert.ok(llamadas.some((l) => l.clave === LEER_ASISTENTE), 'no llegó al envío');
    assert.equal(marcas().length, 1);
  });

  it('sale una sola vez: busca sólo los turnos sin la marca y deja la marca puesta', async () => {
    prepararBase({ minutos: 30 });

    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, VEINTE_ANTES_DEL_FIN);

    const lectura = llamadas.find((l) => l.clave === TURNOS_GUARDIA && l.filtros.has('push_recordatorio_reporte_enviado_at'));
    assert.equal(lectura.filtros.get('push_recordatorio_reporte_enviado_at'), 'is.null');
    assert.equal(lectura.filtros.get('estado'), 'eq.activa');
    assert.equal(marcas().length, 1);
    assert.equal(marcas()[0].filtros.get('id'), `eq.${turnoEnCurso.id}`);
    assert.ok(marcas()[0].cuerpo.push_recordatorio_reporte_enviado_at);
    for (const llamada of llamadas) {
      assert.equal(llamada.credencial?.role, 'trabajo_sin_persona', `${llamada.clave} fue con otra credencial`);
      assert.equal(llamada.credencial.prestadora_id, PRESTADORA, `${llamada.clave} fue fuera de la Prestadora`);
    }
  });

  it('del reporte sólo se pregunta qué Paciente lo tiene, nunca el contenido', async () => {
    prepararBase({ minutos: 30 });

    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, VEINTE_ANTES_DEL_FIN);

    const lectura = llamadas.find((l) => l.clave === REPORTES);
    assert.equal(lectura.filtros.get('select'), 'turno_guardia_id,paciente_id');
  });

  it('no sale con el Reporte Diario ya presentado', async () => {
    prepararBase({ minutos: 30, reportes: [PACIENTE] });

    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, VEINTE_ANTES_DEL_FIN);

    assert.ok(llamadas.some((l) => l.clave === REPORTES), 'no llegó a mirar los reportes');
    assert.equal(marcas().length, 0);
  });

  it('sale si a uno de los Pacientes del turno todavía le falta el reporte', async () => {
    prepararBase({ minutos: 30, pacientes: [PACIENTE, OTRO_PACIENTE], reportes: [PACIENTE] });

    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, VEINTE_ANTES_DEL_FIN);

    assert.equal(marcas().length, 1);
  });

  it('respeta los minutos de cada Prestadora', async () => {
    // Con 10 minutos de anticipación, a 20 del fin todavía no es hora.
    prepararBase({ minutos: 10 });
    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, VEINTE_ANTES_DEL_FIN);
    assert.equal(marcas().length, 0);
    assert.ok(!llamadas.some((l) => l.clave === REPORTES), 'buscó reportes de un turno que no estaba por terminar');

    // Con 30 minutos, a la misma hora sí.
    llamadas = [];
    prepararBase({ minutos: 30 });
    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, VEINTE_ANTES_DEL_FIN);
    assert.equal(marcas().length, 1);
  });

  it('pasado el fin del turno no sale', async () => {
    prepararBase({ minutos: 30 });

    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, new Date('2026-03-01T19:05:00Z'));

    assert.equal(marcas().length, 0);
  });
});

describe('la insistencia mientras falta el Reporte Diario', () => {
  const sinReporte = {
    id: '88888888-8888-8888-8888-888888888888',
    asistente_id: '55555555-5555-5555-5555-555555555555',
    fecha: '2026-03-01',
  };
  const AHORA = new Date('2026-03-02T15:00:00Z');

  /** Prepara la base: la Prestadora con sus horas entre avisos y un turno que espera el reporte. */
  function prepararBase({ horas, conZona = true } = {}) {
    respuestas.set(PRESTADORAS, [{
      minutos_aviso_previo_turno_guardia: 60,
      minutos_recordatorio_reporte: 30,
      ...(horas === undefined ? {} : { horas_entre_avisos_reporte_pendiente: horas }),
      zona_horaria: conZona ? ZONA : null,
      pais: 'AR',
    }]);
    respuestas.set(TURNOS_GUARDIA, (llamada) =>
      (llamada.filtros.get('estado') === 'eq.salida_sin_reporte' ? [sinReporte] : []));
    respuestas.set(MENSAJES, []);
    respuestas.set(MARCAR_TURNO, []);
  }

  const lecturaDeLosQueEsperan = () =>
    llamadas.find((l) => l.clave === TURNOS_GUARDIA && l.filtros.get('estado') === 'eq.salida_sin_reporte');
  const marcas = () => llamadas.filter((l) => l.clave === MARCAR_TURNO);

  it('busca los turnos sin reporte que nunca se avisaron o cuyo último aviso pasó las horas elegidas', async () => {
    prepararBase({ horas: 3 });

    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, AHORA);

    const lectura = lecturaDeLosQueEsperan();
    assert.ok(lectura, 'no buscó los turnos que esperan el reporte');
    assert.equal(
      lectura.filtros.get('or'),
      '(push_reporte_pendiente_enviado_at.is.null,push_reporte_pendiente_enviado_at.lte."2026-03-02T12:00:00.000Z")',
    );
    assert.equal(lectura.filtros.get('prestadora_id'), `eq.${PRESTADORA}`);
  });

  it('sin horas elegidas, insiste cada 2 horas', async () => {
    prepararBase();
    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, AHORA);
    assert.match(lecturaDeLosQueEsperan().filtros.get('or'), /lte\."2026-03-02T13:00:00\.000Z"/);
  });

  it('deja anotada la hora del aviso, sólo si el turno sigue esperando el reporte', async () => {
    prepararBase({ horas: 2 });

    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, AHORA);

    const [marca] = marcas().filter((m) => 'push_reporte_pendiente_enviado_at' in (m.cuerpo ?? {}));
    assert.ok(marca, 'no anotó el aviso');
    assert.equal(marca.cuerpo.push_reporte_pendiente_enviado_at, AHORA.toISOString());
    assert.equal(marca.filtros.get('id'), `eq.${sinReporte.id}`);
    assert.equal(marca.filtros.get('estado'), 'eq.salida_sin_reporte');
    for (const llamada of llamadas) {
      assert.equal(llamada.credencial?.role, 'trabajo_sin_persona', `${llamada.clave} fue con otra credencial`);
      assert.equal(llamada.credencial.prestadora_id, PRESTADORA, `${llamada.clave} fue fuera de la Prestadora`);
    }
  });

  it('insiste aunque la Prestadora no tenga zona horaria: se cuenta desde el aviso anterior', async () => {
    prepararBase({ horas: 2, conZona: false });
    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, AHORA);
    assert.ok(lecturaDeLosQueEsperan(), 'no buscó los turnos que esperan el reporte');
  });
});

describe('el aviso que le pide al Asistente confirmar que va al turno de guardia', () => {
  /** Un turno de guardia de las 08:00 de Argentina, que en hora universal empieza a las 11:00. */
  const porConfirmar = {
    id: '99999999-9999-9999-9999-999999999999',
    asistente_id: '55555555-5555-5555-5555-555555555555',
    fecha: '2026-03-01',
    hora_inicio: '08:00',
    hora_fin: '16:00',
    dias_hasta_el_fin: 0,
    estado: 'programada',
    checkin_at: null,
    salida_checkin_at: null,
    asistencia_confirmada_at: null,
  };

  /** Prepara la base: la Prestadora con zona y el turno de guardia que espera la confirmación. */
  function prepararBase({ minutos = 120, turno_guardia = porConfirmar } = {}) {
    respuestas.set(PRESTADORAS, [{ minutos_aviso_previo_turno_guardia: 30, zona_horaria: ZONA, pais: 'AR' }]);
    respuestas.set(CONFIGURACION, [{ minutos_confirmacion_previa: minutos }]);
    respuestas.set(TURNOS_GUARDIA, (llamada) =>
      (llamada.filtros.has('push_confirmacion_enviado_at') ? [turno_guardia] : []));
    respuestas.set(MENSAJES, []);
    respuestas.set(AUSENCIAS, []);
    respuestas.set(SUSCRIPCIONES, []);
    respuestas.set(MARCAR_TURNO, []);
  }

  const lectura = () => llamadas.find((l) => l.clave === TURNOS_GUARDIA && l.filtros.has('push_confirmacion_enviado_at'));
  const marcas = () => llamadas.filter((l) => l.clave === MARCAR_TURNO && 'push_confirmacion_enviado_at' in (l.cuerpo ?? {}));

  it('sin el plazo configurado no se pide la confirmación a nadie', async () => {
    prepararBase({ minutos: null });
    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, new Date('2026-03-01T08:00:00Z'));
    assert.equal(lectura(), undefined);
    assert.equal(marcas().length, 0);
  });

  it('busca sólo los turnos de guardia programados, con Asistente, sin aviso, sin confirmar y sin llegada', async () => {
    prepararBase();
    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, new Date('2026-03-01T08:00:00Z'));

    const filtros = lectura().filtros;
    assert.equal(filtros.get('push_confirmacion_enviado_at'), 'is.null');
    assert.equal(filtros.get('asistencia_confirmada_at'), 'is.null');
    assert.equal(filtros.get('checkin_at'), 'is.null');
    assert.equal(filtros.get('estado'), 'eq.programada');
    assert.equal(filtros.get('asistente_id'), 'not.is.null');
    assert.equal(filtros.get('prestadora_id'), `eq.${PRESTADORA}`);
  });

  it('sale cuando falta el doble del plazo, y deja la marca para el mismo Asistente', async () => {
    // A las 07:00 de Argentina faltan 60 minutos: con 120 de plazo, el doble (240) ya pasó.
    prepararBase();
    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, new Date('2026-03-01T10:00:00Z'));

    assert.equal(marcas().length, 1);
    const [marca] = marcas();
    assert.equal(marca.filtros.get('id'), `eq.${porConfirmar.id}`);
    assert.equal(marca.filtros.get('asistente_id'), `eq.${porConfirmar.asistente_id}`);
    assert.equal(marca.filtros.get('prestadora_id'), `eq.${PRESTADORA}`);
    for (const llamada of llamadas) {
      assert.equal(llamada.credencial?.role, 'trabajo_sin_persona', `${llamada.clave} fue con otra credencial`);
      assert.equal(llamada.credencial.prestadora_id, PRESTADORA, `${llamada.clave} fue fuera de la Prestadora`);
    }
  });

  it('antes del doble del plazo no sale', async () => {
    // A las 03:59 de Argentina faltan 241 minutos: con 120 de plazo, todavía no.
    prepararBase();
    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, new Date('2026-03-01T06:59:00Z'));
    assert.ok(lectura(), 'no buscó los turnos de guardia por confirmar');
    assert.equal(marcas().length, 0);
  });

  it('respeta el plazo de cada Prestadora', async () => {
    // A las 03:00 de Argentina faltan 300 minutos: con 120 no sale; con 180 sí, porque el doble es 360.
    prepararBase({ minutos: 120 });
    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, new Date('2026-03-01T06:00:00Z'));
    assert.equal(marcas().length, 0);

    llamadas = [];
    prepararBase({ minutos: 180 });
    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, new Date('2026-03-01T06:00:00Z'));
    assert.equal(marcas().length, 1);
  });

  it('pasada la hora de inicio no sale', async () => {
    prepararBase();
    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, new Date('2026-03-01T11:00:00Z'));
    assert.equal(marcas().length, 0);
  });

  it('no sale a quien ya salió hacia la casa del Paciente', async () => {
    prepararBase({ turno_guardia: { ...porConfirmar, salida_checkin_at: '2026-03-01T09:50:00Z' } });
    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, new Date('2026-03-01T10:00:00Z'));
    assert.equal(marcas().length, 0);
  });

  it('no sale al Asistente de licencia, y no deja la marca', async () => {
    prepararBase();
    respuestas.set(AUSENCIAS, [{ asistente_id: porConfirmar.asistente_id, fecha_inicio: '2026-02-20', fecha_fin: null }]);
    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, new Date('2026-03-01T10:00:00Z'));
    assert.ok(llamadas.some((l) => l.clave === AUSENCIAS), 'no miró las licencias');
    assert.equal(marcas().length, 0);
  });

  it('si no puede leer el plazo, no manda nada y lo anota', async () => {
    prepararBase();
    respuestas.delete(CONFIGURACION);
    await revisarLosRecordatoriosDeUnaPrestadora(PRESTADORA, new Date('2026-03-01T10:00:00Z'));
    assert.equal(lectura(), undefined);
    assert.equal(marcas().length, 0);
    assert.equal(anotados.length, 1);
  });
});

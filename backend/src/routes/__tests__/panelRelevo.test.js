/**
 * La convocatoria de relevos desde el Panel: ver la lista, convocar, descartar y elegir.
 *
 *   npm test --prefix backend
 *
 * Con el router de verdad contra una base de mentira. QUÉ PROTEGEN ESTOS CASOS:
 *
 *   1. QUE UN IDENTIFICADOR MAL FORMADO LLEGUE A LA BASE.
 *   2. QUE ACTÚE QUIEN NO PUEDE: un Coordinador que no coordina ese Servicio, o cualquiera mientras
 *      otra persona tomó la alarma.
 *   3. QUE SE CONVOQUE AL TITULAR, o a alguien que no es del Padrón.
 *   4. QUE EL TURNO DE GUARDIA VAYA A QUIEN NO DIJO QUE SÍ, o a quien se le descartó la respuesta.
 *   5. QUE SE ACTÚE SOBRE UN PEDIDO YA RESUELTO.
 *   6. QUE LA LECTURA DE LA LISTA ESCRIBA ALGO, o le escriba a alguien.
 *   7. QUE EL TEXTO CRUDO DE LA BASE LE LLEGUE A LA PANTALLA.
 *   8. QUE LA ELECCIÓN QUEDE A MEDIAS: el turno de guardia con el relevo y el pedido abierto, o al
 *      revés. Por eso va en un solo pedido a la base, y un aviso que falla después no la deshace.
 *   9. QUE EL TITULAR QUE SE DEMORA —su turno de guardia sigue programado— no se pueda reemplazar.
 *  10. QUE AL CONVOCAR A ALGUIEN NUEVO quede puesta la marca de «la lista terminó sin nadie».
 *
 * Los datos son inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const PRESTADORA = '11111111-1111-4111-8111-111111111111';
const QUIEN_LLAMA = '22222222-2222-4222-8222-222222222222';
const OTRA_PERSONA = '22222222-2222-4222-8222-22222222222f';
const INCIDENTE = '33333333-3333-4333-8333-333333333333';
const TURNO_GUARDIA = '44444444-4444-4444-8444-444444444444';
const SERVICIO = '55555555-5555-4555-8555-555555555555';
const TITULAR = '66666666-6666-4666-8666-666666666666';
const RELEVO = '77777777-7777-4777-8777-777777777777';
const OTRO = '77777777-7777-4777-8777-77777777777f';
const CONSULTA_DEL_RELEVO = '88888888-8888-4888-8888-888888888888';

const TEXTO_CRUDO = 'relation "interno.algo" violates constraint secreta';

let llamadas = [];
let rolDeQuienLlama;
let incidente;
let consultas;
let tomas;
let coordinaElServicio;
let fallaLaReasignacion;
let estadoDelTurno;
let fallanLosAvisos;
let eligioYa;
let funciones;
let decision;
let falloDeLaDecision;
let textoDelRechazo;
let modalidadDelTurno;
let documentosFaltantes;
let fallanLosDocumentos;

function leerCredencial(autorizacion) {
  try {
    return JSON.parse(Buffer.from(autorizacion.replace('Bearer ', '').split('.')[1], 'base64url').toString());
  } catch {
    return null;
  }
}

/** Filtra de verdad por los `eq` y los `is` de la dirección. */
function filtrar(url, filas) {
  return filas.filter((fila) =>
    [...url.searchParams.entries()].every(([campo, condicion]) => {
      if (!Object.hasOwn(fila, campo)) return true;
      if (condicion === 'is.null') return fila[campo] === null || fila[campo] === undefined;
      if (condicion.startsWith('eq.')) return String(fila[campo]) === condicion.slice(3);
      return true;
    })
  );
}

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const url = new URL(req.url, 'http://interno');
    const clave = `${req.method} ${url.pathname}`;
    const credencial = leerCredencial(req.headers.authorization ?? '');
    const cuerpo = crudo ? JSON.parse(crudo) : null;
    llamadas.push({ clave, url, cuerpo, credencial });
    // Después de la elección, todo lo demás —los avisos— falla, si la prueba lo pide.
    if (fallanLosAvisos && eligioYa) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ message: TEXTO_CRUDO }));
    }
    const unoSolo = (req.headers.accept || '').includes('vnd.pgrst.object+json');
    const responder = (estado, valor) => {
      res.writeHead(estado, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(unoSolo && Array.isArray(valor) ? (valor[0] ?? null) : valor));
    };

    if (clave === 'GET /auth/v1/user') return responder(200, { id: QUIEN_LLAMA, aud: 'authenticated' });
    if (clave === 'GET /rest/v1/usuarios') {
      return responder(200, [{ id: QUIEN_LLAMA, rol: rolDeQuienLlama, prestadora_id: PRESTADORA, desactivada_en: null }]);
    }
    if (clave === 'GET /rest/v1/prestadoras') return responder(200, [{ id: PRESTADORA }]);
    if (clave === 'POST /rest/v1/rpc/tiene_permiso_la_sesion') return responder(200, true);
    if (clave === 'POST /rest/v1/rpc/funciones_habilitadas') return responder(200, funciones);
    if (clave === 'GET /rest/v1/incidentes_relevo') return responder(200, filtrar(url, [incidente]));
    if (clave === 'PATCH /rest/v1/incidentes_relevo') {
      return responder(200, filtrar(url, [incidente]).map((i) => ({ id: i.id })));
    }
    if (clave === 'GET /rest/v1/turnos_guardia') {
      return responder(200, filtrar(url, [{
        id: TURNO_GUARDIA, prestadora_id: PRESTADORA, asistente_id: TITULAR, paciente_id: null, servicio_id: SERVICIO,
        estado: estadoDelTurno, checkin_at: null, fecha: '2026-09-15', hora_inicio: '22:00', hora_fin: '06:00',
        dias_hasta_el_fin: 1, canal_modalidad: modalidadDelTurno,
      }]));
    }
    if (clave === 'GET /rest/v1/alarmas_tomadas') return responder(200, tomas);
    if (clave === 'POST /rest/v1/rpc/servicios_que_coordino') return responder(200, coordinaElServicio ? [SERVICIO] : []);
    if (clave === 'GET /rest/v1/consultas_de_relevo') return responder(200, filtrar(url, consultas));
    if (clave === 'POST /rest/v1/consultas_de_relevo') {
      const nuevas = (Array.isArray(cuerpo) ? cuerpo : [cuerpo])
        .filter((f) => !consultas.some((c) => c.asistente_id === f.asistente_id));
      return responder(201, nuevas.map((f) => ({ id: f.id, asistente_id: f.asistente_id })));
    }
    if (clave === 'PATCH /rest/v1/consultas_de_relevo') {
      const filas = filtrar(url, consultas).filter((c) => url.searchParams.get('respuesta') !== 'eq.disponible' || c.respuesta === 'disponible');
      return responder(200, filas.map((c) => ({ id: c.id, asistente_id: c.asistente_id })));
    }
    if (clave === 'POST /rest/v1/rpc/documentos_que_bloquean_a_los_asistentes') {
      if (fallanLosDocumentos) return responder(400, { message: TEXTO_CRUDO });
      return responder(200, documentosFaltantes);
    }
    if (clave === 'GET /rest/v1/asistentes') {
      return responder(200, [
        { id: RELEVO, prestadora_id: PRESTADORA, nombre: 'Relevo Inventado', estado: 'activo', cuenta_desactivada: false, canales: ['directa'] },
        { id: TITULAR, prestadora_id: PRESTADORA, nombre: 'Titular Inventado', estado: 'activo', cuenta_desactivada: false },
      ]);
    }
    // La elección hace en la base lo que haría la función: sólo con quien dijo que sí y sin descartar.
    if (clave === 'POST /rest/v1/rpc/elegir_el_relevo') {
      if (fallaLaReasignacion) return responder(400, { message: textoDelRechazo });
      if (!cuerpo.p_mantener_titular) {
        const dijoQueSi = consultas.some((c) => c.asistente_id === cuerpo.p_asistente
          && c.respuesta === 'disponible' && c.descartada_at === null);
        if (!dijoQueSi) return responder(400, { message: 'relevo_sin_respuesta_disponible', code: '23514' });
      }
      eligioYa = true;
      return responder(200, TITULAR);
    }
    // Quién se queda cuando el titular llegó con el reemplazo ya elegido.
    if (clave === 'POST /rest/v1/rpc/decidir_quien_se_queda') {
      if (falloDeLaDecision) return responder(400, { message: falloDeLaDecision });
      return responder(200, decision(cuerpo));
    }
    // Lo que la prueba no preparó: leer devuelve nada, y escribir falla, para que se note.
    if (req.method === 'GET') return responder(200, []);
    return responder(400, { message: `la prueba no preparó respuesta para ${clave}` });
  });
});

// Esta prueba contesta `funciones_habilitadas` desde su propia base, y no la de `entradaDePrueba.js`.
globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;
prepararCredencialDePrueba();

const { default: express } = await import('express');
await import('express-async-errors');
const { panelRelevoRouter } = await import('../panelRelevo.js');

const app = express();
app.use(express.json());
app.use('/api/panel/relevo', panelRelevoRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const RAIZ = `http://127.0.0.1:${backend.address().port}/api/panel/relevo`;

after(() => {
  backend.close();
  baseFalsa.close();
});

beforeEach(() => {
  llamadas = [];
  rolDeQuienLlama = 'admin_prestadora';
  coordinaElServicio = false;
  fallaLaReasignacion = false;
  textoDelRechazo = TEXTO_CRUDO;
  modalidadDelTurno = null;
  documentosFaltantes = [];
  fallanLosDocumentos = false;
  estadoDelTurno = 'ausente';
  fallanLosAvisos = false;
  eligioYa = false;
  funciones = { [claveDeFuncion('directa.habilitado')]: true, [claveDeFuncion('directa.relevo_automatico')]: true };
  tomas = [];
  falloDeLaDecision = null;
  decision = (cuerpo) => (cuerpo.p_se_queda === 'reemplazo'
    ? { se_queda: 'reemplazo', turno_guardia_id: TURNO_GUARDIA }
    : { se_queda: 'titular', reemplazo_cancelado: true, turno_guardia_id: TURNO_GUARDIA });
  incidente = {
    id: INCIDENTE, prestadora_id: PRESTADORA, turno_guardia_entrante_id: TURNO_GUARDIA,
    iniciado_at: '2026-09-15T21:50:00Z', resuelto_at: null, convocatoria_sin_nadie_at: null,
  };
  consultas = [
    {
      id: CONSULTA_DEL_RELEVO, prestadora_id: PRESTADORA, incidente_id: INCIDENTE, asistente_id: RELEVO, rol: 'suplente',
      origen: 'coordinador', respuesta: 'disponible', minutos_que_indica: 20, descartada_at: null,
    },
  ];
});

async function pedir(metodo, ruta, cuerpo) {
  const respuesta = await fetch(`${RAIZ}${ruta}`, {
    method: metodo,
    headers: { Authorization: sesionDePrueba(QUIEN_LLAMA), 'Content-Type': 'application/json' },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

const tocadas = (clave) => llamadas.filter((l) => l.clave === clave);
const elecciones = () => tocadas('POST /rest/v1/rpc/elegir_el_relevo');
const reasignaciones = () => elecciones().filter((l) => !l.cuerpo?.p_mantener_titular);
const escriturasSueltas = () => [
  ...tocadas('POST /rest/v1/rpc/reasignar_turno_guardia_por_emergencia'),
  ...tocadas('PATCH /rest/v1/incidentes_relevo'),
  ...tocadas('PATCH /rest/v1/turnos_guardia'),
];

describe('identificadores mal formados', () => {
  for (const [nombre, metodo, ruta, cuerpo] of [
    ['ver', 'GET', '/no-es-un-id'],
    ['convocar', 'POST', '/no-es-un-id/convocar', { asistenteIds: [RELEVO] }],
    ['descartar', 'POST', `/${INCIDENTE}/consultas/no-es-un-id/descartar`],
    ['elegir', 'POST', '/no-es-un-id/elegir', { asistenteId: RELEVO }],
  ]) {
    it(`${nombre}: no llega a la base`, async () => {
      const { estado, cuerpo: devuelto } = await pedir(metodo, ruta, cuerpo);
      assert.equal(estado, 404);
      assert.equal(devuelto.motivo, 'no_encontrado');
      assert.equal(tocadas('GET /rest/v1/incidentes_relevo').length, 0);
    });
  }

  it('convocar sin nadie, o con un Asistente mal formado, no llega a la base', async () => {
    assert.equal((await pedir('POST', `/${INCIDENTE}/convocar`, { asistenteIds: [] })).cuerpo.motivo, 'faltan_datos');
    assert.equal((await pedir('POST', `/${INCIDENTE}/convocar`, { asistenteIds: ['x'] })).cuerpo.motivo, 'dato_invalido');
    assert.equal(tocadas('GET /rest/v1/incidentes_relevo').length, 0);
  });

  it('elegir sin relevo, o con uno mal formado, no llega a la base', async () => {
    assert.equal((await pedir('POST', `/${INCIDENTE}/elegir`, {})).cuerpo.motivo, 'faltan_datos');
    assert.equal((await pedir('POST', `/${INCIDENTE}/elegir`, { asistenteId: 'x' })).cuerpo.motivo, 'dato_invalido');
    assert.equal(tocadas('GET /rest/v1/incidentes_relevo').length, 0);
  });
});

describe('ver la convocatoria de un pedido', () => {
  it('trae candidatos, consultas y el estado de la automática, sin escribir ni avisar', async () => {
    const { estado, cuerpo } = await pedir('GET', `/${INCIDENTE}`);
    assert.equal(estado, 200);
    assert.ok(Array.isArray(cuerpo.candidatos));
    assert.deepEqual(cuerpo.consultas.map((c) => c.id), [CONSULTA_DEL_RELEVO]);
    assert.equal(cuerpo.automatica.activa, false);
    assert.ok(cuerpo.candidatos.some((c) => c.asistenteId === RELEVO), 'el consultado se nombra aunque no esté en la lista');
    assert.ok(!llamadas.some((l) => ['POST', 'PATCH', 'DELETE'].includes(l.clave.split(' ')[0]) && !l.clave.includes('/rpc/')));
  });

  it('un pedido de otra Prestadora, o que no existe, no se encuentra', async () => {
    incidente = { ...incidente, prestadora_id: '99999999-9999-4999-8999-999999999999' };
    const { estado, cuerpo } = await pedir('GET', `/${INCIDENTE}`);
    assert.equal(estado, 404);
    assert.equal(cuerpo.motivo, 'no_encontrado');
  });
});

describe('quién puede actuar', () => {
  it('un Coordinador que no coordina el Servicio no convoca, no descarta y no elige', async () => {
    rolDeQuienLlama = 'coordinador';
    for (const [ruta, cuerpo] of [
      [`/${INCIDENTE}/convocar`, { asistenteIds: [OTRO] }],
      [`/${INCIDENTE}/consultas/${CONSULTA_DEL_RELEVO}/descartar`, undefined],
      [`/${INCIDENTE}/elegir`, { asistenteId: RELEVO }],
    ]) {
      const { estado, cuerpo: devuelto } = await pedir('POST', ruta, cuerpo);
      assert.equal(estado, 403, ruta);
      assert.equal(devuelto.motivo, 'sin_permiso', ruta);
    }
    assert.equal(tocadas('PATCH /rest/v1/consultas_de_relevo').length, 0);
    assert.equal(reasignaciones().length, 0);
  });

  it('con la alarma tomada por otra persona, ni la administración actúa', async () => {
    const ahora = Date.now();
    tomas = [{
      referencia_id: INCIDENTE, tomada_por: OTRA_PERSONA, tomada_at: new Date(ahora - 60000).toISOString(),
      vence_at: new Date(ahora + 10 * 60000).toISOString(), soltada_at: null,
    }];
    const { cuerpo } = await pedir('POST', `/${INCIDENTE}/elegir`, { asistenteId: RELEVO });
    assert.equal(cuerpo.motivo, 'alarma_tomada_por_otra_persona');
    assert.equal(reasignaciones().length, 0);
  });

  it('sobre un pedido ya resuelto no se actúa', async () => {
    incidente = { ...incidente, resuelto_at: '2026-09-15T22:10:00Z' };
    for (const [ruta, cuerpo] of [
      [`/${INCIDENTE}/convocar`, { asistenteIds: [OTRO] }],
      [`/${INCIDENTE}/consultas/${CONSULTA_DEL_RELEVO}/descartar`, undefined],
      [`/${INCIDENTE}/elegir`, { titular: true }],
    ]) {
      const { estado, cuerpo: devuelto } = await pedir('POST', ruta, cuerpo);
      assert.equal(estado, 409, ruta);
      assert.equal(devuelto.motivo, 'ya_resuelta', ruta);
    }
  });
});

describe('convocar', () => {
  it('al titular no se lo convoca como relevo', async () => {
    const { cuerpo } = await pedir('POST', `/${INCIDENTE}/convocar`, { asistenteIds: [TITULAR] });
    assert.equal(cuerpo.motivo, 'dato_invalido');
    assert.equal(tocadas('POST /rest/v1/consultas_de_relevo').length, 0);
  });

  it('a quien no es del Padrón no se lo convoca', async () => {
    const { cuerpo } = await pedir('POST', `/${INCIDENTE}/convocar`, { asistenteIds: [OTRO] });
    assert.equal(cuerpo.motivo, 'dato_invalido');
    assert.equal(tocadas('POST /rest/v1/consultas_de_relevo').length, 0);
  });
});

describe('descartar una respuesta', () => {
  it('sólo una que dijo que sí, de este pedido y sin descartar', async () => {
    consultas[0].respuesta = 'no_disponible';
    const { estado, cuerpo } = await pedir('POST', `/${INCIDENTE}/consultas/${CONSULTA_DEL_RELEVO}/descartar`);
    assert.equal(estado, 404);
    assert.equal(cuerpo.motivo, 'no_encontrado');
    const [escrita] = tocadas('PATCH /rest/v1/consultas_de_relevo');
    assert.equal(escrita.url.searchParams.get('incidente_id'), `eq.${INCIDENTE}`);
    assert.equal(escrita.url.searchParams.get('respuesta'), 'eq.disponible');
    assert.equal(escrita.url.searchParams.get('descartada_at'), 'is.null');
    assert.equal(escrita.credencial?.role, 'trabajo_sin_persona');
  });

  it('queda descartada por quien la descartó', async () => {
    await pedir('POST', `/${INCIDENTE}/consultas/${CONSULTA_DEL_RELEVO}/descartar`);
    const [escrita] = tocadas('PATCH /rest/v1/consultas_de_relevo');
    assert.equal(escrita.cuerpo.descartada_por, QUIEN_LLAMA);
    assert.ok(escrita.cuerpo.descartada_at);
  });
});

describe('elegir a quién queda el turno de guardia', () => {
  // Quién dijo que sí lo decide la base adentro de la elección: si no, no hay elección.
  it('a quien no dijo que sí no se le da', async () => {
    const { cuerpo } = await pedir('POST', `/${INCIDENTE}/elegir`, { asistenteId: OTRO });
    assert.equal(cuerpo.motivo, 'dato_invalido');
    assert.equal(escriturasSueltas().length, 0);
  });

  it('a quien se le descartó la respuesta no se le da', async () => {
    consultas[0].descartada_at = '2026-09-15T22:00:00Z';
    const { cuerpo } = await pedir('POST', `/${INCIDENTE}/elegir`, { asistenteId: RELEVO });
    assert.equal(cuerpo.motivo, 'dato_invalido');
    assert.equal(escriturasSueltas().length, 0);
  });

  it('al relevo que dijo que sí: una sola operación de la base, con la sesión de quien elige', async () => {
    const { estado } = await pedir('POST', `/${INCIDENTE}/elegir`, { asistenteId: RELEVO });
    assert.equal(estado, 200);
    assert.equal(elecciones().length, 1);
    const [eleccion] = elecciones();
    assert.equal(eleccion.cuerpo.p_incidente, INCIDENTE);
    assert.equal(eleccion.cuerpo.p_asistente, RELEVO);
    assert.ok(eleccion.cuerpo.p_motivo);
    assert.notEqual(eleccion.credencial?.role, 'trabajo_sin_persona');
    assert.equal(escriturasSueltas().length, 0);
  });

  it('con el titular demorado —el turno de guardia sigue programado— el relevo se elige igual', async () => {
    estadoDelTurno = 'programada';
    const { estado } = await pedir('POST', `/${INCIDENTE}/elegir`, { asistenteId: RELEVO });
    assert.equal(estado, 200);
    assert.equal(reasignaciones().length, 1);
    assert.equal(escriturasSueltas().length, 0);
  });

  it('si los avisos fallan después de elegir, la elección queda hecha y se contesta bien', async () => {
    fallanLosAvisos = true;
    const { estado, cuerpo } = await pedir('POST', `/${INCIDENTE}/elegir`, { asistenteId: RELEVO });
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, { ok: true });
    assert.ok(llamadas.indexOf(elecciones()[0]) < llamadas.length - 1, 'después de elegir se intentaron los avisos');
  });

  it('si los avisos fallan después de mantener al titular, también se contesta bien', async () => {
    fallanLosAvisos = true;
    const { estado } = await pedir('POST', `/${INCIDENTE}/elegir`, { titular: true });
    assert.equal(estado, 200);
  });

  it('si la base rechaza la elección, la pantalla no recibe el texto crudo y no se escribe nada más', async () => {
    fallaLaReasignacion = true;
    const { estado, cuerpo } = await pedir('POST', `/${INCIDENTE}/elegir`, { asistenteId: RELEVO });
    assert.ok(estado >= 400);
    assert.ok(!JSON.stringify(cuerpo).includes('interno.algo'));
    assert.equal(escriturasSueltas().length, 0);
  });

  for (const [texto, motivo] of [
    ['modalidad_bloquea:intermediacion:', 'modalidad_bloquea'],
    ['tarea_prohibida_bloquea:', 'tarea_prohibida_bloquea'],
  ]) {
    it(`el rechazo de la base por ${motivo} llega con su motivo`, async () => {
      fallaLaReasignacion = true;
      textoDelRechazo = texto;
      const { estado, cuerpo } = await pedir('POST', `/${INCIDENTE}/elegir`, { asistenteId: RELEVO });
      assert.equal(estado, 409);
      assert.equal(cuerpo.motivo, motivo);
    });
  }

  it('al titular: el pedido se cierra con el titular en la misma operación, sin reasignar', async () => {
    const { estado } = await pedir('POST', `/${INCIDENTE}/elegir`, { titular: true });
    assert.equal(estado, 200);
    assert.equal(reasignaciones().length, 0);
    const [eleccion] = elecciones();
    assert.equal(eleccion.cuerpo.p_mantener_titular, true);
    assert.equal(escriturasSueltas().length, 0);
  });
});

describe('a quien la base no dejaría elegir', () => {
  beforeEach(() => {
    consultas = [];
  });

  it('la lista dice quién está bloqueado', async () => {
    modalidadDelTurno = 'intermediacion';
    const { cuerpo } = await pedir('GET', `/${INCIDENTE}`);
    const relevo = cuerpo.candidatos.find((c) => c.asistenteId === RELEVO);
    assert.equal(relevo.bloqueado, true);
    assert.equal(relevo.desaconsejado, false);
  });

  it('por la modalidad: no se lo consulta y se dice por qué', async () => {
    modalidadDelTurno = 'intermediacion';
    const { estado, cuerpo } = await pedir('POST', `/${INCIDENTE}/convocar`, { asistenteIds: [RELEVO] });
    assert.equal(estado, 409);
    assert.equal(cuerpo.motivo, 'modalidad_bloquea');
    assert.deepEqual(cuerpo.motivos.map((m) => m.asistenteId), [RELEVO]);
    assert.ok(cuerpo.motivos[0].enContra.length > 0);
    assert.equal(tocadas('POST /rest/v1/consultas_de_relevo').length, 0);
  });

  it('por los documentos: no se lo consulta y se nombran', async () => {
    documentosFaltantes = [{ asistente_id: RELEVO, documentos: ['Constancia Inventada'] }];
    const { estado, cuerpo } = await pedir('POST', `/${INCIDENTE}/convocar`, { asistenteIds: [RELEVO] });
    assert.ok(estado >= 400 && estado < 500);
    assert.equal(cuerpo.motivo, 'documentos_bloquean');
    assert.deepEqual(cuerpo.documentos, ['Constancia Inventada']);
    assert.equal(tocadas('POST /rest/v1/consultas_de_relevo').length, 0);
  });

  it('si los documentos no se pueden leer, no se consulta a nadie', async () => {
    fallanLosDocumentos = true;
    const { estado } = await pedir('POST', `/${INCIDENTE}/convocar`, { asistenteIds: [RELEVO] });
    assert.ok(estado >= 500);
    assert.equal(tocadas('POST /rest/v1/consultas_de_relevo').length, 0);
  });
});

describe('convocar a alguien nuevo', () => {
  it('borra la marca de «la lista terminó sin nadie»', async () => {
    incidente = { ...incidente, convocatoria_sin_nadie_at: '2026-09-15T22:05:00Z' };
    consultas = [];
    const { estado } = await pedir('POST', `/${INCIDENTE}/convocar`, { asistenteIds: [RELEVO] });
    assert.equal(estado, 200);
    const marcas = tocadas('PATCH /rest/v1/incidentes_relevo').filter((l) => Object.hasOwn(l.cuerpo ?? {}, 'convocatoria_sin_nadie_at'));
    assert.equal(marcas.length, 1);
    assert.equal(marcas[0].cuerpo.convocatoria_sin_nadie_at, null);
    assert.equal(marcas[0].url.searchParams.get('id'), `eq.${INCIDENTE}`);
    assert.equal(marcas[0].url.searchParams.get('resuelto_at'), 'is.null');
  });

  it('si no quedó nadie nuevo a quien preguntar, la marca no se toca', async () => {
    incidente = { ...incidente, convocatoria_sin_nadie_at: '2026-09-15T22:05:00Z' };
    await pedir('POST', `/${INCIDENTE}/convocar`, { asistenteIds: [RELEVO] });
    assert.equal(tocadas('PATCH /rest/v1/incidentes_relevo').length, 0);
  });
});

describe('la función contratada', () => {
  it('sin la prestación directa, ninguna ruta llega al pedido de relevo', async () => {
    funciones = {};
    for (const [metodo, ruta, cuerpo] of [
      ['GET', `/${INCIDENTE}`],
      ['POST', `/${INCIDENTE}/convocar`, { asistenteIds: [RELEVO] }],
      ['POST', `/${INCIDENTE}/consultas/${CONSULTA_DEL_RELEVO}/descartar`],
      ['POST', `/${INCIDENTE}/elegir`, { asistenteId: RELEVO }],
    ]) {
      const { estado, cuerpo: devuelto } = await pedir(metodo, ruta, cuerpo);
      assert.equal(estado, 403, ruta);
      assert.equal(devuelto.motivo, 'funcion_no_contratada', ruta);
    }
    assert.equal(tocadas('GET /rest/v1/incidentes_relevo').length, 0);
    assert.equal(elecciones().length, 0);
  });

  it('con el relevo automático apagado, convocar y descartar se niegan', async () => {
    funciones = { [claveDeFuncion('directa.habilitado')]: true };
    for (const [metodo, ruta, cuerpo] of [
      ['POST', `/${INCIDENTE}/convocar`, { asistenteIds: [RELEVO] }],
      ['POST', `/${INCIDENTE}/consultas/${CONSULTA_DEL_RELEVO}/descartar`],
    ]) {
      const { estado, cuerpo: devuelto } = await pedir(metodo, ruta, cuerpo);
      assert.equal(estado, 403, ruta);
      assert.equal(devuelto.motivo, 'funcion_no_contratada', ruta);
    }
  });

  it('con el relevo automático apagado, el Coordinador igual ve el pedido y lo resuelve', async () => {
    funciones = { [claveDeFuncion('directa.habilitado')]: true };
    const ver = await pedir('GET', `/${INCIDENTE}`);
    assert.equal(ver.estado, 200);
    const elegido = await pedir('POST', `/${INCIDENTE}/elegir`, { titular: true });
    assert.notEqual(elegido.estado, 403);
  });
});

describe('decidir quién se queda cuando el titular llegó tarde', () => {
  const titularQueLlego = () => ({
    ...incidente,
    resuelto_at: '2026-09-15T22:10:00Z',
    titular_asistente_id: TITULAR,
    elegido_asistente_id: RELEVO,
    titular_llego_at: '2026-09-15T22:30:00Z',
    titular_decision: null,
  });

  it('pasa la decisión a la base en un solo pedido y la devuelve', async () => {
    incidente = titularQueLlego();
    const { estado, cuerpo } = await pedir('POST', `/${INCIDENTE}/decidir`, { se_queda: 'reemplazo' });
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, { ok: true, se_queda: 'reemplazo' });
    const pedidas = tocadas('POST /rest/v1/rpc/decidir_quien_se_queda');
    assert.equal(pedidas.length, 1);
    assert.deepEqual(pedidas[0].cuerpo, { p_incidente: INCIDENTE, p_se_queda: 'reemplazo' });
    assert.equal(escriturasSueltas().length, 0);
  });

  it('con el turno de guardia partido, devuelve el turno nuevo del titular', async () => {
    incidente = titularQueLlego();
    const NUEVO = '99999999-9999-4999-8999-999999999999';
    decision = () => ({ se_queda: 'titular', reemplazo_cancelado: false, turno_guardia_id: TURNO_GUARDIA, turno_guardia_nuevo_id: NUEVO });
    const { estado, cuerpo } = await pedir('POST', `/${INCIDENTE}/decidir`, { se_queda: 'titular' });
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, { ok: true, se_queda: 'titular', reemplazo_cancelado: false, turno_guardia_nuevo_id: NUEVO });
  });

  it('un mensaje que no sale no deshace la decisión', async () => {
    incidente = titularQueLlego();
    fallanLosAvisos = true;
    eligioYa = false;
    decision = (cuerpo) => {
      eligioYa = true;
      return { se_queda: 'titular', reemplazo_cancelado: true, turno_guardia_id: TURNO_GUARDIA, p: cuerpo.p_se_queda };
    };
    const { estado, cuerpo } = await pedir('POST', `/${INCIDENTE}/decidir`, { se_queda: 'titular' });
    assert.equal(estado, 200);
    assert.equal(cuerpo.reemplazo_cancelado, true);
  });

  it('sin decisión, o con una que no es titular ni reemplazo, no llega a la base', async () => {
    incidente = titularQueLlego();
    const sinNada = await pedir('POST', `/${INCIDENTE}/decidir`, {});
    assert.equal(sinNada.estado, 400);
    assert.equal(sinNada.cuerpo.motivo, 'faltan_datos');
    const otra = await pedir('POST', `/${INCIDENTE}/decidir`, { se_queda: 'los_dos' });
    assert.equal(otra.estado, 400);
    assert.equal(otra.cuerpo.motivo, 'dato_invalido');
    assert.equal(tocadas('POST /rest/v1/rpc/decidir_quien_se_queda').length, 0);
  });

  it('si el titular no llegó, o ya se decidió, no hay nada que decidir', async () => {
    incidente = { ...titularQueLlego(), titular_llego_at: null };
    const sinLlegada = await pedir('POST', `/${INCIDENTE}/decidir`, { se_queda: 'titular' });
    assert.equal(sinLlegada.estado, 409);
    assert.equal(sinLlegada.cuerpo.motivo, 'ya_resuelta');
    incidente = { ...titularQueLlego(), titular_decision: 'reemplazo' };
    const decidida = await pedir('POST', `/${INCIDENTE}/decidir`, { se_queda: 'titular' });
    assert.equal(decidida.estado, 409);
    assert.equal(tocadas('POST /rest/v1/rpc/decidir_quien_se_queda').length, 0);
  });

  it('con la alarma tomada por otra persona, no decide', async () => {
    incidente = titularQueLlego();
    const ahora = Date.now();
    tomas = [{
      referencia_id: INCIDENTE, tomada_por: OTRA_PERSONA, tomada_at: new Date(ahora - 60000).toISOString(),
      vence_at: new Date(ahora + 10 * 60000).toISOString(), soltada_at: null,
    }];
    const { estado, cuerpo } = await pedir('POST', `/${INCIDENTE}/decidir`, { se_queda: 'titular' });
    assert.equal(estado, 409);
    assert.equal(cuerpo.motivo, 'alarma_tomada_por_otra_persona');
    assert.equal(tocadas('POST /rest/v1/rpc/decidir_quien_se_queda').length, 0);
  });

  it('el error de la base sale como motivo del catálogo, nunca crudo', async () => {
    incidente = titularQueLlego();
    for (const [crudo, motivo] of [
      ['turno_guardia_ya_terminado', 'turno_guardia_ya_cerrado'],
      ['relevo_ya_resuelto', 'ya_resuelta'],
      [TEXTO_CRUDO, null],
    ]) {
      falloDeLaDecision = crudo;
      const { cuerpo } = await pedir('POST', `/${INCIDENTE}/decidir`, { se_queda: 'titular' });
      if (motivo) assert.equal(cuerpo.motivo, motivo, crudo);
      assert.ok(!JSON.stringify(cuerpo).includes('interno.algo'), crudo);
    }
  });
});

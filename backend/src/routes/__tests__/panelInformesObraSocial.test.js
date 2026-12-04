/**
 * `GET /api/panel/informes-obra-social/preview` — armar el informe de un Paciente para su obra
 * social.
 *
 *   node --test backend/src/routes/__tests__/panelInformesObraSocial.test.js
 *
 * POR QUÉ EXISTE ESTA PRUEBA. La ruta (`../panelInformesObraSocial.js`) entra a la base con la
 * credencial de quien pide, sin filtrar por Prestadora: lo que separa una Prestadora de otra es la
 * protección por fila de la base. Lo que esta prueba sostiene es que ninguna consulta vuelva a la
 * llave maestra ni a un filtro escrito a mano, y que lo que la base esconde no aparezca.
 *
 * La base es de mentira y contesta por HTTP como la de verdad. Con la credencial de quien pide imita
 * las políticas: sólo lo de su Prestadora, sin Paciente pendiente de conformidad y, para quien
 * coordina, sin los turnos de guardia de otras zonas. Con la llave maestra no contesta nada. Con el sistema
 * roto —una consulta de vuelta con la llave maestra— el informe sale vacío y la prueba falla. Lo que
 * esta prueba no ve es la protección por fila en sí: la base de mentira no la tiene.
 *
 * Datos inventados, como manda CLAUDE.md §6.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';

import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';

// La base de mentira contesta qué funciones tiene encendidas la Prestadora: cada prueba las
// prende o las apaga en `funcionesEncendidas`.
globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;
const INFORMES = claveDeFuncion('directa.informes_para_obra_social');
let funcionesEncendidas;

const PRESTADORA = '11111111-1111-1111-1111-111111111111';
const OTRA_PRESTADORA = '99999999-9999-9999-9999-999999999999';
const USUARIO = '22222222-2222-2222-2222-222222222222';
const PACIENTE = '33333333-3333-3333-3333-333333333333';
const OBRA_SOCIAL = '44444444-4444-4444-4444-444444444444';
const TURNO_GUARDIA = '55555555-5555-5555-5555-555555555555';

/** La llave maestra, tal como la manda la conexión del backend. */
const LLAVE_MAESTRA = 'Bearer clave-de-mentira';

const respuestas = new Map();
let llamadas = [];
let rolDelUsuario = 'admin_prestadora';

const baseFalsa = createServer((req, res) => {
  req.on('data', () => {});
  req.on('end', () => {
    const ruta = new URL(req.url, 'http://interno').pathname;
    const clave = `${req.method} ${ruta}`;
    llamadas.push({ clave, url: decodeURIComponent(req.url), credencial: req.headers.authorization });

    const preparada = respuestas.get(clave);
    const valor = typeof preparada === 'function'
      ? preparada(req.headers.authorization, decodeURIComponent(req.url))
      : preparada ?? [];
    const unoSolo = (req.headers.accept || '').includes('vnd.pgrst.object+json');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(unoSolo && Array.isArray(valor) ? valor[0] ?? null : valor));
  });
});

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;

const { default: express } = await import('express');
await import('express-async-errors');
const { panelInformesObraSocialRouter } = await import('../panelInformesObraSocial.js');

const app = express();
app.use(express.json());
app.use('/api/panel/informes-obra-social', panelInformesObraSocialRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/panel/informes-obra-social`;

after(() => {
  backend.close();
  baseFalsa.close();
});

async function pedirVistaPrevia() {
  const parametros = new URLSearchParams({
    paciente_id: PACIENTE,
    tipo: 'resumen_mensual',
    periodo_desde: '2026-08-01',
    periodo_hasta: '2026-08-31',
  });
  const respuesta = await fetch(`${DIRECCION}/preview?${parametros}`, {
    headers: { Authorization: sesionDePrueba(USUARIO) },
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

/** Lo que la base le deja ver a quien pide: sólo lo de su Prestadora, y nada a la llave maestra. */
function deSuPrestadora(filas, credencial) {
  if (credencial === LLAVE_MAESTRA) return [];
  return filas.filter((fila) => fila.prestadora_id === PRESTADORA);
}

function prepararLaBase({ paciente = {}, turnoGuardia = {}, elecciones = [] } = {}) {
  const pacientes = [{
    id: PACIENTE, prestadora_id: PRESTADORA, persona: { nombre_visible: 'Paciente de prueba' }, obra_social_persona_id: OBRA_SOCIAL,
    numero_afiliado: 'A-0001', cliente_id: null, pendiente_conformidad: false, ...paciente,
  }];
  // `oculta_pendientes_de_conformidad`, restrictiva, para todos los roles.
  respuestas.set('GET /rest/v1/pacientes', (credencial) => deSuPrestadora(pacientes, credencial)
    .filter((p) => !p.pendiente_conformidad));

  const personas = [{ id: OBRA_SOCIAL, prestadora_id: PRESTADORA, nombre_visible: 'Obra social inventada' }];
  respuestas.set('GET /rest/v1/personas', (credencial) => deSuPrestadora(personas, credencial));

  const enLista = [{ turno_guardia_id: TURNO_GUARDIA, paciente_id: PACIENTE, prestadora_id: PRESTADORA }];
  respuestas.set('GET /rest/v1/turno_guardia_pacientes', (credencial) => deSuPrestadora(enLista, credencial));

  const turnos_guardia = [{
    id: TURNO_GUARDIA, prestadora_id: PRESTADORA, fecha: '2026-08-10', hora_inicio: '08:00', hora_fin: '16:00',
    dias_hasta_el_fin: 0, modalidad: 'diurna', estado: 'completada', asistente_id: null,
    checkin_at: '2026-08-10T11:00:00Z', checkout_at: '2026-08-10T19:00:00Z', ...turnoGuardia,
  }];
  respuestas.set('GET /rest/v1/elecciones_de_horas', (quien) =>
    deSuPrestadora(elecciones.map((e) => ({ prestadora_id: PRESTADORA, minutos_tolerancia: null, ...e })), quien));
  respuestas.set('GET /rest/v1/prestadoras', () => [{ zona_horaria: 'America/Argentina/Buenos_Aires' }]);
  // La política de zona: quien coordina en esta prueba no alcanza a ningún Asistente.
  respuestas.set('GET /rest/v1/turnos_guardia', (credencial) => (rolDelUsuario === 'coordinador'
    ? []
    : deSuPrestadora(turnos_guardia, credencial)));
}

beforeEach(() => {
  llamadas = [];
  rolDelUsuario = 'admin_prestadora';
  respuestas.clear();
  funcionesEncendidas = { [INFORMES]: true };
  respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => funcionesEncendidas);
  respuestas.set('GET /auth/v1/user', () => ({ id: USUARIO, aud: 'authenticated' }));
  respuestas.set('GET /rest/v1/usuarios', () => [{ rol: rolDelUsuario, prestadora_id: PRESTADORA }]);
  respuestas.set('POST /rest/v1/consultas_a_hce', () => []);
  respuestas.set('POST /rest/v1/registro_actividad', () => []);
});

describe('la vista previa del informe para la obra social', () => {
  it('sale con el nombre de la obra social y del Paciente, y con sus turnos', async () => {
    prepararLaBase();

    const { estado, cuerpo } = await pedirVistaPrevia();

    assert.equal(estado, 200, JSON.stringify(cuerpo));
    assert.equal(cuerpo.contenido.paciente.obra_social, 'Obra social inventada');
    // Y con el nombre del Paciente, que sale de sus datos.
    assert.equal(cuerpo.contenido.paciente.nombre, 'Paciente de prueba');
    assert.equal(cuerpo.contenido.turnos_guardia.length, 1);
    // La Prestadora del Paciente sirve para guardar el informe, no viaja en la vista previa.
    assert.equal(cuerpo.contenido.prestadora_id, undefined);
  });

  it('cada lectura va con la credencial de quien pide y sin filtrar por Prestadora', async () => {
    prepararLaBase();

    await pedirVistaPrevia();

    const tablas = ['pacientes', 'personas', 'turno_guardia_pacientes', 'turnos_guardia', 'elecciones_de_horas'];
    for (const tabla of tablas) {
      const lecturas = llamadas.filter((l) => l.clave === `GET /rest/v1/${tabla}`);
      assert.ok(lecturas.length > 0, `no se leyó ${tabla}`);
      for (const lectura of lecturas) {
        assert.equal(lectura.credencial, sesionDePrueba(USUARIO), `${tabla} no fue con la credencial de quien pide`);
        assert.ok(!lectura.url.includes('prestadora_id='), `${tabla}: el aislamiento lo hace la base: ${lectura.url}`);
      }
    }
  });

  it('quien coordina ve sólo los turnos de los Asistentes de su zona', async () => {
    rolDelUsuario = 'coordinador';
    prepararLaBase();

    const { estado, cuerpo } = await pedirVistaPrevia();

    assert.equal(estado, 200, JSON.stringify(cuerpo));
    assert.equal(cuerpo.contenido.turnos_guardia.length, 0);
  });

  it('el Paciente importado que espera conformidad no se encuentra, y no se anota ninguna consulta', async () => {
    prepararLaBase({ paciente: { pendiente_conformidad: true } });

    const { estado } = await pedirVistaPrevia();

    assert.notEqual(estado, 200);
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/consultas_a_hce'), false);
  });

  it('el Paciente de otra Prestadora no existe para ésta, y no se anota ninguna consulta', async () => {
    prepararLaBase({ paciente: { prestadora_id: OTRA_PRESTADORA } });

    const { estado } = await pedirVistaPrevia();

    assert.notEqual(estado, 200);
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/consultas_a_hce'), false);
  });

  it('quién vio el informe se anota con la credencial de quien pide', async () => {
    prepararLaBase();

    await pedirVistaPrevia();

    const anotaciones = llamadas.filter((l) => l.clave === 'POST /rest/v1/consultas_a_hce');
    assert.equal(anotaciones.length, 1);
    assert.notEqual(anotaciones[0].credencial, LLAVE_MAESTRA);
    assert.ok(anotaciones[0].credencial, 'la anotación salió sin credencial');
  });
});

describe('las horas que se le informan a la obra social', () => {
  // Programado de 8 a 16 en Buenos Aires, de 11 a 19 en hora universal. El Asistente llegó a las 10.
  const llegoTarde = { checkin_at: '2026-08-10T13:00:00Z', checkout_at: '2026-08-10T19:00:00Z' };
  const conOpcion = (opcion, rige_desde = '2026-01-01') => [{ que_se_elige: 'informe_obra_social', opcion, rige_desde }];

  it('sin ninguna elección se informan las horas cubiertas', async () => {
    prepararLaBase({ turnoGuardia: llegoTarde });
    const { estado, cuerpo } = await pedirVistaPrevia();
    assert.equal(estado, 200, JSON.stringify(cuerpo));
    assert.equal(cuerpo.contenido.turnos_guardia[0].horas_imputadas, 6);
    assert.equal(cuerpo.contenido.turnos_guardia[0].horas_no_cubiertas, 0);
  });

  it('con las programadas se informa el horario entero', async () => {
    prepararLaBase({ turnoGuardia: llegoTarde, elecciones: conOpcion('programadas') });
    const { cuerpo } = await pedirVistaPrevia();
    assert.equal(cuerpo.contenido.turnos_guardia[0].horas_imputadas, 8);
  });

  it('con las Horas no cubiertas aparte, van en su propio número y en el total', async () => {
    prepararLaBase({ turnoGuardia: llegoTarde, elecciones: conOpcion('programadas_con_no_cubiertas_aparte') });
    const { cuerpo } = await pedirVistaPrevia();
    assert.equal(cuerpo.contenido.turnos_guardia[0].horas_imputadas, 6);
    assert.equal(cuerpo.contenido.turnos_guardia[0].horas_no_cubiertas, 2);
    assert.deepEqual(cuerpo.contenido.totales_por_modalidad.diurna, { cantidad_turnos_guardia: 1, horas_totales: 6, horas_no_cubiertas: 2 });
  });

  it('una elección que empieza a regir después del turno de guardia no cambia el informe', async () => {
    prepararLaBase({ turnoGuardia: llegoTarde, elecciones: conOpcion('programadas', '2026-08-11') });
    const { cuerpo } = await pedirVistaPrevia();
    assert.equal(cuerpo.contenido.turnos_guardia[0].horas_imputadas, 6);
  });
});

describe('los informes para la obra social son una función contratada', () => {
  it('sin la función, la vista previa, el listado y emitir dan 403 sin leer nada del Paciente', async () => {
    prepararLaBase();
    funcionesEncendidas = { [claveDeFuncion('directa.facturacion')]: true };

    const vistaPrevia = await pedirVistaPrevia();
    const listado = await fetch(DIRECCION, { headers: { Authorization: sesionDePrueba(USUARIO) } });
    const emitir = await fetch(DIRECCION, {
      method: 'POST',
      headers: { Authorization: sesionDePrueba(USUARIO), 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });

    assert.equal(vistaPrevia.estado, 403);
    assert.equal(vistaPrevia.cuerpo.motivo, 'funcion_no_contratada');
    for (const [nombre, r] of [['listado', listado], ['emitir', emitir]]) {
      assert.equal(r.status, 403, nombre);
      assert.equal((await r.json()).motivo, 'funcion_no_contratada', nombre);
    }
    assert.equal(llamadas.filter((l) => l.clave === 'GET /rest/v1/pacientes').length, 0);
    assert.equal(llamadas.filter((l) => l.clave === 'GET /rest/v1/turnos_guardia').length, 0);
  });
});

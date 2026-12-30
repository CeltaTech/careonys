/**
 * Marcar un turno de guardia como ausente, por la puerta del backend.
 *
 *   npm test --prefix backend
 *
 * POR QUÉ EXISTE ESTA PRUEBA. Hasta el 2026-09-05 esta operación estaba escrita dos veces: el
 * backend la hacía para la detección automática y el Panel la hacía a mano contra la base. Eran
 * dos versiones de la misma decisión y daban distinto. Ahora hay una sola, y esta ruta es por
 * donde entra el botón del Panel.
 *
 * Se prueba el camino entero contra una base de mentira: se entra con un rol, se pide la ruta y
 * se mira qué terminó escribiendo el backend. Lo que se mira no es que conteste 200, sino **qué
 * turno de guardia quedó anotado como saliente en el incidente de relevo**, que es el dato por el que
 * existe la operación.
 */
import { strict as assert } from 'node:assert';
import { after, afterEach, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';

// Qué tiene contratado la Prestadora lo contesta la base de mentira de este archivo.
globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;

const PRESTADORA = '11111111-1111-1111-1111-111111111111';
const TURNO_GUARDIA_AJENA = '99999999-9999-9999-9999-999999999999';
const USUARIO = '22222222-2222-2222-2222-222222222222';
const TURNO_GUARDIA = '33333333-3333-3333-3333-333333333333';
const ASISTENTE = '44444444-4444-4444-4444-444444444444';
const ELLA = '55555555-5555-5555-5555-555555555555';
const EL = '66666666-6666-6666-6666-666666666666';

/** Qué contesta la base a cada `MÉTODO /ruta`. Cada prueba prepara lo suyo. */
const respuestas = new Map();
/** Todo lo que el backend le pidió a la base, con la dirección entera: los filtros van ahí. */
let llamadas = [];

let rolDelUsuario = 'coordinador';
/** Si la Prestadora tiene contratada la prestación directa. */
let directaEncendida = true;

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const ruta = new URL(req.url, 'http://interno').pathname;
    const clave = `${req.method} ${ruta}`;
    const cuerpo = crudo ? JSON.parse(crudo) : null;
    llamadas.push({ clave, url: req.url, cuerpo, credencial: req.headers.authorization });

    const preparada = respuestas.get(clave);
    const valor = typeof preparada === 'function' ? preparada({ cuerpo, url: req.url }) : preparada;
    if (valor === undefined) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: `la prueba no preparó respuesta para ${clave}` }));
      return;
    }

    // Un rechazo de la base: viaja como lo manda PostgREST, con su texto en `message`.
    if (valor?.rechazo) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: valor.rechazo }));
      return;
    }

    // `.single()` y `.maybeSingle()` piden una fila sola con este encabezado.
    const unoSolo = (req.headers.accept || '').includes('vnd.pgrst.object+json');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(unoSolo && Array.isArray(valor) ? valor[0] ?? null : valor));
  });
});

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;
prepararCredencialDePrueba();

// El import va después de dejar puestas las variables de entorno: la conexión a la base se arma
// en el momento en que se importa, y con la dirección que haya en ese instante.
const { default: express } = await import('express');
await import('express-async-errors');
const { panelTurnosGuardiaRouter, motivoDeLaAsignacion } = await import('../panelTurnosGuardia.js');

const app = express();
app.use(express.json());
app.use('/api/panel/turnos-guardia', panelTurnosGuardiaRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/panel/turnos-guardia`;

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

/** El turno de guardia que quedó vacío: sábado a la mañana, con Asistente asignado y todavía programado. */
const TURNO_GUARDIA_VACIA = {
  id: TURNO_GUARDIA,
  prestadora_id: PRESTADORA,
  paciente_id: ELLA,
  fecha: '2026-09-05',
  hora_inicio: '08:00',
  estado: 'programada',
  asistente_id: ASISTENTE,
};

/**
 * Lo que devuelve `turno_guardia_pacientes` según cuál de las dos consultas sea.
 *
 * Las dos caen en la misma tabla y se distinguen por lo que piden: una pregunta a quiénes cubre
 * el turno (`paciente_id`) y la otra busca los turnos de guardia candidatos (`turnos_guardia!inner(...)`).
 */
function turnoGuardiaPacientes({ pacientes = [ELLA], candidatas = [] }) {
  return ({ url }) => {
    const select = new URL(url, 'http://interno').searchParams.get('select') ?? '';
    if (select.startsWith('turnos_guardia')) return candidatas.map((g) => ({ turnos_guardia: g }));
    return pacientes.map((id) => ({ paciente_id: id }));
  };
}

function incidenteInsertado() {
  return llamadas.find((l) => l.clave === 'POST /rest/v1/incidentes_relevo')?.cuerpo;
}

beforeEach(() => {
  llamadas = [];
  rolDelUsuario = 'coordinador';
  directaEncendida = true;
  respuestas.clear();
  respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => ({ [claveDeFuncion('directa.habilitado')]: directaEncendida }));
  respuestas.set('GET /auth/v1/user', () => ({ id: USUARIO, aud: 'authenticated' }));
  respuestas.set('GET /rest/v1/usuarios', () => [{ rol: rolDelUsuario, prestadora_id: PRESTADORA }]);
  respuestas.set('GET /rest/v1/turnos_guardia', () => [TURNO_GUARDIA_VACIA]);
  respuestas.set('PATCH /rest/v1/turnos_guardia', () => [{ id: TURNO_GUARDIA }]);
  respuestas.set('POST /rest/v1/incidentes_relevo', () => []);
  respuestas.set('GET /rest/v1/incidentes_relevo', () => []);
  respuestas.set('GET /rest/v1/turno_guardia_pacientes', turnoGuardiaPacientes({}));
});

describe('marcar ausente', () => {
  it('es trabajo del Coordinador: la ausencia se marca y el incidente se abre', async () => {
    const { estado, cuerpo } = await pedir('POST', `/${TURNO_GUARDIA}/ausente`);
    assert.equal(estado, 200);
    assert.equal(cuerpo.ok, true);

    const cambio = llamadas.find((l) => l.clave === 'PATCH /rest/v1/turnos_guardia');
    assert.deepEqual(cambio.cuerpo, { estado: 'ausente' });

    const incidente = incidenteInsertado();
    assert.equal(incidente.prestadora_id, PRESTADORA);
    assert.equal(incidente.turno_guardia_entrante_id, TURNO_GUARDIA);
    assert.equal(incidente.nivel_actual, 1);
  });

  it('si el Asistente llegó en el mismo momento, no se pisa la llegada ni se abre pedido', async () => {
    respuestas.set('PATCH /rest/v1/turnos_guardia', () => []);
    const { estado, cuerpo } = await pedir('POST', `/${TURNO_GUARDIA}/ausente`);
    assert.equal(estado, 400);
    assert.equal(cuerpo.error, 'Solo un turno de guardia programado puede marcarse como ausente');
    const cambio = decodeURIComponent(llamadas.find((l) => l.clave === 'PATCH /rest/v1/turnos_guardia').url);
    assert.match(cambio, /estado=eq\.programada/);
    assert.match(cambio, /checkin_at=is\.null/);
    assert.equal(incidenteInsertado(), undefined);
  });

  // El turno de guardia se lee con la credencial de quien pide: la base decide si la alcanza. La ausencia y
  // el incidente se escriben con el trabajo de esa Prestadora, que no es ninguna de las dos.
  it('la guardia se lee con la credencial de quien pide y se marca con el trabajo de la Prestadora', async () => {
    await pedir('POST', `/${TURNO_GUARDIA}/ausente`);
    const lectura = llamadas.find((l) => l.clave === 'GET /rest/v1/turnos_guardia');
    assert.equal(lectura.credencial, credencialEnviada);
    const cambio = llamadas.find((l) => l.clave === 'PATCH /rest/v1/turnos_guardia');
    assert.notEqual(cambio.credencial, credencialEnviada);
    assert.notEqual(cambio.credencial, 'Bearer clave-de-mentira');
    assert.match(decodeURIComponent(cambio.url), new RegExp(`prestadora_id=eq\\.${PRESTADORA}`));
  });

  it('una guardia de otra Prestadora no se distingue de una que no existe', async () => {
    // La base contesta vacío porque la protección por fila la dejó afuera. Lo que se comprueba es
    // que el backend no cuenta la diferencia: es un 404 igual que el de un identificador inventado.
    respuestas.set('GET /rest/v1/turnos_guardia', () => []);
    const { estado, cuerpo } = await pedir('POST', `/${TURNO_GUARDIA_AJENA}/ausente`);
    assert.equal(estado, 404);
    assert.equal(llamadas.some((l) => l.clave === 'PATCH /rest/v1/turnos_guardia'), false);
    assert.equal(incidenteInsertado(), undefined);
    assert.doesNotMatch(cuerpo.error, /prestadora/i);
  });

  it('sin Asistente asignado no hay ausencia: nadie faltó', async () => {
    respuestas.set('GET /rest/v1/turnos_guardia', () => [{ ...TURNO_GUARDIA_VACIA, asistente_id: null }]);
    const { estado } = await pedir('POST', `/${TURNO_GUARDIA}/ausente`);
    assert.equal(estado, 400);
    assert.equal(llamadas.some((l) => l.clave === 'PATCH /rest/v1/turnos_guardia'), false);
    assert.equal(incidenteInsertado(), undefined);
  });

  it('una guardia ya completada no se marca ausente', async () => {
    respuestas.set('GET /rest/v1/turnos_guardia', () => [{ ...TURNO_GUARDIA_VACIA, estado: 'completada' }]);
    const { estado } = await pedir('POST', `/${TURNO_GUARDIA}/ausente`);
    assert.equal(estado, 400);
    assert.equal(llamadas.some((l) => l.clave === 'PATCH /rest/v1/turnos_guardia'), false);
  });

  it('sin sesión no se llega', async () => {
    const respuesta = await fetch(`${DIRECCION}/${TURNO_GUARDIA}/ausente`, { method: 'POST' });
    assert.equal(respuesta.status, 401);
  });
});

describe('quién se quedó esperando el relevo', () => {
  it('la guardia de noche que empezó el día anterior', async () => {
    respuestas.set(
      'GET /rest/v1/turno_guardia_pacientes',
      turnoGuardiaPacientes({
        candidatas: [{ id: 'noche-anterior', fecha: '2026-09-04', hora_inicio: '22:00', hora_fin: '06:00' }],
      })
    );
    await pedir('POST', `/${TURNO_GUARDIA}/ausente`);
    assert.equal(incidenteInsertado().turno_guardia_saliente_id, 'noche-anterior');
  });

  // La misma prueba que en `utils/__tests__/marcarAusente.test.js`, pero por el camino entero:
  // acá se comprueba además que la consulta pida los DOS días. Filtrando por uno solo, la
  // turno de guardia de noche no llegaba nunca a la elección.
  it('la consulta mira el día del turno y el anterior', async () => {
    await pedir('POST', `/${TURNO_GUARDIA}/ausente`);
    const busqueda = llamadas.filter((l) => l.clave === 'GET /rest/v1/turno_guardia_pacientes').at(-1);
    const direccion = decodeURIComponent(busqueda.url);
    assert.match(direccion, /2026-09-04/);
    assert.match(direccion, /2026-09-05/);
  });

  it('la guardia de noche del mismo día no es la saliente: todavía no había empezado', async () => {
    respuestas.set(
      'GET /rest/v1/turno_guardia_pacientes',
      turnoGuardiaPacientes({
        candidatas: [{ id: 'noche-siguiente', fecha: '2026-09-05', hora_inicio: '22:00', hora_fin: '06:00' }],
      })
    );
    await pedir('POST', `/${TURNO_GUARDIA}/ausente`);
    assert.equal(incidenteInsertado().turno_guardia_saliente_id, null);
  });

  // El caso que el Panel perdía: el turno de guardia cubre a un matrimonio, y la persona que estuvo antes
  // vino a cuidar al otro. Buscando por un solo Paciente ese turno de guardia no aparecía y el incidente
  // salía como «Ausente sin relevo previo», que es la alerta más grave del sistema.
  it('se busca por todos los Pacientes del turno, no por uno', async () => {
    respuestas.set(
      'GET /rest/v1/turno_guardia_pacientes',
      turnoGuardiaPacientes({
        pacientes: [ELLA, EL],
        candidatas: [{ id: 'la-del-marido', fecha: '2026-09-05', hora_inicio: '00:00', hora_fin: '08:00' }],
      })
    );
    await pedir('POST', `/${TURNO_GUARDIA}/ausente`);

    const busqueda = llamadas.filter((l) => l.clave === 'GET /rest/v1/turno_guardia_pacientes').at(-1);
    const direccion = decodeURIComponent(busqueda.url);
    assert.match(direccion, new RegExp(ELLA));
    assert.match(direccion, new RegExp(EL));
    assert.equal(incidenteInsertado().turno_guardia_saliente_id, 'la-del-marido');
  });

  it('sin ninguna guardia anterior queda «ausente sin relevo previo»', async () => {
    await pedir('POST', `/${TURNO_GUARDIA}/ausente`);
    assert.equal(incidenteInsertado().turno_guardia_saliente_id, null);
  });
});

describe('asignar un turno', () => {
  const OTRO = '77777777-7777-7777-7777-777777777777';

  function asignacionPedida() {
    return llamadas.find((l) => l.clave === 'POST /rest/v1/rpc/asignar_turno_guardia');
  }

  it('la asignación la hace la base con la credencial de quien pide, no con la llave maestra', async () => {
    respuestas.set('POST /rest/v1/rpc/asignar_turno_guardia', () => ({ sin_cambios: false, titular_retirado: null, pendiente_retirado: null }));
    const { estado, cuerpo } = await pedir('POST', `/${TURNO_GUARDIA}/asignar`, { asistente_id: OTRO });
    assert.equal(estado, 200);
    assert.equal(cuerpo.sinCambios, false);
    const llamada = asignacionPedida();
    assert.deepEqual(llamada.cuerpo, { p_turno_guardia_id: TURNO_GUARDIA, p_asistente_id: OTRO });
    assert.notEqual(llamada.credencial, 'Bearer clave-de-mentira');
  });

  it('sin Asistente el turno queda sin asignar', async () => {
    respuestas.set('POST /rest/v1/rpc/asignar_turno_guardia', () => ({ sin_cambios: false, titular_retirado: ASISTENTE }));
    const { estado } = await pedir('POST', `/${TURNO_GUARDIA}/asignar`, { asistente_id: null });
    assert.equal(estado, 200);
    assert.equal(asignacionPedida().cuerpo.p_asistente_id, null);
  });

  it('si no cambió nada no se avisa a nadie', async () => {
    respuestas.set('POST /rest/v1/rpc/asignar_turno_guardia', () => ({ sin_cambios: true }));
    const { cuerpo } = await pedir('POST', `/${TURNO_GUARDIA}/asignar`, { asistente_id: OTRO });
    assert.equal(cuerpo.sinCambios, true);
    assert.equal(llamadas.some((l) => l.clave === 'PATCH /rest/v1/turnos_guardia'), false);
  });

  it('el aviso marca el turno como avisado, acotado a la Prestadora', async () => {
    respuestas.set('POST /rest/v1/rpc/asignar_turno_guardia', () => ({ sin_cambios: false, titular_retirado: ASISTENTE }));
    await pedir('POST', `/${TURNO_GUARDIA}/asignar`, { asistente_id: OTRO });
    const marca = llamadas.find((l) => l.clave === 'PATCH /rest/v1/turnos_guardia');
    assert.ok(marca.cuerpo.push_asignacion_enviado_at);
    assert.match(decodeURIComponent(marca.url), new RegExp(`prestadora_id=eq\.${PRESTADORA}`));
  });

  it('un Asistente que no es un texto no llega a la base', async () => {
    const { estado } = await pedir('POST', `/${TURNO_GUARDIA}/asignar`, { asistente_id: 5 });
    assert.equal(estado, 400);
    assert.equal(asignacionPedida(), undefined);
  });

  it('los documentos pendientes vuelven como motivo con cuáles, sin el texto de la base', async () => {
    respuestas.set('POST /rest/v1/rpc/asignar_turno_guardia', () => ({ rechazo: 'documentos_bloquean:Matrícula de enfermería, Seguro: tabla interna' }));
    const { estado, cuerpo } = await pedir('POST', `/${TURNO_GUARDIA}/asignar`, { asistente_id: OTRO });
    assert.equal(estado, 409);
    assert.deepEqual(cuerpo, {
      error: 'documentos_bloquean',
      motivo: 'documentos_bloquean',
      documentos: ['Matrícula de enfermería', 'Seguro'],
    });
  });

  it('el motivo de la excepción viaja a la base sólo cuando viene', async () => {
    respuestas.set('POST /rest/v1/rpc/asignar_turno_guardia', () => ({ sin_cambios: true }));
    await pedir('POST', `/${TURNO_GUARDIA}/asignar`, { asistente_id: OTRO, motivo_excepcion: '  Urgencia del Paciente  ' });
    assert.deepEqual(asignacionPedida().cuerpo, {
      p_turno_guardia_id: TURNO_GUARDIA, p_asistente_id: OTRO, p_motivo_excepcion: 'Urgencia del Paciente',
    });
  });

  it('elegir fuera de la sugerencia viaja a la base sólo cuando es así', async () => {
    respuestas.set('POST /rest/v1/rpc/asignar_turno_guardia', () => ({ sin_cambios: true }));
    await pedir('POST', `/${TURNO_GUARDIA}/asignar`, { asistente_id: OTRO, fuera_de_la_sugerencia: true });
    assert.deepEqual(asignacionPedida().cuerpo, {
      p_turno_guardia_id: TURNO_GUARDIA, p_asistente_id: OTRO, p_fuera_de_la_sugerencia: true,
    });
  });

  it('una marca de sugerencia que no es verdadero o falso no llega a la base', async () => {
    const { estado } = await pedir('POST', `/${TURNO_GUARDIA}/asignar`, { asistente_id: OTRO, fuera_de_la_sugerencia: 'si' });
    assert.equal(estado, 400);
    assert.equal(asignacionPedida(), undefined);
  });

  it('las advertencias que estaban a la vista viajan a la base para quedar anotadas', async () => {
    respuestas.set('POST /rest/v1/rpc/asignar_turno_guardia', () => ({ sin_cambios: true }));
    const advertencias = [{ clave: 'superposicion', valores: { desde: '14:00', hasta: '20:00' }, grave: true }];
    await pedir('POST', `/${TURNO_GUARDIA}/asignar`, { asistente_id: OTRO, advertencias });
    assert.deepEqual(asignacionPedida().cuerpo, {
      p_turno_guardia_id: TURNO_GUARDIA, p_asistente_id: OTRO, p_avisos: advertencias,
    });
  });

  it('una advertencia que no es de las conocidas no llega a la base', async () => {
    for (const advertencias of ['superposicion', [{ clave: 'inventada', valores: {} }], [{ clave: 'ausencia', valores: { tipo: 'enfermedad' } }]]) {
      const { estado } = await pedir('POST', `/${TURNO_GUARDIA}/asignar`, { asistente_id: OTRO, advertencias });
      assert.equal(estado, 400);
    }
    assert.equal(asignacionPedida(), undefined);
  });

  it('un motivo de excepción vacío no llega a la base', async () => {
    const { estado, cuerpo } = await pedir('POST', `/${TURNO_GUARDIA}/asignar`, { asistente_id: OTRO, motivo_excepcion: '   ' });
    assert.equal(estado, 400);
    assert.equal(cuerpo.motivo, 'motivo_excepcion_invalido');
    assert.equal(asignacionPedida(), undefined);
  });

  it('asignar igual sin el permiso vuelve como 403 con su motivo', async () => {
    respuestas.set('POST /rest/v1/rpc/asignar_turno_guardia', () => ({ rechazo: 'sin_permiso_para_asignar_con_documentos_pendientes' }));
    const { estado, cuerpo } = await pedir('POST', `/${TURNO_GUARDIA}/asignar`, { asistente_id: OTRO, motivo_excepcion: 'Urgencia' });
    assert.equal(estado, 403);
    assert.deepEqual(cuerpo, {
      error: 'sin_permiso_para_asignar_con_documentos_pendientes',
      motivo: 'sin_permiso_para_asignar_con_documentos_pendientes',
    });
  });
});

describe('asignar un turno fijo', () => {
  const SERIE = '66666666-6666-6666-6666-666666666666';
  const OTRO = '77777777-7777-7777-7777-777777777777';

  function asignacionPedida() {
    return llamadas.find((l) => l.clave === 'POST /rest/v1/rpc/asignar_serie');
  }

  beforeEach(() => {
    respuestas.set('GET /rest/v1/series_turnos_guardia', () => ({
      id: SERIE,
      prestadora_id: PRESTADORA,
      dias_semana: ['lunes', 'miercoles'],
      hora_inicio: '08:00',
      hora_fin: '14:00',
    }));
  });

  it('la asignación la hace la base con la credencial de quien pide, no con la llave maestra', async () => {
    respuestas.set('POST /rest/v1/rpc/asignar_serie', () => ({ sin_cambios: false, titular_retirado: null, pendiente_retirado: null }));
    const { estado, cuerpo } = await pedir('POST', `/series/${SERIE}/asignar`, { asistente_id: OTRO });
    assert.equal(estado, 200);
    assert.equal(cuerpo.sinCambios, false);
    const llamada = asignacionPedida();
    assert.deepEqual(llamada.cuerpo, { p_serie_id: SERIE, p_asistente_id: OTRO });
    assert.notEqual(llamada.credencial, 'Bearer clave-de-mentira');
    const lectura = llamadas.find((l) => l.clave === 'GET /rest/v1/series_turnos_guardia');
    assert.notEqual(lectura.credencial, 'Bearer clave-de-mentira');
  });

  it('las advertencias que estaban a la vista viajan también con el turno fijo', async () => {
    respuestas.set('POST /rest/v1/rpc/asignar_serie', () => ({ sin_cambios: true }));
    const advertencias = [{ clave: 'horas_extra', valores: { horas: 52, tope: 48 }, grave: false }];
    await pedir('POST', `/series/${SERIE}/asignar`, { asistente_id: OTRO, advertencias });
    assert.deepEqual(asignacionPedida().cuerpo, { p_serie_id: SERIE, p_asistente_id: OTRO, p_avisos: advertencias });
  });

  it('si no cambió nada no se lee la serie ni se avisa', async () => {
    respuestas.set('POST /rest/v1/rpc/asignar_serie', () => ({ sin_cambios: true }));
    const { cuerpo } = await pedir('POST', `/series/${SERIE}/asignar`, { asistente_id: OTRO });
    assert.equal(cuerpo.sinCambios, true);
    assert.equal(llamadas.some((l) => l.clave === 'GET /rest/v1/series_turnos_guardia'), false);
  });

  it('un Asistente que no es un texto no llega a la base', async () => {
    const { estado } = await pedir('POST', `/series/${SERIE}/asignar`, { asistente_id: 5 });
    assert.equal(estado, 400);
    assert.equal(asignacionPedida(), undefined);
  });

  it('una serie que la base no encuentra vuelve como 404, sin su texto', async () => {
    respuestas.set('POST /rest/v1/rpc/asignar_serie', () => ({ rechazo: 'serie_no_encontrada' }));
    const { estado, cuerpo } = await pedir('POST', `/series/${SERIE}/asignar`, { asistente_id: OTRO });
    assert.equal(estado, 404);
    assert.equal(cuerpo.motivo, 'serie_no_encontrada');
  });

  it('una serie terminada vuelve como 409', async () => {
    respuestas.set('POST /rest/v1/rpc/asignar_serie', () => ({ rechazo: 'serie_no_se_asigna' }));
    const { estado, cuerpo } = await pedir('POST', `/series/${SERIE}/asignar`, { asistente_id: OTRO });
    assert.equal(estado, 409);
    assert.equal(cuerpo.motivo, 'serie_no_se_asigna');
  });

  it('los documentos pendientes vuelven como motivo, sin su texto, y sin excepción posible', async () => {
    respuestas.set('POST /rest/v1/rpc/asignar_serie', () => ({ rechazo: 'documentos_bloquean:Seguro: tabla interna' }));
    const { estado, cuerpo } = await pedir('POST', `/series/${SERIE}/asignar`, { asistente_id: OTRO, motivo_excepcion: 'Urgencia' });
    assert.equal(estado, 409);
    assert.equal(cuerpo.motivo, 'documentos_bloquean');
    assert.deepEqual(cuerpo.documentos, ['Seguro']);
    assert.doesNotMatch(JSON.stringify(cuerpo), /tabla interna/);
    assert.deepEqual(asignacionPedida().cuerpo, { p_serie_id: SERIE, p_asistente_id: OTRO });
  });
});

describe('llevar un turno a otro Paciente', () => {
  const DESTINO = '88888888-8888-8888-8888-888888888888';
  const NUEVA = '99999999-9999-9999-9999-999999999999';

  function movimientoPedido() {
    return llamadas.find((l) => l.clave === 'POST /rest/v1/rpc/mover_turno_guardia_a_otro_paciente');
  }

  beforeEach(() => {
    respuestas.set('POST /rest/v1/rpc/mover_turno_guardia_a_otro_paciente', () => ({
      turno_guardia_nuevo_id: NUEVA, asistente_id: ASISTENTE, titular_retirado: ASISTENTE, pendiente_retirado: null,
    }));
    // Cada lectura pide un turno de guardia por su identificador: la original antes de moverla, la nueva después.
    respuestas.set('GET /rest/v1/turnos_guardia', ({ url }) => (decodeURIComponent(url).includes(`id=eq.${NUEVA}`)
      ? [{ ...TURNO_GUARDIA_VACIA, id: NUEVA, paciente_id: DESTINO, asistente_id: null }]
      : [TURNO_GUARDIA_VACIA]));
  });

  it('lo hace la base con la credencial de quien pide', async () => {
    const { estado, cuerpo } = await pedir('POST', `/${TURNO_GUARDIA}/mover-a-paciente`, { paciente_id: DESTINO, fecha: '2026-09-06' });
    assert.equal(estado, 200);
    assert.equal(cuerpo.ok, true);
    const llamada = movimientoPedido();
    assert.deepEqual(llamada.cuerpo, {
      p_turno_guardia_id: TURNO_GUARDIA, p_paciente_id: DESTINO, p_fecha: '2026-09-06', p_hora_inicio: null, p_hora_fin: null,
      p_dias_hasta_el_fin: null,
    });
    assert.notEqual(llamada.credencial, 'Bearer clave-de-mentira');
  });

  it('la duración que manda el Panel llega a la base', async () => {
    const { estado } = await pedir('POST', `/${TURNO_GUARDIA}/mover-a-paciente`, {
      paciente_id: DESTINO, fecha: '2026-09-06', hora_inicio: '20:00', hora_fin: '08:00', dias_hasta_el_fin: 1,
    });
    assert.equal(estado, 200);
    assert.equal(movimientoPedido().cuerpo.p_dias_hasta_el_fin, 1);
  });

  it('una duración que no es un entero de cero en adelante no llega a la base', async () => {
    for (const dias of [-1, 1.5, '2']) {
      llamadas.length = 0;
      const { estado } = await pedir('POST', `/${TURNO_GUARDIA}/mover-a-paciente`, { paciente_id: DESTINO, dias_hasta_el_fin: dias });
      assert.equal(estado, 400);
      assert.equal(movimientoPedido(), undefined);
    }
  });

  it('el turno nuevo queda avisado, acotado a la Prestadora', async () => {
    await pedir('POST', `/${TURNO_GUARDIA}/mover-a-paciente`, { paciente_id: DESTINO });
    const marcas = llamadas.filter((l) => l.clave === 'PATCH /rest/v1/turnos_guardia');
    assert.equal(marcas.length, 1);
    assert.match(decodeURIComponent(marcas[0].url), new RegExp(`id=eq\.${NUEVA}`));
    assert.match(decodeURIComponent(marcas[0].url), new RegExp(`prestadora_id=eq\.${PRESTADORA}`));
    assert.notEqual(marcas[0].credencial, 'Bearer clave-de-mentira');
  });

  it('un Paciente que no es un texto no llega a la base', async () => {
    const { estado } = await pedir('POST', `/${TURNO_GUARDIA}/mover-a-paciente`, { paciente_id: 5 });
    assert.equal(estado, 400);
    assert.equal(movimientoPedido(), undefined);
  });

  it('lo que la base rechaza vuelve como motivo, sin su texto', async () => {
    respuestas.set('POST /rest/v1/rpc/mover_turno_guardia_a_otro_paciente', () => ({ rechazo: 'turno_guardia_sin_asistente: tabla interna' }));
    const { estado, cuerpo } = await pedir('POST', `/${TURNO_GUARDIA}/mover-a-paciente`, { paciente_id: DESTINO });
    assert.equal(estado, 409);
    assert.equal(cuerpo.motivo, 'turno_guardia_sin_asistente');
    assert.doesNotMatch(JSON.stringify(cuerpo), /tabla interna/);
  });
});

describe('motivoDeLaAsignacion', () => {
  it('traduce cada rechazo previsto y deja pasar el resto', () => {
    assert.equal(motivoDeLaAsignacion({ message: 'turno_guardia_sin_asistente' }).estado, 409);
    assert.equal(motivoDeLaAsignacion({ message: 'paciente_no_encontrado' }).estado, 404);
    assert.deepEqual(motivoDeLaAsignacion({ message: 'modalidad_bloquea:intermediacion:' }), { estado: 409, motivo: 'modalidad_bloquea:intermediacion' });
    assert.equal(motivoDeLaAsignacion({ message: 'turno_guardia_no_encontrado' }).estado, 404);
    assert.equal(motivoDeLaAsignacion({ message: 'asistente_no_encontrado' }).estado, 404);
    assert.equal(motivoDeLaAsignacion({ message: 'turno_guardia_no_se_asigna' }).motivo, 'turno_guardia_no_se_asigna');
    assert.equal(motivoDeLaAsignacion({ message: 'otra cosa' }), null);
  });

  it('la tarea prohibida para el tipo del Asistente vuelve como 409 con su motivo', () => {
    assert.deepEqual(motivoDeLaAsignacion({ message: 'tarea_prohibida_bloquea:', code: '23514' }), { estado: 409, motivo: 'tarea_prohibida_bloquea' });
    // Otro rechazo de la misma clase no se confunde con éste.
    assert.equal(motivoDeLaAsignacion({ message: 'rige_desde_anterior:', code: '23514' }), null);
  });
});

/* La base revisa la tarea prohibida al confirmar la escritura, así que el rechazo llega en la misma
   llamada que asignó. Toda ruta que cambia el Asistente de un turno lo tiene que contestar igual. */
describe('la tarea prohibida para el tipo del Asistente, en cada ruta que asigna', () => {
  const OTRO = '77777777-7777-7777-7777-777777777777';
  const SERIE = '66666666-6666-6666-6666-666666666666';
  const DESTINO = '88888888-8888-8888-8888-888888888888';
  const RECHAZO = { rechazo: 'tarea_prohibida_bloquea:' };

  function esElMotivo({ estado, cuerpo }) {
    assert.equal(estado, 409);
    assert.deepEqual(cuerpo, { error: 'tarea_prohibida_bloquea', motivo: 'tarea_prohibida_bloquea' });
  }

  it('al asignar un turno', async () => {
    respuestas.set('POST /rest/v1/rpc/asignar_turno_guardia', () => RECHAZO);
    esElMotivo(await pedir('POST', `/${TURNO_GUARDIA}/asignar`, { asistente_id: OTRO }));
    assert.equal(llamadas.some((l) => l.clave === 'PATCH /rest/v1/turnos_guardia'), false);
  });

  it('al asignar un turno fijo', async () => {
    respuestas.set('POST /rest/v1/rpc/asignar_serie', () => RECHAZO);
    esElMotivo(await pedir('POST', `/series/${SERIE}/asignar`, { asistente_id: OTRO }));
  });

  it('al llevar un turno a otro Paciente', async () => {
    respuestas.set('POST /rest/v1/rpc/mover_turno_guardia_a_otro_paciente', () => RECHAZO);
    esElMotivo(await pedir('POST', `/${TURNO_GUARDIA}/mover-a-paciente`, { paciente_id: DESTINO }));
  });

  it('al cubrir una ausencia con un sustituto', async () => {
    respuestas.set('GET /rest/v1/asistentes', () => [{ id: OTRO }]);
    respuestas.set('POST /rest/v1/rpc/cubrir_turno_guardia_con_sustituto', () => RECHAZO);
    esElMotivo(await pedir('POST', `/${TURNO_GUARDIA}/cubrir`, { asistente_sustituto_id: OTRO }));
    // Va con la credencial de quien pide, para que la decisión del Coordinador quede anotada.
    const cobertura = llamadas.find((l) => l.clave === 'POST /rest/v1/rpc/cubrir_turno_guardia_con_sustituto');
    const lectura = llamadas.find((l) => l.clave === 'GET /rest/v1/turnos_guardia');
    assert.equal(cobertura.credencial, lectura.credencial);
  });
});

// ============================================================================
// El cierre de un turno de guardia desde el Panel
// ============================================================================

describe('cerrar un turno de guardia desde el Panel', () => {
  const MOTIVO = '77777777-7777-7777-7777-777777777777';
  const HORA = '2026-09-05T19:30:00.000Z';
  const CERRAR = 'POST /rest/v1/rpc/cerrar_turno_guardia';
  const PERMITIR = 'POST /rest/v1/rpc/permitir_que_el_paciente_quede_solo';
  const EMPEZADO = { ...TURNO_GUARDIA_VACIA, estado: 'activa', checkin_at: '2026-09-05T08:00:00.000Z', checkout_at: null };
  // La persona de Contactos que aceptó, inventada.
  const QUIEN_ACEPTA = '77777777-7777-7777-7777-777777777777';
  const DATOS_DEL_PERMISO = {
    pacienteId: ELLA, personaId: QUIEN_ACEPTA, medio: 'telefono', desde: HORA, hasta: '2026-09-05T23:00:00.000Z',
  };

  beforeEach(() => {
    respuestas.set('GET /rest/v1/turnos_guardia', () => [EMPEZADO]);
    respuestas.set('GET /rest/v1/reportes', () => [{ paciente_id: ELLA }]);
    respuestas.set(CERRAR, ({ cuerpo }) => (cuerpo.p_reporte_atrasado ? 'salida_sin_reporte' : 'completada'));
  });

  it('cierra por la función de la base, con el motivo y la hora, y con la credencial de quien pide', async () => {
    const { estado, cuerpo } = await pedir('POST', `/${TURNO_GUARDIA}/cerrar`, { motivoId: MOTIVO, hora: HORA });
    assert.equal(estado, 200);
    assert.equal(cuerpo.estado, 'completada');
    const cierre = llamadas.find((l) => l.clave === CERRAR);
    assert.equal(cierre.cuerpo.p_turno_guardia, TURNO_GUARDIA);
    assert.equal(cierre.cuerpo.p_motivo, MOTIVO);
    assert.equal(cierre.cuerpo.p_hora, HORA);
    assert.equal(cierre.cuerpo.p_reporte_atrasado, false);
    assert.equal(cierre.credencial, credencialEnviada);
    // Nadie escribe el cierre en la tabla por fuera de la función.
    assert.equal(llamadas.some((l) => l.clave === 'PATCH /rest/v1/turnos_guardia'), false);
  });

  it('con el Reporte Diario pendiente, el turno queda en «Salida sin Reporte Diario»', async () => {
    respuestas.set('GET /rest/v1/reportes', () => []);
    const { estado, cuerpo } = await pedir('POST', `/${TURNO_GUARDIA}/cerrar`, { motivoId: MOTIVO, hora: HORA });
    assert.equal(estado, 200);
    assert.equal(cuerpo.estado, 'salida_sin_reporte');
    assert.equal(llamadas.find((l) => l.clave === CERRAR).cuerpo.p_reporte_atrasado, true);
  });

  it('el turno ausente que cubrió el Coordinador en persona se cierra por el mismo camino y no queda ausente', async () => {
    const AUSENTE = { ...TURNO_GUARDIA_VACIA, estado: 'ausente', checkin_at: null, checkout_at: null };
    respuestas.set('GET /rest/v1/turnos_guardia', () => [AUSENTE]);
    // Nadie presentó Reporte: el Asistente no llegó. Igual no queda «Salida sin Reporte Diario».
    respuestas.set('GET /rest/v1/reportes', () => []);
    respuestas.set(CERRAR, () => 'cubierta_por_el_coordinador');
    const { estado, cuerpo } = await pedir('POST', `/${TURNO_GUARDIA}/cerrar`, { motivoId: MOTIVO, hora: HORA });
    assert.equal(estado, 200);
    assert.equal(cuerpo.estado, 'cubierta_por_el_coordinador');
    const cierre = llamadas.find((l) => l.clave === CERRAR);
    assert.equal(cierre.cuerpo.p_turno_guardia, TURNO_GUARDIA);
    assert.equal(cierre.cuerpo.p_hora, HORA);
    assert.equal(cierre.credencial, credencialEnviada);
    // Un solo camino: ni el turno ni la alarma del relevo se escriben por fuera de la función.
    assert.equal(llamadas.some((l) => l.clave === 'PATCH /rest/v1/turnos_guardia'), false);
    assert.equal(llamadas.some((l) => l.clave === 'PATCH /rest/v1/incidentes_relevo'), false);
  });

  for (const [caso, cuerpo, motivo] of [
    ['sin motivo', { hora: HORA }, 'falta_el_motivo'],
    ['sin hora', { motivoId: MOTIVO }, 'hora_de_salida_obligatoria'],
  ]) {
    it(`${caso} no llega a la base`, async () => {
      const respuesta = await pedir('POST', `/${TURNO_GUARDIA}/cerrar`, cuerpo);
      assert.equal(respuesta.estado, 400);
      assert.equal(respuesta.cuerpo.motivo, motivo);
      assert.equal(llamadas.some((l) => l.clave === CERRAR), false);
    });
  }

  for (const motivo of ['hora_de_salida_futura', 'hora_de_salida_anterior_a_la_llegada', 'hora_de_salida_posterior_al_relevo']) {
    it(`el límite «${motivo}» de la base llega a la pantalla con su motivo`, async () => {
      respuestas.set(CERRAR, () => ({ rechazo: motivo }));
      const respuesta = await pedir('POST', `/${TURNO_GUARDIA}/cerrar`, { motivoId: MOTIVO, hora: HORA });
      assert.equal(respuesta.estado, 400);
      assert.equal(respuesta.cuerpo.motivo, motivo);
    });
  }

  it('un turno de guardia que la base no deja ver no se distingue de uno que no existe', async () => {
    respuestas.set('GET /rest/v1/turnos_guardia', () => []);
    const respuesta = await pedir('POST', `/${TURNO_GUARDIA_AJENA}/cerrar`, { motivoId: MOTIVO, hora: HORA });
    assert.equal(respuesta.estado, 404);
    assert.equal(llamadas.some((l) => l.clave === CERRAR), false);
  });

  it('el permiso para que el Paciente quede solo cierra el turno empezado en la misma operación', async () => {
    respuestas.set(PERMITIR, () => '88888888-8888-8888-8888-888888888888');
    const { estado, cuerpo } = await pedir('POST', `/${TURNO_GUARDIA}/paciente-solo`, DATOS_DEL_PERMISO);
    assert.equal(estado, 200);
    assert.equal(cuerpo.turnoGuardiaCerrado, TURNO_GUARDIA);
    assert.equal(cuerpo.estado, 'completada');
    const permiso = llamadas.find((l) => l.clave === PERMITIR);
    assert.equal(permiso.cuerpo.p_turno_guardia, TURNO_GUARDIA);
    // Quien aceptó llega como la persona de Contactos, nunca como un nombre tecleado.
    assert.equal(permiso.cuerpo.p_persona, QUIEN_ACEPTA);
    assert.equal('p_quien' in permiso.cuerpo, false);
    assert.equal(permiso.cuerpo.p_reporte_atrasado, false);
    assert.equal(permiso.credencial, credencialEnviada);
    assert.equal(llamadas.some((l) => l.clave === CERRAR), false);
  });

  it('si la base rechaza el permiso, la pantalla recibe el motivo', async () => {
    respuestas.set(PERMITIR, () => ({ rechazo: 'sin_permiso' }));
    const { estado, cuerpo } = await pedir('POST', `/${TURNO_GUARDIA}/paciente-solo`, DATOS_DEL_PERMISO);
    assert.equal(estado, 403);
    assert.equal(cuerpo.motivo, 'sin_permiso');
  });
});

describe('sin la prestación directa contratada', () => {
  it('ninguna ruta de los turnos de guardia abre, y la base no se toca', async () => {
    directaEncendida = false;
    for (const ruta of ['ausente', 'asignar', 'cerrar', 'descansos']) {
      llamadas = [];
      const { estado, cuerpo } = await pedir('POST', `/${TURNO_GUARDIA}/${ruta}`, {});
      assert.equal(estado, 403, ruta);
      assert.equal(cuerpo.motivo, 'funcion_no_contratada', ruta);
      assert.ok(!llamadas.some((l) => l.clave.includes('turnos_guardia')), ruta);
    }
  });
});

describe('una falla de la base no se confunde con que no existe', () => {
  const OTRO = '77777777-7777-7777-7777-777777777777';
  const SERIE = '66666666-6666-6666-6666-666666666666';
  const NUEVA = '99999999-9999-9999-9999-999999999999';
  const FALLA = () => ({ rechazo: 'falla inventada' });
  const avisarDeVerdad = console.error;
  let anotados;
  beforeEach(() => { anotados = []; console.error = (...partes) => anotados.push(partes.join(' ')); });
  afterEach(() => { console.error = avisarDeVerdad; });

  it('al leer el sustituto', async () => {
    respuestas.set('GET /rest/v1/asistentes', FALLA);
    const { estado } = await pedir('POST', `/${TURNO_GUARDIA}/cubrir`, { asistente_sustituto_id: OTRO });
    assert.notEqual(estado, 404);
    assert.ok(estado >= 400);
    assert.ok(!llamadas.some((l) => l.clave === 'POST /rest/v1/rpc/cubrir_turno_guardia_con_sustituto'));
  });

  for (const [caso, ruta, cuerpo] of [
    ['al asignar', 'asignar', { asistente_id: OTRO }],
    ['al llevarlo a otro Paciente', 'mover-a-paciente', { paciente_id: ELLA }],
  ]) {
    it(`al leer el turno ${caso}`, async () => {
      respuestas.set('GET /rest/v1/turnos_guardia', FALLA);
      const { estado } = await pedir('POST', `/${TURNO_GUARDIA}/${ruta}`, cuerpo);
      assert.notEqual(estado, 404);
      assert.ok(estado >= 400);
      assert.ok(!llamadas.some((l) => l.clave.startsWith('POST /rest/v1/rpc/') && !l.clave.endsWith('funciones_habilitadas')));
    });
  }

  it('la serie asignada que no se puede leer para avisar queda registrada', async () => {
    respuestas.set('POST /rest/v1/rpc/asignar_serie', () => ({ sin_cambios: false, titular_retirado: null, pendiente_retirado: null }));
    respuestas.set('GET /rest/v1/series_turnos_guardia', FALLA);
    const { estado } = await pedir('POST', `/series/${SERIE}/asignar`, { asistente_id: OTRO });
    assert.equal(estado, 200);
    assert.ok(anotados.some((a) => a.includes(SERIE)), anotados.join('\n'));
  });

  it('el turno movido que no se puede leer para avisar queda registrado', async () => {
    respuestas.set('POST /rest/v1/rpc/mover_turno_guardia_a_otro_paciente', () => ({
      turno_guardia_nuevo_id: NUEVA, asistente_id: ASISTENTE, titular_retirado: null, pendiente_retirado: null,
    }));
    respuestas.set('GET /rest/v1/turnos_guardia', ({ url }) =>
      (decodeURIComponent(url).includes(`id=eq.${NUEVA}`) ? FALLA() : [TURNO_GUARDIA_VACIA]));
    const { estado } = await pedir('POST', `/${TURNO_GUARDIA}/mover-a-paciente`, { paciente_id: OTRO });
    assert.equal(estado, 200);
    assert.ok(anotados.some((a) => a.includes(NUEVA)), anotados.join('\n'));
  });
});

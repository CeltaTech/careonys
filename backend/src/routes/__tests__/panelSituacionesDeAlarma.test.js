/**
 * Las listas de emergencias y urgencias desde la configuración, y las acciones que dispara una
 * persona en una alarma abierta.
 *
 *   npm test --prefix backend
 *
 * Con los routers de verdad contra una base de mentira. Lo que tiene que sostenerse: un Coordinador
 * no cambia las listas; las de fábrica no se borran ni cambian de nombre; un dato fuera de borde no
 * se escribe; una acción sale una sola vez y sólo si la situación la dejó para una persona. Datos
 * inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const PRESTADORA = '11111111-1111-4111-8111-111111111111';
const QUIEN_LLAMA = '22222222-2222-4222-8222-222222222222';
const OTRA = '33333333-3333-4333-8333-333333333333';
const DE_FABRICA = '44444444-4444-4444-8444-444444444444';
const PROPIA = '55555555-5555-4555-8555-555555555555';
const ALARMA = '66666666-6666-4666-8666-666666666666';
const TURNO = '77777777-7777-4777-8777-777777777777';

globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;
let rol;
let situaciones;
let config;
let llamadas;
/** Respuestas de una prueba que cambian la de siempre: `{ estado, cuerpo }` o filas. */
let propias;

const situacion = (cambios) => ({
  id: PROPIA, clave: null, nombre: 'Caída del Paciente', clase: 'emergencia', la_elige_el_asistente: true, pide_detalle: false,
  servicio_de_emergencia: null, minutos_entre_avisos: null, activo: true, orden: 70, acciones: [], ...cambios,
});

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => { crudo += parte; });
  req.on('end', () => {
    const url = new URL(req.url, 'http://interno');
    const clave = `${req.method} ${url.pathname.replace('/rest/v1/', '')}`;
    llamadas.push({ clave, url, cuerpo: crudo ? JSON.parse(crudo) : null });
    let filas = [];
    let estado = 200;
    if (clave === 'POST rpc/funciones_habilitadas') filas = { [claveDeFuncion('directa.habilitado')]: true };
    if (clave === 'GET /auth/v1/user') filas = { id: QUIEN_LLAMA, aud: 'authenticated' };
    if (clave === 'GET usuarios') filas = [{ id: QUIEN_LLAMA, rol, prestadora_id: PRESTADORA, desactivada_en: null }];
    if (clave === 'GET prestadoras') filas = [{ id: PRESTADORA, zona_horaria: 'America/Argentina/Buenos_Aires' }];
    if (clave === 'POST rpc/tiene_permiso_la_sesion') filas = true;
    if (clave === 'GET configuracion_escalada_coordinador') filas = [config];
    if (clave === 'GET situaciones_de_alarma') {
      const id = url.searchParams.get('id')?.replace('eq.', '');
      filas = id ? situaciones.filter((s) => s.id === id) : situaciones;
    }
    if (['PATCH', 'DELETE', 'POST'].some((m) => clave === `${m} situaciones_de_alarma`)) filas = [{ id: PROPIA }];
    if (clave === 'GET turnos_guardia') {
      filas = [{ id: TURNO, fecha: '2026-10-07', hora_inicio: '08:00', hora_fin: '16:00', dias_hasta_el_fin: 0 }];
    }
    if (propias.has(clave)) {
      const propia = propias.get(clave);
      if (propia?.estado) ({ estado, cuerpo: filas } = propia);
      else filas = propia;
    }
    const unoSolo = (req.headers.accept || '').includes('vnd.pgrst.object+json');
    res.writeHead(estado, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(unoSolo && Array.isArray(filas) ? (filas[0] ?? null) : filas));
  });
});
await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;
prepararCredencialDePrueba();

const { default: express } = await import('express');
await import('express-async-errors');
const { panelSituacionesDeAlarmaRouter } = await import('../panelSituacionesDeAlarma.js');
const { panelAccionesDeAlarmaRouter } = await import('../panelAccionesDeAlarma.js');
const app = express();
app.use(express.json());
app.use('/situaciones', panelSituacionesDeAlarmaRouter);
app.use('/alarmas', panelAccionesDeAlarmaRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));

after(() => { backend.close(); baseFalsa.close(); });

beforeEach(() => {
  rol = 'admin_prestadora';
  llamadas = [];
  propias = new Map();
  situaciones = [situacion({ id: DE_FABRICA, clave: 'incendio', nombre: null }), situacion()];
  config = { fase_automatica_activa: false, convocatoria_arranque: null };
});

async function pedir(metodo, ruta, cuerpo) {
  const r = await fetch(`http://127.0.0.1:${backend.address().port}${ruta}`, {
    method: metodo,
    headers: { Authorization: sesionDePrueba(QUIEN_LLAMA), 'Content-Type': 'application/json' },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  return { estado: r.status, cuerpo: await r.json() };
}
const TABLAS = ['situaciones_de_alarma', 'acciones_de_situacion', 'configuracion_escalada_coordinador', 'acciones_de_alarma_ejecutadas', 'egresos_sin_relevo'];
const escrituras = () => llamadas.filter((l) => !l.clave.startsWith('GET') && TABLAS.includes(l.clave.split(' ')[1]));
const unaFila = (l) => (Array.isArray(l.cuerpo) ? l.cuerpo[0] : l.cuerpo);

describe('las listas, desde la configuración', () => {
  it('la administración las lee con las acciones que admite cada una', async () => {
    const { estado, cuerpo } = await pedir('GET', '/situaciones');
    assert.equal(estado, 200);
    assert.equal(cuerpo.situaciones.length, 2);
    assert.deepEqual(cuerpo.situaciones[0].admite, ['avisar_al_cliente']);
  });

  it('un Coordinador no llega a ninguna', async () => {
    rol = 'coordinador';
    for (const [metodo, ruta, cuerpo] of [
      ['GET', '/situaciones'], ['POST', '/situaciones', { nombre: 'x', clase: 'urgencia' }],
      ['PATCH', `/situaciones/${PROPIA}`, { activo: false }], ['DELETE', `/situaciones/${PROPIA}`],
      ['PUT', `/situaciones/${PROPIA}/acciones/avisar_al_cliente`, { modo: 'sola' }],
      ['PATCH', '/situaciones/cualquier-coordinador', { activo: false }],
    ]) assert.equal((await pedir(metodo, ruta, cuerpo)).estado, 403, `${metodo} ${ruta}`);
    assert.deepEqual(escrituras(), []);
  });

  it('una de fábrica no se borra ni cambia de nombre, y sí se desactiva', async () => {
    assert.equal((await pedir('DELETE', `/situaciones/${DE_FABRICA}`)).estado, 400);
    assert.equal((await pedir('PATCH', `/situaciones/${DE_FABRICA}`, { nombre: 'Otra cosa' })).estado, 400);
    assert.deepEqual(escrituras(), []);
    assert.equal((await pedir('PATCH', `/situaciones/${DE_FABRICA}`, { activo: false })).estado, 200);
    assert.equal(unaFila(escrituras()[0]).activo, false);
  });

  it('la propia que ya se usó en una emergencia se desactiva en vez de borrarse', async () => {
    propias.set('DELETE situaciones_de_alarma', { estado: 409, cuerpo: { code: '23503', message: 'citada' } });
    const { cuerpo } = await pedir('DELETE', `/situaciones/${PROPIA}`);
    assert.deepEqual(cuerpo, { ok: true, desactivada: true });
    assert.equal(unaFila(escrituras().find((l) => l.clave.startsWith('PATCH'))).activo, false);
  });

  it('un dato fuera de borde se rechaza sin escribir', async () => {
    for (const cambio of [{ minutos_entre_avisos: 11 }, { minutos_entre_avisos: 0 }, { clase: 'otra' }, { activo: 'si' }, { servicio_de_emergencia: 'grua' }]) {
      assert.equal((await pedir('PATCH', `/situaciones/${PROPIA}`, cambio)).estado, 400, JSON.stringify(cambio));
    }
    assert.equal((await pedir('PATCH', '/situaciones/cualquier-coordinador', { minutos: -1 })).estado, 400);
    assert.equal((await pedir('PUT', `/situaciones/${PROPIA}/acciones/buscar_reemplazo`, { modo: 'sola' })).estado, 400);
    assert.deepEqual(escrituras(), []);
  });

  it('la que pasa a las urgencias conserva a quién sube, y la que vuelve suelta el ritmo que no le sirve', async () => {
    await pedir('PATCH', `/situaciones/${PROPIA}`, { clase: 'urgencia' });
    const accion = unaFila(escrituras().find((l) => l.clave === 'POST acciones_de_situacion'));
    assert.equal(accion.accion, 'avisar_a_los_demas_coordinadores');
    assert.equal(accion.modo, 'sola');
    llamadas = [];
    situaciones = [situacion({ clase: 'urgencia', minutos_entre_avisos: 60 })];
    await pedir('PATCH', `/situaciones/${PROPIA}`, { clase: 'emergencia' });
    assert.equal(unaFila(escrituras().find((l) => l.clave === 'PATCH situaciones_de_alarma')).minutos_entre_avisos, null);
  });

  it('cualquier Coordinador: sí o no, y los minutos pueden ser cero', async () => {
    assert.equal((await pedir('PATCH', '/situaciones/cualquier-coordinador', { activo: true, minutos: 0 })).estado, 200);
    const fila = unaFila(escrituras()[0]);
    assert.equal(fila.cualquier_coordinador_en_emergencia, true);
    assert.equal(fila.minutos_cualquier_coordinador_en_emergencia, 0);
  });

  it('encender sola la búsqueda de reemplazo no deja incompleta la configuración del relevo', async () => {
    situaciones = [situacion({ id: DE_FABRICA, clave: 'paciente_sin_asistente', acciones: [{ accion: 'buscar_reemplazo', modo: 'sola', minutos: null }] })];
    assert.equal((await pedir('PUT', `/situaciones/${DE_FABRICA}/acciones/buscar_reemplazo`, { modo: 'sola', minutos: null })).estado, 200);
    const fila = unaFila(escrituras().find((l) => l.clave.endsWith(' configuracion_escalada_coordinador')));
    assert.equal(fila.fase_automatica_activa, true);
    assert.equal(fila.convocatoria_arranque, 'siempre');
  });
});

describe('las acciones de una alarma abierta', () => {
  const EMERGENCIA = 'emergencia_turno_guardia';
  const conAccion = (modo) => { situaciones = [situacion({ acciones: [{ accion: 'avisar_al_cliente', modo, minutos: null }] })]; };
  const avisar = () => pedir('POST', `/alarmas/${EMERGENCIA}/${ALARMA}/acciones/avisar_al_cliente`);

  beforeEach(() => {
    rol = 'coordinador';
    propias.set('POST rpc/leer_informacion_de_salud', [
      { id: ALARMA, turno_guardia_id: TURNO, reportado_at: '2026-10-07T12:00:00Z', relevo_de_emergencia: false, situacion_id: PROPIA },
    ]);
  });

  it('muestra las que esperan a una persona y si ya salieron', async () => {
    conAccion('persona');
    let { estado, cuerpo } = await pedir('GET', '/alarmas/acciones');
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo.alarmas[`${EMERGENCIA}:${ALARMA}`].acciones, [{ accion: 'avisar_al_cliente', hecha: false }]);
    propias.set('GET acciones_de_alarma_ejecutadas', [{ tipo: EMERGENCIA, referencia_id: ALARMA, accion: 'avisar_al_cliente' }]);
    ({ cuerpo } = await pedir('GET', '/alarmas/acciones'));
    assert.equal(cuerpo.alarmas[`${EMERGENCIA}:${ALARMA}`].acciones[0].hecha, true);
  });

  it('la que se hace sola no se ofrece ni se acepta', async () => {
    conAccion('sola');
    const { cuerpo } = await pedir('GET', '/alarmas/acciones');
    assert.deepEqual(cuerpo.alarmas[`${EMERGENCIA}:${ALARMA}`].acciones, []);
    assert.equal((await avisar()).estado, 400);
    assert.deepEqual(escrituras(), []);
  });

  it('avisarle al Cliente queda anotado con quién lo pidió, y no sale dos veces', async () => {
    conAccion('persona');
    assert.deepEqual((await avisar()).cuerpo, { ok: true, yaEstaba: false });
    const fila = unaFila(escrituras().find((l) => l.clave === 'POST acciones_de_alarma_ejecutadas'));
    assert.equal(fila.ejecutada_por, QUIEN_LLAMA);
    assert.equal(fila.referencia_id, ALARMA);
    propias.set('POST acciones_de_alarma_ejecutadas', { estado: 409, cuerpo: { code: '23505', message: 'repetida' } });
    assert.deepEqual((await avisar()).cuerpo, { ok: true, yaEstaba: true });
  });

  it('si la tiene tomada otra persona, no se hace', async () => {
    conAccion('persona');
    const ahora = Date.now();
    propias.set('GET alarmas_tomadas', [{
      tomada_por: OTRA, tomada_at: new Date(ahora - 60_000).toISOString(), vence_at: new Date(ahora + 600_000).toISOString(), soltada_at: null,
    }]);
    assert.ok((await avisar()).estado >= 400);
    assert.deepEqual(escrituras(), []);
  });

  it('una clase de alarma inventada se rechaza', async () => {
    for (const tipo of ['constructor', 'otra']) {
      assert.equal((await pedir('POST', `/alarmas/${tipo}/${ALARMA}/acciones/avisar_al_cliente`)).estado, 400);
    }
  });
});

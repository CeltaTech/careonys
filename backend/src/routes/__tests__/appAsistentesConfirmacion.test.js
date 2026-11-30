/**
 * El botón con el que el Asistente confirma que va al turno de guardia.
 *
 *   npm test --prefix backend
 *
 * QUÉ GARANTIZA ESTA PRUEBA.
 *
 *   1. SÓLO EL TURNO DE GUARDIA PROPIO. Se busca y se escribe con la credencial de quien pide, con
 *      el filtro por su Legajo y por su Prestadora: el de otro Asistente o el de otra Prestadora no
 *      aparece, y no se escribe nada.
 *   2. SÓLO ANTES DE EMPEZAR. Un turno de guardia que no está programado no se confirma, y uno que
 *      ya empezó —por la hora o por la llegada marcada— contesta que ya empezó, sin escribir.
 *   3. CONFIRMAR DOS VECES NO ES UN ERROR. El teléfono puede reenviar el pedido: la segunda vez
 *      contesta la confirmación que ya estaba, sin volver a escribir.
 *   4. LA LICENCIA. Durante la licencia el Asistente no tiene turnos de guardia, tampoco para confirmar.
 */
import { strict as assert } from 'node:assert';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';

const PRESTADORA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const OTRA_PRESTADORA = '99999999-9999-9999-9999-999999999999';
const USUARIO = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const LEGAJO = 'bbbbbbbb-bbbb-bbbb-bbbb-b0000000000b';
const OTRO_ASISTENTE = '88888888-8888-8888-8888-888888888888';
const TURNO_GUARDIA = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const TURNO_GUARDIA_DE_OTRA_PRESTADORA = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
const TURNO_GUARDIA_DE_OTRO_ASISTENTE = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
const ZONA = 'America/Argentina/Buenos_Aires';
const CONFIRMADA_POR_LA_BASE = '2026-09-09T12:00:00.000+00:00';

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
prepararCredencialDePrueba();

const { default: express } = await import('express');
await import('express-async-errors');
const { appAsistentesConfirmacionRouter } = await import('../appAsistentesConfirmacion.js');

const app = express();
app.use(express.json());
app.use('/api/app-asistentes/confirmacion', appAsistentesConfirmacionRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/app-asistentes/confirmacion`;

after(() => {
  backend.close();
  baseFalsa.close();
});

async function confirmar(turnoGuardiaId) {
  const respuesta = await fetch(`${DIRECCION}/turnos-guardia/${turnoGuardiaId}`, {
    method: 'POST',
    headers: { Authorization: sesionDePrueba(USUARIO), 'Content-Type': 'application/json' },
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

/** La fecha y la hora de inicio, en la zona de la Prestadora, de un momento a tantos minutos de ahora. */
function inicioDentroDe(minutos) {
  const momento = new Date(Date.now() + minutos * 60 * 1000);
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: ZONA,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(momento)
      .map(({ type, value }) => [type, value]),
  );
  return { fecha: `${partes.year}-${partes.month}-${partes.day}`, hora_inicio: `${partes.hour}:${partes.minute}` };
}

function turnoGuardiaDePrueba(extra = {}) {
  return {
    id: TURNO_GUARDIA,
    prestadora_id: PRESTADORA,
    asistente_id: LEGAJO,
    ...inicioDentroDe(180),
    hora_fin: '23:59',
    dias_hasta_el_fin: 0,
    estado: 'programada',
    checkin_at: null,
    asistencia_confirmada_at: null,
    ...extra,
  };
}

function filaQuePasaLosFiltros(url, filas) {
  const parametros = new URL(url, 'http://interno').searchParams;
  return filas.filter((fila) =>
    [...parametros.entries()].every(([campo, condicion]) => {
      if (!Object.hasOwn(fila, campo)) return true;
      if (condicion === 'is.null') return fila[campo] === null || fila[campo] === undefined;
      if (condicion === 'not.is.null') return fila[campo] !== null && fila[campo] !== undefined;
      if (!condicion.startsWith('eq.')) return true;
      return String(fila[campo]) === condicion.slice(3);
    }),
  );
}

/** Con la credencial de una persona, la base deja ver sólo su Prestadora. */
function loQueVeLaCredencial(credencial, filas) {
  if (credencial === 'Bearer clave-de-mentira') return filas;
  return filas.filter((fila) => fila.prestadora_id === PRESTADORA);
}

let turnosGuardiaEnLaBase;
let ausenciasEnLaBase;

const escrituras = () => llamadas.filter((l) => l.clave === 'PATCH /rest/v1/turnos_guardia');

beforeEach(() => {
  llamadas = [];
  respuestas.clear();
  ausenciasEnLaBase = [];
  turnosGuardiaEnLaBase = [
    turnoGuardiaDePrueba(),
    turnoGuardiaDePrueba({ id: TURNO_GUARDIA_DE_OTRA_PRESTADORA, prestadora_id: OTRA_PRESTADORA }),
    turnoGuardiaDePrueba({ id: TURNO_GUARDIA_DE_OTRO_ASISTENTE, asistente_id: OTRO_ASISTENTE }),
  ];

  respuestas.set('GET /auth/v1/user', () => ({ id: USUARIO, aud: 'authenticated' }));
  respuestas.set('GET /rest/v1/usuarios', () => [{ rol: 'asistente', prestadora_id: PRESTADORA }]);
  respuestas.set('GET /rest/v1/asistentes', () => [{ id: LEGAJO, prestadora_id: PRESTADORA }]);
  respuestas.set('GET /rest/v1/prestadoras', () => [{ id: PRESTADORA, zona_horaria: ZONA }]);
  respuestas.set('GET /rest/v1/ausencias', () => ausenciasEnLaBase);
  respuestas.set('GET /rest/v1/turnos_guardia', ({ url, credencial }) =>
    filaQuePasaLosFiltros(url, loQueVeLaCredencial(credencial, turnosGuardiaEnLaBase)),
  );
  // La base pone su propia hora: la que mande el backend no es la que queda.
  respuestas.set('PATCH /rest/v1/turnos_guardia', ({ url, credencial }) =>
    filaQuePasaLosFiltros(url, loQueVeLaCredencial(credencial, turnosGuardiaEnLaBase)).map(() => ({
      asistencia_confirmada_at: CONFIRMADA_POR_LA_BASE,
    })),
  );
});

describe('confirmar que va — el turno de guardia propio, antes de empezar', () => {
  it('confirma el turno de guardia propio y devuelve la hora que puso la base', async () => {
    const { estado, cuerpo } = await confirmar(TURNO_GUARDIA);

    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, { asistencia_confirmada_at: CONFIRMADA_POR_LA_BASE });
    const [escritura] = escrituras();
    assert.ok(escritura, 'no se escribió la confirmación');
    assert.deepEqual(Object.keys(escritura.cuerpo), ['asistencia_confirmada_at']);
    assert.notEqual(escritura.credencial, 'Bearer clave-de-mentira', 'se escribió con la llave maestra');
    for (const filtro of [`id=eq.${TURNO_GUARDIA}`, `asistente_id=eq.${LEGAJO}`, `prestadora_id=eq.${PRESTADORA}`, 'estado=eq.programada', 'asistencia_confirmada_at=is.null']) {
      assert.ok(decodeURIComponent(escritura.url).includes(filtro), `la escritura no filtra por ${filtro}`);
    }
  });

  it('el turno de guardia de otro Asistente no existe para quien pide', async () => {
    const { estado } = await confirmar(TURNO_GUARDIA_DE_OTRO_ASISTENTE);
    assert.equal(estado, 404);
    assert.equal(escrituras().length, 0);
  });

  it('el turno de guardia de otra Prestadora no existe para quien pide', async () => {
    const { estado } = await confirmar(TURNO_GUARDIA_DE_OTRA_PRESTADORA);
    assert.equal(estado, 404);
    assert.equal(escrituras().length, 0);
  });

  it('un turno de guardia que no está programado no se confirma', async () => {
    turnosGuardiaEnLaBase[0] = turnoGuardiaDePrueba({ estado: 'cancelada' });
    const { estado } = await confirmar(TURNO_GUARDIA);
    assert.equal(estado, 404);
    assert.equal(escrituras().length, 0);
  });

  it('pasada la hora de inicio contesta que ya empezó, sin escribir', async () => {
    turnosGuardiaEnLaBase[0] = turnoGuardiaDePrueba(inicioDentroDe(-5));
    const { estado, cuerpo } = await confirmar(TURNO_GUARDIA);
    assert.equal(estado, 409);
    assert.equal(cuerpo.motivo, 'turno_guardia_ya_empezado');
    assert.equal(escrituras().length, 0);
  });

  it('con la llegada marcada contesta que ya empezó, sin escribir', async () => {
    turnosGuardiaEnLaBase[0] = turnoGuardiaDePrueba({ checkin_at: new Date().toISOString() });
    const { estado } = await confirmar(TURNO_GUARDIA);
    assert.equal(estado, 409);
    assert.equal(escrituras().length, 0);
  });

  it('confirmar dos veces devuelve la confirmación que ya estaba, sin volver a escribir', async () => {
    turnosGuardiaEnLaBase[0] = turnoGuardiaDePrueba({ asistencia_confirmada_at: CONFIRMADA_POR_LA_BASE });
    const { estado, cuerpo } = await confirmar(TURNO_GUARDIA);
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, { asistencia_confirmada_at: CONFIRMADA_POR_LA_BASE });
    assert.equal(escrituras().length, 0);
  });

  it('durante la licencia no hay turno de guardia para confirmar', async () => {
    const { fecha } = turnosGuardiaEnLaBase[0];
    ausenciasEnLaBase = [{ asistente_id: LEGAJO, fecha_inicio: fecha, fecha_fin: fecha }];
    const { estado } = await confirmar(TURNO_GUARDIA);
    assert.equal(estado, 404);
    assert.equal(escrituras().length, 0);
  });

  it('si la base no escribió ninguna fila, contesta que no lo encontró', async () => {
    respuestas.set('PATCH /rest/v1/turnos_guardia', () => []);
    const { estado } = await confirmar(TURNO_GUARDIA);
    assert.equal(estado, 404);
  });
});

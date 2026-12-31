/**
 * El registro de auditoría se entrega de a una Organización por vez.
 *
 *   npm test --prefix backend
 *
 * POR QUÉ EXISTE ESTA PRUEBA. Hasta el 2026-09-08 esta ruta le entregaba al Superadmin el
 * registro de auditoría de todas las Prestadoras a la vez, mientras que la base —con la
 * política `superadmin_lee_auditoria_de_su_permiso_vigente`— sólo le
 * dejaba leer el de la Prestadora con el permiso de acceso abierto. Los dos lados decían cosas
 * distintas; era el pendiente #158. El Desarrollador resolvió que manda el alcance de la base:
 * una Prestadora por vez, la del permiso de acceso, y para mirar otra se abre uno sobre
 * esa otra. Sin un permiso de acceso vigente, la cuenta técnica no entra a ninguna.
 *
 * Lo que se prueba no es que el código llame a `.eq()` —eso sería probar la biblioteca—, sino
 * qué termina recibiendo quien pregunta. La base de mentira aplica de verdad el filtro
 * `prestadora_id=eq.…` que le llegue: si alguien vuelve a sacar el filtro, la respuesta trae
 * las filas de las tres Organizaciones y estas pruebas fallan.
 *
 * Y se lee con la credencial del trabajo de esa misma Organización, y con ninguna otra. La prueba
 * arranca sin la llave maestra, así que una lectura que volviera a ella fallaría al pedirla.
 */
import { strict as assert } from 'node:assert';
import { after, afterEach, beforeEach, describe, it, mock } from 'node:test';
import { createServer } from 'node:http';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const SANDBOX = '00000000-0000-0000-0000-00000000000a';
const PRESTADORA_A = '11111111-1111-1111-1111-111111111111';
const PRESTADORA_B = '22222222-2222-2222-2222-222222222222';
const SUPERADMIN = '33333333-3333-3333-3333-333333333333';
const SESION = '44444444-4444-4444-4444-444444444444';

/* Tres Organizaciones con datos cargados, que es como se prueba un aislamiento: se ven los
   propios y no se ve ninguno del otro. Una consulta que devuelve vacío no probaría nada. */
const REGISTRO = [
  { id: 'ev-sandbox', prestadora_id: SANDBOX, tipo_evento: 'login', detalle: null, created_at: '2026-09-01T10:00:00Z' },
  { id: 'ev-a-1', prestadora_id: PRESTADORA_A, tipo_evento: 'login', detalle: null, created_at: '2026-09-02T10:00:00Z' },
  { id: 'ev-a-2', prestadora_id: PRESTADORA_A, tipo_evento: 'mutacion', detalle: { metodo: 'PATCH', ruta: '/api/panel/pacientes/x' }, created_at: '2026-09-02T11:00:00Z' },
  { id: 'ev-b-1', prestadora_id: PRESTADORA_B, tipo_evento: 'mutacion', detalle: { metodo: 'DELETE', ruta: '/api/panel/asistentes/y' }, created_at: '2026-09-03T10:00:00Z' },
];

/* Quién leyó la información de salud, en dos Prestadoras con datos cargados. La base de mentira
   hace lo que hace la de verdad con la sesión: cada uno ve sólo los de su Prestadora. */
const CLIENTE_A = 'c1111111-1111-1111-1111-111111111111';
const CLIENTE_B = 'c2222222-2222-2222-2222-222222222222';
const PACIENTES = [
  { id: 'pa-1', prestadora_id: PRESTADORA_A, cliente_id: CLIENTE_A, persona: { nombre_visible: 'Paciente Inventado A' } },
  { id: 'pb-1', prestadora_id: PRESTADORA_B, cliente_id: CLIENTE_B, persona: { nombre_visible: 'Paciente Inventado B' } },
];
const USUARIOS = [
  { id: 'ua-1', prestadora_id: PRESTADORA_A, nombre: 'Coordinación Inventada A' },
  { id: 'ub-1', prestadora_id: PRESTADORA_B, nombre: 'Coordinación Inventada B' },
];
const ACCESOS = [
  { id: 'acc-a-1', prestadora_id: PRESTADORA_A, usuario_id: 'ua-1', paciente_id: 'pa-1', categorias: ['reportes'], momento: '2026-11-01T10:00:00Z', origen: 'POST /api/panel/informacion-de-salud/reportes' },
  { id: 'acc-a-2', prestadora_id: PRESTADORA_A, usuario_id: null, paciente_id: 'pa-1', categorias: ['alertas'], momento: '2026-11-01T09:00:00Z', origen: 'tarea programada' },
  { id: 'acc-b-1', prestadora_id: PRESTADORA_B, usuario_id: 'ub-1', paciente_id: 'pb-1', categorias: ['reportes'], momento: '2026-11-02T10:00:00Z', origen: 'GET /api/app-asistentes/turnos-guardia/:id' },
];

/** Qué contesta la base a cada `MÉTODO /ruta`. Cada prueba prepara lo suyo. */
const respuestas = new Map();
/** Todo lo que el backend le pidió a la base, con su dirección entera —filtros incluidos—. */
let llamadas = [];

let rolDelUsuario = 'superadmin';
let prestadoraDelUsuario = SANDBOX;
/** El permiso de acceso abierto, o `null` si no hay ninguno. */
let sesionDeSoporte = null;

function sesionVigenteSobre(prestadoraId) {
  const ahora = Date.now();
  return {
    id: SESION,
    prestadora_id: prestadoraId,
    expira_at: new Date(ahora + 30 * 60 * 1000).toISOString(),
    ultima_actividad_at: new Date(ahora - 10 * 1000).toISOString(),
  };
}

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const url = new URL(req.url, 'http://interno');
    const clave = `${req.method} ${url.pathname}`;
    llamadas.push({ clave, url, credencial: req.headers.authorization, cuerpo: crudo ? JSON.parse(crudo) : null });

    const preparada = respuestas.get(clave);
    const valor = typeof preparada === 'function' ? preparada(url) : preparada;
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

// El import va después de dejar puestas las variables de entorno: la conexión a la base se arma
// en el momento en que se importa, y con la dirección que haya en ese instante.
const { default: express } = await import('express');
await import('express-async-errors');
const { panelAuditoriaRouter } = await import('../panelAuditoria.js');

const app = express();
app.use(express.json());
app.use('/api/panel/auditoria', panelAuditoriaRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/panel/auditoria`;

after(() => {
  backend.close();
  baseFalsa.close();
});

async function pedirRegistro() {
  const respuesta = await fetch(DIRECCION, {
    headers: { Authorization: sesionDePrueba(SUPERADMIN) },
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

/** La consulta al registro, tal como le llegó a la base. `undefined` si nunca se hizo. */
function consultaAlRegistro() {
  return llamadas.find((l) => l.clave === 'GET /rest/v1/auditoria_de_accesos')?.url;
}

/** Con qué credencial se hizo una llamada: rol y Prestadora, leídos de adentro de la credencial. */
function credencialDe(clave) {
  const llamada = llamadas.find((l) => l.clave === clave);
  const cuerpo64 = llamada.credencial.replace('Bearer ', '').split('.')[1];
  return JSON.parse(Buffer.from(cuerpo64, 'base64url').toString());
}

beforeEach(() => {
  llamadas = [];
  rolDelUsuario = 'superadmin';
  prestadoraDelUsuario = SANDBOX;
  sesionDeSoporte = null;
  respuestas.clear();
  respuestas.set('GET /auth/v1/user', () => ({ id: SUPERADMIN, aud: 'authenticated' }));
  respuestas.set('GET /rest/v1/usuarios', (url) => (url.searchParams.get('select') === 'id,nombre'
    ? USUARIOS.filter((u) => `eq.${u.prestadora_id}` === url.searchParams.get('prestadora_id'))
    : [{ rol: rolDelUsuario, prestadora_id: prestadoraDelUsuario }]));
  respuestas.set('GET /rest/v1/prestadoras', () => [{ zona_horaria: 'America/Argentina/Buenos_Aires' }]);
  respuestas.set('GET /rest/v1/pacientes', (url) => PACIENTES.filter((p) => p.prestadora_id === prestadoraDelUsuario
    && url.searchParams.get('cliente_id') === `eq.${p.cliente_id}`));
  respuestas.set('GET /rest/v1/consultas_a_hce', (url) => {
    const ids = (url.searchParams.get('paciente_id') ?? '').replace(/^in\.\(|\)$/g, '').split(',');
    return ACCESOS.filter((a) => a.prestadora_id === prestadoraDelUsuario && ids.includes(a.paciente_id));
  });
  respuestas.set('GET /rest/v1/permisos_de_acceso', () => (sesionDeSoporte ? [sesionDeSoporte] : []));
  respuestas.set('PATCH /rest/v1/permisos_de_acceso', () => []);
  respuestas.set('POST /rest/v1/auditoria_de_accesos', () => []);
  respuestas.set('POST /rest/v1/registro_actividad', () => []);

  /* La base de mentira aplica el filtro de verdad. Es lo que hace que estas pruebas puedan
     fallar: sin filtro, contesta las cuatro filas de las tres Organizaciones. */
  respuestas.set('GET /rest/v1/auditoria_de_accesos', (url) => {
    const filtro = url.searchParams.get('prestadora_id');
    if (!filtro) return REGISTRO;
    const prestadoraId = filtro.replace(/^eq\./, '');
    return REGISTRO.filter((fila) => fila.prestadora_id === prestadoraId);
  });
  respuestas.set('GET /rest/v1/registro_actividad', () => [{ id: 'act-1', accion: 'editar', usuarios: { nombre: 'Persona inventada' } }]);
});

const organizacionesDe = (eventos) => [...new Set(eventos.map((e) => e.prestadora_id))].sort();

// ---------------------------------------------------------------------------------------

describe('el Superadmin ve la Prestadora de su permiso de acceso, y ninguna otra', () => {
  it('con la sesión abierta sobre una Prestadora, ve esa', async () => {
    sesionDeSoporte = sesionVigenteSobre(PRESTADORA_A);
    const { estado, cuerpo } = await pedirRegistro();

    assert.equal(estado, 200);
    assert.deepEqual(organizacionesDe(cuerpo.eventos), [PRESTADORA_A]);
    assert.equal(cuerpo.eventos.length, 2);
  });

  it('con la sesión abierta sobre otra Prestadora, ve la otra y no la primera', async () => {
    sesionDeSoporte = sesionVigenteSobre(PRESTADORA_B);
    const { cuerpo } = await pedirRegistro();

    assert.deepEqual(organizacionesDe(cuerpo.eventos), [PRESTADORA_B]);
    assert.ok(
      !cuerpo.eventos.some((e) => e.prestadora_id === PRESTADORA_A),
      'se coló el registro de una Prestadora sobre la que no hay permiso de acceso'
    );
  });

  it('nunca pide el registro sin decir de qué Organización', async () => {
    sesionDeSoporte = sesionVigenteSobre(PRESTADORA_A);
    await pedirRegistro();

    const consulta = consultaAlRegistro();
    assert.ok(consulta, 'el backend no consultó el registro');
    assert.equal(
      consulta.searchParams.get('prestadora_id'),
      `eq.${PRESTADORA_A}`,
      'la consulta salió sin acotar a una Organización: así se entrega el registro entero'
    );
  });

  it('lo lee con la credencial del trabajo de esa Prestadora', async () => {
    sesionDeSoporte = sesionVigenteSobre(PRESTADORA_A);
    await pedirRegistro();

    const credencial = credencialDe('GET /rest/v1/auditoria_de_accesos');
    assert.equal(credencial.role, 'trabajo_sin_persona', 'el registro se leyó con otra credencial');
    assert.equal(credencial.prestadora_id, PRESTADORA_A, 'el registro se leyó fuera de la Prestadora');
  });
});

describe('el registro de actividad', () => {
  it('lo lee la administración con la credencial del trabajo de su Prestadora', async () => {
    rolDelUsuario = 'admin_prestadora';
    prestadoraDelUsuario = PRESTADORA_A;
    const respuesta = await fetch(`${DIRECCION}/actividad`, { headers: { Authorization: sesionDePrueba(SUPERADMIN) } });
    assert.equal(respuesta.status, 200);
    assert.equal((await respuesta.json()).actividad[0].usuarios.nombre, 'Persona inventada');

    const credencial = credencialDe('GET /rest/v1/registro_actividad');
    assert.equal(credencial.role, 'trabajo_sin_persona', 'la actividad se leyó con otra credencial');
    assert.equal(credencial.prestadora_id, PRESTADORA_A, 'la actividad se leyó fuera de la Prestadora');
    const consulta = llamadas.find((l) => l.clave === 'GET /rest/v1/registro_actividad').url;
    assert.equal(consulta.searchParams.get('prestadora_id'), `eq.${PRESTADORA_A}`);
  });

  it('el Coordinador no la lee', async () => {
    rolDelUsuario = 'coordinador';
    prestadoraDelUsuario = PRESTADORA_A;
    const respuesta = await fetch(`${DIRECCION}/actividad`, { headers: { Authorization: sesionDePrueba(SUPERADMIN) } });
    assert.equal(respuesta.status, 403);
    assert.equal(llamadas.some((l) => l.clave === 'GET /rest/v1/registro_actividad'), false);
  });
});

describe('sin permiso de acceso vigente el Superadmin no entra a ninguna Organización', () => {
  it('sin permiso, ni siquiera a la Organización de pruebas', async () => {
    sesionDeSoporte = null;
    const { estado } = await pedirRegistro();

    assert.equal(estado, 403);
    assert.equal(consultaAlRegistro(), undefined, 'el backend consultó el registro antes de negar');
  });

  it('una sesión vencida no cuenta como sesión abierta', async () => {
    sesionDeSoporte = {
      ...sesionVigenteSobre(PRESTADORA_A),
      expira_at: new Date(Date.now() - 60 * 1000).toISOString(),
    };
    const { estado } = await pedirRegistro();

    assert.equal(estado, 403);
    assert.equal(consultaAlRegistro(), undefined);

    // El cierre queda anotado en la Prestadora del permiso, con la credencial del trabajo de ella.
    const cierre = credencialDe('POST /rest/v1/auditoria_de_accesos');
    assert.equal(cierre.role, 'trabajo_sin_persona', 'el cierre se anotó con otra credencial');
    assert.equal(cierre.prestadora_id, PRESTADORA_A, 'el cierre se anotó fuera de la Prestadora del permiso');
  });

  it('una sesión sin actividad en los últimos 5 minutos tampoco', async () => {
    sesionDeSoporte = {
      ...sesionVigenteSobre(PRESTADORA_A),
      ultima_actividad_at: new Date(Date.now() - 6 * 60 * 1000).toISOString(),
    };
    const { estado } = await pedirRegistro();

    assert.equal(estado, 403);
    assert.equal(consultaAlRegistro(), undefined);
  });
});

describe('el Admin_prestadora ve lo suyo', () => {
  it('acotado a su propia Prestadora', async () => {
    rolDelUsuario = 'admin_prestadora';
    prestadoraDelUsuario = PRESTADORA_A;
    const { estado, cuerpo } = await pedirRegistro();

    assert.equal(estado, 200);
    assert.deepEqual(organizacionesDe(cuerpo.eventos), [PRESTADORA_A]);
  });

  it('y un permiso de acceso ajeno no lo mueve de ahí', async () => {
    // El permiso de acceso es de superadmin: el middleware ni lo consulta para otro rol. Si
    // alguna vez lo hiciera, este Admin_prestadora terminaría mirando otra Prestadora.
    rolDelUsuario = 'admin_prestadora';
    prestadoraDelUsuario = PRESTADORA_A;
    sesionDeSoporte = sesionVigenteSobre(PRESTADORA_B);
    const { cuerpo } = await pedirRegistro();

    assert.deepEqual(organizacionesDe(cuerpo.eventos), [PRESTADORA_A]);
  });
});

describe('falla cerrado', () => {
  it('sin Organización resuelta no se entrega nada, y no se toca la tabla', async () => {
    prestadoraDelUsuario = null;
    sesionDeSoporte = null;
    const { estado } = await pedirRegistro();

    assert.equal(estado, 403);
    assert.equal(consultaAlRegistro(), undefined, 'el backend consultó el registro antes de negar');
  });

  it('el Coordinador no entra al registro de auditoría', async () => {
    rolDelUsuario = 'coordinador';
    prestadoraDelUsuario = PRESTADORA_A;
    const { estado } = await pedirRegistro();

    assert.equal(estado, 403);
    assert.equal(consultaAlRegistro(), undefined, 'el backend consultó el registro antes de negar');
  });
});

describe('quién vio la información de salud de un Cliente', () => {
  const pedirAccesos = async (clienteId) => {
    const r = await fetch(`${DIRECCION}/accesos-a-la-informacion-de-salud/${clienteId}`, { headers: { Authorization: sesionDePrueba(SUPERADMIN) } });
    return { estado: r.status, cuerpo: await r.json() };
  };

  it('la administración ve los accesos de su Cliente, con nombres y por dónde llegaron', async () => {
    rolDelUsuario = 'admin_prestadora';
    prestadoraDelUsuario = PRESTADORA_A;
    const { estado, cuerpo } = await pedirAccesos(CLIENTE_A);

    assert.equal(estado, 200);
    assert.deepEqual(cuerpo.accesos.map((a) => a.id), ['acc-a-1', 'acc-a-2']);
    assert.equal(cuerpo.accesos[0].persona, 'Coordinación Inventada A');
    assert.equal(cuerpo.accesos[0].paciente, 'Paciente Inventado A');
    assert.equal(cuerpo.accesos[0].lugar, 'panel');
    assert.equal(cuerpo.accesos[1].persona, null);
    assert.equal(cuerpo.accesos[1].lugar, 'sistema');
  });

  it('el registro se lee con la sesión, y los nombres con el trabajo de esa Prestadora', async () => {
    rolDelUsuario = 'admin_prestadora';
    prestadoraDelUsuario = PRESTADORA_A;
    await pedirAccesos(CLIENTE_A);

    assert.notEqual(credencialDe('GET /rest/v1/consultas_a_hce').role, 'trabajo_sin_persona', 'el registro se leyó sin la sesión');
    assert.notEqual(credencialDe('GET /rest/v1/pacientes').role, 'trabajo_sin_persona', 'los Pacientes se leyeron sin la sesión');
    const nombres = llamadas.find((l) => l.clave === 'GET /rest/v1/usuarios' && l.url.searchParams.get('select') === 'id,nombre');
    const cuerpo64 = nombres.credencial.replace('Bearer ', '').split('.')[1];
    const credencial = JSON.parse(Buffer.from(cuerpo64, 'base64url').toString());
    assert.equal(credencial.role, 'trabajo_sin_persona');
    assert.equal(credencial.prestadora_id, PRESTADORA_A);
  });

  it('un Cliente de otra Prestadora no trae nada', async () => {
    rolDelUsuario = 'admin_prestadora';
    prestadoraDelUsuario = PRESTADORA_A;
    const { estado, cuerpo } = await pedirAccesos(CLIENTE_B);

    assert.equal(estado, 200);
    assert.deepEqual(cuerpo.accesos, []);
    assert.equal(llamadas.some((l) => l.clave === 'GET /rest/v1/consultas_a_hce'), false);
  });

  it('cada Prestadora ve lo suyo y no lo de la otra', async () => {
    rolDelUsuario = 'admin_prestadora';
    prestadoraDelUsuario = PRESTADORA_B;
    const { cuerpo } = await pedirAccesos(CLIENTE_B);
    assert.deepEqual(cuerpo.accesos.map((a) => a.id), ['acc-b-1']);
    assert.equal(cuerpo.accesos[0].lugar, 'aplicacion_asistentes');
  });

  it('el Coordinador no lo ve, y no se consulta nada', async () => {
    rolDelUsuario = 'coordinador';
    prestadoraDelUsuario = PRESTADORA_A;
    const { estado } = await pedirAccesos(CLIENTE_A);
    assert.equal(estado, 403);
    assert.equal(llamadas.some((l) => ['GET /rest/v1/pacientes', 'GET /rest/v1/consultas_a_hce'].includes(l.clave)), false);
  });

  it('el renglón sin persona sigue saliendo con la columna vacía', async () => {
    rolDelUsuario = 'admin_prestadora';
    prestadoraDelUsuario = PRESTADORA_A;
    const { cuerpo } = await pedirAccesos(CLIENTE_A);
    assert.deepEqual(Object.keys(cuerpo.accesos[1]).sort(), ['categorias', 'id', 'lugar', 'momento', 'paciente', 'persona']);
  });

  it('un identificador mal formado no llega a la base', async () => {
    rolDelUsuario = 'admin_prestadora';
    prestadoraDelUsuario = PRESTADORA_A;
    const { estado } = await pedirAccesos('no-es-un-id');
    assert.equal(estado, 400);
    assert.equal(llamadas.some((l) => l.clave === 'GET /rest/v1/pacientes'), false);
  });
});

describe('el año del registro de accesos que se va a borrar', () => {
  const anioDeHoy = new Date().getUTCFullYear();
  const enDias = (dias) => new Date(Date.now() + dias * 86400000).toISOString().slice(0, 10);
  /* La base contesta, para la Prestadora de la sesión, el año más viejo, cuándo vence y cuándo
     salen los avisos. La de mentira hace lo mismo con dos Prestadoras con datos cargados: la A ya
     pasó el preaviso, la B todavía no llegó. */
  const VENCE = {
    [PRESTADORA_A]: { anio: anioDeHoy - 3, desde: `${anioDeHoy - 3}-01-01T00:00:00Z`, hasta: `${anioDeHoy - 2}-01-01T00:00:00Z`, se_borra_el: enDias(20), preaviso_el: enDias(-40), notificacion_el: enDias(-10) },
    [PRESTADORA_B]: { anio: anioDeHoy - 1, desde: `${anioDeHoy - 1}-01-01T00:00:00Z`, hasta: `${anioDeHoy}-01-01T00:00:00Z`, se_borra_el: enDias(61), preaviso_el: enDias(1), notificacion_el: enDias(31) },
  };
  const VIEJOS = [
    { id: 'v-a-1', prestadora_id: PRESTADORA_A, usuario_id: 'ua-1', paciente_id: 'pa-1', categorias: ['reportes'], momento: `${anioDeHoy - 3}-05-01T10:00:00Z`, origen: 'GET /api/panel/x' },
    { id: 'v-a-2', prestadora_id: PRESTADORA_A, usuario_id: 'ua-1', paciente_id: 'pa-1', categorias: ['alertas'], momento: `${anioDeHoy - 2}-05-01T10:00:00Z`, origen: 'GET /api/panel/x' },
    { id: 'v-b-1', prestadora_id: PRESTADORA_B, usuario_id: 'ub-1', paciente_id: 'pb-1', categorias: ['reportes'], momento: `${anioDeHoy - 3}-05-01T10:00:00Z`, origen: 'GET /api/panel/x' },
  ];

  beforeEach(() => {
    respuestas.set('POST /rest/v1/rpc/consultas_a_hce_por_vencer', () => (VENCE[prestadoraDelUsuario] ? [VENCE[prestadoraDelUsuario]] : []));
    /* La función de exportación de la base contesta, para la Prestadora de la sesión, el año que
       vence con sus renglones y el nombre visible de cada Paciente nombrado en ellos. */
    respuestas.set('POST /rest/v1/rpc/exportar_registro_de_accesos_por_borrar', () => {
      const vence = VENCE[prestadoraDelUsuario];
      if (!vence) return null;
      const renglones = VIEJOS.filter((a) => a.prestadora_id === prestadoraDelUsuario
        && Date.parse(a.momento) >= Date.parse(vence.desde) && Date.parse(a.momento) < Date.parse(vence.hasta));
      const pacientes = PACIENTES.filter((p) => p.prestadora_id === prestadoraDelUsuario && renglones.some((r) => r.paciente_id === p.id))
        .map((p) => ({ id: p.id, nombre_visible: p.persona.nombre_visible }));
      return { anio: vence.anio, desde: vence.desde, hasta: vence.hasta, renglones, pacientes };
    });
  });

  const pedir = async (ruta = '') => {
    const r = await fetch(`${DIRECCION}/registro-de-accesos-por-borrar${ruta}`, { headers: { Authorization: sesionDePrueba(SUPERADMIN) } });
    return { estado: r.status, cuerpo: await r.json() };
  };

  it('desde el preaviso hasta el borrado se avisa', async () => {
    rolDelUsuario = 'admin_prestadora';
    prestadoraDelUsuario = PRESTADORA_A;
    const { estado, cuerpo } = await pedir();
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, { anio: anioDeHoy - 3, se_borra_el: enDias(20) });
    assert.notEqual(credencialDe('POST /rest/v1/rpc/consultas_a_hce_por_vencer').role, 'trabajo_sin_persona', 'se preguntó sin la sesión');
  });

  it('antes del preaviso no hay nada que decir, ni nada que bajar', async () => {
    rolDelUsuario = 'admin_prestadora';
    prestadoraDelUsuario = PRESTADORA_B;
    assert.deepEqual((await pedir()).cuerpo, {});
    const { cuerpo } = await pedir('/renglones');
    assert.deepEqual(cuerpo.accesos, []);
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/rpc/exportar_registro_de_accesos_por_borrar'), false);
  });

  it('sin plazo para el país no hay aviso', async () => {
    rolDelUsuario = 'admin_prestadora';
    prestadoraDelUsuario = SANDBOX;
    assert.deepEqual((await pedir()).cuerpo, {});
  });

  it('la descarga trae sólo ese año y sólo de su Prestadora, con las columnas de la Ficha', async () => {
    rolDelUsuario = 'admin_prestadora';
    prestadoraDelUsuario = PRESTADORA_A;
    const { estado, cuerpo } = await pedir('/renglones');
    assert.equal(estado, 200);
    assert.equal(cuerpo.anio, anioDeHoy - 3);
    assert.deepEqual(cuerpo.accesos.map((a) => a.id), ['v-a-1']);
    assert.equal(cuerpo.accesos[0].persona, 'Coordinación Inventada A');
    assert.equal(cuerpo.accesos[0].paciente, 'Paciente Inventado A');
    assert.equal(cuerpo.accesos[0].lugar, 'panel');
    assert.notEqual(credencialDe('POST /rest/v1/rpc/exportar_registro_de_accesos_por_borrar').role, 'trabajo_sin_persona', 'el registro se leyó sin la sesión');
    assert.equal(llamadas.some((l) => l.clave === 'GET /rest/v1/consultas_a_hce'), false, 'el registro no se lee directo');
  });

  it('el Coordinador no lo ve ni lo baja, y no se pregunta nada', async () => {
    rolDelUsuario = 'coordinador';
    prestadoraDelUsuario = PRESTADORA_A;
    assert.equal((await pedir()).estado, 403);
    assert.equal((await pedir('/renglones')).estado, 403);
    assert.equal(llamadas.some((l) => l.clave.startsWith('POST /rest/v1/rpc/') && !l.clave.endsWith('/estado_de_la_consulta_de_la_sesion')), false);
  });

  it('la descarga queda anotada como exportación, sin la parte de la consulta', async () => {
    rolDelUsuario = 'admin_prestadora';
    prestadoraDelUsuario = PRESTADORA_A;
    await fetch(`${DIRECCION}/registro-de-accesos-por-borrar/renglones?nombre=x`, { headers: { Authorization: sesionDePrueba(SUPERADMIN) } });
    const [renglon] = renglonesDelRegistro('exportacion');
    assert.ok(renglon, 'la descarga no quedó anotada');
    assert.deepEqual(renglon.detalle, { metodo: 'GET', ruta: '/api/panel/auditoria/registro-de-accesos-por-borrar/renglones' });
    assert.equal(renglon.prestadora_id, PRESTADORA_A);
  });

  it('si la descarga no se pudo anotar, no se entrega', async () => {
    rolDelUsuario = 'admin_prestadora';
    prestadoraDelUsuario = PRESTADORA_A;
    respuestas.delete('POST /rest/v1/registro_actividad');
    const { estado, cuerpo } = await pedir('/renglones');
    assert.ok(estado >= 500, `contestó ${estado}`);
    assert.equal(cuerpo.accesos, undefined);
  });

  describe('el día del preaviso es el de la Prestadora, no el del reloj del servidor', () => {
    // A las 20 en hora universal del 1 de marzo, en Kiritimati ya es 2 de marzo: el día del preaviso.
    beforeEach(() => {
      mock.timers.enable({ apis: ['Date'], now: new Date('2026-03-01T20:00:00Z') });
      rolDelUsuario = 'admin_prestadora';
      prestadoraDelUsuario = PRESTADORA_A;
      respuestas.set('GET /rest/v1/prestadoras', () => [{ zona_horaria: 'Pacific/Kiritimati' }]);
      respuestas.set('POST /rest/v1/rpc/consultas_a_hce_por_vencer', () => [
        { anio: 2023, desde: '2023-01-01T00:00:00Z', hasta: '2024-01-01T00:00:00Z', se_borra_el: '2026-05-01', preaviso_el: '2026-03-02', notificacion_el: '2026-04-01' },
      ]);
    });
    afterEach(() => mock.timers.reset());

    it('el día del preaviso en la Prestadora ya se avisa', async () => {
      const { estado, cuerpo } = await pedir();
      assert.equal(estado, 200);
      assert.deepEqual(cuerpo, { anio: 2023, se_borra_el: '2026-05-01' });
      assert.notEqual(credencialDe('GET /rest/v1/prestadoras').role, 'trabajo_sin_persona', 'la zona se leyó sin la sesión');
    });

    it('sin la zona de la Prestadora no se contesta y se avisa', async () => {
      respuestas.set('GET /rest/v1/prestadoras', () => [{ zona_horaria: null }]);
      const { estado, cuerpo } = await pedir();
      assert.equal(estado, 500);
      assert.equal(cuerpo.error, 'falla_del_sistema');
    });
  });
});

/** Los renglones que el backend mandó a escribir al registro de actividad con esa acción. */
function renglonesDelRegistro(accion) {
  return llamadas
    .filter((l) => l.clave === 'POST /rest/v1/registro_actividad')
    .map((l) => (Array.isArray(l.cuerpo) ? l.cuerpo[0] : l.cuerpo))
    .filter((r) => r?.accion === accion);
}

describe('ver el registro de accesos queda anotado siempre', () => {
  const pedirAccesos = (clienteId) => fetch(`${DIRECCION}/accesos-a-la-informacion-de-salud/${clienteId}`, { headers: { Authorization: sesionDePrueba(SUPERADMIN) } });

  it('mirar los accesos de un Cliente deja su renglón, con quién y en qué Prestadora', async () => {
    rolDelUsuario = 'admin_prestadora';
    prestadoraDelUsuario = PRESTADORA_A;
    assert.equal((await pedirAccesos(CLIENTE_A)).status, 200);
    const [renglon] = renglonesDelRegistro('consulta_del_registro_de_accesos');
    assert.ok(renglon, 'la consulta no quedó anotada');
    assert.equal(renglon.usuario_id, SUPERADMIN);
    assert.equal(renglon.prestadora_id, PRESTADORA_A);
    assert.equal(renglon.registro_id, CLIENTE_A);
    assert.deepEqual(renglon.detalle, { vista: 'ficha_del_cliente' });
    const credencial = credencialDe('POST /rest/v1/registro_actividad');
    assert.equal(credencial.role, 'trabajo_sin_persona');
    assert.equal(credencial.prestadora_id, PRESTADORA_A);
  });

  it('aunque el Cliente no tenga accesos, la consulta se anota igual', async () => {
    rolDelUsuario = 'admin_prestadora';
    prestadoraDelUsuario = PRESTADORA_A;
    assert.equal((await pedirAccesos(CLIENTE_B)).status, 200);
    assert.equal(renglonesDelRegistro('consulta_del_registro_de_accesos').length, 1);
  });

  it('si el renglón no se pudo escribir, no se entrega nada', async () => {
    rolDelUsuario = 'admin_prestadora';
    prestadoraDelUsuario = PRESTADORA_A;
    respuestas.delete('POST /rest/v1/registro_actividad');
    const respuesta = await pedirAccesos(CLIENTE_A);
    assert.ok(respuesta.status >= 500, `contestó ${respuesta.status}`);
    assert.equal((await respuesta.json()).accesos, undefined);
  });

  it('a quien no tiene permiso no se le anota nada, porque no vio nada', async () => {
    rolDelUsuario = 'coordinador';
    prestadoraDelUsuario = PRESTADORA_A;
    assert.equal((await pedirAccesos(CLIENTE_A)).status, 403);
    assert.equal(renglonesDelRegistro('consulta_del_registro_de_accesos').length, 0);
  });
});

describe('la revisión del registro de accesos', () => {
  const FUERA_DE_LO_NORMAL = {
    [PRESTADORA_A]: [
      { consulta_id: 'acc-a-1', usuario_id: 'ua-1', persona: 'Coordinación Inventada A', paciente_id: 'pa-1', paciente: 'Paciente Inventado A', categorias: ['reportes'], momento: '2026-11-01T03:00:00Z', origen: 'POST /api/panel/informacion-de-salud/reportes', motivos: ['fuera_del_horario', 'sin_relacion_con_el_paciente'] },
    ],
    [PRESTADORA_B]: [
      { consulta_id: 'acc-b-1', usuario_id: 'ub-1', persona: 'Coordinación Inventada B', paciente_id: 'pb-1', paciente: 'Paciente Inventado B', categorias: ['reportes'], momento: '2026-11-02T10:00:00Z', origen: 'GET /api/app-asistentes/turnos-guardia/:id', motivos: ['volumen_inusual'] },
    ],
  };
  const RESUMEN = {
    [PRESTADORA_A]: [{ usuario_id: 'ua-1', persona: 'Coordinación Inventada A', pacientes_distintos: 3, accesos: 12, accesos_de_emergencia: 1 }],
    [PRESTADORA_B]: [{ usuario_id: 'ub-1', persona: 'Coordinación Inventada B', pacientes_distintos: 1, accesos: 2, accesos_de_emergencia: 0 }],
  };
  const CONSTANCIAS = [
    { id: 'co-a-1', prestadora_id: PRESTADORA_A, desde: '2026-10-01', hasta: '2026-10-31', revisado_por: 'ua-1', revisado_en: '2026-11-03T12:00:00Z', observaciones: null },
    { id: 'co-b-1', prestadora_id: PRESTADORA_B, desde: '2026-10-01', hasta: '2026-10-31', revisado_por: 'ub-1', revisado_en: '2026-11-04T12:00:00Z', observaciones: 'Revisado sin novedades' },
  ];

  beforeEach(() => {
    /* La base de mentira hace lo que la de verdad con la sesión: contesta lo de la Prestadora de
       quien pide, y nada de la otra. */
    respuestas.set('POST /rest/v1/rpc/accesos_fuera_de_lo_normal', () => FUERA_DE_LO_NORMAL[prestadoraDelUsuario] ?? []);
    respuestas.set('POST /rest/v1/rpc/resumen_del_registro_de_accesos_por_persona', () => RESUMEN[prestadoraDelUsuario] ?? []);
    respuestas.set('GET /rest/v1/constancias_de_revision_del_registro_de_accesos', () => CONSTANCIAS.filter((c) => c.prestadora_id === prestadoraDelUsuario));
    respuestas.set('POST /rest/v1/constancias_de_revision_del_registro_de_accesos', () => [
      { id: 'co-nueva', desde: '2026-11-01', hasta: '2026-11-15', revisado_por: 'ua-1', revisado_en: '2026-11-17T12:00:00Z', observaciones: 'Sin novedades' },
    ]);
  });

  const pedir = async (ruta, opciones = {}) => {
    const r = await fetch(`${DIRECCION}${ruta}`, {
      ...opciones,
      headers: { Authorization: sesionDePrueba(SUPERADMIN), 'Content-Type': 'application/json', ...(opciones.headers ?? {}) },
    });
    return { estado: r.status, cuerpo: await r.json() };
  };

  it('la administración ve los accesos fuera de lo normal del período, con sus motivos', async () => {
    rolDelUsuario = 'admin_prestadora';
    prestadoraDelUsuario = PRESTADORA_A;
    const { estado, cuerpo } = await pedir('/accesos-fuera-de-lo-normal?desde=2026-11-01&hasta=2026-11-15');
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo.accesos, [{
      id: 'acc-a-1',
      momento: '2026-11-01T03:00:00Z',
      persona: 'Coordinación Inventada A',
      paciente: 'Paciente Inventado A',
      categorias: ['reportes'],
      lugar: 'panel',
      motivos: ['fuera_del_horario', 'sin_relacion_con_el_paciente'],
    }]);

    const llamada = llamadas.find((l) => l.clave === 'POST /rest/v1/rpc/accesos_fuera_de_lo_normal');
    assert.deepEqual(llamada.cuerpo, { p_desde: '2026-11-01', p_hasta: '2026-11-15' });
    assert.notEqual(credencialDe('POST /rest/v1/rpc/accesos_fuera_de_lo_normal').role, 'trabajo_sin_persona', 'se preguntó sin la sesión');
  });

  it('cada Prestadora ve lo suyo y no lo de la otra', async () => {
    rolDelUsuario = 'admin_prestadora';
    prestadoraDelUsuario = PRESTADORA_B;
    const { cuerpo } = await pedir('/accesos-fuera-de-lo-normal?desde=2026-11-01&hasta=2026-11-15');
    assert.deepEqual(cuerpo.accesos.map((a) => a.id), ['acc-b-1']);
  });

  it('mirar los accesos fuera de lo normal queda anotado, con el período', async () => {
    rolDelUsuario = 'admin_prestadora';
    prestadoraDelUsuario = PRESTADORA_A;
    await pedir('/accesos-fuera-de-lo-normal?desde=2026-11-01&hasta=2026-11-15');
    const [renglon] = renglonesDelRegistro('consulta_del_registro_de_accesos');
    assert.deepEqual(renglon.detalle, { vista: 'fuera_de_lo_normal', desde: '2026-11-01', hasta: '2026-11-15' });
  });

  it('si no se pudo anotar, no se entrega', async () => {
    rolDelUsuario = 'admin_prestadora';
    prestadoraDelUsuario = PRESTADORA_A;
    respuestas.delete('POST /rest/v1/registro_actividad');
    const { estado, cuerpo } = await pedir('/accesos-fuera-de-lo-normal?desde=2026-11-01&hasta=2026-11-15');
    assert.ok(estado >= 500, `contestó ${estado}`);
    assert.equal(cuerpo.accesos, undefined);
  });

  it('el resumen por persona trae pacientes distintos, accesos y accesos de emergencia, y queda anotado', async () => {
    rolDelUsuario = 'admin_prestadora';
    prestadoraDelUsuario = PRESTADORA_A;
    const { estado, cuerpo } = await pedir('/resumen-por-persona?desde=2026-10-01&hasta=2026-10-31');
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo.personas, RESUMEN[PRESTADORA_A]);
    const [renglon] = renglonesDelRegistro('consulta_del_registro_de_accesos');
    assert.deepEqual(renglon.detalle, { vista: 'resumen_por_persona', desde: '2026-10-01', hasta: '2026-10-31' });
  });

  for (const consulta of ['', '?desde=2026-11-01', '?desde=2026-11-15&hasta=2026-11-01', '?desde=2026-02-30&hasta=2026-03-01', '?desde=ayer&hasta=hoy']) {
    it(`un período mal formado (${consulta || 'sin período'}) no llega a la base`, async () => {
      rolDelUsuario = 'admin_prestadora';
      prestadoraDelUsuario = PRESTADORA_A;
      for (const ruta of ['/accesos-fuera-de-lo-normal', '/resumen-por-persona']) {
        const { estado, cuerpo } = await pedir(`${ruta}${consulta}`);
        assert.equal(estado, 400);
        assert.equal(cuerpo.motivo, consulta.includes('hasta=2026-11-01') ? 'fechas_al_reves' : 'fecha_invalida');
      }
      assert.equal(llamadas.some((l) => l.clave.startsWith('POST /rest/v1/rpc/')), false);
    });
  }

  it('el Coordinador no ve nada de la revisión, y no se pregunta nada', async () => {
    rolDelUsuario = 'coordinador';
    prestadoraDelUsuario = PRESTADORA_A;
    assert.equal((await pedir('/accesos-fuera-de-lo-normal?desde=2026-11-01&hasta=2026-11-15')).estado, 403);
    assert.equal((await pedir('/resumen-por-persona?desde=2026-11-01&hasta=2026-11-15')).estado, 403);
    assert.equal((await pedir('/constancias-de-revision')).estado, 403);
    const firma = await pedir('/constancias-de-revision', { method: 'POST', body: JSON.stringify({ desde: '2026-11-01', hasta: '2026-11-15' }) });
    assert.equal(firma.estado, 403);
    assert.equal(llamadas.some((l) => l.clave.startsWith('POST /rest/v1/rpc/') || l.clave.includes('constancias_de_revision')), false);
  });

  it('la administración firma la constancia: del pedido sólo se toman el período y las observaciones', async () => {
    rolDelUsuario = 'admin_prestadora';
    prestadoraDelUsuario = PRESTADORA_A;
    const { estado, cuerpo } = await pedir('/constancias-de-revision', {
      method: 'POST',
      body: JSON.stringify({ desde: '2026-11-01', hasta: '2026-11-15', observaciones: '  Sin novedades  ', revisado_por: 'ub-1', prestadora_id: PRESTADORA_B }),
    });
    assert.equal(estado, 201);
    assert.equal(cuerpo.constancia.id, 'co-nueva');
    assert.equal(cuerpo.constancia.persona, 'Coordinación Inventada A');

    const llamada = llamadas.find((l) => l.clave === 'POST /rest/v1/constancias_de_revision_del_registro_de_accesos');
    const fila = Array.isArray(llamada.cuerpo) ? llamada.cuerpo[0] : llamada.cuerpo;
    assert.deepEqual(fila, { desde: '2026-11-01', hasta: '2026-11-15', observaciones: 'Sin novedades' });
    assert.notEqual(credencialDe('POST /rest/v1/constancias_de_revision_del_registro_de_accesos').role, 'trabajo_sin_persona', 'se firmó sin la sesión');
  });

  it('una constancia sin período válido o con observaciones demasiado largas no llega a la base', async () => {
    rolDelUsuario = 'admin_prestadora';
    prestadoraDelUsuario = PRESTADORA_A;
    const sinPeriodo = await pedir('/constancias-de-revision', { method: 'POST', body: JSON.stringify({ desde: '2026-11-15', hasta: '2026-11-01' }) });
    assert.equal(sinPeriodo.estado, 400);
    const larga = await pedir('/constancias-de-revision', { method: 'POST', body: JSON.stringify({ desde: '2026-11-01', hasta: '2026-11-15', observaciones: 'x'.repeat(2001) }) });
    assert.equal(larga.estado, 400);
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/constancias_de_revision_del_registro_de_accesos'), false);
  });

  it('las constancias firmadas se listan con el nombre de quien firmó, sólo las de su Prestadora', async () => {
    rolDelUsuario = 'admin_prestadora';
    prestadoraDelUsuario = PRESTADORA_B;
    const { estado, cuerpo } = await pedir('/constancias-de-revision?desde=2026-10-15&hasta=2026-11-15');
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo.constancias.map((c) => [c.id, c.persona]), [['co-b-1', 'Coordinación Inventada B']]);

    const consulta = llamadas.find((l) => l.clave === 'GET /rest/v1/constancias_de_revision_del_registro_de_accesos').url;
    assert.equal(consulta.searchParams.get('desde'), 'lte.2026-11-15');
    assert.equal(consulta.searchParams.get('hasta'), 'gte.2026-10-15');
  });
});

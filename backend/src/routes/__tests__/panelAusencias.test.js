/**
 * El certificado médico de una ausencia: subirlo y volver a verlo.
 *
 *   node --test backend/src/routes/__tests__/panelAusencias.test.js
 *
 * POR QUÉ EXISTE ESTA PRUEBA. La ruta (`../panelAusencias.js`) entra a la base y al depósito con
 * la credencial de quien pide, y es la base la que decide qué ausencias alcanza: el Administrador,
 * las de su Prestadora; quien coordina, las de su zona (`coordinador_gestiona_ausencias_de_su_zona`).
 * Lo que hay que sostener acá es que ninguna consulta vuelva a la llave maestra.
 *
 * La base es de mentira y contesta por HTTP como la de verdad. Con la credencial de quien pide imita
 * la política: las ausencias de su Prestadora, y a quien coordina sólo si el Asistente es de su
 * zona. Con la llave maestra contesta todas, sin mirar a nadie. Con el sistema roto —una consulta de
 * vuelta con la llave maestra— la ausencia ajena y la de otra zona aparecen y la prueba falla.
 *
 * Datos inventados, como manda CLAUDE.md §6.
 */
import { strict as assert } from 'node:assert';
import { after, afterEach, beforeEach, describe, it, mock } from 'node:test';
import { createServer } from 'node:http';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';

const PRESTADORA = '11111111-1111-1111-1111-111111111111';
const OTRA_PRESTADORA = '99999999-9999-9999-9999-999999999999';
const USUARIO = '22222222-2222-2222-2222-222222222222';
const AUSENCIA = '33333333-3333-3333-3333-333333333333';
const ASISTENTE = '44444444-4444-4444-4444-444444444444';

/** La llave maestra, tal como la manda la conexión del backend. */
const LLAVE_MAESTRA = 'Bearer clave-de-mentira';

const respuestas = new Map();
let llamadas = [];
let rolDelUsuario = 'admin_prestadora';
let asistenteEnLaZona = true;

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const ruta = new URL(req.url, 'http://interno').pathname;
    const clave = `${req.method} ${ruta}`;
    llamadas.push({ clave, url: req.url, credencial: req.headers.authorization });

    if (ruta.startsWith('/storage/v1/')) {
      const cuerpo = ruta.includes('/object/sign/')
        ? { signedURL: `${ruta.replace('/storage/v1', '')}?token=enlace-de-mentira` }
        : { Key: ruta };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(cuerpo));
      return;
    }

    const preparada = respuestas.get(clave);
    const valor = typeof preparada === 'function'
      ? preparada(req.headers.authorization, req.url, crudo ? JSON.parse(crudo) : null)
      : preparada;
    if (valor === undefined) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: `la prueba no preparó respuesta para ${clave}` }));
      return;
    }

    const unoSolo = (req.headers.accept || '').includes('vnd.pgrst.object+json');
    if (unoSolo && Array.isArray(valor) && valor.length === 0) {
      res.writeHead(406, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ code: 'PGRST116', message: 'no hay filas' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(unoSolo && Array.isArray(valor) ? valor[0] ?? null : valor));
  });
});

// Esta prueba contesta `funciones_habilitadas` desde su propia base, y no la de `entradaDePrueba.js`.
globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;
let funciones;

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;

const { default: express } = await import('express');
await import('express-async-errors');
const { panelAusenciasRouter } = await import('../panelAusencias.js');

const app = express();
app.use(express.json());
app.use('/api/panel/ausencias', panelAusenciasRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/panel/ausencias`;

after(() => {
  backend.close();
  baseFalsa.close();
});

async function subir(ausenciaId) {
  const cuerpo = new FormData();
  cuerpo.append('archivo', new Blob([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34])], { type: 'application/pdf' }), 'certificado.pdf');
  const respuesta = await fetch(`${DIRECCION}/${ausenciaId}/certificado`, {
    method: 'POST',
    headers: { Authorization: sesionDePrueba(USUARIO) },
    body: cuerpo,
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

async function pedirDireccion(ausenciaId) {
  const respuesta = await fetch(`${DIRECCION}/${ausenciaId}/certificado-url`, {
    headers: { Authorization: sesionDePrueba(USUARIO) },
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

function unaAusencia(cambios = {}) {
  return {
    id: AUSENCIA,
    prestadora_id: PRESTADORA,
    asistente_id: ASISTENTE,
    certificado_url: `${PRESTADORA}/${AUSENCIA}/certificado.pdf`,
    ...cambios,
  };
}

/** Las ausencias que hay en la base, para leerlas o escribirlas. */
function ausenciasEnLaBase(...filas) {
  const contestar = (credencial) => {
    if (credencial === LLAVE_MAESTRA) return filas;
    if (rolDelUsuario === 'coordinador' && !asistenteEnLaZona) return [];
    return filas.filter((fila) => fila.prestadora_id === PRESTADORA);
  };
  respuestas.set('GET /rest/v1/ausencias', contestar);
  respuestas.set('PATCH /rest/v1/ausencias', (credencial) =>
    contestar(credencial).map((fila) => ({ id: fila.id })));
}

beforeEach(() => {
  llamadas = [];
  rolDelUsuario = 'admin_prestadora';
  asistenteEnLaZona = true;
  respuestas.clear();
  respuestas.set('GET /auth/v1/user', () => ({ id: USUARIO, aud: 'authenticated' }));
  respuestas.set('GET /rest/v1/usuarios', () => [{ rol: rolDelUsuario, prestadora_id: PRESTADORA }]);
  respuestas.set('POST /rest/v1/rpc/tiene_permiso_la_sesion', () => true);
  respuestas.set('POST /rest/v1/registro_actividad', () => []);
  funciones = { [claveDeFuncion('directa.habilitado')]: true, [claveDeFuncion('directa.ausencias')]: true };
  respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => funciones);
});

/** Nada de lo que hizo la ruta fue con la llave maestra. */
function conLaCredencialDeQuienPide() {
  for (const llamada of llamadas) {
    assert.notEqual(llamada.credencial, LLAVE_MAESTRA, `${llamada.clave} fue con la llave maestra`);
  }
}

/** Leer qué funciones tiene la Prestadora no graba nada. */
const esLaLecturaDeFunciones = (l) => l.clave === 'POST /rest/v1/rpc/funciones_habilitadas';

describe('subir el certificado de una ausencia', () => {
  it('quien coordina sube el certificado de una ausencia de su zona', async () => {
    rolDelUsuario = 'coordinador';
    ausenciasEnLaBase(unaAusencia());

    const { estado, cuerpo } = await subir(AUSENCIA);

    assert.equal(estado, 200);
    assert.equal(cuerpo.ok, true);
    const subida = llamadas.find((l) => l.clave.startsWith('POST /storage/v1/object/'));
    assert.equal(subida.clave, `POST /storage/v1/object/certificados-medicos/${PRESTADORA}/${AUSENCIA}/certificado.pdf`);
    conLaCredencialDeQuienPide();
  });

  it('la ausencia de otra zona no existe para quien coordina, y nada se sube', async () => {
    rolDelUsuario = 'coordinador';
    asistenteEnLaZona = false;
    ausenciasEnLaBase(unaAusencia());

    const { estado } = await subir(AUSENCIA);

    assert.equal(estado, 404);
    assert.equal(llamadas.some((l) => l.clave.startsWith('POST /storage/v1/')), false);
  });

  it('la ausencia de otra Prestadora no existe para ésta, y nada se sube a su nombre', async () => {
    ausenciasEnLaBase(unaAusencia({ prestadora_id: OTRA_PRESTADORA }));

    const { estado } = await subir(AUSENCIA);

    assert.equal(estado, 404);
    assert.equal(llamadas.some((l) => l.clave.startsWith('POST /storage/v1/')), false);
  });
});

describe('el enlace temporal del certificado', () => {
  it('quien coordina ve el certificado de una ausencia de su zona', async () => {
    rolDelUsuario = 'coordinador';
    ausenciasEnLaBase(unaAusencia());

    const { estado, cuerpo } = await pedirDireccion(AUSENCIA);

    assert.equal(estado, 200);
    assert.ok(cuerpo.url.includes(`/object/sign/certificados-medicos/${PRESTADORA}/${AUSENCIA}/certificado.pdf`));
    conLaCredencialDeQuienPide();
  });

  it('la ausencia de otra zona no recibe enlace', async () => {
    rolDelUsuario = 'coordinador';
    asistenteEnLaZona = false;
    ausenciasEnLaBase(unaAusencia());

    const { estado } = await pedirDireccion(AUSENCIA);

    assert.equal(estado, 404);
    assert.equal(llamadas.some((l) => l.clave.startsWith('POST /storage/v1/')), false);
  });

  it('la ausencia de otra Prestadora no recibe enlace', async () => {
    ausenciasEnLaBase(unaAusencia({ prestadora_id: OTRA_PRESTADORA }));

    const { estado } = await pedirDireccion(AUSENCIA);

    assert.equal(estado, 404);
    assert.equal(llamadas.some((l) => l.clave.startsWith('POST /storage/v1/')), false);
  });
});

describe('una falla de la base al leer la ausencia', () => {
  it('no se contesta como ausencia inexistente, ni al subir el certificado ni al pedir el enlace', async () => {
    for (const llamar of [subir, pedirDireccion]) {
      const { estado } = await llamar(AUSENCIA);
      assert.equal(estado, 500);
    }
  });
});

describe('cubrir una ausencia desde el día de hoy de la Prestadora', () => {
  const SUSTITUTO = '55555555-5555-5555-5555-555555555555';

  async function cubrir() {
    const respuesta = await fetch(`${DIRECCION}/${AUSENCIA}/cobertura`, {
      method: 'POST',
      headers: { Authorization: sesionDePrueba(USUARIO), 'Content-Type': 'application/json' },
      body: JSON.stringify({ asistente_sustituto_id: SUSTITUTO }),
    });
    return { estado: respuesta.status, cuerpo: await respuesta.json() };
  }

  // A las 20 en hora universal del 1 de marzo, en Kiritimati ya es 2 de marzo.
  beforeEach(() => {
    mock.timers.enable({ apis: ['Date'], now: new Date('2026-03-01T20:00:00Z') });
    ausenciasEnLaBase(unaAusencia({ fecha_inicio: '2026-02-20', fecha_fin: '2026-03-10', fecha_vuelta_real: null }));
    respuestas.set('GET /rest/v1/asistentes', () => [{ id: SUSTITUTO }]);
    respuestas.set('GET /rest/v1/prestadoras', () => [{ zona_horaria: 'Pacific/Kiritimati' }]);
    respuestas.set('GET /rest/v1/turnos_guardia', () => []);
    respuestas.set('GET /rest/v1/coberturas_de_ausencia', () => []);
  });
  afterEach(() => mock.timers.reset());

  it('los turnos de guardia a cubrir empiezan el día de hoy de la Prestadora', async () => {
    const { estado } = await cubrir();
    assert.equal(estado, 200);
    const consulta = llamadas.find((l) => l.clave === 'GET /rest/v1/turnos_guardia');
    assert.ok(consulta.url.includes('fecha=gte.2026-03-02'), consulta.url);
    const zona = llamadas.find((l) => l.clave === 'GET /rest/v1/prestadoras');
    assert.equal(zona.credencial, sesionDePrueba(USUARIO));
  });

  it('si no se puede leer al sustituto, se contesta una falla y no que no existe', async () => {
    respuestas.delete('GET /rest/v1/asistentes');
    const { estado } = await cubrir();
    assert.equal(estado, 500);
  });

  it('sin la zona de la Prestadora no se cubre nada y se avisa', async () => {
    respuestas.set('GET /rest/v1/prestadoras', () => [{ zona_horaria: null }]);
    const { estado, cuerpo } = await cubrir();
    assert.equal(estado, 500);
    assert.equal(cuerpo.error, 'falla_del_sistema');
    assert.equal(llamadas.some((l) => l.clave === 'GET /rest/v1/turnos_guardia'), false);
  });
});

describe('los viáticos al cubrir una ausencia', () => {
  const SUSTITUTO = '55555555-5555-5555-5555-555555555555';
  const COBERTURA = '66666666-6666-6666-6666-666666666666';

  async function cubrir(viaticos, advertencias) {
    const respuesta = await fetch(`${DIRECCION}/${AUSENCIA}/cobertura`, {
      method: 'POST',
      headers: { Authorization: sesionDePrueba(USUARIO), 'Content-Type': 'application/json' },
      body: JSON.stringify({ asistente_sustituto_id: SUSTITUTO, viaticos, advertencias }),
    });
    return { estado: respuesta.status };
  }

  // La base de mentira guarda el cuerpo de cada alta para poder mirarlo.
  let grabados;
  const grabar = (clave, devuelve) => (quien, url, cuerpo) => {
    grabados.push({ clave, cuerpo });
    return devuelve;
  };
  const cuerpoDe = (clave) => grabados.find((g) => g.clave === clave)?.cuerpo;

  beforeEach(() => {
    grabados = [];
    mock.timers.enable({ apis: ['Date'], now: new Date('2026-03-01T12:00:00Z') });
    ausenciasEnLaBase(unaAusencia({ fecha_inicio: '2026-02-20', fecha_fin: '2026-03-10', fecha_vuelta_real: null }));
    respuestas.set('GET /rest/v1/asistentes', () => [{ id: SUSTITUTO }]);
    respuestas.set('GET /rest/v1/prestadoras', () => [{ zona_horaria: 'America/Argentina/Buenos_Aires' }]);
    respuestas.set('GET /rest/v1/turnos_guardia', () => [{ id: 'g-1', serie_id: null }]);
    respuestas.set('GET /rest/v1/coberturas_de_ausencia', () => []);
    respuestas.set('GET /rest/v1/motivos_viatico_turno_guardia', () => [
      { clave: 'traslado', nombre: null },
      { clave: null, nombre: 'Estacionamiento' },
    ]);
    respuestas.set('POST /rest/v1/coberturas_de_ausencia', grabar('POST /rest/v1/coberturas_de_ausencia', [{ id: COBERTURA }]));
    respuestas.set('POST /rest/v1/viaticos_de_cobertura', grabar('POST /rest/v1/viaticos_de_cobertura', []));
  });
  afterEach(() => mock.timers.reset());

  it('cada viático queda grabado en la cobertura, con su motivo, su importe y su moneda', async () => {
    await cubrir([
      { motivo: 'traslado', importe: 1500, moneda: 'ARS' },
      { motivo: 'Estacionamiento', importe: '800.50', moneda: null },
    ]);
    assert.deepEqual(cuerpoDe('POST /rest/v1/viaticos_de_cobertura'), [
      { prestadora_id: PRESTADORA, cobertura_de_ausencia_id: COBERTURA, motivo: 'traslado', importe: 1500, moneda: 'ARS' },
      { prestadora_id: PRESTADORA, cobertura_de_ausencia_id: COBERTURA, motivo: 'Estacionamiento', importe: 800.5, moneda: null },
    ]);
    assert.equal('costo_adicional' in cuerpoDe('POST /rest/v1/coberturas_de_ausencia')[0], false);
  });

  it('un viático sin importe no graba nada', async () => {
    const { estado } = await cubrir([{ motivo: 'traslado', importe: 0 }]);
    assert.equal(estado, 400);
    assert.equal(llamadas.some((l) => l.clave.startsWith('POST /rest/v1/') && !esLaLecturaDeFunciones(l)), false);
  });

  it('un motivo que no está encendido en el catálogo no graba nada', async () => {
    const { estado } = await cubrir([{ motivo: 'comida', importe: 100 }]);
    assert.equal(estado, 400);
    assert.equal(llamadas.some((l) => l.clave.startsWith('POST /rest/v1/') && !esLaLecturaDeFunciones(l)), false);
  });

  it('las advertencias que estaban a la vista quedan anotadas, con la ausencia y quien la cubre', async () => {
    const REGISTRO = 'POST /rest/v1/auditoria_asignaciones_con_aviso';
    respuestas.set(REGISTRO, grabar(REGISTRO, []));
    const advertencias = [{ clave: 'descanso', valores: { horas: 6 }, grave: false }];
    await cubrir(undefined, advertencias);
    assert.deepEqual(cuerpoDe(REGISTRO), {
      prestadora_id: PRESTADORA, usuario_id: USUARIO, ausencia_id: AUSENCIA, asistente_id: SUSTITUTO, avisos: advertencias,
    });
  });

  it('sin advertencias no se anota nada', async () => {
    await cubrir(undefined);
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/auditoria_asignaciones_con_aviso'), false);
  });

  it('sin viáticos no se consulta el catálogo ni se graba ninguno', async () => {
    await cubrir(undefined);
    assert.equal(llamadas.some((l) => l.clave === 'GET /rest/v1/motivos_viatico_turno_guardia'), false);
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/viaticos_de_cobertura'), false);
  });
});

describe('la función contratada', () => {
  it('con las ausencias apagadas, ninguna de las tres rutas llega a la ausencia', async () => {
    funciones = { [claveDeFuncion('directa.habilitado')]: true };
    ausenciasEnLaBase(unaAusencia());

    const subida = await subir(AUSENCIA);
    const enlace = await pedirDireccion(AUSENCIA);
    const cobertura = await fetch(`${DIRECCION}/${AUSENCIA}/cobertura`, {
      method: 'POST',
      headers: { Authorization: sesionDePrueba(USUARIO), 'Content-Type': 'application/json' },
      body: JSON.stringify({ asistenteId: '55555555-5555-5555-5555-555555555555' }),
    });

    for (const { estado, cuerpo } of [subida, enlace, { estado: cobertura.status, cuerpo: await cobertura.json() }]) {
      assert.equal(estado, 403);
      assert.equal(cuerpo.motivo, 'funcion_no_contratada');
    }
    assert.equal(llamadas.some((l) => l.clave.includes('/ausencias')), false);
    assert.equal(llamadas.some((l) => l.clave.startsWith('POST /storage/v1/')), false);
  });
});

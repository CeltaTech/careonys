/**
 * Mientras la Prestadora no completó su configuración inicial, no se carga gente.
 *
 *   node --test src/routes/__tests__/configuracionInicial.test.js
 *
 * Se levanta el backend de verdad —las rutas de cuentas y de importación— contra una base de mentira
 * que contesta lo que cada prueba le prepara. Lo que se prueba:
 *
 * - las tres rutas que crean gente (alta desde una postulación, alta a mano y la importación de
 *   Asistentes o de Clientes) contestan con el motivo `configuracion_inicial_incompleta` y no
 *   escriben nada cuando falta alguno de los dos pasos;
 * - con los dos pasos hechos, el candado deja pasar y la ruta sigue con lo suyo, aunque la lista
 *   de precios esté vacía: la lista es una orientación y no entra en la configuración inicial;
 * - el Panel recibe el mismo criterio por `GET /configuracion-inicial`, también un Coordinador;
 * - la misma respuesta dice si falta inscribir las bases de datos, sólo en un país que lo pide, y
 *   eso no frena la carga de gente;
 * - si la base no contesta, el candado no deja pasar.
 *
 * La base de mentira imita la protección por fila en lo que hace falta para que la prueba pueda
 * fallar: los datos de contacto y las zonas los contesta sólo a la credencial del trabajo de esta
 * Prestadora. Si el criterio preguntara con otra credencial, vería todo vacío y las pruebas de
 * «completa» darían al revés.
 *
 * Los datos son inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';
// Importar con la IA es una función contratada: esta base de mentira la contesta encendida.
globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const PRESTADORA = '11111111-1111-1111-1111-111111111111';
const USUARIO = '22222222-2222-2222-2222-222222222222';

/** Qué contesta la base a cada `MÉTODO /ruta`. */
const respuestas = new Map();
let llamadas = [];

let rolDelUsuario = 'admin_prestadora';
/** Lo que hay cargado en la Prestadora. */
let cargado = {};

function leerCredencial(autorizacion) {
  try {
    return JSON.parse(Buffer.from((autorizacion ?? '').replace('Bearer ', '').split('.')[1], 'base64url').toString());
  } catch {
    return null;
  }
}

const esDelTrabajo = (credencial) => {
  const leida = leerCredencial(credencial);
  return leida?.role === 'trabajo_sin_persona' && leida.prestadora_id === PRESTADORA;
};
const esDeLaPersona = (credencial) => credencial === sesionDePrueba(USUARIO);

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const ruta = new URL(req.url, 'http://interno').pathname;
    const clave = `${req.method} ${ruta}`;
    llamadas.push({ clave, url: req.url, credencial: req.headers.authorization });

    const preparada = respuestas.get(clave);
    const valor = typeof preparada === 'function' ? preparada(req.url, req.headers.authorization) : preparada;
    if (valor === undefined) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: `la prueba no preparó respuesta para ${clave}` }));
      return;
    }
    if (valor && valor.__estado) {
      res.writeHead(valor.__estado, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'falla de mentira' }));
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
const { panelCuentasRouter } = await import('../panelCuentas.js');
const { panelImportacionRouter } = await import('../panelImportacion.js');
const { pasosDeLaConfiguracionInicial } = await import('../../utils/configuracionInicial.js');

const app = express();
app.use(express.json());
app.use('/api/panel/cuentas', panelCuentasRouter);
app.use('/api/panel/importacion', panelImportacionRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/panel`;

after(() => {
  backend.close();
  baseFalsa.close();
});

async function pedir(metodo, ruta, cuerpo) {
  const respuesta = await fetch(`${DIRECCION}${ruta}`, {
    method: metodo,
    headers: { Authorization: sesionDePrueba(USUARIO), 'Content-Type': 'application/json' },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

const TODO_CARGADO = {
  empresa: { telefono: '+54 11 5555-0000', email: 'contacto@prestadora-de-prueba.test' },
  zonas: [{ id: 'z1' }],
  precios: [{ id: 'p1' }],
  relevo: {
    coordinador_backup_id: '00000000-0000-4000-8000-0000000000c1',
    minutos_antes_backup: 15,
    convocatoria_modo: 'todos_juntos',
    orden_de_llamado: ['emergencia', 'franquero', 'padron'],
    fase_automatica_activa: false,
    minutos_confirmacion_previa: 120,
    minutos_aviso_cliente_no_vino: 20,
    minutos_aviso_cliente_se_fue: 0,
    sonido_de_alarma_activo: false,
  },
  niveles: [{ minutos_demora: 10 }],
  pais: 'AR',
  responsable: { codigo_de_responsable: 'RESP-0001', inscripto_el: '2026-10-01' },
  bases: [{ id: 'b1', nombre: 'Base inventada', numero_de_inscripcion: null, inscripta_el: '2026-10-02', ultima_modificacion_el: null }],
};

/** Los países con trámite de inscripción, como los trae el catálogo. */
const PAISES_CON_INSCRIPCION = ['AR'];

beforeEach(() => {
  llamadas = [];
  rolDelUsuario = 'admin_prestadora';
  cargado = structuredClone(TODO_CARGADO);
  respuestas.clear();
  respuestas.set('GET /auth/v1/user', () => ({ id: USUARIO, aud: 'authenticated' }));
  respuestas.set('GET /rest/v1/usuarios', () => [{ rol: rolDelUsuario, prestadora_id: PRESTADORA, desactivada_en: null }]);
  respuestas.set('POST /rest/v1/rpc/tiene_permiso_la_sesion', () => true);
  respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => ({ [claveDeFuncion('importacion.con_ia')]: true }));
  respuestas.set('GET /rest/v1/configuracion_prestadora', (_url, credencial) =>
    (esDelTrabajo(credencial) && cargado.empresa ? [cargado.empresa] : []));
  respuestas.set('GET /rest/v1/zonas_cobertura', (_url, credencial) => (esDelTrabajo(credencial) ? cargado.zonas : []));
  respuestas.set('GET /rest/v1/lista_precios', (_url, credencial) => (esDeLaPersona(credencial) ? cargado.precios : []));
  respuestas.set('GET /rest/v1/configuracion_escalada_coordinador', (_url, credencial) =>
    (esDelTrabajo(credencial) && cargado.relevo ? [cargado.relevo] : []));
  respuestas.set('GET /rest/v1/configuracion_escalada_relevo', (_url, credencial) => (esDelTrabajo(credencial) ? cargado.niveles : []));
  // Como la protección por fila: el país, el responsable y las bases los contesta sólo al trabajo
  // de esta Prestadora. Si se preguntara con otra sesión, la inscripción nunca daría hecha.
  respuestas.set('GET /rest/v1/prestadoras', (_url, quien) => (esDelTrabajo(quien) ? [{ pais: cargado.pais }] : []));
  respuestas.set('GET /rest/v1/inscripcion_de_bases_de_datos_por_pais', (url) => {
    const pais = new URL(url, 'http://interno').searchParams.get('pais')?.replace('eq.', '');
    return PAISES_CON_INSCRIPCION.includes(pais) ? [{ pais, enlace_del_tramite: 'https://tramite.test' }] : [];
  });
  respuestas.set('GET /rest/v1/inscripcion_del_responsable_de_las_bases', (_url, quien) =>
    (esDelTrabajo(quien) && cargado.responsable ? [cargado.responsable] : []));
  respuestas.set('GET /rest/v1/bases_de_datos_inscriptas', (_url, quien) => (esDelTrabajo(quien) ? cargado.bases : []));
});

const escrituras = () => llamadas.filter((l) => l.clave.startsWith('POST /rest/v1/') && !l.clave.includes('/rpc/'));

/** Las tres rutas que crean gente, con un cuerpo vacío: si el candado deja pasar, la ruta lo rechaza
 *  por datos faltantes, que es como se sabe que llegó hasta ella sin crear nada. */
const RUTAS_DE_ALTA = [
  ['alta desde una postulación', '/cuentas/asistente', {}],
  ['alta a mano de un Asistente', '/cuentas/asistente-directo', {}],
  ['importación de Asistentes', '/importacion/confirmar', { tipo: 'asistente' }],
  ['importación de Clientes', '/importacion/confirmar', { tipo: 'cliente' }],
];

describe('el criterio de la configuración inicial', () => {
  it('son dos pasos, en este orden: datos y zonas. La lista de precios no entra', () => {
    const pasos = pasosDeLaConfiguracionInicial({ empresa: null, hayZonas: false });
    assert.deepEqual(pasos.map((p) => p.clave), ['datos', 'zonas']);
    assert.ok(pasos.every((p) => p.hecho === false));
  });

  it('los datos piden teléfono y email, los dos', () => {
    const [soloTelefono] = pasosDeLaConfiguracionInicial({ empresa: { telefono: '1', email: '' } });
    const [losDos] = pasosDeLaConfiguracionInicial({ empresa: { telefono: '1', email: 'a@b.test' } });
    assert.equal(soloTelefono.hecho, false);
    assert.equal(losDos.hecho, true);
  });

  it('una respuesta que no es exactamente sí no cuenta como hecho', () => {
    const pasos = pasosDeLaConfiguracionInicial({ empresa: {}, hayZonas: 1 });
    assert.ok(pasos.every((p) => p.hecho === false));
  });
});

describe('el Panel pregunta cuánto falta', () => {
  it('con todo cargado contesta completa, y lee cada tabla con su credencial', async () => {
    const { estado, cuerpo } = await pedir('GET', '/cuentas/configuracion-inicial');
    assert.equal(estado, 200);
    assert.equal(cuerpo.completa, true);
    assert.deepEqual(cuerpo.pasos.map((p) => p.clave), ['datos', 'zonas']);
    const zonas = llamadas.find((l) => l.clave === 'GET /rest/v1/zonas_cobertura');
    assert.ok(zonas.url.includes('activa=eq.true'));
  });

  it('sin zonas activas dice que falta ese paso, y sólo ése', async () => {
    cargado.zonas = [];
    const { cuerpo } = await pedir('GET', '/cuentas/configuracion-inicial');
    assert.equal(cuerpo.completa, false);
    assert.deepEqual(cuerpo.pasos.filter((p) => !p.hecho).map((p) => p.clave), ['zonas']);
  });

  it('sin ningún precio en la lista contesta completa, y ni la consulta', async () => {
    cargado.precios = [];
    const { estado, cuerpo } = await pedir('GET', '/cuentas/configuracion-inicial');
    assert.equal(estado, 200);
    assert.equal(cuerpo.completa, true);
    assert.equal(llamadas.some((l) => l.clave === 'GET /rest/v1/lista_precios'), false);
  });

  it('un Coordinador recibe la misma respuesta que la Administración', async () => {
    rolDelUsuario = 'coordinador';
    cargado.zonas = [];
    const { estado, cuerpo } = await pedir('GET', '/cuentas/configuracion-inicial');
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo.pasos.filter((p) => !p.hecho).map((p) => p.clave), ['zonas']);
  });
});

describe('el Panel también sabe si a la sección de reemplazos le falta un dato', () => {
  it('con todo cargado dice que está completa, y lo lee con la credencial del trabajo', async () => {
    const { estado, cuerpo } = await pedir('GET', '/cuentas/configuracion-inicial');
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo.relevo, { completo: true });
    const lectura = llamadas.find((l) => l.clave === 'GET /rest/v1/configuracion_escalada_coordinador');
    assert.ok(esDelTrabajo(lectura.credencial));
    assert.ok(lectura.url.includes(`prestadora_id=eq.${PRESTADORA}`));
  });

  it('con un dato obligatorio vacío dice que falta, sin tocar los pasos ni la configuración completa', async () => {
    cargado.relevo = { ...cargado.relevo, minutos_antes_backup: null };
    const { cuerpo } = await pedir('GET', '/cuentas/configuracion-inicial');
    assert.deepEqual(cuerpo.relevo, { completo: false });
    assert.equal(cuerpo.completa, true);
    assert.deepEqual(cuerpo.pasos.map((p) => p.clave), ['datos', 'zonas']);
  });

  it('sin nada guardado tampoco está completa', async () => {
    cargado.relevo = null;
    const { cuerpo } = await pedir('GET', '/cuentas/configuracion-inicial');
    assert.deepEqual(cuerpo.relevo, { completo: false });
  });

  it('con el sonido encendido y sin sus tiempos, falta', async () => {
    cargado.relevo = { ...cargado.relevo, sonido_de_alarma_activo: true };
    const { cuerpo } = await pedir('GET', '/cuentas/configuracion-inicial');
    assert.deepEqual(cuerpo.relevo, { completo: false });
  });

  it('sin margen de espera en los niveles, falta', async () => {
    cargado.niveles = [{ minutos_demora: null }];
    const { cuerpo } = await pedir('GET', '/cuentas/configuracion-inicial');
    assert.deepEqual(cuerpo.relevo, { completo: false });
  });

  it('si la base no contesta por los reemplazos, no inventa que están completos', async () => {
    respuestas.set('GET /rest/v1/configuracion_escalada_coordinador', { __estado: 500 });
    const { estado, cuerpo } = await pedir('GET', '/cuentas/configuracion-inicial');
    assert.notEqual(estado, 200);
    assert.equal(cuerpo.relevo, undefined);
  });

  it('el candado de las altas no depende de los reemplazos: incompletos, igual se carga gente', async () => {
    cargado.relevo = null;
    const { cuerpo } = await pedir('POST', '/cuentas/asistente-directo', {});
    assert.notEqual(cuerpo.motivo, 'configuracion_inicial_incompleta');
  });
});

describe('el Panel también sabe si falta inscribir las bases de datos', () => {
  it('en un país que la pide, con el responsable y una base cargados, dice que está inscripta', async () => {
    const { estado, cuerpo } = await pedir('GET', '/cuentas/configuracion-inicial');
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo.inscripcion, { inscripta: true });
    const lectura = llamadas.find((l) => l.clave === 'GET /rest/v1/bases_de_datos_inscriptas');
    assert.ok(lectura.url.includes(`prestadora_id=eq.${PRESTADORA}`));
  });

  it('sin ninguna base inscripta, o sin el responsable, dice que falta', async () => {
    cargado.bases = [];
    assert.deepEqual((await pedir('GET', '/cuentas/configuracion-inicial')).cuerpo.inscripcion, { inscripta: false });
    cargado.bases = structuredClone(TODO_CARGADO.bases);
    cargado.responsable = null;
    assert.deepEqual((await pedir('GET', '/cuentas/configuracion-inicial')).cuerpo.inscripcion, { inscripta: false });
  });

  it('en un país que no la pide, el paso no existe', async () => {
    cargado.pais = 'UY';
    const { estado, cuerpo } = await pedir('GET', '/cuentas/configuracion-inicial');
    assert.equal(estado, 200);
    assert.equal(cuerpo.inscripcion, undefined);
    assert.equal(llamadas.some((l) => l.clave === 'GET /rest/v1/bases_de_datos_inscriptas'), false);
  });

  it('sin país conocido, tampoco', async () => {
    cargado.pais = null;
    const { cuerpo } = await pedir('GET', '/cuentas/configuracion-inicial');
    assert.equal(cuerpo.inscripcion, undefined);
  });

  it('un Coordinador recibe la misma respuesta que la Administración', async () => {
    rolDelUsuario = 'coordinador';
    cargado.bases = [];
    const { cuerpo } = await pedir('GET', '/cuentas/configuracion-inicial');
    assert.deepEqual(cuerpo.inscripcion, { inscripta: false });
  });

  it('el candado de las altas no depende de la inscripción: sin inscribir, igual se carga gente', async () => {
    cargado.responsable = null;
    cargado.bases = [];
    const { cuerpo } = await pedir('POST', '/cuentas/asistente-directo', {});
    assert.notEqual(cuerpo.motivo, 'configuracion_inicial_incompleta');
  });
});

describe('sin la configuración inicial completa no se carga gente', () => {
  for (const [que, ruta, cuerpo] of RUTAS_DE_ALTA) {
    for (const falta of ['empresa', 'zonas']) {
      it(`${que}: se rechaza si falta ${falta}`, async () => {
        cargado[falta] = falta === 'empresa' ? null : [];
        const respuesta = await pedir('POST', ruta, cuerpo);
        assert.equal(respuesta.estado, 409);
        assert.equal(respuesta.cuerpo.motivo, 'configuracion_inicial_incompleta');
        // Ningún detalle interno sale hacia afuera: sólo el código.
        assert.deepEqual(Object.keys(respuesta.cuerpo).sort(), ['error', 'motivo']);
        assert.equal(escrituras().length, 0);
      });
    }

    it(`${que}: con todo cargado el candado deja pasar, aunque la lista de precios esté vacía`, async () => {
      cargado.precios = [];
      const respuesta = await pedir('POST', ruta, cuerpo);
      assert.notEqual(respuesta.cuerpo.motivo, 'configuracion_inicial_incompleta');
      // La ruta siguió con lo suyo y rechazó el cuerpo vacío por datos faltantes.
      assert.equal(respuesta.estado, 400);
    });
  }

  it('también para un Coordinador con el alta habilitada: decide la Prestadora, no quién pide', async () => {
    rolDelUsuario = 'coordinador';
    cargado.empresa = null;
    const respuesta = await pedir('POST', '/cuentas/asistente-directo', {});
    assert.equal(respuesta.estado, 409);
    assert.equal(respuesta.cuerpo.motivo, 'configuracion_inicial_incompleta');
  });

  it('si la base no contesta no deja pasar, y no dice que falta configurar', async () => {
    respuestas.set('GET /rest/v1/zonas_cobertura', { __estado: 500 });
    const respuesta = await pedir('POST', '/cuentas/asistente-directo', {});
    assert.equal(respuesta.estado, 500);
    assert.notEqual(respuesta.cuerpo.motivo, 'configuracion_inicial_incompleta');
    assert.equal(escrituras().length, 0);
  });
});

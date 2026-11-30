/**
 * La inscripción de las bases de datos personales, en la configuración de la Prestadora.
 *
 *   npm test --prefix backend
 *
 * Lo que se prueba, con el router de verdad contra una base de mentira:
 *
 * - la lectura trae el enlace oficial del trámite del país, el responsable y las bases, y dice si
 *   la inscripción está hecha;
 * - en un país sin trámite cargado no hay nada que leer ni que guardar;
 * - el servidor rechaza lo incompleto o lo mal escrito sin escribir nada: sin código, sin fecha,
 *   una fecha que no existe, una última modificación anterior a la inscripción;
 * - lo completo se guarda con la Prestadora de la sesión y queda auditado, y el borrado de una
 *   base queda auditado como borrado;
 * - un Coordinador no llega a nada de esto.
 *
 * Con el sistema roto —aceptar lo incompleto, guardar en otra Prestadora, no auditar— las pruebas
 * dan al revés. Datos inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const PRESTADORA = '11111111-1111-4111-8111-111111111111';
const QUIEN_LLAMA = '22222222-2222-4222-8222-222222222222';
const BASE = '55555555-5555-4555-8555-555555555555';
const OTRA_BASE = '66666666-6666-4666-8666-666666666666';

let llamadas = [];
let rolDeQuienLlama;
let pais;
let responsable;
let bases;

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const url = new URL(req.url, 'http://interno');
    const clave = `${req.method} ${url.pathname}`;
    llamadas.push({ clave, url, cuerpo: crudo ? JSON.parse(crudo) : null });
    const unoSolo = (req.headers.accept || '').includes('vnd.pgrst.object+json');
    let filas = [];
    if (clave === 'GET /auth/v1/user') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: QUIEN_LLAMA, aud: 'authenticated' }));
      return;
    }
    if (clave === 'GET /rest/v1/usuarios') {
      filas = [{ id: QUIEN_LLAMA, rol: rolDeQuienLlama, prestadora_id: PRESTADORA, desactivada_en: null }];
    }
    if (clave === 'GET /rest/v1/prestadoras') filas = [{ id: PRESTADORA, pais }];
    if (clave === 'GET /rest/v1/inscripcion_de_bases_de_datos_por_pais') {
      filas = url.searchParams.get('pais') === 'eq.AR'
        ? [{ pais: 'AR', enlace_del_tramite: 'https://tramite-oficial.test' }]
        : [];
    }
    if (clave === 'GET /rest/v1/inscripcion_del_responsable_de_las_bases') filas = responsable ? [responsable] : [];
    if (clave === 'GET /rest/v1/bases_de_datos_inscriptas') filas = bases;
    if (clave === 'POST /rest/v1/bases_de_datos_inscriptas') filas = [{ id: BASE }];
    if (['PATCH', 'DELETE'].includes(req.method) && url.pathname === '/rest/v1/bases_de_datos_inscriptas') {
      filas = url.searchParams.get('id') === `eq.${BASE}` ? [{ id: BASE }] : [];
    }
    if (clave === 'POST /rest/v1/rpc/tiene_permiso_la_sesion') filas = true;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(unoSolo && Array.isArray(filas) ? (filas[0] ?? null) : filas));
  });
});

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;
prepararCredencialDePrueba();

const { default: express } = await import('express');
await import('express-async-errors');
const { panelConfiguracionRouter } = await import('../panelConfiguracion.js');
const { baseQueSePuedeGuardar, esFechaValida, inscripcionHecha, responsableQueSePuedeGuardar } =
  await import('../../utils/inscripcionDeLasBasesDeDatos.js');

const app = express();
app.use(express.json());
app.use('/api/panel/configuracion', panelConfiguracionRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const RAIZ = `http://127.0.0.1:${backend.address().port}/api/panel/configuracion/inscripcion-de-las-bases-de-datos`;

after(() => {
  backend.close();
  baseFalsa.close();
});

beforeEach(() => {
  llamadas = [];
  rolDeQuienLlama = 'admin_prestadora';
  pais = 'AR';
  responsable = null;
  bases = [];
});

async function pedir(metodo, ruta, cuerpo) {
  const respuesta = await fetch(`${RAIZ}${ruta}`, {
    method: metodo,
    headers: { Authorization: sesionDePrueba(QUIEN_LLAMA), 'Content-Type': 'application/json' },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

const unaFila = (llamada) => (Array.isArray(llamada.cuerpo) ? llamada.cuerpo[0] : llamada.cuerpo);
// La primera llamada de la sesión anota la entrada al Panel: eso no es parte de lo que se prueba.
const escrituras = (tabla) =>
  llamadas.filter((l) => ['POST', 'PATCH', 'DELETE'].includes(l.clave.split(' ')[0])
    && l.clave.endsWith(`/${tabla}`)
    && unaFila(l)?.accion !== 'entrada_al_panel');

const RESPONSABLE = { codigo_de_responsable: ' RESP-0001 ', inscripto_el: '2026-10-01' };
const UNA_BASE = { nombre: ' Pacientes ', numero_de_inscripcion: '', inscripta_el: '2026-10-02', ultima_modificacion_el: '' };

describe('lo que se puede guardar', () => {
  it('una fecha tiene que existir en el calendario', () => {
    assert.equal(esFechaValida('2026-02-28'), true);
    assert.equal(esFechaValida('2026-02-30'), false);
    assert.equal(esFechaValida('01/10/2026'), false);
    assert.equal(esFechaValida(undefined), false);
  });

  it('el responsable pide el código y la fecha, los dos', () => {
    assert.deepEqual(responsableQueSePuedeGuardar(RESPONSABLE), { codigo_de_responsable: 'RESP-0001', inscripto_el: '2026-10-01' });
    assert.equal(responsableQueSePuedeGuardar({ ...RESPONSABLE, codigo_de_responsable: '   ' }), null);
    assert.equal(responsableQueSePuedeGuardar({ ...RESPONSABLE, inscripto_el: null }), null);
    assert.equal(responsableQueSePuedeGuardar(null), null);
  });

  it('una base pide el nombre y la fecha de inscripción; el número y la modificación son opcionales', () => {
    assert.deepEqual(baseQueSePuedeGuardar(UNA_BASE), {
      nombre: 'Pacientes', numero_de_inscripcion: null, inscripta_el: '2026-10-02', ultima_modificacion_el: null,
    });
    assert.equal(baseQueSePuedeGuardar({ ...UNA_BASE, nombre: '' }), null);
    assert.equal(baseQueSePuedeGuardar({ ...UNA_BASE, inscripta_el: '' }), null);
  });

  it('la última modificación no puede ser anterior a la inscripción', () => {
    assert.equal(baseQueSePuedeGuardar({ ...UNA_BASE, ultima_modificacion_el: '2026-09-30' }), null);
    assert.equal(baseQueSePuedeGuardar({ ...UNA_BASE, ultima_modificacion_el: '2026-10-02' }).ultima_modificacion_el, '2026-10-02');
  });

  it('hecha quiere decir el responsable y al menos una base', () => {
    const conResponsable = { codigo_de_responsable: 'RESP-0001', inscripto_el: '2026-10-01' };
    assert.equal(inscripcionHecha({ responsable: conResponsable, bases: [{ id: BASE }] }), true);
    assert.equal(inscripcionHecha({ responsable: conResponsable, bases: [] }), false);
    assert.equal(inscripcionHecha({ responsable: null, bases: [{ id: BASE }] }), false);
  });
});

describe('leer la inscripción', () => {
  it('en un país que la pide trae el enlace oficial y dice que falta, sin escribir nada', async () => {
    const { estado, cuerpo } = await pedir('GET', '');
    assert.equal(estado, 200);
    assert.equal(cuerpo.aplica, true);
    assert.equal(cuerpo.enlace_del_tramite, 'https://tramite-oficial.test');
    assert.equal(cuerpo.responsable, null);
    assert.deepEqual(cuerpo.bases, []);
    assert.equal(cuerpo.inscripta, false);
    for (const tabla of ['inscripcion_del_responsable_de_las_bases', 'bases_de_datos_inscriptas', 'registro_actividad']) {
      assert.equal(escrituras(tabla).length, 0, tabla);
    }
  });

  it('con el responsable y una base cargados dice que está inscripta', async () => {
    responsable = { codigo_de_responsable: 'RESP-0001', inscripto_el: '2026-10-01' };
    bases = [{ id: BASE, nombre: 'Pacientes', numero_de_inscripcion: null, inscripta_el: '2026-10-02', ultima_modificacion_el: null }];
    const { cuerpo } = await pedir('GET', '');
    assert.equal(cuerpo.inscripta, true);
    assert.equal(cuerpo.bases.length, 1);
  });

  it('en un país sin trámite cargado dice que no aplica y no trae nada más', async () => {
    pais = 'UY';
    const { estado, cuerpo } = await pedir('GET', '');
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, { aplica: false });
    assert.equal(llamadas.some((l) => l.clave === 'GET /rest/v1/bases_de_datos_inscriptas'), false);
  });
});

describe('guardar el responsable', () => {
  it('lo completo se guarda en la Prestadora de la sesión, con quién lo hizo, y queda auditado', async () => {
    const { estado } = await pedir('PUT', '/responsable', RESPONSABLE);
    assert.equal(estado, 200);
    const fila = unaFila(escrituras('inscripcion_del_responsable_de_las_bases')[0]);
    assert.equal(fila.prestadora_id, PRESTADORA);
    assert.equal(fila.codigo_de_responsable, 'RESP-0001');
    assert.equal(fila.inscripto_el, '2026-10-01');
    assert.equal(fila.actualizado_por, QUIEN_LLAMA);

    const renglon = unaFila(escrituras('registro_actividad')[0]);
    assert.equal(renglon.accion, 'modificacion_critica');
    assert.equal(renglon.tabla_afectada, 'inscripcion_del_responsable_de_las_bases');
  });

  for (const [que, cuerpo] of [
    ['sin código', { ...RESPONSABLE, codigo_de_responsable: '' }],
    ['sin fecha', { ...RESPONSABLE, inscripto_el: '' }],
    ['con una fecha que no existe', { ...RESPONSABLE, inscripto_el: '2026-13-01' }],
  ]) {
    it(`${que} se rechaza sin escribir nada`, async () => {
      const { estado, cuerpo: respuesta } = await pedir('PUT', '/responsable', cuerpo);
      assert.equal(estado, 400);
      assert.equal(respuesta.motivo, 'faltan_datos');
      assert.equal(escrituras('inscripcion_del_responsable_de_las_bases').length, 0);
      assert.equal(escrituras('registro_actividad').length, 0);
    });
  }

  it('en un país sin trámite no se guarda', async () => {
    pais = 'UY';
    const { estado } = await pedir('PUT', '/responsable', RESPONSABLE);
    assert.equal(estado, 404);
    assert.equal(escrituras('inscripcion_del_responsable_de_las_bases').length, 0);
  });
});

describe('las bases inscriptas', () => {
  it('una base nueva se guarda en la Prestadora de la sesión y queda auditada', async () => {
    const { estado, cuerpo } = await pedir('POST', '/bases', UNA_BASE);
    assert.equal(estado, 201);
    assert.equal(cuerpo.id, BASE);
    const fila = unaFila(escrituras('bases_de_datos_inscriptas')[0]);
    assert.equal(fila.prestadora_id, PRESTADORA);
    assert.equal(fila.nombre, 'Pacientes');
    assert.equal(fila.numero_de_inscripcion, null);
    assert.equal(fila.ultima_modificacion_el, null);
    assert.equal(unaFila(escrituras('registro_actividad')[0]).tabla_afectada, 'bases_de_datos_inscriptas');
  });

  it('una base con la modificación anterior a la inscripción se rechaza sin escribir nada', async () => {
    const { estado } = await pedir('POST', '/bases', { ...UNA_BASE, ultima_modificacion_el: '2026-01-01' });
    assert.equal(estado, 400);
    assert.equal(escrituras('bases_de_datos_inscriptas').length, 0);
  });

  it('el cambio de una base guarda la fecha de la última modificación y queda auditado', async () => {
    const { estado } = await pedir('PATCH', `/bases/${BASE}`, { ...UNA_BASE, ultima_modificacion_el: '2026-11-15' });
    assert.equal(estado, 200);
    assert.equal(unaFila(escrituras('bases_de_datos_inscriptas')[0]).ultima_modificacion_el, '2026-11-15');
    assert.equal(unaFila(escrituras('registro_actividad')[0]).registro_id, BASE);
  });

  it('cambiar una base que la sesión no ve contesta que no existe', async () => {
    const { estado } = await pedir('PATCH', `/bases/${OTRA_BASE}`, UNA_BASE);
    assert.equal(estado, 404);
    assert.equal(escrituras('registro_actividad').length, 0);
  });

  it('el borrado de una base queda auditado como borrado', async () => {
    const { estado } = await pedir('DELETE', `/bases/${BASE}`);
    assert.equal(estado, 200);
    const renglon = unaFila(escrituras('registro_actividad')[0]);
    assert.equal(renglon.accion, 'borrado_de_datos');
    assert.equal(renglon.registro_id, BASE);
  });
});

describe('quién llega', () => {
  it('un Coordinador no lee ni guarda nada', async () => {
    rolDeQuienLlama = 'coordinador';
    assert.equal((await pedir('GET', '')).estado, 403);
    assert.equal((await pedir('PUT', '/responsable', RESPONSABLE)).estado, 403);
    assert.equal((await pedir('POST', '/bases', UNA_BASE)).estado, 403);
    assert.equal(escrituras('bases_de_datos_inscriptas').length, 0);
  });
});

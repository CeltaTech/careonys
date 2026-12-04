/**
 * Las horas que se pagan, las que se informan y las que se cobran: la configuración.
 *
 *   npm test --prefix backend
 *
 * Lo que se prueba, con el router de verdad contra una base de mentira:
 *
 * - sin ninguna fila se muestra la elección de fábrica de cada una de las tres;
 * - la elección nueva se guarda para mañana, el día de la Prestadora, y queda auditada;
 * - la elección que ya venía para después de hoy se reemplaza, no se suma;
 * - volver a la que rige hoy sólo quita la que venía;
 * - la tolerancia va sólo con su opción, y dentro de sus bordes;
 * - la primera opción lleva la advertencia del país, y se registra que se avisó;
 * - un Coordinador no llega a nada de esto.
 *
 * Con el sistema roto —guardar para hoy, aceptar una opción de otra elección, no registrar el
 * aviso— las pruebas dan al revés. Datos inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';

// Qué tiene contratado la Prestadora lo contesta la base de mentira de este archivo.
globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;

const PRESTADORA = '11111111-1111-4111-8111-111111111111';
const QUIEN_LLAMA = '22222222-2222-4222-8222-222222222222';

let llamadas = [];
let rolDeQuienLlama;
let elecciones;
let advertencias;
/** Si la Prestadora tiene contratada la prestación directa. */
let directaEncendida;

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
    if (clave === 'GET /rest/v1/prestadoras') {
      filas = [{ id: PRESTADORA, zona_horaria: 'America/Argentina/Buenos_Aires', pais: 'AR' }];
    }
    if (clave === 'GET /rest/v1/elecciones_de_horas') {
      const que = url.searchParams.get('que_se_elige')?.replace('eq.', '');
      filas = que ? elecciones.filter((e) => e.que_se_elige === que) : elecciones;
    }
    if (clave === 'GET /rest/v1/advertencias_legales') filas = advertencias;
    if (clave === 'POST /rest/v1/rpc/tiene_permiso_la_sesion') filas = true;
    if (clave === 'POST /rest/v1/rpc/funciones_habilitadas') {
      filas = { [claveDeFuncion('directa.habilitado')]: directaEncendida };
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(unoSolo && Array.isArray(filas) ? (filas[0] ?? null) : filas));
  });
});

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;
prepararCredencialDePrueba();

const { default: express } = await import('express');
await import('express-async-errors');
const { panelEleccionesDeHorasRouter } = await import('../panelEleccionesDeHoras.js');
const { hoyEnLaPrestadora } = await import('../../utils/relojDeLaPrestadora.js');
const { sumarDias } = await import('../../utils/fechas.js');

const app = express();
app.use(express.json());
app.use('/api/panel/elecciones-de-horas', panelEleccionesDeHorasRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const RAIZ = `http://127.0.0.1:${backend.address().port}/api/panel/elecciones-de-horas`;

after(() => {
  backend.close();
  baseFalsa.close();
});

// El día de hoy de la Prestadora, con la misma cuenta que usa la ruta.
const HOY = await hoyEnLaPrestadora(
  { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { zona_horaria: 'America/Argentina/Buenos_Aires' } }) }) }) }) },
  PRESTADORA
);
const MANANA = sumarDias(HOY, 1);

beforeEach(() => {
  llamadas = [];
  rolDeQuienLlama = 'admin_prestadora';
  elecciones = [];
  advertencias = [];
  directaEncendida = true;
});

async function pedir(metodo, cuerpo) {
  const respuesta = await fetch(RAIZ, {
    method: metodo,
    headers: { Authorization: sesionDePrueba(QUIEN_LLAMA), 'Content-Type': 'application/json' },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

const llamadasA = (metodo, tabla) => llamadas.filter((l) => l.clave === `${metodo} /rest/v1/${tabla}`);
const unaFila = (llamada) => (Array.isArray(llamada.cuerpo) ? llamada.cuerpo[0] : llamada.cuerpo);

describe('la lectura de las tres elecciones', () => {
  it('sin ninguna fila rige la de fábrica de cada una', async () => {
    const { estado, cuerpo } = await pedir('GET');
    assert.equal(estado, 200, JSON.stringify(cuerpo));
    const porQue = Object.fromEntries(cuerpo.elecciones.map((e) => [e.que_se_elige, e]));
    assert.equal(porQue.pago_asistente.vigente.opcion, 'reales');
    assert.equal(porQue.informe_obra_social.vigente.opcion, 'cubiertas');
    assert.equal(porQue.cobro_cliente.vigente.opcion, 'cubiertas');
    assert.deepEqual(porQue.pago_asistente.opciones, ['programadas', 'reales', 'programadas_con_tolerancia']);
    assert.equal(porQue.cobro_cliente.proxima, null);
  });

  it('muestra la que rige hoy y la que empieza mañana, por separado', async () => {
    elecciones = [
      { que_se_elige: 'cobro_cliente', opcion: 'programadas', minutos_tolerancia: null, rige_desde: '2026-01-01' },
      { que_se_elige: 'cobro_cliente', opcion: 'programadas_con_no_cubiertas_aparte', minutos_tolerancia: null, rige_desde: MANANA },
    ];
    const { cuerpo } = await pedir('GET');
    const cobro = cuerpo.elecciones.find((e) => e.que_se_elige === 'cobro_cliente');
    assert.equal(cobro.vigente.opcion, 'programadas');
    assert.deepEqual(cobro.proxima, { opcion: 'programadas_con_no_cubiertas_aparte', minutos_tolerancia: null, rige_desde: MANANA });
  });

  it('trae el texto de la advertencia del país, si el documento dice algo', async () => {
    advertencias = [{ funcion_clave: 'horas_pago_programadas', texto_advertencia: 'Texto inventado del país.' }];
    const { cuerpo } = await pedir('GET');
    const pago = cuerpo.elecciones.find((e) => e.que_se_elige === 'pago_asistente');
    assert.equal(pago.texto_advertencia, 'Texto inventado del país.');
    assert.equal(pago.opcion_con_advertencia, 'programadas');
    assert.equal(pago.funcion_de_la_advertencia, 'horas_pago_programadas');
  });
});

describe('guardar una elección', () => {
  it('la elección nueva rige desde mañana, reemplaza la que venía, y queda auditada', async () => {
    const { estado, cuerpo } = await pedir('PUT', { que_se_elige: 'pago_asistente', opcion: 'programadas_con_tolerancia', minutos_tolerancia: 15 });
    assert.equal(estado, 200, JSON.stringify(cuerpo));
    assert.equal(cuerpo.rige_desde, MANANA);

    const borrado = llamadasA('DELETE', 'elecciones_de_horas');
    assert.equal(borrado.length, 1);
    assert.equal(borrado[0].url.searchParams.get('rige_desde'), `gt.${HOY}`);
    assert.equal(borrado[0].url.searchParams.get('que_se_elige'), 'eq.pago_asistente');

    const [alta] = llamadasA('POST', 'elecciones_de_horas');
    assert.deepEqual(unaFila(alta), {
      prestadora_id: PRESTADORA,
      que_se_elige: 'pago_asistente',
      opcion: 'programadas_con_tolerancia',
      minutos_tolerancia: 15,
      rige_desde: MANANA,
      elegida_por: QUIEN_LLAMA,
    });

    const [auditoria] = llamadasA('POST', 'registro_actividad');
    assert.equal(unaFila(auditoria).tabla_afectada, 'elecciones_de_horas');
    assert.equal(unaFila(auditoria).detalle.rige_desde, MANANA);
  });

  it('volver a la que rige hoy sólo quita la que venía, sin una fila nueva', async () => {
    elecciones = [{ que_se_elige: 'cobro_cliente', opcion: 'programadas', minutos_tolerancia: null, rige_desde: MANANA }];
    const { estado, cuerpo } = await pedir('PUT', { que_se_elige: 'cobro_cliente', opcion: 'cubiertas' });
    assert.equal(estado, 200, JSON.stringify(cuerpo));
    assert.equal(cuerpo.rige_desde, null);
    assert.equal(llamadasA('DELETE', 'elecciones_de_horas').length, 1);
    assert.equal(llamadasA('POST', 'elecciones_de_horas').length, 0);
  });

  it('una opción de otra elección, o una tolerancia fuera de borde, no se guarda', async () => {
    for (const cuerpo of [
      { que_se_elige: 'pago_asistente', opcion: 'cubiertas' },
      { que_se_elige: 'cobro_cliente', opcion: 'reales' },
      { que_se_elige: 'otra_cosa', opcion: 'programadas' },
      { que_se_elige: 'pago_asistente', opcion: 'programadas_con_tolerancia' },
      { que_se_elige: 'pago_asistente', opcion: 'programadas_con_tolerancia', minutos_tolerancia: 0 },
      { que_se_elige: 'pago_asistente', opcion: 'programadas_con_tolerancia', minutos_tolerancia: 241 },
    ]) {
      const { estado } = await pedir('PUT', cuerpo);
      assert.equal(estado, 400, JSON.stringify(cuerpo));
    }
    assert.equal(llamadasA('POST', 'elecciones_de_horas').length, 0);
    assert.equal(llamadasA('DELETE', 'elecciones_de_horas').length, 0);
  });

  it('las horas programadas llevan la advertencia del país, y se registra que se avisó', async () => {
    advertencias = [{ funcion_clave: 'horas_obra_social_programadas', texto_advertencia: 'Texto inventado del país.' }];
    const { estado, cuerpo } = await pedir('PUT', { que_se_elige: 'informe_obra_social', opcion: 'programadas' });
    assert.equal(estado, 200, JSON.stringify(cuerpo));
    assert.equal(cuerpo.advertencia.texto, 'Texto inventado del país.');
    const [aviso] = llamadasA('POST', 'auditoria_advertencias_legales');
    assert.equal(unaFila(aviso).funcion_clave, 'horas_obra_social_programadas');
    assert.equal(unaFila(aviso).texto_mostrado, 'Texto inventado del país.');
  });

  it('sin documento del país no hay advertencia, y la elección se guarda igual', async () => {
    const { estado, cuerpo } = await pedir('PUT', { que_se_elige: 'cobro_cliente', opcion: 'programadas' });
    assert.equal(estado, 200, JSON.stringify(cuerpo));
    assert.equal(cuerpo.advertencia, null);
    assert.equal(llamadasA('POST', 'auditoria_advertencias_legales').length, 0);
    assert.equal(llamadasA('POST', 'elecciones_de_horas').length, 1);
  });
});

describe('quién llega', () => {
  it('un Coordinador no lee ni guarda', async () => {
    rolDeQuienLlama = 'coordinador';
    assert.equal((await pedir('GET')).estado, 403);
    assert.equal((await pedir('PUT', { que_se_elige: 'cobro_cliente', opcion: 'programadas' })).estado, 403);
    assert.equal(llamadasA('POST', 'elecciones_de_horas').length, 0);
  });
});

describe('sin la prestación directa contratada', () => {
  it('las elecciones no se leen ni se guardan', async () => {
    directaEncendida = false;
    const lectura = await pedir('GET');
    assert.equal(lectura.estado, 403);
    assert.equal(lectura.cuerpo.motivo, 'funcion_no_contratada');

    const guardado = await pedir('PUT', { que_se_elige: 'cobro_cliente', opcion: 'cubiertas' });
    assert.equal(guardado.estado, 403);
    assert.equal(guardado.cuerpo.motivo, 'funcion_no_contratada');
    assert.equal(llamadasA('GET', 'elecciones_de_horas').length, 0);
    assert.equal(llamadas.filter((l) => l.clave.startsWith('POST /rest/v1/rpc/') && !l.clave.endsWith('funciones_habilitadas')).length, 0);
  });
});

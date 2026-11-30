/**
 * La conservación de las historias clínicas en el Panel: la lista de vencidas, el borrado de una
 * historia con sus archivos, y el congelamiento por reclamo.
 *
 *   npm test --prefix backend
 *
 * La base es de mentira y contesta por HTTP como la de verdad. Lo que se sostiene: todo va con la
 * credencial de quien pide; sólo entra la administración; los archivos se dan por borrados recién
 * después de sacarlos del depósito, y si el depósito falla quedan anotados. Qué historia venció lo
 * decide la base, y eso lo prueba scripts/probar_conservacion_de_datos.mjs. Datos inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';

const PRESTADORA = '11111111-1111-1111-1111-111111111111';
const USUARIO = '22222222-2222-2222-2222-222222222222';
const PACIENTE = '44444444-4444-4444-8444-444444444444';
const CONGELAMIENTO = '66666666-6666-4666-8666-666666666666';

const respuestas = new Map();
let llamadas = [];

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => { crudo += parte; });
  req.on('end', () => {
    const ruta = new URL(req.url, 'http://interno').pathname;
    const clave = `${req.method} ${ruta}`;
    const cuerpo = crudo ? JSON.parse(crudo) : null;
    llamadas.push({ clave, url: decodeURIComponent(req.url), credencial: req.headers.authorization, cuerpo });

    const preparada = respuestas.get(clave);
    const valor = typeof preparada === 'function' ? preparada(cuerpo) : preparada ?? [];
    if (valor?.__estado) {
      res.writeHead(valor.__estado, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(valor.cuerpo));
      return;
    }
    const unoSolo = (req.headers.accept || '').includes('vnd.pgrst.object+json');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(unoSolo && Array.isArray(valor) ? valor[0] ?? null : valor));
  });
});

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;

const { default: express } = await import('express');
await import('express-async-errors');
const { panelConservacionRouter } = await import('../panelConservacion.js');

const app = express();
app.use(express.json());
app.use('/api/panel/conservacion', panelConservacionRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/panel/conservacion`;

const errorDeVerdad = console.error;
console.error = () => {};

after(() => {
  console.error = errorDeVerdad;
  backend.close();
  baseFalsa.close();
});

let rol = 'admin_prestadora';

beforeEach(() => {
  llamadas = [];
  rol = 'admin_prestadora';
  respuestas.clear();
  respuestas.set('GET /auth/v1/user', () => ({ id: USUARIO, aud: 'authenticated' }));
  respuestas.set('GET /rest/v1/usuarios', () => [{ rol, prestadora_id: PRESTADORA, desactivada_en: null }]);
  respuestas.set('GET /rest/v1/archivos_por_borrar', () => []);
});

async function pedir(ruta, { metodo = 'GET', cuerpo } = {}) {
  const respuesta = await fetch(`${DIRECCION}${ruta}`, {
    method: metodo,
    headers: { Authorization: sesionDePrueba(USUARIO), 'Content-Type': 'application/json' },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

const llamadasA = (clave) => llamadas.filter((l) => l.clave === clave);
const errorDeLaBase = (message, code) => ({ __estado: 400, cuerpo: { message, code } });

describe('la lista de historias vencidas', () => {
  it('sale de la base con la credencial de quien pide', async () => {
    const fila = { paciente_id: PACIENTE, nombre: 'Inventada, Ana', fuente: 'Ley 26.529, art. 18', plazo_meses: 120 };
    respuestas.set('POST /rest/v1/rpc/historias_clinicas_vencidas', () => [fila]);
    const { estado, cuerpo } = await pedir('/vencidas');
    assert.equal(estado, 200, JSON.stringify(cuerpo));
    assert.deepEqual(cuerpo, [fila]);
    // La entrada al Panel la anota la cuenta automática de la Prestadora, no la ruta: se deja afuera.
    const deLaRuta = llamadas.filter((x) => !x.clave.startsWith('GET /auth') && !x.clave.startsWith('POST /auth') && x.clave !== 'POST /rest/v1/registro_actividad');
    for (const l of deLaRuta) {
      assert.equal(l.credencial, sesionDePrueba(USUARIO), `${l.clave} no fue con la credencial de quien pide`);
    }
  });

  it('antes vuelve a probar con los archivos que quedaron de un borrado anterior', async () => {
    respuestas.set('GET /rest/v1/archivos_por_borrar', () => [{ deposito: 'fotos_reportes', ruta: `${PRESTADORA}/a.jpg` }]);
    respuestas.set('DELETE /storage/v1/object/fotos_reportes', () => [{ name: `${PRESTADORA}/a.jpg` }]);
    respuestas.set('POST /rest/v1/rpc/anotar_archivos_borrados', () => 1);
    respuestas.set('POST /rest/v1/rpc/historias_clinicas_vencidas', () => []);
    const { estado } = await pedir('/vencidas');
    assert.equal(estado, 200);
    const [lectura] = llamadasA('GET /rest/v1/archivos_por_borrar');
    assert.match(lectura.url, /prestadora_id=eq\.11111111/);
    assert.deepEqual(llamadasA('POST /rest/v1/rpc/anotar_archivos_borrados')[0].cuerpo,
      { p_deposito: 'fotos_reportes', p_rutas: [`${PRESTADORA}/a.jpg`] });
  });

  it('quien coordina no entra', async () => {
    rol = 'coordinador';
    const { estado } = await pedir('/vencidas');
    assert.equal(estado, 403);
    assert.equal(llamadasA('POST /rest/v1/rpc/historias_clinicas_vencidas').length, 0);
  });
});

describe('borrar una historia', () => {
  it('borra en la base, saca los archivos de cada depósito y recién después los anota', async () => {
    respuestas.set('POST /rest/v1/rpc/borrar_historia_clinica', () => [
      { deposito: 'fotos_reportes', ruta: `${PRESTADORA}/1.jpg` },
      { deposito: 'fotos_reportes', ruta: `${PRESTADORA}/2.jpg` },
      { deposito: 'prescripciones', ruta: `${PRESTADORA}/p.pdf` },
    ]);
    respuestas.set('DELETE /storage/v1/object/fotos_reportes', () => []);
    respuestas.set('DELETE /storage/v1/object/prescripciones', () => []);
    respuestas.set('POST /rest/v1/rpc/anotar_archivos_borrados', (c) => c.p_rutas.length);
    const { estado, cuerpo } = await pedir(`/historias/${PACIENTE}`, { metodo: 'DELETE' });
    assert.equal(estado, 200, JSON.stringify(cuerpo));
    assert.deepEqual(cuerpo, { borrada: true, archivos_pendientes: 0 });
    assert.deepEqual(llamadasA('POST /rest/v1/rpc/borrar_historia_clinica')[0].cuerpo, { p_paciente: PACIENTE });
    assert.deepEqual(llamadasA('DELETE /storage/v1/object/fotos_reportes')[0].cuerpo.prefixes,
      [`${PRESTADORA}/1.jpg`, `${PRESTADORA}/2.jpg`]);
    const claves = llamadas.map((l) => l.clave);
    assert.ok(claves.indexOf('DELETE /storage/v1/object/fotos_reportes')
      < claves.indexOf('POST /rest/v1/rpc/anotar_archivos_borrados'));
    assert.equal(llamadasA('POST /rest/v1/rpc/anotar_archivos_borrados').length, 2);
  });

  it('si el depósito falla, no se anotan: quedan para la próxima', async () => {
    respuestas.set('POST /rest/v1/rpc/borrar_historia_clinica', () => [{ deposito: 'fotos_reportes', ruta: `${PRESTADORA}/1.jpg` }]);
    respuestas.set('DELETE /storage/v1/object/fotos_reportes', () => ({ __estado: 500, cuerpo: { message: 'caído' } }));
    const { estado, cuerpo } = await pedir(`/historias/${PACIENTE}`, { metodo: 'DELETE' });
    assert.equal(estado, 200);
    assert.equal(cuerpo.archivos_pendientes, 1);
    assert.equal(llamadasA('POST /rest/v1/rpc/anotar_archivos_borrados').length, 0);
  });

  it('una historia que no venció o que está congelada da 409 con su motivo', async () => {
    for (const motivo of ['historia_no_vencida', 'historia_congelada']) {
      respuestas.set('POST /rest/v1/rpc/borrar_historia_clinica', () => errorDeLaBase(motivo, '55000'));
      const { estado, cuerpo } = await pedir(`/historias/${PACIENTE}`, { metodo: 'DELETE' });
      assert.equal(estado, 409, motivo);
      assert.equal(cuerpo.motivo, motivo);
    }
  });

  it('un Paciente que no es un identificador no llega a la base', async () => {
    const { estado, cuerpo } = await pedir('/historias/cualquiera', { metodo: 'DELETE' });
    assert.equal(estado, 404);
    assert.equal(cuerpo.motivo, 'paciente_no_encontrado');
    assert.equal(llamadasA('POST /rest/v1/rpc/borrar_historia_clinica').length, 0);
  });
});

describe('el congelamiento por reclamo', () => {
  it('congelar manda Paciente, motivo y fecha', async () => {
    respuestas.set('POST /rest/v1/rpc/congelar_por_reclamo', () => CONGELAMIENTO);
    const { estado, cuerpo } = await pedir('/congelamientos', {
      metodo: 'POST', cuerpo: { paciente_id: PACIENTE, motivo: '  Reclamo judicial  ', hasta: '2030-01-31' },
    });
    assert.equal(estado, 201, JSON.stringify(cuerpo));
    assert.deepEqual(cuerpo, { id: CONGELAMIENTO });
    assert.deepEqual(llamadasA('POST /rest/v1/rpc/congelar_por_reclamo')[0].cuerpo,
      { p_paciente: PACIENTE, p_motivo: 'Reclamo judicial', p_hasta: '2030-01-31' });
  });

  it('sin motivo o con una fecha mal escrita no llega a la base', async () => {
    const sinMotivo = await pedir('/congelamientos', { metodo: 'POST', cuerpo: { paciente_id: PACIENTE, motivo: ' ', hasta: '2030-01-31' } });
    assert.equal(sinMotivo.estado, 400);
    const malaFecha = await pedir('/congelamientos', { metodo: 'POST', cuerpo: { paciente_id: PACIENTE, motivo: 'x', hasta: '31/01/2030' } });
    assert.equal(malaFecha.estado, 400);
    assert.equal(malaFecha.cuerpo.motivo, 'fecha_invalida');
    assert.equal(llamadasA('POST /rest/v1/rpc/congelar_por_reclamo').length, 0);
  });

  it('el tope de diez años lo rechaza la base y llega como fecha inválida', async () => {
    respuestas.set('POST /rest/v1/rpc/congelar_por_reclamo', () => errorDeLaBase('fecha_invalida', '22023'));
    const { estado, cuerpo } = await pedir('/congelamientos', {
      metodo: 'POST', cuerpo: { paciente_id: PACIENTE, motivo: 'x', hasta: '2099-01-01' },
    });
    assert.equal(estado, 400);
    assert.equal(cuerpo.motivo, 'fecha_invalida');
  });

  it('la lista y el levantamiento van a la base con la credencial de quien pide', async () => {
    respuestas.set('POST /rest/v1/rpc/congelamientos_vigentes', () => [{ id: CONGELAMIENTO }]);
    respuestas.set('POST /rest/v1/rpc/levantar_congelamiento', () => true);
    assert.deepEqual((await pedir('/congelamientos')).cuerpo, [{ id: CONGELAMIENTO }]);
    const { estado } = await pedir(`/congelamientos/${CONGELAMIENTO}/levantar`, { metodo: 'POST' });
    assert.equal(estado, 200);
    const [levantar] = llamadasA('POST /rest/v1/rpc/levantar_congelamiento');
    assert.deepEqual(levantar.cuerpo, { p_id: CONGELAMIENTO });
    assert.equal(levantar.credencial, sesionDePrueba(USUARIO));
  });

  it('levantar uno que no existe da no encontrado, con su motivo', async () => {
    respuestas.set('POST /rest/v1/rpc/levantar_congelamiento', () => errorDeLaBase('no_encontrado', 'P0002'));
    const { estado, cuerpo } = await pedir(`/congelamientos/${CONGELAMIENTO}/levantar`, { metodo: 'POST' });
    assert.equal(estado, 404);
    assert.equal(cuerpo.motivo, 'congelamiento_no_encontrado');
  });
});

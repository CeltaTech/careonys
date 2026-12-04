/**
 * La puerta por la que CeltaTech avisa los cambios comerciales de una Prestadora.
 *
 *   npm test --prefix backend
 *
 * POR QUÉ EXISTE ESTA PRUEBA. Es una dirección pública que cambia qué funciones tiene una
 * Prestadora y si queda en sólo lectura. Lo único que separa un aviso de CeltaTech de uno inventado
 * es la firma. Lo que tapa:
 *
 *  1. Que entre algo sin firma o con una firma que no da.
 *  2. Que un aviso mal armado llegue a la base.
 *  3. Que el aviso se aplique en otra Prestadora que la que nombra, o con otra conexión que la suya.
 *  4. Que la respuesta distinga una Prestadora que no existe de un aviso ajeno.
 *  5. Que el repetido o el viejo hagan reintentar a CeltaTech.
 *  6. Que la respuesta cuente algo de la base.
 *
 * Se levanta el router de verdad, con la base de mentira inyectada.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createHmac } from 'node:crypto';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';
import { CODIGO_EN_CELTATECH, claveDeFuncion } from '../../config/codigoEnCeltaTech.js';

process.env.SUPABASE_URL ||= 'http://127.0.0.1:9';
prepararCredencialDePrueba();

const { default: express } = await import('express');
const { crearEventosDeCeltaTechRouter } = await import('../eventosDeCeltaTech.js');
const { aplicarAvisoComercial, loQueFaltaEnElAviso } = await import('../../utils/eventosDeCeltaTech.js');

const CLAVE = 'una-clave-de-firma-inventada-de-mas-de-32-caracteres';
const PRESTADORA = '11111111-1111-4111-8111-111111111111';
const OTRA_PRESTADORA = '22222222-2222-4222-8222-222222222222';
const AVISO = '33333333-3333-4333-8333-333333333333';

/** Qué contesta la base de mentira y qué le pidieron. */
let respuestaDeLaBase;
let llamadasALaBase;
let prestadorasQueExisten;
let consultasDeLaLista;

const dependencias = {
  prestadoraExiste: async (id) => {
    consultasDeLaLista.push(id);
    return prestadorasQueExisten.includes(id);
  },
  llamarEnLaPrestadora: async (prestadoraId, funcion, parametros) => {
    llamadasALaBase.push({ prestadoraId, funcion, parametros });
    return typeof respuestaDeLaBase === 'function' ? respuestaDeLaBase() : respuestaDeLaBase;
  },
};

const app = express();
app.use('/integracion/v1/eventos', crearEventosDeCeltaTechRouter({
  clave: () => CLAVE,
  aplicar: (aviso) => aplicarAvisoComercial(aviso, dependencias),
}));
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/integracion/v1/eventos`;

after(() => backend.close());

beforeEach(() => {
  respuestaDeLaBase = { data: { aplicado: true, repetido: false }, error: null };
  llamadasALaBase = [];
  prestadorasQueExisten = [PRESTADORA, OTRA_PRESTADORA];
  consultasDeLaLista = [];
});

/** Un aviso inventado, completo, con funciones. */
function avisoCompleto() {
  return {
    id: AVISO,
    tipo: 'entitlements.actualizados',
    emitido_en: '2026-12-01T10:00:00Z',
    producto: CODIGO_EN_CELTATECH,
    suscripcion_id: 'sub-inventada-001',
    tenant_ref: PRESTADORA,
    payload: { entitlements: { [claveDeFuncion('intermediacion.habilitado')]: true } },
  };
}

function firmaDe(crudo, clave = CLAVE) {
  return `sha256=${createHmac('sha256', clave).update(crudo).digest('hex')}`;
}

async function pedir(cuerpo, { firma, idDeLaCabecera } = {}) {
  const crudo = typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo);
  const cabeceras = { 'Content-Type': 'application/json' };
  const laFirma = firma === undefined ? firmaDe(crudo) : firma;
  if (laFirma !== null) cabeceras['X-CeltaTech-Firma'] = laFirma;
  if (idDeLaCabecera) cabeceras['X-CeltaTech-Evento-Id'] = idDeLaCabecera;
  const respuesta = await fetch(DIRECCION, { method: 'POST', headers: cabeceras, body: crudo });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

describe('La firma de los avisos', () => {
  it('sin cabecera no abre y no toca la base', async () => {
    const { estado, cuerpo } = await pedir(avisoCompleto(), { firma: null });
    assert.equal(estado, 401);
    assert.deepEqual(cuerpo, { error: 'Pedido no autenticado' });
    assert.equal(llamadasALaBase.length, 0);
    assert.equal(consultasDeLaLista.length, 0);
  });

  it('con la firma de otra clave no abre', async () => {
    const crudo = JSON.stringify(avisoCompleto());
    const { estado } = await pedir(crudo, { firma: firmaDe(crudo, 'otra-clave-inventada-de-mas-de-32-caracteres') });
    assert.equal(estado, 401);
    assert.equal(llamadasALaBase.length, 0);
  });

  it('con el cuerpo cambiado después de firmar no abre', async () => {
    const crudo = JSON.stringify(avisoCompleto());
    const firma = firmaDe(crudo);
    const { estado } = await pedir(crudo.replace(PRESTADORA, OTRA_PRESTADORA), { firma });
    assert.equal(estado, 401);
    assert.equal(llamadasALaBase.length, 0);
  });
});

describe('El aviso', () => {
  it('con todo bien se aplica en la Prestadora que nombra y contesta 200', async () => {
    const { estado, cuerpo } = await pedir(avisoCompleto(), { idDeLaCabecera: AVISO });
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, { aplicado: true, repetido: false });

    assert.equal(llamadasALaBase.length, 1);
    const { prestadoraId, funcion, parametros } = llamadasALaBase[0];
    assert.equal(prestadoraId, PRESTADORA);
    assert.equal(funcion, 'aplicar_aviso_comercial');
    assert.deepEqual(parametros, {
      p_aviso: AVISO,
      p_tipo: 'entitlements.actualizados',
      p_emitido_en: '2026-12-01T10:00:00Z',
      p_suscripcion: 'sub-inventada-001',
      p_funciones: { [claveDeFuncion('intermediacion.habilitado')]: true },
    });
  });

  it('sin funciones pasa nulo: la base conserva las que había', async () => {
    const aviso = avisoCompleto();
    aviso.tipo = 'suscripcion.suspendida';
    aviso.payload = { estado: 'suspendida' };
    const { estado } = await pedir(aviso);
    assert.equal(estado, 200);
    assert.equal(llamadasALaBase[0].parametros.p_funciones, null);

    delete aviso.payload;
    await pedir(aviso);
    assert.equal(llamadasALaBase[1].parametros.p_funciones, null);
  });

  it('el repetido y el viejo contestan 200, para que CeltaTech no reintente', async () => {
    respuestaDeLaBase = { data: { aplicado: false, repetido: true }, error: null };
    assert.deepEqual(await pedir(avisoCompleto()), { estado: 200, cuerpo: { aplicado: false, repetido: true } });
    respuestaDeLaBase = { data: { aplicado: false, repetido: false }, error: null };
    assert.deepEqual(await pedir(avisoCompleto()), { estado: 200, cuerpo: { aplicado: false, repetido: false } });
  });

  it('una Prestadora que no existe y un aviso ajeno contestan lo mismo, 404 neutro', async () => {
    const desconocida = avisoCompleto();
    desconocida.tenant_ref = '99999999-9999-4999-8999-999999999999';
    const primero = await pedir(desconocida);
    assert.equal(llamadasALaBase.length, 0);

    respuestaDeLaBase = { data: null, error: { message: 'aviso_ajeno' } };
    const segundo = await pedir(avisoCompleto());

    assert.deepEqual(primero, { estado: 404, cuerpo: { error: 'no_encontrado' } });
    assert.deepEqual(segundo, primero);
  });

  it('una referencia que no tiene forma de identificador no llega ni a la lista', async () => {
    const aviso = avisoCompleto();
    aviso.tenant_ref = "x' OR 1=1";
    const { estado, cuerpo } = await pedir(aviso);
    assert.equal(estado, 404);
    assert.deepEqual(cuerpo, { error: 'no_encontrado' });
    assert.equal(consultasDeLaLista.length, 0);
    assert.equal(llamadasALaBase.length, 0);
  });

  it('un tipo que la base no conoce y unas funciones ilegibles son 400 con su motivo', async () => {
    respuestaDeLaBase = { data: null, error: { message: 'tipo_desconocido' } };
    assert.deepEqual(await pedir(avisoCompleto()), { estado: 400, cuerpo: { error: 'tipo_desconocido' } });
    respuestaDeLaBase = { data: null, error: { message: 'funciones_ilegibles' } };
    assert.deepEqual(await pedir(avisoCompleto()), { estado: 400, cuerpo: { error: 'funciones_ilegibles' } });
  });

  it('una falla de la base no cuenta nada de la base', async () => {
    respuestaDeLaBase = { data: null, error: { message: 'sin_permiso' } };
    const primero = await pedir(avisoCompleto());
    assert.deepEqual(primero, { estado: 502, cuerpo: { error: 'aviso_no_aplicado' } });

    respuestaDeLaBase = { data: null, error: { message: 'insert or update on table avisos_comerciales_procesados violates constraint x' } };
    const segundo = await pedir(avisoCompleto());
    assert.deepEqual(segundo, { estado: 502, cuerpo: { error: 'aviso_no_aplicado' } });
    assert.doesNotMatch(JSON.stringify(segundo.cuerpo), /avisos|constraint|table/);

    respuestaDeLaBase = () => { throw new Error('La cuenta automática trabajo-x no pudo entrar'); };
    assert.deepEqual(await pedir(avisoCompleto()), { estado: 502, cuerpo: { error: 'aviso_no_aplicado' } });
  });

  it('un cuerpo ilegible, ya firmado, es 400 y no llega a la base', async () => {
    const { estado } = await pedir('{esto no es json');
    assert.equal(estado, 400);
    assert.equal(llamadasALaBase.length, 0);
  });
});

describe('Lo que falta en el aviso', () => {
  it('nombra el primer dato que falta, con el nombre del contrato, y no llega a la base', async () => {
    const sinTipo = avisoCompleto();
    delete sinTipo.tipo;
    const { estado, cuerpo } = await pedir(sinTipo);
    assert.equal(estado, 400);
    assert.deepEqual(cuerpo, { error: 'faltan_datos', dato: 'tipo' });
    assert.equal(llamadasALaBase.length, 0);
    assert.equal(consultasDeLaLista.length, 0);
  });

  it('el identificador de la cabecera tiene que ser el del cuerpo', async () => {
    const { estado, cuerpo } = await pedir(avisoCompleto(), { idDeLaCabecera: '44444444-4444-4444-8444-444444444444' });
    assert.equal(estado, 400);
    assert.deepEqual(cuerpo, { error: 'faltan_datos', dato: 'X-CeltaTech-Evento-Id' });
    assert.equal(llamadasALaBase.length, 0);
  });

  it('pide cada dato obligatorio', () => {
    assert.equal(loQueFaltaEnElAviso(null), 'cuerpo');
    assert.equal(loQueFaltaEnElAviso([]), 'cuerpo');
    const casos = [
      [(a) => { a.id = 'no-es-uuid'; }, 'id'],
      [(a) => { delete a.tipo; }, 'tipo'],
      [(a) => { a.emitido_en = 'ayer'; }, 'emitido_en'],
      [(a) => { delete a.suscripcion_id; }, 'suscripcion_id'],
      [(a) => { a.tenant_ref = ' '; }, 'tenant_ref'],
      [(a) => { a.payload = 'texto'; }, 'payload'],
      [(a) => { a.payload = { entitlements: [claveDeFuncion('algo')] }; }, 'payload.entitlements'],
    ];
    for (const [romper, dato] of casos) {
      const aviso = avisoCompleto();
      romper(aviso);
      assert.equal(loQueFaltaEnElAviso(aviso), dato);
    }
    assert.equal(loQueFaltaEnElAviso(avisoCompleto()), null);
  });
});

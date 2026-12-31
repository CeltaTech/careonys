/**
 * La configuración de la Prestadora: con qué credencial se guarda lo que la Administración no
 * alcanza con la suya.
 *
 *   node --test src/routes/__tests__/panelConfiguracionTrabajo.test.js
 *
 * Cambiar la fila de la Prestadora, leer la revisión con IA de los reportes y listar sus
 * Coordinadores va con el trabajo de la Prestadora que la base le deja ver a quien pide, que
 * alcanza esa Prestadora y ninguna otra.
 *
 * Se levanta el router de verdad contra una base de mentira que contesta por HTTP como la de
 * verdad: además del resultado se mira con qué credencial se le pidió cada cosa. Con el sistema
 * roto —otra credencial u otra Prestadora— las pruebas dan al revés.
 *
 * Datos inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const PRESTADORA = '11111111-1111-4111-8111-111111111111';
const QUIEN_LLAMA = '22222222-2222-4222-8222-222222222222';
const COORDINADOR = '33333333-3333-4333-8333-333333333333';

let llamadas = [];

// Las funciones contratadas de la Prestadora de prueba: las que configuran estas rutas.
// Esta prueba contesta `funciones_habilitadas` desde su propia base, y no la de `entradaDePrueba.js`.
globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;

const FUNCIONES_ENCENDIDAS = {
  [claveDeFuncion('directa.ubicacion')]: true,
  [claveDeFuncion('directa.salida_con_el_paciente')]: true,
  [claveDeFuncion('directa.ausente_sin_relevo')]: true,
};
let funciones = FUNCIONES_ENCENDIDAS;
// La base rechaza el nombre de fantasía: lo usa otra Prestadora.
let elNombreTieneDueno = false;

function leerCredencial(autorizacion) {
  try {
    return JSON.parse(Buffer.from(autorizacion.replace('Bearer ', '').split('.')[1], 'base64url').toString());
  } catch {
    return null;
  }
}

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const url = new URL(req.url, 'http://interno');
    const clave = `${req.method} ${url.pathname}`;
    const credencial = leerCredencial(req.headers.authorization ?? '');
    llamadas.push({ clave, url, cuerpo: crudo, credencial: req.headers.authorization });
    const unoSolo = (req.headers.accept || '').includes('vnd.pgrst.object+json');
    let filas = [];
    if (clave === 'POST /rest/v1/rpc/funciones_habilitadas') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(funciones));
      return;
    }
    if (clave === 'GET /auth/v1/user') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: QUIEN_LLAMA, aud: 'authenticated' }));
      return;
    }
    if (clave === 'PATCH /rest/v1/prestadoras' && elNombreTieneDueno) {
      res.writeHead(409, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ code: '23505', message: 'violates prestadoras_nombre_fantasia_unico' }));
      return;
    }
    if (clave === 'PATCH /rest/v1/configuracion_prestadora') filas = [{ prestadora_id: PRESTADORA }];
    if (clave === 'GET /rest/v1/usuarios') {
      filas = credencial?.role === 'trabajo_sin_persona'
        ? [{ id: COORDINADOR, nombre: 'Coordinador inventado' }]
        : [{ id: QUIEN_LLAMA, rol: 'admin_prestadora', prestadora_id: PRESTADORA }];
    }
    if (clave === 'GET /rest/v1/prestadoras') filas = [{ id: PRESTADORA, moneda: 'ARS' }];
    if (clave === 'PATCH /rest/v1/prestadoras') filas = [{ moneda: 'ARS' }];
    if (clave === 'GET /rest/v1/monedas_por_pais') filas = [{ moneda: 'ARS' }];
    if (clave === 'GET /rest/v1/catalogo_acciones_permisos') filas = [{ accion: 'accion_inventada', default_solo_admin: true }];
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(unoSolo ? (filas[0] ?? null) : filas));
  });
});

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;
prepararCredencialDePrueba();

const { default: express } = await import('express');
await import('express-async-errors');
const { panelConfiguracionRouter } = await import('../panelConfiguracion.js');

const app = express();
app.use(express.json());
app.use('/api/panel/configuracion', panelConfiguracionRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const RAIZ = `http://127.0.0.1:${backend.address().port}/api/panel/configuracion`;

after(() => {
  backend.close();
  baseFalsa.close();
});

beforeEach(() => {
  llamadas = [];
  funciones = FUNCIONES_ENCENDIDAS;
  elNombreTieneDueno = false;
});

async function pedir(metodo, ruta, cuerpo) {
  const respuesta = await fetch(`${RAIZ}${ruta}`, {
    method: metodo,
    headers: { Authorization: sesionDePrueba(QUIEN_LLAMA), 'Content-Type': 'application/json' },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

function conElTrabajoDeLaPrestadora(llamada) {
  const credencial = leerCredencial(llamada.credencial ?? '');
  assert.equal(credencial?.role, 'trabajo_sin_persona', `${llamada.clave} fue con otra credencial`);
  assert.equal(credencial.prestadora_id, PRESTADORA, `${llamada.clave} fue fuera de la Prestadora`);
}

function unaSola(clave) {
  const encontradas = llamadas.filter((l) => l.clave === clave);
  assert.equal(encontradas.length, 1, `${clave} no se pidió una vez`);
  return encontradas[0];
}

describe('la configuración de la Prestadora', () => {
  it('la moneda se cambia con el trabajo de la Prestadora, en su propia fila', async () => {
    const { estado } = await pedir('PATCH', '/moneda', { moneda: 'ARS' });
    assert.equal(estado, 200);
    const cambio = unaSola('PATCH /rest/v1/prestadoras');
    conElTrabajoDeLaPrestadora(cambio);
    assert.equal(cambio.url.searchParams.get('id'), `eq.${PRESTADORA}`);
  });

  it('el cierre por inactividad se cambia con el trabajo de la Prestadora, en su propia fila', async () => {
    const { estado } = await pedir('PATCH', '/cierre-por-inactividad', { activo: true, minutos: 30 });
    assert.equal(estado, 200);
    const cambio = unaSola('PATCH /rest/v1/prestadoras');
    conElTrabajoDeLaPrestadora(cambio);
    assert.equal(cambio.url.searchParams.get('id'), `eq.${PRESTADORA}`);
  });

  it('la ubicación del Asistente se guarda con los días del plazo, en su propia fila', async () => {
    const datos = {
      control_de_ubicacion_en_el_turno_guardia: true,
      minutos_entre_controles_de_ubicacion: 5,
      dias_para_aceptar_la_ubicacion: 30,
      minutos_de_aplicacion_cerrada_tolerados: 10,
      minutos_maximos_de_salida_con_el_paciente: 120,
    };
    const { estado } = await pedir('PATCH', '/ubicacion-del-asistente', datos);
    assert.equal(estado, 200);
    const cambio = unaSola('PATCH /rest/v1/prestadoras');
    conElTrabajoDeLaPrestadora(cambio);
    assert.equal(cambio.url.searchParams.get('id'), `eq.${PRESTADORA}`);
    assert.deepEqual(JSON.parse(cambio.cuerpo), datos);
  });

  it('la ubicación del Asistente no se guarda con un plazo fuera de 1 a 365 días', async () => {
    for (const dias of [0, 366, 2.5, undefined, '30']) {
      llamadas = [];
      const { estado } = await pedir('PATCH', '/ubicacion-del-asistente', {
        control_de_ubicacion_en_el_turno_guardia: true, minutos_entre_controles_de_ubicacion: 5, dias_para_aceptar_la_ubicacion: dias,
        minutos_de_aplicacion_cerrada_tolerados: 10, minutos_maximos_de_salida_con_el_paciente: 120,
      });
      assert.equal(estado, 400, `pasó con ${dias}`);
      assert.equal(llamadas.filter((l) => l.clave === 'PATCH /rest/v1/prestadoras').length, 0);
    }
  });

  it('la presencia no se guarda con minutos fuera de su rango', async () => {
    const base = {
      control_de_ubicacion_en_el_turno_guardia: true, minutos_entre_controles_de_ubicacion: 5, dias_para_aceptar_la_ubicacion: 30,
      minutos_de_aplicacion_cerrada_tolerados: 10, minutos_maximos_de_salida_con_el_paciente: 120,
    };
    const casos = [
      { minutos_de_aplicacion_cerrada_tolerados: 0 },
      { minutos_de_aplicacion_cerrada_tolerados: 121 },
      { minutos_de_aplicacion_cerrada_tolerados: undefined },
      { minutos_maximos_de_salida_con_el_paciente: 9 },
      { minutos_maximos_de_salida_con_el_paciente: 721 },
      { minutos_maximos_de_salida_con_el_paciente: '120' },
    ];
    for (const caso of casos) {
      llamadas = [];
      const { estado } = await pedir('PATCH', '/ubicacion-del-asistente', { ...base, ...caso });
      assert.equal(estado, 400, `pasó con ${JSON.stringify(caso)}`);
      assert.equal(llamadas.filter((l) => l.clave === 'PATCH /rest/v1/prestadoras').length, 0);
    }
  });

  it('la firma del Responsable de pagos para programar guardias se guarda en su propia fila', async () => {
    for (const valor of [true, false]) {
      llamadas = [];
      const { estado } = await pedir('PATCH', '/turnos-guardia/firma-del-pagador', { turnos_guardia_solo_con_firma_del_pagador: valor });
      assert.equal(estado, 200);
      const cambio = unaSola('PATCH /rest/v1/prestadoras');
      conElTrabajoDeLaPrestadora(cambio);
      assert.equal(cambio.url.searchParams.get('id'), `eq.${PRESTADORA}`);
      assert.deepEqual(JSON.parse(cambio.cuerpo), { turnos_guardia_solo_con_firma_del_pagador: valor });
    }
  });

  it('la firma del Responsable de pagos no se guarda con algo que no sea sí o no', async () => {
    for (const valor of [undefined, 'true', 1, null]) {
      llamadas = [];
      const { estado } = await pedir('PATCH', '/turnos-guardia/firma-del-pagador', { turnos_guardia_solo_con_firma_del_pagador: valor });
      assert.equal(estado, 400, `pasó con ${valor}`);
      assert.equal(llamadas.filter((l) => l.clave === 'PATCH /rest/v1/prestadoras').length, 0);
    }
  });

  it('la revisión con IA de los reportes se lee con el trabajo de la Prestadora', async () => {
    const { estado } = await pedir('GET', '/alertas-ia');
    assert.equal(estado, 200);
    const lectura = unaSola('GET /rest/v1/configuracion_alertas_ia');
    conElTrabajoDeLaPrestadora(lectura);
    assert.equal(lectura.url.searchParams.get('prestadora_id'), `eq.${PRESTADORA}`);
  });

  it('los Coordinadores se listan con el trabajo de la Prestadora', async () => {
    const { estado, cuerpo } = await pedir('GET', '/permisos');
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo.coordinadores, [{ id: COORDINADOR, nombre: 'Coordinador inventado' }]);
    const lista = llamadas.find((l) => l.clave === 'GET /rest/v1/usuarios' && l.url.searchParams.get('rol') === 'eq.coordinador');
    assert.ok(lista, 'no se pidió la lista de Coordinadores');
    conElTrabajoDeLaPrestadora(lista);
    assert.equal(lista.url.searchParams.get('prestadora_id'), `eq.${PRESTADORA}`);
  });
});

describe('la configuración de una función que la Prestadora no contrató', () => {
  const ubicacion = {
    control_de_ubicacion_en_el_turno_guardia: true,
    minutos_entre_controles_de_ubicacion: 5,
    dias_para_aceptar_la_ubicacion: 30,
    minutos_de_aplicacion_cerrada_tolerados: 10,
  };

  it('sin la ubicación del Asistente no hay nada que configurar', async () => {
    funciones = {};
    const { estado, cuerpo } = await pedir('PATCH', '/ubicacion-del-asistente', { ...ubicacion, minutos_maximos_de_salida_con_el_paciente: 120 });
    assert.equal(estado, 403);
    assert.equal(cuerpo.motivo, 'funcion_no_contratada');
    assert.equal(llamadas.filter((l) => l.clave === 'PATCH /rest/v1/prestadoras').length, 0);
  });

  it('sin la Salida con el Paciente se guarda la ubicación y el casillero de la salida no se toca', async () => {
    const { [claveDeFuncion('directa.salida_con_el_paciente')]: _salida, ...sinSalida } = FUNCIONES_ENCENDIDAS;
    funciones = sinSalida;
    const { estado } = await pedir('PATCH', '/ubicacion-del-asistente', ubicacion);
    assert.equal(estado, 200);
    const cambio = unaSola('PATCH /rest/v1/prestadoras');
    assert.deepEqual(JSON.parse(cambio.cuerpo), ubicacion);
  });

  it('sin la prestación directa no hay motivos de viático que leer ni cambiar', async () => {
    funciones = {};
    for (const [metodo, ruta, cuerpo] of [
      ['GET', '/motivos-viatico-turno-guardia'],
      ['POST', '/motivos-viatico-turno-guardia', { nombre: 'Motivo inventado' }],
      ['PATCH', '/motivos-viatico-turno-guardia/motivo-1', { activo: false }],
      ['DELETE', '/motivos-viatico-turno-guardia/motivo-1'],
    ]) {
      const { estado, cuerpo: respuesta } = await pedir(metodo, ruta, cuerpo);
      assert.equal(estado, 403, `${metodo} ${ruta}`);
      assert.equal(respuesta.motivo, 'funcion_no_contratada');
    }
    assert.equal(llamadas.filter((l) => l.clave.endsWith('/motivos_viatico_turno_guardia')).length, 0);
  });

  it('con la prestación directa los motivos de viático se leen', async () => {
    funciones = { [claveDeFuncion('directa.habilitado')]: true };
    const { estado } = await pedir('GET', '/motivos-viatico-turno-guardia');
    assert.equal(estado, 200);
    assert.equal(llamadas.filter((l) => l.clave === 'GET /rest/v1/motivos_viatico_turno_guardia').length, 1);
  });

  it('sin el check-in no hay ausencia automática que configurar', async () => {
    funciones = {};
    const { estado, cuerpo } = await pedir('GET', '/ausencia-automatica');
    assert.equal(estado, 403);
    assert.equal(cuerpo.motivo, 'funcion_no_contratada');
  });

  it('un nombre de fantasía que la base rechaza se contesta con su motivo, sin nada de la base', async () => {
    elNombreTieneDueno = true;
    const { estado, cuerpo } = await pedir('PATCH', '/empresa', { nombre: 'Nombre repetido' });
    assert.equal(estado, 409);
    assert.deepEqual(cuerpo, { error: 'nombre_en_uso', motivo: 'nombre_en_uso' });
    conElTrabajoDeLaPrestadora(unaSola('PATCH /rest/v1/prestadoras'));
  });

  it('un nombre de fantasía libre se guarda', async () => {
    const { estado } = await pedir('PATCH', '/empresa', { nombre: 'Nombre inventado' });
    assert.equal(estado, 200);
    assert.deepEqual(JSON.parse(unaSola('PATCH /rest/v1/prestadoras').cuerpo), { nombre_fantasia: 'Nombre inventado' });
  });
});

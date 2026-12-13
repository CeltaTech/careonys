/**
 * Al incorporar a una persona desde su postulación, todo lo que cargó llega a su Legajo, y si algo
 * falla no queda nada a medias.
 *
 *   node --test src/routes/__tests__/incorporacionDesdeLaPostulacion.test.js
 *
 * Se levanta la ruta de verdad contra una base de mentira que contesta lo que cada prueba le
 * prepara y anota cada pedido con su cuerpo y su credencial. Lo que se prueba:
 *
 * - el Legajo nace con los datos de la postulación, y sus especialidades, lugares, referencias,
 *   domicilio, valor y foto quedan anotados, y sin moneda no se anota valor;
 * - todo lo que se escribe va con el trabajo de esta Prestadora, y la foto de la postulación la
 *   lee la persona que incorpora;
 * - la postulación queda apuntando al Asistente nuevo;
 * - si algo falla después de crear el Legajo, el Legajo se borra y la foto copiada también.
 *
 * Lo que esta prueba no ve son los permisos de la base: eso lo comprueban los guiones contra la
 * base local. Los datos son inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const PRESTADORA = '11111111-1111-1111-1111-111111111111';
const USUARIO = '22222222-2222-2222-2222-222222222222';
const POSTULACION_ID = '33333333-3333-4333-8333-333333333333';
const TIPO = '44444444-4444-4444-8444-444444444444';
const CUENTA = '55555555-5555-4555-8555-555555555555';
const ASISTENTE = '66666666-6666-4666-8666-666666666666';
const ESPECIALIDAD = '77777777-7777-4777-8777-777777777777';
const ZONA = '88888888-8888-4888-8888-888888888888';
const LUGAR = '99999999-9999-4999-8999-999999999999';

const POSTULACION = {
  id: POSTULACION_ID,
  prestadora_id: PRESTADORA,
  asistente_id: null,
  nombre: 'Ana',
  apellido: 'Pérez',
  documento_tipo: 'CUIL',
  documento_numero: '27-30111222-3',
  documento_pais: 'AR',
  dni: '30111222',
  genero: 'femenino',
  telefono: '+5491100000000',
  email: 'ana@ejemplo.test',
  fecha_nacimiento: '1990-05-04',
  nacionalidad: 'AR',
  obra_social: 'Obra social de prueba',
  situacion_fiscal: 'monotributo',
  experiencia_clinica: ['alzheimer'],
  estudios: [{ titulo: 'Auxiliar de enfermería' }],
  experiencia_laboral: [{ lugar: 'Clínica de prueba' }],
  distancia_maxima_km: 15,
  disponibilidad: ['manana'],
  disponible_urgencias: true,
  disponible_con_retiro: false,
  disponible_sin_retiro: true,
  especialidades: [ESPECIALIDAD],
  zonas: [ZONA],
  referencias_laborales: [{ nombre: 'Carla Gómez', telefono: '1144445555', vinculo: 'Supervisora' }],
  domicilio: 'Calle Falsa 123',
  localidad: 'Banfield',
  lat: -34.74,
  lng: -58.39,
  foto_perfil_url: `${PRESTADORA}/foto-ana.jpg`,
  honorario_pretendido: 4500,
  moneda: 'ARS',
};

const FOTO = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

/** Qué contesta la base a cada `MÉTODO /ruta`. Lo no preparado contesta vacío. */
const respuestas = new Map();
let llamadas = [];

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

/** Los depósitos se nombran sin la ruta del archivo: `GET /storage/v1/object/<depósito>/*`. */
function claveDe(metodo, ruta) {
  const deposito = ruta.match(/^\/storage\/v1\/object\/([^/]+)\/.+$/);
  return deposito ? `${metodo} /storage/v1/object/${deposito[1]}/*` : `${metodo} ${ruta}`;
}

const baseFalsa = createServer((req, res) => {
  const partes = [];
  req.on('data', (parte) => partes.push(parte));
  req.on('end', () => {
    const ruta = new URL(req.url, 'http://interno').pathname;
    const clave = claveDe(req.method, ruta);
    const crudo = Buffer.concat(partes);
    let cuerpo = null;
    try {
      cuerpo = crudo.length ? JSON.parse(crudo.toString()) : null;
    } catch {
      cuerpo = crudo;
    }
    llamadas.push({ clave, ruta, url: req.url, credencial: req.headers.authorization, cuerpo });

    const preparada = respuestas.get(clave);
    const valor = typeof preparada === 'function' ? preparada(req.url, req.headers.authorization) : preparada;
    if (valor && valor.__estado) {
      res.writeHead(valor.__estado, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'falla de mentira', statusCode: String(valor.__estado), error: 'falla' }));
      return;
    }
    if (valor && valor.__archivo) {
      res.writeHead(200, { 'Content-Type': valor.tipo });
      res.end(valor.__archivo);
      return;
    }
    const contestado = valor === undefined ? [] : valor;
    const unoSolo = (req.headers.accept || '').includes('vnd.pgrst.object+json');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(unoSolo && Array.isArray(contestado) ? contestado[0] ?? null : contestado));
  });
});

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;
prepararCredencialDePrueba();

const { default: express } = await import('express');
await import('express-async-errors');
const { panelCuentasRouter } = await import('../panelCuentas.js');

const app = express();
app.use(express.json());
app.use('/api/panel/cuentas', panelCuentasRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/panel`;

after(() => {
  backend.close();
  baseFalsa.close();
});

async function incorporar() {
  const respuesta = await fetch(`${DIRECCION}/cuentas/asistente`, {
    method: 'POST',
    headers: { Authorization: sesionDePrueba(USUARIO), 'Content-Type': 'application/json' },
    body: JSON.stringify({ postulacionId: POSTULACION_ID, tipo_asistente_id: TIPO }),
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

const delTrabajo = (fn) => (url, credencial) => (esDelTrabajo(credencial) ? fn(url) : []);
const escrituras = () => llamadas.filter((una) => ['POST', 'PATCH', 'DELETE'].includes(una.clave.split(' ')[0])
  && !una.clave.startsWith('POST /rest/v1/rpc/tiene_permiso')
  && !una.clave.startsWith('POST /auth'));
const una = (clave) => llamadas.find((llamada) => llamada.clave === clave);
const todas = (clave) => llamadas.filter((llamada) => llamada.clave === clave);

beforeEach(() => {
  llamadas = [];
  respuestas.clear();
  // La sesión del Panel y su permiso.
  respuestas.set('GET /auth/v1/user', () => ({ id: USUARIO, aud: 'authenticated' }));
  // La cuenta nueva es de un Asistente de esta Prestadora; cualquier otra es la de quien incorpora.
  respuestas.set('GET /rest/v1/usuarios', (url) => (url.includes(CUENTA)
    ? [{ rol: 'asistente', prestadora_id: PRESTADORA, desactivada_en: null }]
    : [{ rol: 'admin_prestadora', prestadora_id: PRESTADORA, desactivada_en: null }]));
  respuestas.set('GET /rest/v1/etapas_incorporacion_asistente', delTrabajo(() => [{ clave: 'documentacion' }]));
  respuestas.set('POST /rest/v1/rpc/tiene_permiso_la_sesion', () => true);
  // La configuración inicial completa.
  respuestas.set('GET /rest/v1/configuracion_prestadora', delTrabajo(() => [{ telefono: '+54 11 5555-0000', email: 'contacto@prestadora.test' }]));
  respuestas.set('GET /rest/v1/zonas_cobertura', delTrabajo(() => [{ id: ZONA }]));
  respuestas.set('GET /rest/v1/configuracion_escalada_coordinador', delTrabajo(() => [{ coordinador_backup_id: USUARIO, minutos_antes_backup: 15, convocatoria_modo: 'todos_juntos', orden_de_llamado: ['emergencia', 'franquero', 'padron'], fase_automatica_activa: false, minutos_confirmacion_previa: 120, minutos_aviso_cliente_no_vino: 20, minutos_aviso_cliente_se_fue: 0, sonido_de_alarma_activo: false }]));
  respuestas.set('GET /rest/v1/configuracion_escalada_relevo', delTrabajo(() => [{ minutos_demora: 10 }]));
  respuestas.set('GET /rest/v1/prestadoras', delTrabajo(() => [{ pais: 'AR' }]));
  // La postulación la ve la persona que incorpora.
  respuestas.set('GET /rest/v1/postulaciones', (_url, credencial) => (esDeLaPersona(credencial) ? [POSTULACION] : []));
  respuestas.set('GET /rest/v1/tipos_asistente', delTrabajo(() => [{ id: TIPO }]));
  respuestas.set('POST /rest/v1/rpc/dar_de_alta_la_cuenta', delTrabajo(() => CUENTA));
  respuestas.set('POST /rest/v1/asistentes', delTrabajo(() => [{ id: ASISTENTE }]));
  respuestas.set('GET /rest/v1/especialidades', delTrabajo(() => [{ id: ESPECIALIDAD }]));
  respuestas.set('GET /rest/v1/zona_lugares', delTrabajo(() => [{ lugar_id: LUGAR }]));
  // La foto de la postulación sólo la entrega a la persona que incorpora.
  respuestas.set('GET /storage/v1/object/fotos-de-postulaciones/*', (_url, credencial) => (esDeLaPersona(credencial)
    ? { __archivo: FOTO, tipo: 'image/jpeg' }
    : { __estado: 404 }));
  respuestas.set('POST /storage/v1/object/fotos-identidad/*', delTrabajo(() => ({ Key: 'fotos-identidad/copia' })));
});

describe('incorporar a una persona desde su postulación', () => {
  it('todo lo que cargó llega a su Legajo', async () => {
    const respuesta = await incorporar();
    assert.equal(respuesta.estado, 200, JSON.stringify(respuesta.cuerpo));
    assert.deepEqual(respuesta.cuerpo, { ok: true, asistenteId: ASISTENTE });

    const legajo = una('POST /rest/v1/asistentes').cuerpo;
    assert.equal(legajo.nombre, 'Ana Pérez');
    assert.equal(legajo.prestadora_id, PRESTADORA);
    assert.equal(legajo.usuario_id, CUENTA);
    assert.equal(legajo.tipo_asistente_id, TIPO);
    assert.equal(legajo.estado, 'inactivo');
    assert.equal(legajo.documento_numero, '27301112223');
    assert.equal(legajo.documento_pais, 'AR');
    for (const columna of ['telefono', 'email', 'fecha_nacimiento', 'nacionalidad', 'obra_social', 'situacion_fiscal',
      'experiencia_clinica', 'estudios', 'experiencia_laboral', 'distancia_maxima_km', 'disponibilidad',
      'disponible_urgencias', 'disponible_con_retiro', 'disponible_sin_retiro']) {
      assert.deepEqual(legajo[columna], POSTULACION[columna], columna);
    }

    assert.deepEqual(una('POST /rest/v1/especialidades_asistente').cuerpo, [
      { prestadora_id: PRESTADORA, asistente_id: ASISTENTE, especialidad_id: ESPECIALIDAD },
    ]);
    assert.deepEqual(una('POST /rest/v1/asistente_lugares').cuerpo, [
      { asistente_id: ASISTENTE, lugar_id: LUGAR, prestadora_id: PRESTADORA },
    ]);
    assert.deepEqual(una('POST /rest/v1/referencias_laborales_asistente').cuerpo, [{
      prestadora_id: PRESTADORA,
      asistente_id: ASISTENTE,
      nombre: 'Carla Gómez',
      telefono: '1144445555',
      vinculo: 'Supervisora',
      resultado: 'pendiente',
    }]);
    assert.deepEqual(una('POST /rest/v1/domicilio_asistente').cuerpo, {
      asistente_id: ASISTENTE, prestadora_id: PRESTADORA, domicilio: 'Calle Falsa 123, Banfield', lat: -34.74, lng: -58.39,
    });

    // El honorario pretendido es el valor del Legajo, con su moneda; el día lo pone la base.
    assert.deepEqual(una('POST /rest/v1/remuneraciones_asistente').cuerpo, {
      asistente_id: ASISTENTE, prestadora_id: PRESTADORA, valor_hora: 4500, moneda: 'ARS',
    });

    const subida = una('POST /storage/v1/object/fotos-identidad/*');
    assert.equal(subida.ruta, `/storage/v1/object/fotos-identidad/${PRESTADORA}/${ASISTENTE}/perfil`);
    const anotaciones = todas('PATCH /rest/v1/asistentes');
    assert.deepEqual(anotaciones.map((fila) => fila.cuerpo), [{ foto_url: `${PRESTADORA}/${ASISTENTE}/perfil` }]);

    const postulacion = una('PATCH /rest/v1/postulaciones');
    assert.deepEqual(postulacion.cuerpo, { asistente_id: ASISTENTE });
    assert.match(postulacion.url, new RegExp(`id=eq.${POSTULACION_ID}`));
    assert.match(postulacion.url, new RegExp(`prestadora_id=eq.${PRESTADORA}`));

    // Nada se borró.
    assert.equal(todas('DELETE /rest/v1/asistentes').length, 0);
    assert.equal(llamadas.filter((fila) => fila.clave.startsWith('DELETE /storage')).length, 0);
  });

  it('todo se escribe con el trabajo de esta Prestadora, y la foto la lee quien incorpora', async () => {
    const respuesta = await incorporar();
    assert.equal(respuesta.estado, 200, JSON.stringify(respuesta.cuerpo));

    const lectura = una('GET /storage/v1/object/fotos-de-postulaciones/*');
    assert.ok(esDeLaPersona(lectura.credencial));
    assert.equal(lectura.ruta, `/storage/v1/object/fotos-de-postulaciones/${PRESTADORA}/foto-ana.jpg`);

    const escritas = escrituras();
    assert.ok(escritas.length >= 8);
    for (const escrita of escritas) assert.ok(esDelTrabajo(escrita.credencial), `${escrita.clave} sin el trabajo`);
  });

  it('si anotar la postulación falla, el Legajo y la foto copiada se borran', async () => {
    respuestas.set('PATCH /rest/v1/postulaciones', { __estado: 500 });
    const errorOriginal = console.error;
    console.error = () => {};
    let respuesta;
    try {
      respuesta = await incorporar();
    } finally {
      console.error = errorOriginal;
    }
    assert.notEqual(respuesta.estado, 200);

    const borrado = todas('DELETE /rest/v1/asistentes');
    assert.equal(borrado.length, 1);
    assert.match(borrado[0].url, new RegExp(`id=eq.${ASISTENTE}`));
    assert.ok(esDelTrabajo(borrado[0].credencial));

    const legajoBorrado = llamadas.find((fila) => fila.clave === 'DELETE /rest/v1/asistentes');
    const quitarFoto = llamadas.find((fila) => fila.ruta === '/storage/v1/object/fotos-identidad');
    assert.ok(quitarFoto, 'no se borró la foto copiada');
    assert.equal(quitarFoto.clave.split(' ')[0], 'DELETE');
    assert.deepEqual(quitarFoto.cuerpo, { prefixes: [`${PRESTADORA}/${ASISTENTE}/perfil`] });
    assert.ok(esDelTrabajo(quitarFoto.credencial));
    // La foto se borra después del Legajo: la base sólo deja borrar una que nadie tiene anotada.
    assert.ok(llamadas.indexOf(quitarFoto) > llamadas.indexOf(legajoBorrado));

    // El texto de la base no llega a la pantalla.
    assert.doesNotMatch(JSON.stringify(respuesta.cuerpo), /falla de mentira/);
  });

  it('si la foto de la postulación no se puede leer, no queda Legajo ni foto', async () => {
    respuestas.set('GET /storage/v1/object/fotos-de-postulaciones/*', { __estado: 404 });
    const errorOriginal = console.error;
    console.error = () => {};
    let respuesta;
    try {
      respuesta = await incorporar();
    } finally {
      console.error = errorOriginal;
    }
    assert.notEqual(respuesta.estado, 200);
    assert.equal(todas('DELETE /rest/v1/asistentes').length, 1);
    assert.equal(todas('POST /storage/v1/object/fotos-identidad/*').length, 0);
    assert.equal(llamadas.filter((fila) => fila.ruta === '/storage/v1/object/fotos-identidad').length, 0);
    assert.equal(todas('PATCH /rest/v1/postulaciones').length, 0);
  });

  it('una postulación sin moneda no deja valor en el Legajo', async () => {
    respuestas.set('GET /rest/v1/postulaciones', (_url, quien) => (esDeLaPersona(quien)
      ? [{ ...POSTULACION, moneda: null }]
      : []));
    const respuesta = await incorporar();
    assert.equal(respuesta.estado, 200, JSON.stringify(respuesta.cuerpo));
    assert.equal(todas('POST /rest/v1/remuneraciones_asistente').length, 0);
  });

  it('una postulación que ya tiene Asistente no se vuelve a incorporar', async () => {
    respuestas.set('GET /rest/v1/postulaciones', () => [{ ...POSTULACION, asistente_id: ASISTENTE }]);
    const respuesta = await incorporar();
    assert.equal(respuesta.estado, 409);
    assert.equal(todas('POST /rest/v1/asistentes').length, 0);
  });
});

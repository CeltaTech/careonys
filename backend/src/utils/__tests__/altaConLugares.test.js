/**
 * El alta deja puestos los lugares en el mismo pedido que crea a la persona.
 *
 *   npm test --prefix backend
 *
 * POR QUÉ EXISTE ESTA PRUEBA. Dónde acepta trabajar una Asistente y hasta dónde llega una
 * coordinadora se pueden cargar en dos momentos: al dar de alta, y después desde la ficha. Son dos
 * caminos hacia la misma lista, y lo que se prueba acá es que los dos la dejen igual y que ninguno
 * pueda terminar a medias:
 *
 *  1. Que el alta escriba los lugares que le mandaron, y en la Organización de quien la hizo.
 *  2. Que un alta de Asistente cuyos lugares no se pudieron escribir se deshaga entera, sin dejar
 *     un Legajo de Asistente sin lugares que nadie va a volver a mirar.
 *  3. Que una cuenta de Panel cuyo alcance no se pudo escribir se borre: una cuenta con acceso que
 *     nadie decidió es peor que un alta que no ocurrió.
 *
 * Se levanta el router de verdad contra una base de mentira y se mira qué escribió y qué borró.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';

// El alta de una cuenta del Panel mira el tope de cuentas que contrató la Prestadora: lo contesta
// esta base de mentira, sin límite, porque lo que se prueba acá son los lugares.
globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;

const PRESTADORA = '11111111-1111-1111-1111-111111111111';
const QUIEN_LLAMA = '22222222-2222-2222-2222-222222222222';
const NUEVA_CUENTA = '33333333-3333-3333-3333-333333333333';
// El número que la base le da al Legajo del Asistente nuevo. Es a propósito otro número que el de la cuenta: la
// misma persona puede tener otro Legajo en otra Prestadora, colgando de esta misma cuenta.
const NUEVO_LEGAJO = '44444444-4444-4444-4444-444444444444';
const LUGAR = '55555555-5555-5555-5555-555555555555';
const OTRO_LUGAR = '66666666-6666-6666-6666-666666666666';

/** Qué contesta la base a cada `MÉTODO /ruta`. Cada prueba prepara lo suyo. */
const respuestas = new Map();
/** Todo lo que el backend le pidió a la base, con los filtros de la dirección incluidos. */
let llamadas = [];

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const direccion = new URL(req.url, 'http://interno');
    const clave = `${req.method} ${direccion.pathname}`;
    llamadas.push({ clave, ruta: direccion.pathname, filtros: direccion.searchParams, cuerpo: crudo ? JSON.parse(crudo) : null });

    const preparada = respuestas.get(clave);
    const valor = typeof preparada === 'function' ? preparada(direccion.searchParams) : preparada;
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
process.env.SUPABASE_ANON_KEY = 'clave-publica-de-mentira';
// Una clave inventada para generar la credencial del trabajo sin persona, con la que se piden el
// alta y la baja de la cuenta. Nace acá y se descarta al terminar.

// El import va después de dejar puestas las variables de entorno: la conexión a la base se lee en
// el momento del import.
const { default: express } = await import('express');
await import('express-async-errors');
const { panelUsuariosRouter } = await import('../../routes/panelUsuarios.js');
const { crearAsistenteDirecto } = await import('../cuentasPanel.js');
// El alta entra con la conexión que le pasa quien llama; las rutas del Panel le pasan la maestra.
const { conexionDe } = await import('../../__tests__/adentroDeUnaPrestadora.js');
const supabase = conexionDe();

const app = express();
app.use(express.json());
app.use('/api/panel/usuarios', panelUsuariosRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const RAIZ = `http://127.0.0.1:${backend.address().port}/api/panel`;

after(() => {
  backend.close();
  baseFalsa.close();
});

async function pedir(metodo, ruta, cuerpo) {
  const respuesta = await fetch(`${RAIZ}${ruta}`, {
    method: metodo,
    headers: { Authorization: sesionDePrueba(QUIEN_LLAMA), 'Content-Type': 'application/json' },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

/** Lo que el backend escribió en esa tabla, o `undefined` si no escribió nada. */
function loEscritoEn(tabla) {
  return llamadas.find((l) => l.clave === `POST /rest/v1/${tabla}`)?.cuerpo;
}

function hubo(clave) {
  return llamadas.some((l) => l.clave === clave);
}

beforeEach(() => {
  llamadas = [];
  respuestas.clear();
  respuestas.set('GET /auth/v1/user', () => ({ id: QUIEN_LLAMA, aud: 'authenticated' }));
  respuestas.set('GET /rest/v1/usuarios', (filtros) =>
    // La misma ruta contesta dos preguntas: quién llama, y de quién es la cuenta que se está por
    // borrar cuando un alta se deshace.
    filtros.get('id') === `eq.${NUEVA_CUENTA}`
      ? [{ id: NUEVA_CUENTA, rol: 'coordinador', prestadora_id: PRESTADORA }]
      : [{ id: QUIEN_LLAMA, rol: 'admin_prestadora', prestadora_id: PRESTADORA }],
  );
  respuestas.set('POST /rest/v1/usuarios', () => []);
  respuestas.set('POST /rest/v1/membresias', () => []);
  // El alta y la baja de la cuenta las hace la base, cada una en un solo procedimiento.
  respuestas.set('POST /rest/v1/rpc/dar_de_alta_la_cuenta', () => NUEVA_CUENTA);
  respuestas.set('POST /rest/v1/rpc/deshacer_el_alta_de_la_cuenta', () => true);
  respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => ({ [claveDeFuncion('usuarios_panel.max')]: -1 }));
  respuestas.set('GET /rest/v1/usuario_lugares', () => []);
  respuestas.set('DELETE /rest/v1/usuario_lugares', () => []);
  respuestas.set('POST /rest/v1/usuario_lugares', () => []);
  respuestas.set('DELETE /rest/v1/asistente_lugares', () => []);
  respuestas.set('POST /rest/v1/asistente_lugares', () => []);
  respuestas.set('POST /rest/v1/asistentes', () => [{ id: NUEVO_LEGAJO }]);
  respuestas.set('DELETE /rest/v1/asistentes', () => []);
  respuestas.set('DELETE /rest/v1/verificaciones_asistente', () => []);
  respuestas.set('DELETE /rest/v1/referencias_laborales_asistente', () => []);
  respuestas.set('POST /rest/v1/verificaciones_asistente', () => []);
  // El país decide con qué servicio se ubica un domicilio; la política, si el alta nace verificada.
  // El código de la Prestadora, que completa el nombre de usuario de la coordinación.
  respuestas.set('GET /rest/v1/configuracion_prestadora', () => [{ dominio: 'prueba' }]);
  respuestas.set('GET /rest/v1/prestadoras', () => [{ pais: 'AR', politica_verificacion_alta_manual: 'ninguna' }]);
  // Qué documentos se piden en el país, y cuáles contienen el DNI.
  respuestas.set('GET /rest/v1/catalogo_documentos_de_identidad', () => [
    { codigo: 'cuil', contiene_dni: true, verifica_modulo_11: true },
  ]);
});

// Una identidad inventada y coherente: el DNI es el que lleva adentro el CUIL.
const IDENTIDAD = { documento_tipo: 'cuil', documento_numero: '20123456786', dni: '12345678', genero: 'femenino' };

// ---------------------------------------------------------------------------------------

describe('el alta de una Asistente', () => {
  it('deja guardados los lugares en el mismo pedido', async () => {
    await crearAsistenteDirecto({
      nombre: 'Persona De Prueba',
      email: 'persona@ejemplo.invalido',
      ...IDENTIDAD,
      lugares: [LUGAR, OTRO_LUGAR],
      prestadoraId: PRESTADORA,
      db: supabase,
    });

    assert.deepEqual(loEscritoEn('asistente_lugares'), [
      { asistente_id: NUEVO_LEGAJO, lugar_id: LUGAR, prestadora_id: PRESTADORA },
      { asistente_id: NUEVO_LEGAJO, lugar_id: OTRO_LUGAR, prestadora_id: PRESTADORA },
    ]);
  });

  it('si los lugares no se pueden escribir, el alta se deshace entera', async () => {
    respuestas.set('POST /rest/v1/asistente_lugares', undefined);

    await assert.rejects(() => crearAsistenteDirecto({
      nombre: 'Persona De Prueba',
      email: 'persona@ejemplo.invalido',
      ...IDENTIDAD,
      lugares: [LUGAR],
      prestadoraId: PRESTADORA,
      db: supabase,
    }));

    // El Legajo del Asistente se borra y la cuenta de acceso también: no queda nadie a medias.
    assert.equal(hubo('DELETE /rest/v1/asistentes'), true);
    assert.equal(hubo('POST /rest/v1/rpc/deshacer_el_alta_de_la_cuenta'), true);
  });
});

describe('el valor del Legajo en el alta, y desde cuándo rige', () => {
  beforeEach(() => {
    respuestas.set('POST /rest/v1/remuneraciones_asistente', () => []);
  });

  const alta = (extra) => crearAsistenteDirecto({
    nombre: 'Persona De Prueba',
    email: 'persona@ejemplo.invalido',
    ...IDENTIDAD,
    valor_hora: 1500,
    prestadoraId: PRESTADORA,
    db: supabase,
    ...extra,
  });

  it('con fecha, el valor se guarda desde esa fecha', async () => {
    await alta({ rige_desde: '2026-10-01' });
    assert.equal(loEscritoEn('remuneraciones_asistente').rige_desde, '2026-10-01');
  });

  it('sin fecha no se manda ninguna: la pone la base', async () => {
    await alta();
    assert.equal('rige_desde' in loEscritoEn('remuneraciones_asistente'), false);
  });

  it('una fecha mal escrita se rechaza antes de crear nada', async () => {
    await assert.rejects(() => alta({ rige_desde: '2026-02-30' }), { motivo: 'dato_invalido' });
    assert.equal(hubo('POST /rest/v1/asistentes'), false);
    assert.equal(hubo('POST /rest/v1/rpc/dar_de_alta_la_cuenta'), false);
  });
});

describe('el alta de una cuenta del Panel', () => {
  it('guarda hasta dónde llega quien coordina', async () => {
    const { estado } = await pedir('POST', '/usuarios', {
      email: 'coordinacion@ejemplo.invalido',
      nombre: 'Persona De Prueba',
      usuario: 'persona.de.prueba',
      lugares: [LUGAR],
    });
    assert.equal(estado, 200);
    assert.deepEqual(loEscritoEn('usuario_lugares'), [
      { usuario_id: NUEVA_CUENTA, lugar_id: LUGAR, prestadora_id: PRESTADORA },
    ]);
  });

  it('si el alcance no se pudo escribir, la cuenta recién creada se borra', async () => {
    respuestas.set('POST /rest/v1/usuario_lugares', undefined);

    const { estado } = await pedir('POST', '/usuarios', {
      email: 'coordinacion@ejemplo.invalido',
      nombre: 'Persona De Prueba',
      usuario: 'persona.de.prueba',
      lugares: [LUGAR],
    });

    assert.notEqual(estado, 200);
    assert.equal(hubo('POST /rest/v1/rpc/deshacer_el_alta_de_la_cuenta'), true);
  });

  it('sin lugares no se toca la lista, porque no hay alcance que decidir', async () => {
    const { estado } = await pedir('POST', '/usuarios', {
      email: 'coordinacion@ejemplo.invalido',
      nombre: 'Persona De Prueba',
      usuario: 'persona.de.prueba',
    });
    assert.equal(estado, 200);
    assert.equal(hubo('DELETE /rest/v1/usuario_lugares'), false);
    assert.equal(loEscritoEn('usuario_lugares'), undefined);
  });
});

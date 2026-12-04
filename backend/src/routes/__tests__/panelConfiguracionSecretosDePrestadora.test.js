/**
 * Quién llega a los secretos de una Prestadora en Configuración.
 *
 *   npm test --prefix backend
 *
 * POR QUÉ EXISTE ESTA PRUEBA. Las rutas de Configuración estaban detrás del candado de la
 * administración, que deja pasar a Admin_prestadora **y a Superadmin**. Para casi toda la
 * configuración está bien: Superadmin es quien da soporte. Para un puñado no: son las claves con
 * las que esta Prestadora habla con un tercero —hoy Meta, en WhatsApp—, y Superadmin es un rol
 * técnico de CeltaTech, no de la Prestadora. El permiso de acceso tampoco lo habilita —
 * existe para mirar los datos de una Organización por vez y queda auditada, no para alcanzar sus
 * credenciales.
 *
 * Todos los secretos se prueban juntos y con la misma lista porque son la misma regla: donde hay
 * un secreto de la Prestadora, Superadmin queda afuera. Partirlos en un archivo por secreto haría
 * que el siguiente que aparezca se agregue en uno solo.
 *
 * Lo que se prueba no es la función del candado —eso sería probar una comparación—, sino el
 * camino entero: se levanta el backend de verdad contra una base de mentira, se entra con cada rol
 * y se mira qué contesta cada ruta. Y en el caso que se niega se comprueba, además, que el backend
 * no le haya preguntado nada a la base: un 403 que igual leyó la tabla ya dijo si la Prestadora
 * tiene cargadas sus claves, que es justamente lo que no se quiere contar.
 *
 * La prueba se hace con el permiso de acceso ABIERTO a propósito. Sin él, un Superadmin no
 * está parado en ninguna Prestadora y la ruta corta antes por otro motivo; el caso que importa
 * —y el que hasta hoy pasaba— es el de adentro del permiso de acceso.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';
import {
  claveDePruebaPara,
  quitarClaveDePrueba,
  respuestaDeSecretosDePrueba,
  PEDIDO_DE_LA_CLAVE,
  respuestaDeLaClaveDePrueba,
} from '../../__tests__/secretosDeTercerosDePrueba.js';

const PRESTADORA = '11111111-1111-1111-1111-111111111111';
const USUARIO = '22222222-2222-2222-2222-222222222222';
const SESION_SOPORTE = '44444444-4444-4444-4444-444444444444';

/** Qué contesta la base a cada `MÉTODO /ruta`. Cada prueba prepara lo suyo. */
const respuestas = new Map();
/** Todo lo que el backend le pidió a la base, para poder afirmar que NO pidió algo. */
let llamadas = [];

let rolDelUsuario = 'admin_prestadora';
let prestadoraDelUsuario = PRESTADORA;
/** Con permiso de acceso abierto, un Superadmin queda parado adentro de esta Prestadora. */
let sesionDeSoporteAbierta = false;

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const direccion = new URL(req.url, 'http://interno');
    const ruta = direccion.pathname;
    const clave = `${req.method} ${ruta}`;
    llamadas.push({
      clave,
      url: req.url,
      cuerpo: crudo ? JSON.parse(crudo) : null,
      credencial: req.headers.authorization,
    });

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
prepararCredencialDePrueba();

// El import va después de dejar puestas las variables de entorno: la conexión a la base se arma
// en el momento en que se importa, y con la dirección que haya en ese instante.
const { default: express } = await import('express');
await import('express-async-errors');
const { panelConfiguracionRouter } = await import('../panelConfiguracion.js');

const app = express();
app.use(express.json());
app.use('/api/panel/configuracion', panelConfiguracionRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/panel/configuracion`;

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

/** Con qué rol y para qué Prestadora entró a la base cada pedido. */
function leerCredencial(autorizacion) {
  try {
    return JSON.parse(Buffer.from(autorizacion.replace('Bearer ', '').split('.')[1], 'base64url').toString());
  } catch {
    return null;
  }
}

const dentroDeUnRato = () => new Date(Date.now() + 30 * 60 * 1000).toISOString();

// Las funciones contratadas de la Prestadora de prueba: todas las que tocan estas rutas.
// Esta prueba contesta `funciones_habilitadas` desde su propia base, y no la de `entradaDePrueba.js`.
globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;

const FUNCIONES_ENCENDIDAS = {
  [claveDeFuncion('whatsapp.habilitado')]: true,
};

beforeEach(() => {
  llamadas = [];
  rolDelUsuario = 'admin_prestadora';
  prestadoraDelUsuario = PRESTADORA;
  sesionDeSoporteAbierta = false;
  respuestas.clear();
  respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => ({ ...FUNCIONES_ENCENDIDAS }));
  claveDePruebaPara(PRESTADORA);
  respuestas.set('GET /auth/v1/user', () => ({ id: USUARIO, aud: 'authenticated' }));
  respuestas.set('GET /rest/v1/usuarios', () => [{ rol: rolDelUsuario, prestadora_id: prestadoraDelUsuario }]);
  respuestas.set('GET /rest/v1/permisos_de_acceso', () =>
    sesionDeSoporteAbierta
      ? [
          {
            id: SESION_SOPORTE,
            prestadora_id: PRESTADORA,
            expira_at: dentroDeUnRato(),
            ultima_actividad_at: new Date().toISOString(),
          },
        ]
      : []
  );
  respuestas.set('PATCH /rest/v1/permisos_de_acceso', () => []);
  respuestas.set('POST /rest/v1/auditoria_de_accesos', () => []);
});

/** Todo lo que sólo se toca cuando la ruta llegó a hacer su trabajo con los secretos. */
const RASTROS_DE_LOS_SECRETOS = [
  'configuracion_whatsapp_prestadora',
  'secretos_de_terceros',
];

function noTocoLosSecretos() {
  const tocadas = llamadas
    .map((l) => l.clave)
    .filter((clave) => RASTROS_DE_LOS_SECRETOS.some((rastro) => clave.includes(rastro)));
  assert.deepEqual(tocadas, [], `el backend le preguntó a la base antes de negar: ${tocadas.join(', ')}`);
}

/** Lo que la base contesta cuando la ruta sí llega a leer y a escribir los secretos. */
function prepararLosSecretos() {
  respuestas.set('GET /rest/v1/configuracion_whatsapp_prestadora', () => [
    {
      prestadora_id: PRESTADORA,
      activo: true,
      numero_telefono: '+5490000000000',
      waba_id: 'waba-de-mentira',
      phone_number_id: 'numero-de-mentira',
      verificado_at: null,
      updated_at: new Date().toISOString(),
    },
  ]);
  respuestas.set('POST /rest/v1/configuracion_whatsapp_prestadora', () => []);
  // La Prestadora con la que se escribe es la que la base deja ver a quien pide.
  respuestas.set('GET /rest/v1/prestadoras', () => [{ id: PRESTADORA }]);
  // Las tres claves cargadas, cifradas con la clave de esta Prestadora como las guarda la base.
  respuestas.set(PEDIDO_DE_LA_CLAVE, () => respuestaDeLaClaveDePrueba(PRESTADORA));
  respuestas.set(
    'GET /rest/v1/secretos_de_terceros',
    respuestaDeSecretosDePrueba(PRESTADORA, {
      whatsapp_access_token: 'token-cargado-de-mentira',
      whatsapp_app_secret: 'secreto-cargado-de-mentira',
      whatsapp_verify_token: 'saludo-cargado-de-mentira',
    })
  );
  respuestas.set('POST /rest/v1/secretos_de_terceros', () => []);
}

const CAMBIO_WHATSAPP = {
  activo: true,
  numero_telefono: '+5490000000000',
  waba_id: 'waba-de-mentira',
  phone_number_id: 'numero-de-mentira',
  token: 'un-token-de-mentira',
  app_secret: 'un-secreto-de-mentira',
  verify_token: 'un-token-de-saludo-de-mentira',
};

/**
 * Las rutas que tocan un secreto de la Prestadora, cada una con qué tiene que decir su negativa.
 * Cuando aparezca el próximo secreto, se agrega acá y queda cubierto por todo lo de abajo.
 */
const RUTAS_DE_LOS_SECRETOS = [
  ['GET', '/whatsapp', undefined, /credenciales de WhatsApp/i],
  ['PATCH', '/whatsapp', CAMBIO_WHATSAPP, /credenciales de WhatsApp/i],
];

// ---------------------------------------------------------------------------------------

describe('Superadmin no llega a los secretos de una Prestadora', () => {
  for (const [metodo, ruta, cuerpo, mensajeEsperado] of RUTAS_DE_LOS_SECRETOS) {
    it(`${metodo} ${ruta}, aun con el permiso de acceso abierto`, async () => {
      rolDelUsuario = 'superadmin';
      prestadoraDelUsuario = null;
      sesionDeSoporteAbierta = true;
      // Se prepara todo lo que la ruta necesitaría: si el candado no cortara, contestaría 200.
      prepararLosSecretos();

      const { estado, cuerpo: respuesta } = await pedir(metodo, ruta, cuerpo);
      assert.equal(estado, 403);
      // El mensaje explica de quién es el secreto, y no nombra ninguna tabla ni columna de la
      // base (CLAUDE.md §6).
      assert.match(respuesta.error, mensajeEsperado);
      assert.doesNotMatch(
        respuesta.error,
        /configuracion_whatsapp|secretos_de_terceros|select|column|relation/i
      );
      noTocoLosSecretos();
    });
  }

  it('tampoco se entera de si las de WhatsApp están cargadas: el 403 no trae ningún dato', async () => {
    rolDelUsuario = 'superadmin';
    prestadoraDelUsuario = null;
    sesionDeSoporteAbierta = true;
    prepararLosSecretos();

    const { cuerpo } = await pedir('GET', '/whatsapp');
    assert.deepEqual(Object.keys(cuerpo), ['error']);
    assert.equal(cuerpo.whatsapp, undefined);
  });

  it('y el resto de la configuración le sigue quedando abierto', async () => {
    // El candado angosto es de estas rutas y de ninguna más: si se hubiera cerrado el router
    // entero, Superadmin dejaría de poder dar soporte sobre la configuración de una Prestadora.
    rolDelUsuario = 'superadmin';
    prestadoraDelUsuario = null;
    sesionDeSoporteAbierta = true;
    respuestas.set('GET /rest/v1/configuracion_prestadora', () => [{ prestadora_id: PRESTADORA }]);
    respuestas.set('GET /rest/v1/prestadoras', () => [{ nombre_fantasia: 'De mentira', logo_url: null }]);

    const { estado, cuerpo } = await pedir('GET', '/empresa');
    assert.equal(estado, 200);
    assert.equal(cuerpo.empresa.prestadora_id, PRESTADORA);
    assert.equal(cuerpo.empresa.nombre, 'De mentira');
  });
});

describe('el Coordinador tampoco', () => {
  for (const [metodo, ruta, cuerpo] of RUTAS_DE_LOS_SECRETOS) {
    it(`${metodo} ${ruta}`, async () => {
      rolDelUsuario = 'coordinador';
      prepararLosSecretos();

      const { estado } = await pedir(metodo, ruta, cuerpo);
      assert.equal(estado, 403);
      noTocoLosSecretos();
    });
  }
});

describe('Admin_prestadora sí llega a los secretos de su Prestadora', () => {
  it('lee las de WhatsApp, y lo que vuelve dice si están cargadas pero nunca qué dicen', async () => {
    prepararLosSecretos();

    const { estado, cuerpo } = await pedir('GET', '/whatsapp');
    assert.equal(estado, 200);
    assert.equal(cuerpo.whatsapp.token_cargado, true);
    assert.equal(cuerpo.whatsapp.app_secret_cargado, true);
    assert.equal(cuerpo.whatsapp.verify_token_cargado, true);
    // Ni el texto de los secretos ni su versión cifrada viajan al navegador.
    const enviado = JSON.stringify(cuerpo);
    assert.equal(enviado.includes('cargado-de-mentira'), false);
    assert.equal(enviado.includes('texto_cifrado'), false);
  });

  it('sin secretos guardados, dice que no están cargados aunque el número esté configurado', async () => {
    prepararLosSecretos();
    respuestas.set('GET /rest/v1/secretos_de_terceros', () => []);

    const { estado, cuerpo } = await pedir('GET', '/whatsapp');
    assert.equal(estado, 200);
    assert.equal(cuerpo.whatsapp.token_cargado, false);
    assert.equal(cuerpo.whatsapp.app_secret_cargado, false);
    assert.equal(cuerpo.whatsapp.verify_token_cargado, false);
  });

  it('qué secretos hay se pregunta con el trabajo de la Prestadora, y sólo por los de ella', async () => {
    prepararLosSecretos();
    await pedir('GET', '/whatsapp');
    const consulta = llamadas.find((l) => l.clave === 'GET /rest/v1/secretos_de_terceros');
    assert.ok(consulta, 'no preguntó qué secretos hay');
    const credencial = leerCredencial(consulta.credencial ?? '');
    assert.equal(credencial?.role, 'trabajo_sin_persona');
    assert.equal(credencial.prestadora_id, PRESTADORA);
    assert.equal(new URL(consulta.url, 'http://interno').searchParams.get('prestadora_id'), `eq.${PRESTADORA}`);
  });

  it('la lectura va con la credencial de quien pide, y la base acota a su Prestadora', async () => {
    prepararLosSecretos();
    await pedir('GET', '/whatsapp');
    const busqueda = llamadas.find((l) => l.clave === 'GET /rest/v1/configuracion_whatsapp_prestadora');
    assert.equal(busqueda.credencial, sesionDePrueba(USUARIO));
  });

  it('las guarda cifradas con la clave de la Prestadora, cada una por su uso', async () => {
    prepararLosSecretos();

    const { estado, cuerpo } = await pedir('PATCH', '/whatsapp', CAMBIO_WHATSAPP);
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, { ok: true });

    const guardados = llamadas.filter((l) => l.clave === 'POST /rest/v1/secretos_de_terceros');
    const filas = guardados.flatMap((l) => (Array.isArray(l.cuerpo) ? l.cuerpo : [l.cuerpo]));
    assert.deepEqual(
      filas.map((f) => f.uso).sort(),
      ['whatsapp_access_token', 'whatsapp_app_secret', 'whatsapp_verify_token']
    );
    for (const guardado of guardados) {
      const credencial = leerCredencial(guardado.credencial ?? '');
      assert.equal(credencial?.role, 'trabajo_sin_persona', 'se guardó con otra credencial');
      assert.equal(credencial.prestadora_id, PRESTADORA, 'se guardó fuera de la Prestadora');
    }
    for (const fila of filas) {
      assert.equal(fila.prestadora_id, PRESTADORA);
      assert.ok(fila.texto_cifrado, 'no llegó el texto cifrado');
      assert.ok(fila.version_de_clave > 0);
    }
    // A la base no le llega ninguna de las tres en claro.
    const enviado = JSON.stringify(filas);
    for (const texto of [CAMBIO_WHATSAPP.token, CAMBIO_WHATSAPP.app_secret, CAMBIO_WHATSAPP.verify_token]) {
      assert.equal(enviado.includes(texto), false, 'un secreto llegó a la base sin cifrar');
    }
  });

  it('sin la clave de la Prestadora no guarda nada y lo dice, sin detalle de la base', async () => {
    prepararLosSecretos();
    quitarClaveDePrueba(PRESTADORA);

    const { estado, cuerpo } = await pedir('PATCH', '/whatsapp', CAMBIO_WHATSAPP);
    assert.equal(estado, 503);
    assert.ok(cuerpo.error);
    assert.doesNotMatch(JSON.stringify(cuerpo), /secretos_de_terceros|texto_cifrado|CLAVES_DE/i);
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/secretos_de_terceros'), false);
  });
});

describe('sin WhatsApp contratado', () => {
  it('no hay configuración de WhatsApp que leer', async () => {
    prepararLosSecretos();
    respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => ({}));
    const { estado, cuerpo } = await pedir('GET', '/whatsapp');
    assert.equal(estado, 403);
    assert.equal(cuerpo.motivo, 'funcion_no_contratada');
  });
});

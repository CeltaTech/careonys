/**
 * El botón de emergencia del turno de guardia en curso, de las dos puntas.
 *
 *   npm test --prefix backend
 *
 * Se prueban juntas la punta que avisa —la aplicación del Asistente— y la que atiende —el Panel—,
 * porque son las dos mitades de la misma decisión. Los casos están escritos por el error que
 * evitan:
 *
 *   1. QUE EL AVISO SE PIERDA. Si el envío al Coordinador falla, la emergencia ya quedó guardada y
 *      quien la reportó recibe que salió bien: su acto no depende de que WhatsApp conteste. La
 *      fila queda sin marca de notificada y el proceso de fondo la reintenta.
 *   2. QUE EL DETALLE SALGA POR UN CANAL PÚBLICO. El texto que escribió el Asistente es
 *      información sensible (`celtatech/CLAUDE.md` §6): el mensaje dice de qué turno de guardia se trata y
 *      nada más, y el texto se lee entrando al Panel.
 *   3. QUE UNA PRESTADORA ALCANCE LA EMERGENCIA DE OTRA. El aviso desde el teléfono va entero con
 *      la credencial de quien avisa, y todo lo del Panel —la bandeja, los nombres, la anotación de
 *      quién vio el detalle y marcarla atendida— con la credencial de quien pide.
 *   4. QUE SE PIERDA EL MOMENTO EN QUE PASÓ. El aviso puede quedar media hora en la cola sin
 *      conexión, y esa media hora es justamente el dato.
 *
 * La base falsa imita la protección por fila en lo único que hace falta: con la credencial de
 * quien pide contesta sólo lo de su Prestadora, y con la llave de servicio contesta todo. Si alguna
 * consulta volviera a la llave maestra, la emergencia ajena aparecería. La protección por fila en
 * sí no se ve acá: la prueba `scripts/probar_aislamiento.mjs` contra una base de verdad.
 *
 * Los datos son inventados.
 */
import { strict as assert } from 'node:assert';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';
import { respuestaDeSalud, traducirPedidoDeSalud } from '../../__tests__/saludEnLaBaseFalsa.js';

const PRESTADORA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTRA_PRESTADORA = '99999999-9999-4999-8999-999999999999';
const USUARIO = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const OTRO_ASISTENTE = '88888888-8888-4888-8888-888888888888';
const TURNO_GUARDIA = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const TURNO_GUARDIA_DE_OTRA_PRESTADORA = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const TURNO_GUARDIA_DE_OTRO_ASISTENTE = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const PACIENTE = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const EMERGENCIA = '11111111-1111-4111-8111-111111111111';

const SITUACION = '22222222-2222-4222-8222-222222222222';
const SITUACION_CON_DETALLE = '33333333-3333-4333-8333-333333333333';
const SITUACION_QUITADA = '44444444-4444-4444-8444-444444444444';
const SITUACION_BORRADA = '55555555-5555-4555-8555-555555555555';
const SITUACION_AJENA = '66666666-6666-4666-8666-666666666666';

const DETALLE = 'El Paciente se cayó en el baño y no puede levantarse. Llamé al 107.';

/** Qué contesta la base a cada `MÉTODO /ruta`. Cada prueba prepara lo suyo. */
const respuestas = new Map();
/** Todo lo que el backend le pidió a la base, con la dirección entera: los filtros van ahí. */
let llamadas = [];

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const ruta = new URL(req.url, 'http://interno').pathname;
    let clave = `${req.method} ${ruta}`;
    let cuerpo = crudo ? JSON.parse(crudo) : null;
    let url = req.url;
    let metodo = req.method;
    const credencial = req.headers.authorization;
    // Lo de salud llega por las funciones que anotan: se lo mira como el pedido directo que reemplaza.
    const deSalud = traducirPedidoDeSalud(clave, cuerpo);
    if (deSalud) ({ clave, url, cuerpo, metodo } = deSalud);
    llamadas.push({ clave, url, cuerpo, credencial, porLaFuncion: deSalud?.porLaFuncion, origen: deSalud?.origen });

    const preparada = respuestas.get(clave);
    let valor = typeof preparada === 'function' ? preparada({ cuerpo, url, credencial }) : preparada;
    // La protección por fila de mentira: a quien pide, sólo lo de su Prestadora.
    if (metodo === 'GET' && Array.isArray(valor) && credencial === credencialEnviada) {
      valor = valor.filter((fila) => !Object.hasOwn(fila, 'prestadora_id') || fila.prestadora_id === PRESTADORA);
    }
    if (deSalud) valor = respuestaDeSalud(deSalud, valor);
    if (valor === undefined) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: `la prueba no preparó respuesta para ${clave}` }));
      return;
    }

    if (valor && valor.__estado) {
      res.writeHead(valor.__estado, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(valor.__cuerpo));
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
const { appAsistentesRouter } = await import('../appAsistentes.js');
const { panelEmergenciasRouter } = await import('../panelEmergencias.js');

const app = express();
app.use(express.json());
app.use('/api/app-asistentes', appAsistentesRouter);
app.use('/api/panel/emergencias', panelEmergenciasRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const RAIZ = `http://127.0.0.1:${backend.address().port}`;

after(() => {
  backend.close();
  baseFalsa.close();
});

/** La credencial que mandó el último pedido: la base tiene que recibir esa, y no la llave de servicio. */
let credencialEnviada = null;

async function pedir(metodo, ruta, cuerpo) {
  credencialEnviada = sesionDePrueba(USUARIO);
  const opciones = {
    method: metodo,
    headers: { Authorization: credencialEnviada, 'Content-Type': 'application/json' },
  };
  if (cuerpo !== undefined) opciones.body = JSON.stringify(cuerpo);
  const respuesta = await fetch(`${RAIZ}${ruta}`, opciones);
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

const desdeElTelefono = (id, cuerpo) => pedir('POST', `/api/app-asistentes/turnos-guardia/${id}/emergencia`, cuerpo);
const enElPanel = (ruta, metodo = 'GET', cuerpo) => pedir(metodo, `/api/panel/emergencias${ruta}`, cuerpo);

/** Qué rol tiene la sesión que llega. Lo cambia cada prueba que lo necesita. */
let rolDelUsuario = 'asistente';
/** Los turnos de guardia que hay en la base falsa, de tres dueños distintos. */
let turnosGuardiaEnLaBase;
/** Las situaciones de las dos Prestadoras. */
let situacionesEnLaBase;
/** Las emergencias ya anotadas. */
let emergenciasEnLaBase;

function turnoGuardiaDePrueba(extra = {}) {
  return {
    id: TURNO_GUARDIA,
    prestadora_id: PRESTADORA,
    asistente_id: USUARIO,
    paciente_id: PACIENTE,
    fecha: '2026-09-15',
    hora_inicio: '14:00',
    hora_fin: '20:00',
    // En curso: el botón existe sólo ahí, y el backend lo exige.
    estado: 'activa',
    checkin_at: '2026-09-15T14:02:00Z',
    checkout_at: null,
    ...extra,
  };
}

function emergenciaDePrueba(extra = {}) {
  return {
    id: EMERGENCIA,
    prestadora_id: PRESTADORA,
    turno_guardia_id: TURNO_GUARDIA,
    reportado_por: USUARIO,
    reportado_at: '2026-09-15T17:20:00Z',
    detalle: DETALLE,
    atendida_at: null,
    atendida_por: null,
    atendida_nota: null,
    ...extra,
  };
}

/**
 * La base falsa filtra de verdad por los `eq` y los `in` que vengan en la dirección.
 *
 * Es lo que convierte la prueba de aislamiento en una prueba: una base que contestara siempre la
 * misma fila daría 200 aunque el backend consultara sin filtrar por Prestadora.
 */
function filasQuePasanLosFiltros(url, filas) {
  const parametros = new URL(url, 'http://interno').searchParams;
  return filas.filter((fila) =>
    [...parametros.entries()].every(([campo, condicion]) => {
      if (!Object.hasOwn(fila, campo)) return true;
      if (condicion === 'is.null') return fila[campo] === null || fila[campo] === undefined;
      if (condicion === 'not.is.null') return fila[campo] !== null && fila[campo] !== undefined;
      if (condicion.startsWith('eq.')) return String(fila[campo]) === condicion.slice(3);
      if (condicion.startsWith('in.')) {
        const adentro = condicion.slice(3).replace(/^\(|\)$/g, '').split(',').map((v) => v.replace(/^"|"$/g, ''));
        return adentro.includes(String(fila[campo]));
      }
      return true;
    })
  );
}

/** Las emergencias que el backend dio de alta en este pedido. */
function emergenciasAnotadas() {
  return llamadas
    .filter((l) => l.clave === 'POST /rest/v1/emergencias_turno_guardia')
    .map((l) => (Array.isArray(l.cuerpo) ? l.cuerpo[0] : l.cuerpo));
}

// Lo que CeltaTech le dejó encendido a la Prestadora de la prueba: todas las funciones de la
// aplicación del Asistente. La prueba que apaga una pisa esta respuesta. La contesta la base falsa
// de este archivo, y no la de `entradaDePrueba.js`.
globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;
const FUNCIONES_DE_LA_APLICACION_DEL_ASISTENTE = [
  'directa.habilitado', 'directa.ubicacion', 'directa.mapa', 'directa.llegada_estimada',
  'directa.relevo_automatico', 'directa.ausencias', 'directa.salida_con_el_paciente', 'directa.reporte_por_voz',
  'directa.reporte_con_foto', 'directa.signos_vitales', 'directa.alertas_de_la_ia', 'contenidos.habilitado',
  'calificaciones.habilitado',
];
const funcionesEncendidas = () => Object.fromEntries(FUNCIONES_DE_LA_APLICACION_DEL_ASISTENTE.map((f) => [claveDeFuncion(f), true]));
// Leer lo encendido es una consulta, aunque viaje como POST: no cuenta como escritura.
const esLaLecturaDeFunciones = (l) => l.clave === 'POST /rest/v1/rpc/funciones_habilitadas';

beforeEach(() => {
  llamadas = [];
  respuestas.clear();
  rolDelUsuario = 'asistente';
  turnosGuardiaEnLaBase = [
    turnoGuardiaDePrueba(),
    turnoGuardiaDePrueba({ id: TURNO_GUARDIA_DE_OTRA_PRESTADORA, prestadora_id: OTRA_PRESTADORA }),
    turnoGuardiaDePrueba({ id: TURNO_GUARDIA_DE_OTRO_ASISTENTE, asistente_id: OTRO_ASISTENTE }),
  ];
  emergenciasEnLaBase = [emergenciaDePrueba()];
  const situacion = { prestadora_id: PRESTADORA, activo: true, la_elige_el_asistente: true, pide_detalle: false };
  situacionesEnLaBase = [
    { ...situacion, id: SITUACION },
    { ...situacion, id: SITUACION_CON_DETALLE, pide_detalle: true },
    { ...situacion, id: SITUACION_QUITADA, activo: false },
    { ...situacion, id: SITUACION_AJENA, prestadora_id: OTRA_PRESTADORA },
  ];
  respuestas.set('GET /rest/v1/situaciones_de_alarma', ({ url }) => filasQuePasanLosFiltros(url, situacionesEnLaBase));

  respuestas.set('GET /auth/v1/user', () => ({ id: USUARIO, aud: 'authenticated' }));
  respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', funcionesEncendidas);
  respuestas.set('GET /rest/v1/usuarios', () => [{ rol: rolDelUsuario, prestadora_id: PRESTADORA }]);
  respuestas.set('GET /rest/v1/turnos_guardia', ({ url }) => filasQuePasanLosFiltros(url, turnosGuardiaEnLaBase));
  respuestas.set('GET /rest/v1/emergencias_turno_guardia', ({ url }) =>
    filasQuePasanLosFiltros(url, emergenciasEnLaBase)
  );
  respuestas.set('POST /rest/v1/emergencias_turno_guardia', () => [{ id: EMERGENCIA }]);
  // Devuelve las filas que modificó: si la base no deja tocar ninguna, contesta vacío.
  respuestas.set('PATCH /rest/v1/emergencias_turno_guardia', ({ url }) => filasQuePasanLosFiltros(url, emergenciasEnLaBase));
  respuestas.set('GET /rest/v1/asistentes', ({ url }) =>
    filasQuePasanLosFiltros(url, [{ id: USUARIO, prestadora_id: PRESTADORA, nombre: 'Marta Ledesma' }])
  );
  respuestas.set('GET /rest/v1/pacientes', ({ url }) =>
    filasQuePasanLosFiltros(url, [{ id: PACIENTE, prestadora_id: PRESTADORA, persona: { nombre_visible: 'Elsa Puig' } }])
  );
  respuestas.set('GET /rest/v1/turno_guardia_pacientes', ({ url }) =>
    filasQuePasanLosFiltros(url, [{ turno_guardia_id: TURNO_GUARDIA, paciente_id: PACIENTE, prestadora_id: PRESTADORA }])
  );
  respuestas.set('POST /rest/v1/consultas_a_hce', () => []);
  // El mensaje al Coordinador pasa por acá antes de salir. Sin configuración cargada el evento se
  // considera encendido, y el correo no sale porque en las pruebas no hay servidor de correo.
  respuestas.set('GET /rest/v1/configuracion_notificaciones', () => []);
  respuestas.set('GET /rest/v1/configuracion_prestadora', () => []);
  respuestas.set('GET /rest/v1/prestadoras', () => [{ idioma: 'es-AR' }]);
});

// ============================================================================
// La punta que avisa: la aplicación del Asistente
// ============================================================================

describe('avisar una emergencia desde la guardia', () => {
  it('queda guardada con el texto, con quién la avisó y con la Prestadora de la guardia', async () => {
    const { estado, cuerpo } = await desdeElTelefono(TURNO_GUARDIA, { detalle: DETALLE });
    assert.equal(estado, 200);
    assert.equal(cuerpo.ok, true);
    assert.ok(cuerpo.reportadoAt);

    const [anotada] = emergenciasAnotadas();
    assert.ok(anotada, 'la emergencia tiene que quedar guardada');
    assert.equal(anotada.detalle, DETALLE);
    assert.equal(anotada.reportado_por, USUARIO);
    assert.equal(anotada.prestadora_id, PRESTADORA);
    assert.equal(anotada.turno_guardia_id, TURNO_GUARDIA);
  });

  it('sin detalle no hay emergencia: no se guarda una fila vacía', async () => {
    for (const cuerpoDelPedido of [{}, { detalle: '   ' }, { detalle: 42 }]) {
      llamadas = [];
      const { estado, cuerpo } = await desdeElTelefono(TURNO_GUARDIA, cuerpoDelPedido);
      assert.equal(estado, 400);
      assert.equal(cuerpo.motivo, 'faltan_datos');
      assert.equal(emergenciasAnotadas().length, 0);
    }
  });

  it('el momento en que pasó viaja con el aviso: media hora en la cola no se pierde', async () => {
    const ocurrio = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    const { cuerpo } = await desdeElTelefono(TURNO_GUARDIA, { detalle: DETALLE, ocurrido_at: ocurrio });
    assert.equal(cuerpo.reportadoAt, ocurrio);
    assert.equal(emergenciasAnotadas()[0].reportado_at, ocurrio);
  });

  it('una hora futura se descarta: es un reloj mal puesto, no un dato', async () => {
    const enUnRato = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const { cuerpo } = await desdeElTelefono(TURNO_GUARDIA, { detalle: DETALLE, ocurrido_at: enUnRato });
    assert.ok(Date.parse(cuerpo.reportadoAt) <= Date.now() + 1000);
    // Y una fecha que no es una fecha tampoco tira el aviso abajo.
    llamadas = [];
    const { estado } = await desdeElTelefono(TURNO_GUARDIA, { detalle: DETALLE, ocurrido_at: 'el martes' });
    assert.equal(estado, 200);
    assert.ok(emergenciasAnotadas()[0].reportado_at);
  });

  it('el aviso al Coordinador sale en el mismo pedido, y la fila queda marcada', async () => {
    await desdeElTelefono(TURNO_GUARDIA, { detalle: DETALLE });
    assert.ok(
      llamadas.some((l) => l.clave === 'GET /rest/v1/configuracion_notificaciones'),
      'el aviso al Coordinador tiene que salir en el momento'
    );
    const marcada = llamadas.find((l) => l.clave === 'PATCH /rest/v1/emergencias_turno_guardia');
    assert.ok(marcada, 'la fila tiene que quedar marcada como notificada');
    assert.equal(marcada.cuerpo.veces_notificado, 1);
    assert.ok(marcada.cuerpo.ultima_notificacion_at);
  });

  it('si el aviso al Coordinador falla, la emergencia queda guardada igual', async () => {
    // El acto de quien reportó ya está hecho: devolverle un error lo dejaría creyendo que no avisó,
    // y además cortaría la cola sin conexión entera, que es peor todavía.
    //
    // Se rompe el envío de verdad, no un paso de adorno: el correo sale por el despachante, que
    // es el camino que usa el servidor, y el despachante no contesta. Se corta acá mismo, así
    // que la prueba no sale a la red.
    process.env.RESEND_API_KEY = 'clave-de-mentira';
    process.env.REMITENTE_AVISOS = 'avisos@ejemplo.test';
    const fetchDeVerdad = globalThis.fetch;
    globalThis.fetch = async (direccion, opciones) => {
      if (String(direccion).startsWith('https://api.resend.com/')) {
        throw new Error('el despachante no contesta');
      }
      return fetchDeVerdad(direccion, opciones);
    };
    respuestas.set('GET /rest/v1/configuracion_notificaciones', () => [
      { emails: ['coordinacion@ejemplo.test'], activo: true, whatsapp_activo: false },
    ]);
    respuestas.set('GET /rest/v1/prestadoras', () => [
      { casilla_envio: null, nombre_fantasia: null, logo_url: null },
    ]);
    respuestas.set('GET /rest/v1/configuracion_prestadora', () => [{ email: 'contacto@ejemplo.test' }]);

    try {
      const { estado, cuerpo } = await desdeElTelefono(TURNO_GUARDIA, { detalle: DETALLE });
      assert.equal(estado, 200);
      assert.equal(cuerpo.ok, true);
      assert.equal(emergenciasAnotadas().length, 1);
      // Y queda sin marca de notificada, que es lo que la deja al alcance de un reintento.
      assert.equal(llamadas.filter((l) => l.clave === 'PATCH /rest/v1/emergencias_turno_guardia').length, 0);
    } finally {
      globalThis.fetch = fetchDeVerdad;
      delete process.env.RESEND_API_KEY;
      delete process.env.REMITENTE_AVISOS;
    }
  });

  it('la guardia de otra Prestadora no existe para este Asistente', async () => {
    const { estado } = await desdeElTelefono(TURNO_GUARDIA_DE_OTRA_PRESTADORA, { detalle: DETALLE });
    assert.equal(estado, 404);
    assert.equal(emergenciasAnotadas().length, 0);
  });

  it('la guardia de otro Asistente de la misma Prestadora tampoco', async () => {
    const { estado } = await desdeElTelefono(TURNO_GUARDIA_DE_OTRO_ASISTENTE, { detalle: DETALLE });
    assert.equal(estado, 404);
    assert.equal(emergenciasAnotadas().length, 0);
  });
});

// ---------------------------------------------------------------------------
// La situación que eligió el Asistente
// ---------------------------------------------------------------------------

describe('la emergencia con su situación', () => {
  it('elegida una que no pide detalle, se guarda con ella y sin texto', async () => {
    const { estado } = await desdeElTelefono(TURNO_GUARDIA, { situacion_id: SITUACION, detalle: '' });
    assert.equal(estado, 200);
    assert.equal(emergenciasAnotadas()[0].situacion_id, SITUACION);
    assert.equal(emergenciasAnotadas()[0].detalle, null);
    const lectura = llamadas.find((l) => l.clave === 'GET /rest/v1/situaciones_de_alarma');
    assert.equal(lectura.credencial, credencialEnviada, 'la situación se lee con la sesión del Asistente');
  });

  it('la que pide detalle no entra sin él, y entra con él', async () => {
    const sin = await desdeElTelefono(TURNO_GUARDIA, { situacion_id: SITUACION_CON_DETALLE });
    assert.equal(sin.estado, 400);
    assert.equal(sin.cuerpo.motivo, 'faltan_datos');
    assert.equal(emergenciasAnotadas().length, 0);

    const con = await desdeElTelefono(TURNO_GUARDIA, { situacion_id: SITUACION_CON_DETALLE, detalle: DETALLE });
    assert.equal(con.estado, 200);
    assert.equal(emergenciasAnotadas()[0].situacion_id, SITUACION_CON_DETALLE);
    assert.equal(emergenciasAnotadas()[0].detalle, DETALLE);
  });

  it('si empezó a pedir detalle después de que el teléfono guardó la lista, entra igual', async () => {
    const { estado } = await desdeElTelefono(TURNO_GUARDIA, { situacion_id: SITUACION_CON_DETALLE, sin_pedir_detalle: true });
    assert.equal(estado, 200);
    assert.equal(emergenciasAnotadas()[0].situacion_id, SITUACION_CON_DETALLE);
  });

  it('quitada, borrada, ajena o mal escrita: se guarda sin situación y con el nombre que eligió', async () => {
    for (const id of [SITUACION_QUITADA, SITUACION_BORRADA, SITUACION_AJENA, 'no-es-un-identificador']) {
      llamadas = [];
      const { estado } = await desdeElTelefono(TURNO_GUARDIA, { situacion_id: id, situacion_nombre: 'Corte de luz' });
      assert.equal(estado, 200, id);
      assert.equal(emergenciasAnotadas()[0].situacion_id, null, id);
      assert.equal(emergenciasAnotadas()[0].detalle, 'Corte de luz', id);
    }
  });

  it('sin la situación, el nombre no pisa lo que escribió', async () => {
    await desdeElTelefono(TURNO_GUARDIA, { situacion_id: SITUACION_QUITADA, situacion_nombre: 'Otras', detalle: DETALLE });
    assert.equal(emergenciasAnotadas()[0].detalle, `Otras: ${DETALLE}`);
  });

  it('sin la situación y sin nombre ni texto, el detalle igual no queda vacío', async () => {
    const { estado } = await desdeElTelefono(TURNO_GUARDIA, { situacion_id: SITUACION_BORRADA });
    assert.equal(estado, 200);
    assert.ok(emergenciasAnotadas()[0].detalle?.trim());
  });

  it('si la situación no se puede leer, la emergencia se guarda igual', async () => {
    respuestas.delete('GET /rest/v1/situaciones_de_alarma');
    const { estado } = await desdeElTelefono(TURNO_GUARDIA, { situacion_id: SITUACION, situacion_nombre: 'Incendio' });
    assert.equal(estado, 200);
    assert.equal(emergenciasAnotadas()[0].detalle, 'Incendio');
  });

  it('si la borran justo antes de guardar, se guarda sin ella', async () => {
    respuestas.set('POST /rest/v1/emergencias_turno_guardia', ({ cuerpo }) => {
      const fila = Array.isArray(cuerpo) ? cuerpo[0] : cuerpo;
      return fila.situacion_id
        ? { __estado: 409, __cuerpo: { code: '23503', message: 'la situación ya no existe' } }
        : [{ id: EMERGENCIA }];
    });
    const { estado } = await desdeElTelefono(TURNO_GUARDIA, { situacion_id: SITUACION, situacion_nombre: 'Incendio' });
    assert.equal(estado, 200);
    assert.equal(emergenciasAnotadas().at(-1).situacion_id, null);
    assert.equal(emergenciasAnotadas().at(-1).detalle, 'Incendio');
  });
});

// ---------------------------------------------------------------------------
// Sólo el turno de guardia en curso
// ---------------------------------------------------------------------------
//
// La aplicación ofrece el botón únicamente durante el turno de guardia en curso; el backend lo hace cumplir.
// Lo que no está en curso contesta lo mismo que el turno de guardia que no existe.

describe('la emergencia es sólo de la guardia en curso', () => {
  it('la guardia que todavía no empezó no recibe emergencias', async () => {
    turnosGuardiaEnLaBase = [turnoGuardiaDePrueba({ estado: 'programada', checkin_at: null })];
    const { estado, cuerpo } = await desdeElTelefono(TURNO_GUARDIA, { detalle: DETALLE });
    assert.equal(estado, 404);
    assert.equal(cuerpo.motivo, 'no_encontrado');
    assert.equal(emergenciasAnotadas().length, 0);
  });

  it('la guardia ya cerrada, la de otro día, tampoco', async () => {
    turnosGuardiaEnLaBase = [turnoGuardiaDePrueba({ estado: 'completada', checkout_at: '2026-09-15T20:03:00Z' })];
    const { estado } = await desdeElTelefono(TURNO_GUARDIA, { detalle: DETALLE });
    assert.equal(estado, 404);
    assert.equal(emergenciasAnotadas().length, 0);
  });

  it('la que pasó antes de cerrar entra aunque llegue después: estuvo en la cola sin señal', async () => {
    turnosGuardiaEnLaBase = [turnoGuardiaDePrueba({ estado: 'completada', checkout_at: '2026-09-15T20:03:00Z' })];
    const { estado } = await desdeElTelefono(TURNO_GUARDIA, { detalle: DETALLE, ocurrido_at: '2026-09-15T19:40:00Z' });
    assert.equal(estado, 200);
    assert.equal(emergenciasAnotadas()[0].reportado_at, '2026-09-15T19:40:00.000Z');
  });

  it('la llegada se exige pero su hora no se compara: puede haber llegado al servidor después', async () => {
    // Llegada y emergencia guardadas sin señal: la llegada se anota con la hora en que llegó al
    // servidor, que es posterior a la emergencia. Igual estaba adentro.
    turnosGuardiaEnLaBase = [turnoGuardiaDePrueba({ checkin_at: new Date().toISOString() })];
    const antes = new Date(Date.now() - 20 * 60 * 1000).toISOString();
    const { estado } = await desdeElTelefono(TURNO_GUARDIA, { detalle: DETALLE, ocurrido_at: antes });
    assert.equal(estado, 200);
  });
});

// ============================================================================
// La punta que atiende: el Panel
// ============================================================================

describe('la bandeja del Panel', () => {
  beforeEach(() => {
    rolDelUsuario = 'coordinador';
  });

  it('trae las emergencias de la Organización, con quién y con quién se cuidaba', async () => {
    const { estado, cuerpo } = await enElPanel('/');
    assert.equal(estado, 200);
    assert.equal(cuerpo.emergencias.length, 1);
    assert.equal(cuerpo.emergencias[0].detalle, DETALLE);
    assert.equal(cuerpo.emergencias[0].turno_guardia.asistente, 'Marta Ledesma');
    assert.equal(cuerpo.emergencias[0].turno_guardia.paciente, 'Elsa Puig');
    assert.equal(cuerpo.emergencias[0].turno_guardia.fecha, '2026-09-15');
  });

  // Todo va con la credencial de quien pide, y cuáles ve lo decide la base: el Coordinador, su
  // zona, las que llegaron a todos y las que tiene tomadas.
  it('la lista y los nombres van con la credencial de quien pide', async () => {
    await enElPanel('/');
    const consultadas = llamadas.filter((l) => l.clave.startsWith('GET /rest/v1/'));
    for (const tabla of ['emergencias_turno_guardia', 'turnos_guardia', 'asistentes', 'pacientes']) {
      const consulta = consultadas.find((l) => l.clave.endsWith(`/${tabla}`));
      assert.ok(consulta, `tiene que haberse consultado ${tabla}`);
      assert.equal(consulta.credencial, credencialEnviada, `${tabla} no fue con la credencial de quien pide`);
      assert.equal(consulta.url.includes('prestadora_id='), false, `${tabla} con filtro de Prestadora escrito: ${consulta.url}`);
    }
  });

  it('la emergencia que la base no le deja ver no aparece', async () => {
    // La base de mentira imita acá la política del Coordinador: con la credencial de quien pide,
    // la emergencia de otra zona que no llegó a todos no se ve. Si la bandeja volviera a la llave
    // maestra, aparecería.
    emergenciasEnLaBase = [emergenciaDePrueba({ turno_guardia_id: TURNO_GUARDIA_DE_OTRO_ASISTENTE })];
    respuestas.set('GET /rest/v1/emergencias_turno_guardia', ({ url, credencial }) =>
      credencial === credencialEnviada ? [] : filasQuePasanLosFiltros(url, emergenciasEnLaBase));
    const { estado, cuerpo } = await enElPanel('/');
    assert.equal(estado, 200);
    assert.equal(cuerpo.emergencias.length, 0);
  });

  it('la guardia que la base no le deja ver no se busca por otro lado', async () => {
    // Si la base no le muestra el turno de guardia, la emergencia sale sin ella: no se completa con la
    // llave maestra.
    respuestas.set('GET /rest/v1/turnos_guardia', ({ url, credencial }) =>
      credencial === credencialEnviada ? [] : filasQuePasanLosFiltros(url, turnosGuardiaEnLaBase));
    const { estado, cuerpo } = await enElPanel('/');
    assert.equal(estado, 200);
    assert.equal(cuerpo.emergencias.length, 1);
    assert.equal(cuerpo.emergencias[0].turno_guardia, null);
  });

  // Quién vio el detalle lo anota la base en la misma lectura: la emergencia sólo se lee por la
  // función que anota, con la credencial de quien pide y el origen del pedido.
  it('el detalle se lee por la función que anota quién lo vio, con su credencial', async () => {
    const { estado } = await enElPanel('/');
    assert.equal(estado, 200);
    const lecturas = llamadas.filter((l) => l.clave === 'GET /rest/v1/emergencias_turno_guardia');
    assert.ok(lecturas.length > 0);
    for (const l of lecturas) {
      assert.equal(l.porLaFuncion, 'leer_informacion_de_salud', 'la emergencia se leyó directo de la tabla');
      assert.equal(l.credencial, credencialEnviada);
      assert.ok(l.origen?.includes('/api/panel/emergencias'), `origen: ${l.origen}`);
    }
  });

  it('si la base no puede anotar quién lo vio, el detalle no se entrega', async () => {
    // La anotación y la lectura son una sola operación: si la anotación falla, la función falla.
    respuestas.set('GET /rest/v1/emergencias_turno_guardia', () => ({ __estado: 500, __cuerpo: { message: 'falla' } }));
    const { estado, cuerpo } = await enElPanel('/');
    assert.notEqual(estado, 200);
    assert.equal(JSON.stringify(cuerpo).includes(DETALLE), false);
  });

  it('la emergencia de otra Prestadora no aparece', async () => {
    emergenciasEnLaBase = [emergenciaDePrueba({ prestadora_id: OTRA_PRESTADORA })];
    const { estado, cuerpo } = await enElPanel('/');
    assert.equal(estado, 200);
    assert.equal(cuerpo.emergencias.length, 0);
  });

  it('el filtro de las que esperan pide sólo las que nadie atendió', async () => {
    await enElPanel('/?estado=sin_atender');
    const consulta = llamadas.find((l) => l.clave === 'GET /rest/v1/emergencias_turno_guardia');
    assert.ok(consulta.url.includes('atendida_at=is.null'), consulta.url);
  });

  it('marcarla atendida deja quién, cuándo y qué se hizo', async () => {
    const { estado, cuerpo } = await enElPanel(`/${EMERGENCIA}/atencion`, 'POST', {
      nota: 'Llamé al Cliente y mandé un sustituto.',
    });
    assert.equal(estado, 200);
    assert.equal(cuerpo.ok, true);

    const escritura = llamadas.find((l) => l.clave === 'PATCH /rest/v1/emergencias_turno_guardia');
    assert.ok(escritura, 'la atención tiene que quedar guardada');
    assert.equal(escritura.cuerpo.atendida_por, USUARIO);
    assert.ok(escritura.cuerpo.atendida_at);
    assert.equal(escritura.cuerpo.atendida_nota, 'Llamé al Cliente y mandé un sustituto.');
    assert.equal(escritura.credencial, credencialEnviada);
    const lectura = llamadas.find((l) => l.clave === 'GET /rest/v1/emergencias_turno_guardia');
    assert.equal(lectura.credencial, credencialEnviada);
  });

  it('si la base no la deja atender, contesta que no tiene permiso', async () => {
    // Fuera de su zona y sin haberla tomado: la política no deja modificar la fila, y la base no
    // da error, sino que no modifica ninguna.
    respuestas.set('PATCH /rest/v1/emergencias_turno_guardia', () => []);
    const { estado, cuerpo } = await enElPanel(`/${EMERGENCIA}/atencion`, 'POST', { nota: 'algo' });
    assert.equal(estado, 403);
    assert.equal(cuerpo.motivo, 'sin_permiso');
  });

  it('la nota es opcional, y en blanco se guarda en blanco y no como texto vacío', async () => {
    await enElPanel(`/${EMERGENCIA}/atencion`, 'POST', { nota: '   ' });
    const escritura = llamadas.find((l) => l.clave === 'PATCH /rest/v1/emergencias_turno_guardia');
    assert.equal(escritura.cuerpo.atendida_nota, null);
  });

  it('la que ya atendió alguien no se vuelve a marcar', async () => {
    emergenciasEnLaBase = [
      emergenciaDePrueba({ atendida_at: '2026-09-15T17:40:00Z', atendida_por: USUARIO }),
    ];
    const { estado, cuerpo } = await enElPanel(`/${EMERGENCIA}/atencion`, 'POST', { nota: 'otra vez' });
    assert.equal(estado, 409);
    assert.equal(cuerpo.motivo, 'emergencia_ya_atendida');
    assert.equal(llamadas.filter((l) => l.clave === 'PATCH /rest/v1/emergencias_turno_guardia').length, 0);
  });

  it('la de otra Prestadora contesta lo mismo que la que no existe', async () => {
    emergenciasEnLaBase = [emergenciaDePrueba({ prestadora_id: OTRA_PRESTADORA })];
    const deOtra = await enElPanel(`/${EMERGENCIA}/atencion`, 'POST', { nota: 'algo' });

    emergenciasEnLaBase = [];
    const inexistente = await enElPanel(`/${EMERGENCIA}/atencion`, 'POST', { nota: 'algo' });

    assert.equal(deOtra.estado, 404);
    assert.deepEqual(deOtra.cuerpo, inexistente.cuerpo);
    assert.equal(llamadas.filter((l) => l.clave === 'PATCH /rest/v1/emergencias_turno_guardia').length, 0);
  });

  it('un Asistente no entra a la bandeja del Panel', async () => {
    rolDelUsuario = 'asistente';
    const { estado } = await enElPanel('/');
    assert.equal(estado, 403);
  });
});

// ---------------------------------------------------------------------------
// El reenvío de la cola sin señal
// ---------------------------------------------------------------------------
//
// Una emergencia puede pasar dos veces en el mismo turno de guardia, así que el estado no alcanza para
// reconocer un reenvío: dos filas iguales pueden ser dos emergencias de verdad. Lo que dice que
// es el mismo hecho es el identificador que el teléfono puso ANTES del primer intento.

const IDENTIFICADOR_DEL_TELEFONO = '77777777-7777-4777-8777-777777777777';

describe('un reenvío de la cola no duplica la emergencia', () => {
  it('el mismo aviso mandado dos veces escribe una sola emergencia', async () => {
    emergenciasEnLaBase = [];
    const primero = await desdeElTelefono(TURNO_GUARDIA, { detalle: DETALLE, clienteUuid: IDENTIFICADOR_DEL_TELEFONO });
    assert.equal(primero.estado, 200);
    assert.equal(emergenciasAnotadas().length, 1);
    assert.equal(emergenciasAnotadas()[0].cliente_uuid, IDENTIFICADOR_DEL_TELEFONO);

    // Lo que pasa cuando se perdió la respuesta y no el pedido: la fila ya está.
    emergenciasEnLaBase = [emergenciaDePrueba({ cliente_uuid: IDENTIFICADOR_DEL_TELEFONO })];
    llamadas = [];

    const segundo = await desdeElTelefono(TURNO_GUARDIA, { detalle: DETALLE, clienteUuid: IDENTIFICADOR_DEL_TELEFONO });
    assert.equal(segundo.estado, 200);
    assert.equal(segundo.cuerpo.yaRegistrado, true);
    assert.equal(emergenciasAnotadas().length, 0, 'el reenvío no puede escribir una segunda emergencia');
  });

  it('dos emergencias distintas de la misma guardia se guardan las dos', async () => {
    // El otro lado de la regla: si esto también se frenara, la segunda emergencia de un turno
    // largo no le llegaría a nadie.
    emergenciasEnLaBase = [emergenciaDePrueba({ cliente_uuid: IDENTIFICADOR_DEL_TELEFONO })];
    const { estado, cuerpo } = await desdeElTelefono(TURNO_GUARDIA, {
      detalle: DETALLE,
      clienteUuid: '66666666-6666-4666-8666-666666666666',
    });
    assert.equal(estado, 200);
    assert.equal(cuerpo.yaRegistrado, undefined);
    assert.equal(emergenciasAnotadas().length, 1);
  });

  it('todo el aviso va con la credencial de quien lo manda, y nada con la llave maestra', async () => {
    emergenciasEnLaBase = [];
    await desdeElTelefono(TURNO_GUARDIA, { detalle: DETALLE, clienteUuid: IDENTIFICADOR_DEL_TELEFONO });
    const deLaEmergencia = llamadas.filter((l) => l.clave.endsWith('/rest/v1/emergencias_turno_guardia'));
    assert.deepEqual(
      [...new Set(deLaEmergencia.map((l) => l.clave))].sort(),
      ['GET /rest/v1/emergencias_turno_guardia', 'PATCH /rest/v1/emergencias_turno_guardia', 'POST /rest/v1/emergencias_turno_guardia'],
    );
    for (const llamada of deLaEmergencia) {
      assert.equal(llamada.credencial, credencialEnviada, `${llamada.clave} no fue con la credencial de quien avisa`);
    }
  });

  it('el reenvío no vuelve a avisarle al Coordinador', async () => {
    emergenciasEnLaBase = [emergenciaDePrueba({ cliente_uuid: IDENTIFICADOR_DEL_TELEFONO })];
    llamadas = [];
    await desdeElTelefono(TURNO_GUARDIA, { detalle: DETALLE, clienteUuid: IDENTIFICADOR_DEL_TELEFONO });
    const escrituras = llamadas.filter((l) => (l.clave.startsWith('POST /rest/v1/') || l.clave.startsWith('PATCH /rest/v1/')) && !esLaLecturaDeFunciones(l));
    assert.deepEqual(escrituras, [], 'un reenvío reconocido no escribe nada');
  });
});

describe('sin la prestación directa encendida', () => {
  const apagar = (...funciones) => respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => ({
    ...funcionesEncendidas(),
    ...Object.fromEntries(funciones.map((f) => [claveDeFuncion(f), false])),
  }));

  it('la emergencia desde el teléfono contesta que la función no está contratada y no escribe nada', async () => {
    apagar('directa.habilitado');
    const { estado, cuerpo } = await desdeElTelefono(TURNO_GUARDIA, {});
    assert.equal(estado, 403);
    assert.equal(cuerpo.motivo, 'funcion_no_contratada');
    assert.equal(llamadas.filter((l) => !l.clave.startsWith('GET ') && !esLaLecturaDeFunciones(l)).length, 0);
  });
});

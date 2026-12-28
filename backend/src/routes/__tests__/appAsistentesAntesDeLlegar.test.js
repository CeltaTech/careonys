/**
 * Los dos botones de antes de llegar: «salgo ahora» y «voy demorado» (pendiente #101).
 *
 *   npm test --prefix backend
 *
 * POR QUÉ EXISTE ESTA PRUEBA. El sistema se apoya en el acto de la persona, y de ahí salen
 * cuatro cosas que hay que garantizar, y ninguna se ve mirando el código:
 *
 *   1. NINGUNO DE LOS DOS BOTONES SE TRABA. Ni por GPS, ni por hora, ni por conexión. Lo que se
 *      gana con ellos son los minutos de preaviso que le quedan a la Prestadora para cubrir la
 *      turno de guardia; un botón que se niega a guardar es un aviso perdido. Y hay un motivo técnico
 *      además: un pedido de la cola sin conexión que vuelve con error queda marcado y **corta la
 *      cola entera** (`pwa-asistentes/src/lib/sincronizarCola.js`), así que un rechazo acá
 *      dejaría trabado el check-in que viene atrás.
 *   2. EL AVISO ES DE QUIEN LO DIO. Queda anotado con el código de origen de los avisos de
 *      persona y con quién lo reportó. Ese acto no se puede confundir después con una cuenta que
 *      sacó una máquina.
 *   3. NO SE ESCRIBE UNA SALIDA DESPUÉS DE LA LLEGADA. Un pedido que llega tarde desde la cola
 *      no inventa una hora que no pasó.
 *   4. UNA PRESTADORA NO ALCANZA EL TURNO DE GUARDIA DE OTRA. El turno de guardia se busca y se escribe con la
 *      credencial de quien pide, y la base le contesta sólo lo de su Prestadora.
 *
 * La base falsa de acá abajo honra los filtros de la consulta de guardias y, con la credencial de
 * una persona, deja ver sólo su Prestadora: si el turno de guardia se buscara con la llave maestra, o sin el
 * filtro por Asistente, la prueba del aislamiento deja de pasar.
 */
import { strict as assert } from 'node:assert';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { MOTIVOS_DEMORA } from '../../utils/motivosDemora.js';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';
import {
  FUENTE_AVISO_DEMORA_ASISTENTE,
  FUENTE_CALCULO_LLEGADA_TARDIA,
  laDioUnaPersona,
} from '../../utils/fuentesAlertaTemprana.js';

const PRESTADORA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const OTRA_PRESTADORA = '99999999-9999-9999-9999-999999999999';
const USUARIO = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
// El Legajo de esa persona en esta Prestadora, que es otro número que el de la cuenta.
const LEGAJO = 'bbbbbbbb-bbbb-bbbb-bbbb-b0000000000b';
const OTRO_ASISTENTE = '88888888-8888-8888-8888-888888888888';
const TURNO_GUARDIA = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const TURNO_GUARDIA_DE_OTRA_PRESTADORA = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
const TURNO_GUARDIA_DE_OTRO_ASISTENTE = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
const PACIENTE = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
const ALERTA = '77777777-7777-7777-7777-777777777777';
const LAT = -34.6;
const LNG = -58.4;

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
    const clave = `${req.method} ${ruta}`;
    const cuerpo = crudo ? JSON.parse(crudo) : null;
    const credencial = req.headers.authorization;
    llamadas.push({ clave, url: req.url, cuerpo, credencial });

    const preparada = respuestas.get(clave);
    const valor = typeof preparada === 'function' ? preparada({ cuerpo, url: req.url, credencial }) : preparada;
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
const { appAsistentesRouter } = await import('../appAsistentes.js');

const app = express();
app.use(express.json());
app.use('/api/app-asistentes', appAsistentesRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/app-asistentes`;

after(() => {
  backend.close();
  baseFalsa.close();
});

async function pedir(metodo, ruta, cuerpo) {
  const respuesta = await fetch(`${DIRECCION}${ruta}`, {
    method: metodo,
    headers: { Authorization: sesionDePrueba(USUARIO), 'Content-Type': 'application/json' },
    body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

function haceUnRato(minutos) {
  return new Date(Date.now() - minutos * 60 * 1000).toISOString();
}

/** Los turnos de guardia que hay en la base falsa, de tres dueños distintos. */
let turnosGuardiaEnLaBase;
/** Las alertas tempranas que ya están anotadas. */
let alertasEnLaBase;

function turnoGuardiaDePrueba(extra = {}) {
  return {
    id: TURNO_GUARDIA,
    prestadora_id: PRESTADORA,
    asistente_id: LEGAJO,
    paciente_id: PACIENTE,
    fecha: '2026-09-09',
    hora_inicio: '14:00',
    hora_fin: '20:00',
    modalidad: 'con_retiro',
    estado: 'programada',
    salida_checkin_at: null,
    medio_transporte: null,
    checkin_at: null,
    checkout_at: null,
    ...extra,
  };
}

/**
 * La base falsa filtra de verdad por los `eq` que vengan en la dirección.
 *
 * Es lo que convierte la prueba de aislamiento en una prueba: una base que contestara siempre la
 * misma fila daría 200 aunque el backend consultara sin filtrar por Prestadora.
 */
function filaQuePasaLosFiltros(url, filas) {
  const parametros = new URL(url, 'http://interno').searchParams;
  return filas.filter((fila) =>
    [...parametros.entries()].every(([campo, condicion]) => {
      if (!Object.hasOwn(fila, campo)) return true;
      // «Todavía sin resolver» es una condición del filtro, no un adorno: si la base falsa la
      // ignorara, una alerta ya resuelta seguiría tapando los avisos nuevos y la prueba de eso
      // pasaría sin probar nada.
      if (condicion === 'is.null') return fila[campo] === null || fila[campo] === undefined;
      if (condicion === 'not.is.null') return fila[campo] !== null && fila[campo] !== undefined;
      if (!condicion.startsWith('eq.')) return true;
      return String(fila[campo]) === condicion.slice(3);
    })
  );
}

/**
 * Lo que la base deja ver según con qué credencial se le pide.
 *
 * Con la llave maestra ve todo. Con la credencial de una persona, sólo las filas de la Prestadora
 * donde entró, que es lo que hace la protección por fila de verdad. Sin esto, la prueba de que la
 * turno de guardia de otra Prestadora no aparece pasaría igual con la llave maestra y sin filtro.
 */
function loQueVeLaCredencial(credencial, filas) {
  if (credencial === 'Bearer clave-de-mentira') return filas;
  return filas.filter((fila) => fila.prestadora_id === PRESTADORA);
}

/** Las alertas tempranas que el backend dio de alta en este pedido. */
function alertasAnotadas() {
  return llamadas
    .filter((l) => l.clave === 'POST /rest/v1/alertas_tempranas_turno_guardia')
    .map((l) => (Array.isArray(l.cuerpo) ? l.cuerpo[0] : l.cuerpo));
}

/** Lo que el backend le escribió al turno de guardia, si le escribió algo. */
function turnosGuardiaActualizados() {
  return llamadas.filter((l) => l.clave === 'PATCH /rest/v1/turnos_guardia');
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

beforeEach(() => {
  llamadas = [];
  respuestas.clear();
  alertasEnLaBase = [];
  turnosGuardiaEnLaBase = [
    turnoGuardiaDePrueba(),
    turnoGuardiaDePrueba({ id: TURNO_GUARDIA_DE_OTRA_PRESTADORA, prestadora_id: OTRA_PRESTADORA }),
    turnoGuardiaDePrueba({ id: TURNO_GUARDIA_DE_OTRO_ASISTENTE, asistente_id: OTRO_ASISTENTE }),
  ];

  respuestas.set('GET /auth/v1/user', () => ({ id: USUARIO, aud: 'authenticated' }));
  respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', funcionesEncendidas);
  respuestas.set('GET /rest/v1/usuarios', () => [{ rol: 'asistente', prestadora_id: PRESTADORA }]);
  // El Legajo con el que entra la sesión: lo busca el middleware por la cuenta y la Prestadora.
  respuestas.set('GET /rest/v1/asistentes', () => [{ id: LEGAJO, prestadora_id: PRESTADORA }]);
  respuestas.set('GET /rest/v1/turnos_guardia', ({ url, credencial }) =>
    filaQuePasaLosFiltros(url, loQueVeLaCredencial(credencial, turnosGuardiaEnLaBase))
  );
  respuestas.set('PATCH /rest/v1/turnos_guardia', () => []);
  respuestas.set('GET /rest/v1/alertas_tempranas_turno_guardia', ({ url }) =>
    filaQuePasaLosFiltros(url, alertasEnLaBase)
  );
  respuestas.set('POST /rest/v1/alertas_tempranas_turno_guardia', () => [{ id: ALERTA }]);
  respuestas.set('PATCH /rest/v1/alertas_tempranas_turno_guardia', () => []);
  // El mensaje al Coordinador pasa por acá antes de salir. Sin configuración cargada el evento se
  // considera encendido, y el correo no sale porque en las pruebas no hay servidor de correo.
  respuestas.set('GET /rest/v1/configuracion_notificaciones', () => []);
  respuestas.set('GET /rest/v1/configuracion_prestadora', () => []);
  // Con el aviso de demora fuera del margen de espera se abre el pedido de relevo: el turno de
  // prueba empezó hace rato, así que todos los avisos de estas pruebas caen fuera.
  respuestas.set('GET /rest/v1/prestadoras', () => [{ id: PRESTADORA, zona_horaria: 'America/Argentina/Buenos_Aires' }]);
  respuestas.set('GET /rest/v1/configuracion_escalada_relevo', () => []);
  respuestas.set('GET /rest/v1/configuracion_escalada_coordinador', () => []);
  respuestas.set('GET /rest/v1/turno_guardia_pacientes', () => []);
  respuestas.set('GET /rest/v1/incidentes_relevo', () => []);
  respuestas.set('POST /rest/v1/incidentes_relevo', () => [{ id: 'pedido-de-la-demora' }]);
});

// ============================================================================
// «Salgo ahora»
// ============================================================================

describe('salida — el acto de avisar que se sale, que es lo que da los minutos', () => {
  it('guarda la hora, el punto de salida y el medio de transporte', async () => {
    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/salida`, {
      lat: LAT,
      lng: LNG,
      medioTransporte: 'colectivo',
    });
    assert.equal(estado, 200);
    assert.equal(cuerpo.ok, true);
    assert.ok(cuerpo.salidaAt);

    const [escritura] = turnosGuardiaActualizados();
    assert.ok(escritura, 'la salida tiene que quedar guardada');
    assert.equal(escritura.cuerpo.salida_checkin_at, cuerpo.salidaAt);
    assert.equal(escritura.cuerpo.salida_lat, LAT);
    assert.equal(escritura.cuerpo.salida_lng, LNG);
    assert.equal(escritura.cuerpo.medio_transporte, 'colectivo');
  });

  it('sin GPS se guarda igual: el botón no se traba porque el teléfono no ubicó', async () => {
    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/salida`, { medioTransporte: 'a pie' });
    assert.equal(estado, 200);
    assert.equal(cuerpo.ok, true);

    const [escritura] = turnosGuardiaActualizados();
    assert.ok(escritura.cuerpo.salida_checkin_at, 'la hora se guarda aunque no haya punto');
    // Y el punto queda en blanco, no en cero: un cero es un lugar del planeta.
    assert.equal(escritura.cuerpo.salida_lat, null);
    assert.equal(escritura.cuerpo.salida_lng, null);
  });

  it('sin medio de transporte se guarda igual, en blanco', async () => {
    await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/salida`, { lat: LAT, lng: LNG });
    const [escritura] = turnosGuardiaActualizados();
    assert.equal(escritura.cuerpo.medio_transporte, null);
    // Y un texto en blanco tampoco se guarda como texto en blanco.
    llamadas = [];
    await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/salida`, { medioTransporte: '   ' });
    assert.equal(turnosGuardiaActualizados()[0].cuerpo.medio_transporte, null);
  });

  it('un punto que no es un punto sí se rechaza: guardarlo sería guardar una mentira', async () => {
    const { estado } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/salida`, { lat: 'por ahí', lng: LNG });
    assert.equal(estado, 400);
    assert.equal(turnosGuardiaActualizados().length, 0);
  });

  it('el mismo pedido dos veces no pisa la hora que ya estaba', async () => {
    const salidaVieja = haceUnRato(20);
    turnosGuardiaEnLaBase[0].salida_checkin_at = salidaVieja;

    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/salida`, { lat: LAT, lng: LNG });
    // No es un error: es la cola sin conexión reintentando, y un error acá cortaría la cola.
    assert.equal(estado, 200);
    assert.equal(cuerpo.ok, true);
    assert.equal(cuerpo.yaRegistrado, true);
    assert.equal(cuerpo.salidaAt, salidaVieja);
    assert.equal(turnosGuardiaActualizados().length, 0);
  });

  it('si la persona ya llegó no se escribe una salida posterior a la llegada', async () => {
    turnosGuardiaEnLaBase[0].checkin_at = haceUnRato(5);

    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/salida`, { lat: LAT, lng: LNG });
    assert.equal(estado, 200);
    assert.equal(cuerpo.ok, true);
    assert.equal(cuerpo.yaLlego, true);
    assert.equal(turnosGuardiaActualizados().length, 0);
  });

  it('la guardia de otra Prestadora no existe para este Asistente', async () => {
    const { estado } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA_DE_OTRA_PRESTADORA}/salida`, { lat: LAT, lng: LNG });
    assert.equal(estado, 404);
    assert.equal(turnosGuardiaActualizados().length, 0);
  });

  it('la guardia de otro Asistente de la misma Prestadora tampoco', async () => {
    const { estado } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA_DE_OTRO_ASISTENTE}/salida`, { lat: LAT, lng: LNG });
    assert.equal(estado, 404);
    assert.equal(turnosGuardiaActualizados().length, 0);
  });

  it('la escritura también va con la credencial de quien pide, no sólo la lectura', async () => {
    await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/salida`, { lat: LAT, lng: LNG });
    const [escritura] = turnosGuardiaActualizados();
    assert.ok(escritura.credencial, 'la salida se escribió sin credencial');
    assert.notEqual(escritura.credencial, 'Bearer clave-de-mentira', 'la salida se escribió con la llave maestra');
    assert.ok(escritura.url.includes(`id=eq.${TURNO_GUARDIA}`), escritura.url);
  });
});

// ============================================================================
// El seguimiento del viaje: desde «Salgo ahora» hasta escanear la entrada
// ============================================================================

describe('ubicación del viaje — un solo punto, sólo entre la salida y la llegada', () => {
  beforeEach(() => {
    respuestas.set('POST /rest/v1/rpc/consentimiento_seguimiento_vigente', () => true);
    respuestas.set('PATCH /rest/v1/turnos_guardia', ({ url }) =>
      filaQuePasaLosFiltros(url, turnosGuardiaEnLaBase).map(({ id }) => ({ id }))
    );
  });

  it('en viaje guarda el punto, filtrado a que siga en viaje', async () => {
    turnosGuardiaEnLaBase[0].salida_checkin_at = haceUnRato(10);
    const { estado, cuerpo } = await pedir('PATCH', `/turnos-guardia/${TURNO_GUARDIA}/ubicacion`, { lat: LAT, lng: LNG });
    assert.equal(estado, 200);
    assert.equal(cuerpo.ubicacion_registrada, true);

    const [escritura] = turnosGuardiaActualizados();
    assert.equal(escritura.cuerpo.ubicacion_actual_lat, LAT);
    assert.equal(escritura.cuerpo.ubicacion_actual_lng, LNG);
    assert.ok(escritura.url.includes('salida_checkin_at=not.is.null'), escritura.url);
    assert.ok(escritura.url.includes('checkin_at=is.null'), escritura.url);
  });

  it('antes de «Salgo ahora» no se guarda nada', async () => {
    const { estado } = await pedir('PATCH', `/turnos-guardia/${TURNO_GUARDIA}/ubicacion`, { lat: LAT, lng: LNG });
    assert.equal(estado, 404);
    assert.equal(turnosGuardiaActualizados().length, 0);
  });

  it('después de escanear la entrada tampoco: el turno no deja coordenadas', async () => {
    turnosGuardiaEnLaBase[0].salida_checkin_at = haceUnRato(30);
    turnosGuardiaEnLaBase[0].checkin_at = haceUnRato(5);
    turnosGuardiaEnLaBase[0].estado = 'activa';
    const { estado } = await pedir('PATCH', `/turnos-guardia/${TURNO_GUARDIA}/ubicacion`, { lat: LAT, lng: LNG });
    assert.equal(estado, 404);
    assert.equal(turnosGuardiaActualizados().length, 0);
  });

  it('sin consentimiento vigente no se guarda, y la aplicación se entera', async () => {
    respuestas.set('POST /rest/v1/rpc/consentimiento_seguimiento_vigente', () => false);
    turnosGuardiaEnLaBase[0].salida_checkin_at = haceUnRato(10);
    const { estado, cuerpo } = await pedir('PATCH', `/turnos-guardia/${TURNO_GUARDIA}/ubicacion`, { lat: LAT, lng: LNG });
    assert.equal(estado, 200);
    assert.equal(cuerpo.ubicacion_registrada, false);
    assert.equal(turnosGuardiaActualizados().length, 0);
  });

  it('la guardia de otra Prestadora no existe para este Asistente', async () => {
    turnosGuardiaEnLaBase[1].salida_checkin_at = haceUnRato(10);
    const { estado } = await pedir('PATCH', `/turnos-guardia/${TURNO_GUARDIA_DE_OTRA_PRESTADORA}/ubicacion`, { lat: LAT, lng: LNG });
    assert.equal(estado, 404);
    assert.equal(turnosGuardiaActualizados().length, 0);
  });
});

// ============================================================================
// «Voy demorado»
// ============================================================================

describe('aviso de demora — el acto de la persona, anotado como suyo', () => {
  it('queda anotado con el origen de los avisos de persona y con quién lo dio', async () => {
    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/aviso-demora`, { motivo: 'transporte' });
    assert.equal(estado, 200);
    assert.equal(cuerpo.ok, true);
    assert.equal(cuerpo.motivo, 'transporte');

    const [alerta] = alertasAnotadas();
    assert.ok(alerta, 'el aviso tiene que quedar anotado');
    assert.equal(alerta.fuente, FUENTE_AVISO_DEMORA_ASISTENTE);
    assert.equal(alerta.motivo, 'transporte');
    assert.equal(alerta.reportado_por, USUARIO);
    assert.equal(alerta.prestadora_id, PRESTADORA);
    assert.equal(alerta.turno_guardia_id, TURNO_GUARDIA);
    assert.ok(alerta.detectado_at);
  });

  it('el origen es el de una persona, y nunca el de la cuenta automática', async () => {
    await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/aviso-demora`, { motivo: 'transito' });
    const [alerta] = alertasAnotadas();
    assert.equal(laDioUnaPersona(alerta.fuente), true);
    assert.notEqual(alerta.fuente, FUENTE_CALCULO_LLEGADA_TARDIA);
  });

  it('cualquiera de los motivos de la lista se guarda tal cual', async () => {
    for (const motivo of MOTIVOS_DEMORA) {
      llamadas = [];
      const { cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/aviso-demora`, { motivo });
      assert.equal(cuerpo.motivo, motivo);
      assert.equal(alertasAnotadas()[0].motivo, motivo);
    }
  });

  it('un motivo que no está en la lista no pierde el aviso: se guarda como «otro»', async () => {
    // Es el teléfono con la versión anterior cargada, o la lista que cambió. Perder el aviso por
    // un desajuste de versiones sería perder los minutos, que es lo único que importa acá.
    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/aviso-demora`, { motivo: 'se_cortó_la_ruta' });
    assert.equal(estado, 200);
    assert.equal(cuerpo.motivo, 'otro');
    assert.equal(alertasAnotadas()[0].motivo, 'otro');
  });

  it('un aviso sin motivo tampoco se pierde', async () => {
    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/aviso-demora`, {});
    assert.equal(estado, 200);
    assert.equal(cuerpo.motivo, 'otro');
    assert.equal(alertasAnotadas().length, 1);
  });

  // El turno de prueba empezó hace rato y el titular sigue sin llegar: ya está fuera del margen de
  // espera, así que el aviso pone en marcha el reemplazo sobre el turno todavía programado.
  it('fuera del margen de espera, el aviso abre el pedido de relevo sin marcar ausente al titular', async () => {
    respuestas.set('GET /rest/v1/configuracion_escalada_relevo', () => [{ minutos_demora: 10 }]);
    const { estado } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/aviso-demora`, { motivo: 'transito' });
    assert.equal(estado, 200);

    const pedidos = llamadas.filter((l) => l.clave === 'POST /rest/v1/incidentes_relevo');
    assert.equal(pedidos.length, 1, 'el aviso fuera del margen tenía que abrir el pedido de relevo');
    const pedido = Array.isArray(pedidos[0].cuerpo) ? pedidos[0].cuerpo[0] : pedidos[0].cuerpo;
    assert.equal(pedido.turno_guardia_entrante_id, TURNO_GUARDIA);
    assert.equal(pedido.prestadora_id, PRESTADORA);
    assert.equal(turnosGuardiaActualizados().length, 0, 'el aviso no marca ausente al titular');
  });

  it('se puede avisar la demora sin haber marcado la salida', async () => {
    // Quien salió corriendo y no apretó nada tiene que poder avisar igual desde el colectivo.
    assert.equal(turnosGuardiaEnLaBase[0].salida_checkin_at, null);
    const { estado } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/aviso-demora`, { motivo: 'transporte' });
    assert.equal(estado, 200);
    assert.equal(alertasAnotadas().length, 1);
  });

  it('el segundo aviso del mismo viaje no le repite la alerta al Coordinador', async () => {
    const antes = haceUnRato(8);
    alertasEnLaBase = [
      {
        id: ALERTA,
        turno_guardia_id: TURNO_GUARDIA,
        prestadora_id: PRESTADORA,
        fuente: FUENTE_AVISO_DEMORA_ASISTENTE,
        reportado_por: USUARIO,
        motivo: 'transito',
        detectado_at: antes,
        resuelto_at: null,
      },
    ];

    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/aviso-demora`, { motivo: 'salud' });
    assert.equal(estado, 200);
    assert.equal(cuerpo.yaRegistrado, true);
    assert.equal(cuerpo.avisoAt, antes);
    assert.equal(cuerpo.motivo, 'transito');
    assert.equal(alertasAnotadas().length, 0);
  });

  it('el aviso abierto del titular no tapa el de quien lo reemplaza', async () => {
    alertasEnLaBase = [
      {
        id: ALERTA,
        turno_guardia_id: TURNO_GUARDIA,
        prestadora_id: PRESTADORA,
        fuente: FUENTE_AVISO_DEMORA_ASISTENTE,
        reportado_por: '99999999-9999-4999-8999-999999999999',
        motivo: 'transito',
        detectado_at: haceUnRato(30),
        resuelto_at: null,
      },
    ];

    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/aviso-demora`, { motivo: 'salud' });
    assert.equal(estado, 200);
    assert.equal(cuerpo.yaRegistrado, undefined);
    assert.equal(alertasAnotadas().length, 1);
    assert.equal(alertasAnotadas()[0].motivo, 'salud');
  });

  it('si no se puede leer si ya hay un aviso abierto, se contesta la falla y no se anota otro', async () => {
    respuestas.set('GET /rest/v1/alertas_tempranas_turno_guardia', undefined);
    const { estado } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/aviso-demora`, { motivo: 'salud' });
    assert.equal(estado, 500);
    assert.equal(alertasAnotadas().length, 0);
  });

  it('una alerta que el Coordinador ya resolvió no tapa un aviso nuevo', async () => {
    alertasEnLaBase = [
      {
        id: ALERTA,
        turno_guardia_id: TURNO_GUARDIA,
        prestadora_id: PRESTADORA,
        fuente: FUENTE_AVISO_DEMORA_ASISTENTE,
        reportado_por: USUARIO,
        motivo: 'transito',
        detectado_at: haceUnRato(90),
        resuelto_at: haceUnRato(80),
      },
    ];

    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/aviso-demora`, { motivo: 'imprevisto_familiar' });
    assert.equal(estado, 200);
    assert.equal(cuerpo.yaRegistrado, undefined);
    assert.equal(alertasAnotadas().length, 1);
    assert.equal(alertasAnotadas()[0].motivo, 'imprevisto_familiar');
  });

  it('el aviso sale en el momento, sin esperar la vuelta del proceso de fondo', async () => {
    await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/aviso-demora`, { motivo: 'transporte' });
    // Se mira la antesala del envío, que es lo único observable acá: el backend fue a buscar la
    // configuración del evento del Coordinador, y después anotó en la fila que ya notificó.
    assert.ok(
      llamadas.some((l) => l.clave === 'GET /rest/v1/configuracion_notificaciones'),
      'el aviso al Coordinador tiene que salir en el mismo pedido'
    );
    const marcada = llamadas.find((l) => l.clave === 'PATCH /rest/v1/alertas_tempranas_turno_guardia');
    assert.ok(marcada, 'la fila tiene que quedar marcada como notificada');
    assert.equal(marcada.cuerpo.veces_notificado, 1);
    assert.ok(marcada.cuerpo.ultima_notificacion_at);
  });

  it('si la persona ya llegó, el aviso que venía en la cola no anota nada', async () => {
    turnosGuardiaEnLaBase[0].checkin_at = haceUnRato(3);
    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/aviso-demora`, { motivo: 'transito' });
    assert.equal(estado, 200);
    assert.equal(cuerpo.yaLlego, true);
    assert.equal(alertasAnotadas().length, 0);
  });

  it('la guardia de otra Prestadora no existe para este Asistente', async () => {
    const { estado } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA_DE_OTRA_PRESTADORA}/aviso-demora`, { motivo: 'salud' });
    assert.equal(estado, 404);
    assert.equal(alertasAnotadas().length, 0);
  });

  it('la búsqueda de la alerta abierta también va acotada a la Prestadora', async () => {
    await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/aviso-demora`, { motivo: 'salud' });
    const consulta = llamadas.find((l) => l.clave === 'GET /rest/v1/alertas_tempranas_turno_guardia');
    assert.ok(consulta, 'antes de anotar se mira si ya hay un aviso abierto');
    assert.ok(consulta.url.includes(`prestadora_id=eq.${PRESTADORA}`), consulta.url);
    assert.ok(consulta.url.includes(`fuente=eq.${FUENTE_AVISO_DEMORA_ASISTENTE}`), consulta.url);
  });

  it('buscar, anotar y marcar el aviso van con la credencial del Asistente, nunca con la maestra', async () => {
    await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/aviso-demora`, { motivo: 'salud' });
    const conLaAlerta = llamadas.filter((l) => l.clave.endsWith(' /rest/v1/alertas_tempranas_turno_guardia'));
    assert.deepEqual(
      conLaAlerta.map((l) => l.clave.split(' ')[0]).sort(),
      ['GET', 'PATCH', 'POST']
    );
    for (const llamada of conLaAlerta) {
      assert.ok(llamada.credencial, `${llamada.clave} salió sin credencial`);
      assert.notEqual(llamada.credencial, 'Bearer clave-de-mentira', `${llamada.clave} salió con la llave maestra`);
    }
  });
});

describe('las funciones que CeltaTech no le dejó encendidas a la Prestadora', () => {
  const apagar = (...funciones) => respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => ({
    ...funcionesEncendidas(),
    ...Object.fromEntries(funciones.map((f) => [claveDeFuncion(f), false])),
  }));

  it('sin la prestación directa, «Salgo ahora» contesta que la función no está contratada y no escribe nada', async () => {
    apagar('directa.habilitado');
    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/salida`, { medioTransporte: 'a pie' });
    assert.equal(estado, 403);
    assert.equal(cuerpo.motivo, 'funcion_no_contratada');
    assert.equal(turnosGuardiaActualizados().length, 0);
  });

  it('sin la ubicación, el punto del viaje se niega', async () => {
    apagar('directa.ubicacion');
    turnosGuardiaEnLaBase[0].salida_checkin_at = haceUnRato(10);
    const { estado, cuerpo } = await pedir('PATCH', `/turnos-guardia/${TURNO_GUARDIA}/ubicacion`, { lat: LAT, lng: LNG });
    assert.equal(estado, 403);
    assert.equal(cuerpo.motivo, 'funcion_no_contratada');
    assert.equal(turnosGuardiaActualizados().length, 0);
  });

  it('con la ubicación pero sin mapa ni llegada estimada, el punto del viaje no se guarda', async () => {
    apagar('directa.mapa', 'directa.llegada_estimada');
    respuestas.set('POST /rest/v1/rpc/consentimiento_seguimiento_vigente', () => true);
    turnosGuardiaEnLaBase[0].salida_checkin_at = haceUnRato(10);
    const { estado, cuerpo } = await pedir('PATCH', `/turnos-guardia/${TURNO_GUARDIA}/ubicacion`, { lat: LAT, lng: LNG });
    assert.equal(estado, 200);
    assert.equal(cuerpo.ubicacion_registrada, false);
    assert.equal(turnosGuardiaActualizados().length, 0);
  });
});

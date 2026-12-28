/**
 * El pase de guardia (pendiente #113) — cómo se comprueba, además del GPS, que el Asistente está
 * de verdad en el domicilio cuando marca la llegada y cuando cierra.
 *
 *   npm test --prefix backend
 *
 * POR QUÉ EXISTE ESTA PRUEBA. Lo que hay que garantizar no es que la ruta conteste 200. Son
 * cuatro cosas, y ninguna se ve mirando el código:
 *
 *   1. EL PISO. El turno de guardia nunca se traba. Si no hay quién muestre el código y en la Prestadora
 *      tampoco atiende nadie, el Asistente entra igual eligiendo un motivo, y esa llegada queda
 *      anotada como SIN COMPROBAR, con el motivo elegido.
 *   2. UN CÓDIGO EQUIVOCADO NO MARCA NADA. Es lo único que se rechaza, porque darlo por bueno
 *      sería no comprobar y decir que sí.
 *   3. Al CLIENTE SE LE AVISA QUE LLEGÓ, Y LO DISPARA FICHAR LA ENTRADA. Un solo mensaje, con el
 *      nombre de quién llegó, sale con la llegada marcada por cualquiera de los caminos, también
 *      cuando quedó sin comprobar. Y no sale cuando la llegada no se marcó.
 *   4. EL CÓDIGO NUNCA SE GUARDA EN CLARO. De la base sale el identificador de verificación y nada más.
 *
 * Y que nada de esto debilitó lo que ya existía: el bloqueo por Reporte Diario faltante. La salida,
 * a diferencia de la llegada, queda siempre comprobada: sin código ni autorización no cierra.
 */
import { strict as assert } from 'node:assert';
import { after, afterEach, beforeEach, describe, it, mock } from 'node:test';
import { createServer } from 'node:http';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';
import { verificadorDelCodigo } from '../../utils/codigoDeUnSoloUso.js';
import { diaEnLaZona } from '../../utils/relojDeLaPrestadora.js';
import { olvidarPedidos } from '../../middleware/topeDePedidos.js';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';
import { respuestaDeSalud, traducirPedidoDeSalud } from '../../__tests__/saludEnLaBaseFalsa.js';

const PRESTADORA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const USUARIO = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'; // la cuenta: usuarios.id === auth.uid()
// El Legajo de esa persona en esta Prestadora, que es otro número que el de la cuenta.
const LEGAJO = 'bbbbbbbb-bbbb-bbbb-bbbb-b0000000000b';
const TURNO_GUARDIA = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const PACIENTE = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
const CLIENTE = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
const COMPROBACION = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
// El relevo: el turno de guardia que todavía no cerró, sobre el mismo Paciente, y el Asistente que la está
// haciendo. Es quien puede mostrar el código cuando el Cliente no está.
const TURNO_GUARDIA_SALIENTE = '11111111-1111-1111-1111-111111111111';
const ASISTENTE_SALIENTE = '22222222-2222-2222-2222-222222222222';
const OTRO_CLIENTE = '33333333-3333-3333-3333-333333333333';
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
    let clave = `${req.method} ${ruta}`;
    let cuerpo = crudo ? JSON.parse(crudo) : null;
    let url = req.url;
    // Lo de salud llega por las funciones que anotan: se lo mira como el pedido directo que reemplaza.
    const deSalud = traducirPedidoDeSalud(clave, cuerpo);
    if (deSalud) ({ clave, url, cuerpo } = deSalud);
    llamadas.push({ clave, url, cuerpo, porLaFuncion: deSalud?.porLaFuncion, credencial: req.headers.authorization });

    const preparada = respuestas.get(clave);
    let valor = typeof preparada === 'function' ? preparada({ cuerpo, url }) : preparada;
    if (deSalud) valor = respuestaDeSalud(deSalud, valor);
    if (valor === undefined) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: `la prueba no preparó respuesta para ${clave}` }));
      return;
    }

    // `.single()` y `.maybeSingle()` piden una fila sola con este encabezado.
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
const { responderError } = await import('../../utils/errorConMotivo.js');

const app = express();
app.use(express.json());
app.use('/api/app-asistentes', appAsistentesRouter);
// El mismo manejador final del backend: lo que una ruta no atrapa se contesta como falla.
app.use((err, req, res, _next) => responderError(res, err, err?.status || 500));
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

function enUnRato(minutos) {
  return new Date(Date.now() + minutos * 60 * 1000).toISOString();
}
function haceUnRato(minutos) {
  return new Date(Date.now() - minutos * 60 * 1000).toISOString();
}

/** El turno de guardia contra la que se prueba, con los campos que lee `turnoGuardiaDelAsistente`. */
let turnoGuardiaActual;
/** Lo que la base tendría anotado en `turno_guardia_comprobaciones` para este turno de guardia, o `null`. */
let comprobacionGuardada;
/** Los códigos que hay ahora mismo en la pantalla de alguien (`codigos_de_presencia`). */
let codigosEnPantalla;
/** ¿Hay otro turno de guardia abierto sobre el mismo Paciente? Eso es lo que significa «hay relevo». */
let hayRelevo;

// La misma tabla se consulta de tres formas distintas y la base falsa sólo distingue por ruta,
// así que se reparte por el `select`, que es lo que las diferencia de verdad.
function turnoGuardiaPacientesRespuesta({ url }) {
  const select = new URL(url, 'http://interno').searchParams.get('select') ?? '';

  // `pacientesDeTurnosGuardia`: a quién atiende este turno.
  if (select.includes('pacientes(')) {
    // El nombre y las coordenadas viven en los datos de la persona, no en la fila del Paciente.
    return [{
      turno_guardia_id: TURNO_GUARDIA,
      pacientes: { id: PACIENTE, cliente_id: CLIENTE, persona: { nombre_visible: 'Paciente de prueba', lat: LAT, lng: LNG } },
    }];
  }

  // `sujetosQuePuedenMostrar`, segunda consulta: el Asistente que todavía no cerró.
  if (select.includes('turnos_guardia!inner')) {
    if (!hayRelevo) return [];
    return [{
      turno_guardia_id: TURNO_GUARDIA_SALIENTE,
      turnos_guardia: { id: TURNO_GUARDIA_SALIENTE, asistente_id: ASISTENTE_SALIENTE, estado: 'activa', checkout_at: null },
    }];
  }

  // `sujetosQuePuedenMostrar`, primera consulta: los Pacientes de este turno.
  return [{ paciente_id: PACIENTE }];
}

// Se honra el vencimiento porque es la mitad del mecanismo: un código de hace un minuto no tiene
// que servir, y si la base falsa devolviera todo, la prueba del código vencido no probaría nada.
function codigosDePresenciaRespuesta({ url }) {
  const corte = new URL(url, 'http://interno').searchParams.get('expira_en') ?? '';
  const desde = corte.startsWith('gt.') ? corte.slice(3) : null;
  return codigosEnPantalla.filter((c) => !desde || new Date(c.expira_en) > new Date(desde));
}

function comprobacionesGuardadas() {
  return llamadas
    .filter((l) => l.clave === 'POST /rest/v1/turno_guardia_comprobaciones')
    .map((l) => (Array.isArray(l.cuerpo) ? l.cuerpo[0] : l.cuerpo));
}

// La llegada se escribe en la tabla; la salida, por la función que cierra el turno de guardia.
const CERRAR = 'POST /rest/v1/rpc/cerrar_turno_guardia';
function turnoGuardiaMarcado() {
  return llamadas.some((l) => l.clave === 'PATCH /rest/v1/turnos_guardia' || l.clave === CERRAR);
}
const cierres = () => llamadas.filter((l) => l.clave === CERRAR);

// Cómo se ve desde afuera que salió el mensaje de llegada: para armarlo, el backend va a buscar el
// nombre del Asistente a `asistentes`. El push en sí no se puede observar acá —sin claves VAPID no
// sale— y por eso se mira su antesala.
//
// Se mira el `select` y no la tabla, porque todo pedido con sesión pasa antes por el middleware,
// que consulta esa misma tabla para saber cuál es el Legajo de quien entró.
function mensajeDeLlegadaArmado() {
  return llamadas.some(
    (l) => l.clave === 'GET /rest/v1/asistentes'
      && (new URL(l.url, 'http://interno').searchParams.get('select') ?? '').includes('nombre')
  );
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
  // El tope de pedidos por minuto lleva su cuenta en la memoria del proceso, y todas las pruebas
  // de este archivo entran con el mismo Asistente. Sin esto, la prueba número once heredaría los
  // diez pedidos de las anteriores y fallaría por algo que no está probando. Que el tope existe
  // se prueba aparte, a propósito, más abajo.
  olvidarPedidos();
  // Y se arranca siempre con el valor de fábrica, para que el resultado no dependa de lo que haya
  // configurado la máquina donde corre la prueba. La prueba del tope pone el suyo.
  delete process.env.TOPE_PEDIDOS_POR_MINUTO;
  comprobacionGuardada = null;
  codigosEnPantalla = [];
  hayRelevo = false;
  turnoGuardiaActual = {
    id: TURNO_GUARDIA,
    prestadora_id: PRESTADORA,
    asistente_id: LEGAJO,
    paciente_id: PACIENTE,
    // El código QR vale sólo para el turno de guardia de hoy, y hoy es el día de la Prestadora.
    fecha: diaEnLaZona(new Date(), 'America/Argentina/Buenos_Aires'),
    hora_inicio: '08:00',
    hora_fin: '20:00',
    modalidad: 'con_retiro',
    estado: 'programada',
    checkin_at: null,
    checkout_at: null,
  };

  respuestas.set('GET /auth/v1/user', () => ({ id: USUARIO, aud: 'authenticated' }));
  respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', funcionesEncendidas);
  respuestas.set('GET /rest/v1/usuarios', () => [{ rol: 'asistente', prestadora_id: PRESTADORA }]);
  respuestas.set('GET /rest/v1/prestadoras', () => [{ zona_horaria: 'America/Argentina/Buenos_Aires' }]);
  // Sin fila propia: la Prestadora de estas pruebas muestra lo que viene de fábrica.
  respuestas.set('GET /rest/v1/configuracion_visibilidad_app', () => []);
  respuestas.set('GET /rest/v1/turnos_guardia', () => [turnoGuardiaActual]);
  respuestas.set('PATCH /rest/v1/turnos_guardia', () => [{ id: TURNO_GUARDIA }]);
  respuestas.set(CERRAR, ({ cuerpo }) => (cuerpo.p_reporte_atrasado ? 'salida_sin_reporte' : 'completada'));
  respuestas.set('GET /rest/v1/turno_guardia_pacientes', turnoGuardiaPacientesRespuesta);
  respuestas.set('GET /rest/v1/pacientes', () => [{ id: PACIENTE, cliente_id: CLIENTE }]);
  // Dos consultas distintas a la misma tabla: la del middleware, que busca el Legajo por la
  // cuenta, y la del nombre, que arma el mensaje. Se reparten por el `select`.
  respuestas.set('GET /rest/v1/asistentes', ({ url }) => {
    const select = new URL(url, 'http://interno').searchParams.get('select') ?? '';
    if (!select.includes('nombre')) return [{ id: LEGAJO, prestadora_id: PRESTADORA }];
    return [{ id: LEGAJO, nombre: 'Asistente de prueba' }];
  });
  respuestas.set('GET /rest/v1/configuracion_ausencia_automatica', () => []);
  respuestas.set('POST /rest/v1/rpc/domicilios_de_pacientes_en', () => []);
  respuestas.set('POST /rest/v1/mensajes_asistente', () => []);
  // La comprobación de este turno de guardia, y el alta o pisada de esa misma fila. El alta devuelve lo
  // que le mandaron porque el backend la vuelve a leer con `.select().single()`.
  respuestas.set('GET /rest/v1/turno_guardia_comprobaciones', () => (comprobacionGuardada ? [comprobacionGuardada] : []));
  respuestas.set('POST /rest/v1/turno_guardia_comprobaciones', ({ cuerpo }) => {
    const fila = Array.isArray(cuerpo) ? cuerpo[0] : cuerpo;
    // La base pisa sólo las columnas que le mandan y deja como estaban las que no viajaron. Acá se
    // imita eso: si el alta se quedara con la fila entera, la prueba de «pedir otro código no
    // devuelve intentos» pasaría aunque alguien volviera a poner el cero, y no probaría nada.
    comprobacionGuardada = { ...(comprobacionGuardada ?? {}), ...fila, id: COMPROBACION };
    return [comprobacionGuardada];
  });
  respuestas.set('PATCH /rest/v1/turno_guardia_comprobaciones', () => []);
  respuestas.set('GET /rest/v1/codigos_de_presencia', codigosDePresenciaRespuesta);
  respuestas.set('POST /rest/v1/codigos_de_presencia', () => []);
  respuestas.set('DELETE /rest/v1/codigos_de_presencia', () => []);
  // Por omisión, con el Reporte Diario ya presentado: así las pruebas de check-out que no hablan
  // del Reporte cierran como completadas. La salida con el Reporte pendiente se prueba aparte.
  respuestas.set('GET /rest/v1/reportes', () => [{ id: 'reporte-1', paciente_id: PACIENTE }]);
});

// ============================================================================
// El piso: el turno de guardia nunca se traba
// ============================================================================

describe('check-in — el piso, que no se negocia: la guardia nunca se traba', () => {
  for (const motivo of ['nadie_para_mostrar', 'prestadora_no_responde', 'sin_camara', 'sin_conexion', 'otro']) {
    it(`se entra igual eligiendo «${motivo}», y la llegada queda sin comprobar`, async () => {
      const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, {
        lat: LAT,
        lng: LNG,
        comprobacion: { motivoSinComprobar: motivo, detalle: 'No contestó nadie' },
      });
      assert.equal(estado, 200);
      assert.equal(cuerpo.ok, true);
      assert.equal(cuerpo.comprobacion, 'sin_comprobar');
      assert.equal(turnoGuardiaMarcado(), true);
      // Se midió contra las coordenadas de los datos del Paciente: llegó justo a la puerta.
      assert.equal(cuerpo.distanciaMetros, 0);

      const [fila] = comprobacionesGuardadas();
      assert.equal(fila.turno_guardia_id, TURNO_GUARDIA);
      assert.equal(fila.prestadora_id, PRESTADORA);
      assert.equal(fila.asistente_id, LEGAJO);
      assert.equal(fila.momento, 'checkin');
      assert.equal(fila.estado, 'sin_comprobar');
      assert.equal(fila.medio, null);
      assert.equal(fila.motivo_sin_comprobar, motivo);
      assert.equal(fila.motivo_detalle, 'No contestó nadie');
      assert.equal(fila.lat, LAT);
      assert.equal(fila.lng, LNG);

      // El Asistente fichó igual, así que al Cliente se le avisa: enterarse de que llegaron no
      // depende de con qué se lo comprobó.
      assert.equal(mensajeDeLlegadaArmado(), true);
    });
  }

  // Un pedido sin datos de comprobación es un teléfono con la versión anterior todavía cargada, o
  // un check-in que quedó en la cola sin conexión y se está reintentando ahora. Ese Asistente está
  // parado en la puerta y tiene que poder marcar; lo que no puede es quedar anotado como si
  // alguien hubiera comprobado algo.
  const pedidosViejos = [
    ['sin decir nada de la comprobación', { lat: LAT, lng: LNG }],
    ['con la comprobación vacía', { lat: LAT, lng: LNG, comprobacion: {} }],
    ['con un código en blanco', { lat: LAT, lng: LNG, comprobacion: { codigo: '   ' } }],
    ['con un motivo que no está en la lista', { lat: LAT, lng: LNG, comprobacion: { motivoSinComprobar: 'se_lo_comio_el_perro' } }],
  ];

  for (const [caso, cuerpoDelPedido] of pedidosViejos) {
    it(`${caso}, el check-in se marca igual y queda sin comprobar por «otro»`, async () => {
      const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, cuerpoDelPedido);
      assert.equal(estado, 200);
      assert.equal(cuerpo.ok, true);
      assert.equal(turnoGuardiaMarcado(), true);

      const [fila] = comprobacionesGuardadas();
      assert.equal(fila.estado, 'sin_comprobar');
      assert.equal(fila.motivo_sin_comprobar, 'otro');
    });
  }

  it('al llegar se borra el punto del viaje: del viaje no queda nada guardado', async () => {
    await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, {
      lat: LAT,
      lng: LNG,
      comprobacion: { motivoSinComprobar: 'nadie_para_mostrar' },
    });
    const escritura = llamadas.find((l) => l.clave === 'PATCH /rest/v1/turnos_guardia');
    assert.ok(escritura, 'la llegada tiene que quedar marcada');
    assert.equal(escritura.cuerpo.ubicacion_actual_lat, null);
    assert.equal(escritura.cuerpo.ubicacion_actual_lng, null);
    assert.equal(escritura.cuerpo.ubicacion_actual_at, null);
  });

  it('el motivo que el teléfono mandó de más queda en el detalle, no se pierde', async () => {
    await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, {
      lat: LAT,
      lng: LNG,
      comprobacion: { motivoSinComprobar: 'se_lo_comio_el_perro' },
    });
    const [fila] = comprobacionesGuardadas();
    assert.equal(fila.motivo_detalle, 'se_lo_comio_el_perro');
  });

  it('sin GPS no se marca nada, ni siquiera con un motivo: el código va junto al GPS, no en su lugar', async () => {
    const { estado } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, {
      comprobacion: { motivoSinComprobar: 'nadie_para_mostrar' },
    });
    assert.equal(estado, 400);
    assert.equal(turnoGuardiaMarcado(), false);
    assert.equal(comprobacionesGuardadas().length, 0);
  });
});

// ============================================================================
// La llegada del titular: la base cierra el pedido de relevo en el mismo check-in
// ============================================================================

// La base cierra a nombre del titular el pedido de relevo abierto sobre su turno, en la misma
// escritura del check-in. Al backend le queda avisarles a los consultados. Con el sistema roto
// —el backend no busca los pedidos cerrados, o los busca con otro filtro— nadie pregunta por las
// consultas de ese pedido y los consultados siguen esperando.
describe('check-in — la llegada del titular avisa el cierre del pedido de relevo', () => {
  const INCIDENTE = '99999999-9999-9999-9999-999999999999';
  const busquedasDelPedido = () => llamadas.filter((l) => l.clave === 'GET /rest/v1/incidentes_relevo');
  const consultasPedidas = () => llamadas.filter((l) => l.clave === 'GET /rest/v1/consultas_de_relevo');

  it('busca los pedidos que la base cerró a su nombre y les avisa a los consultados', async () => {
    turnoGuardiaActual = { ...turnoGuardiaActual, estado: 'ausente' };
    respuestas.set('GET /rest/v1/incidentes_relevo', () => [{ id: INCIDENTE }]);
    respuestas.set('GET /rest/v1/consultas_de_relevo', () => []);

    const { estado } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, {
      lat: LAT,
      lng: LNG,
      comprobacion: { motivoSinComprobar: 'nadie_para_mostrar' },
    });
    assert.equal(estado, 200);

    const [busqueda] = busquedasDelPedido();
    assert.ok(busqueda, 'tiene que buscar el pedido cerrado por la llegada');
    const filtros = new URL(busqueda.url, 'http://interno').searchParams;
    assert.equal(filtros.get('turno_guardia_entrante_id'), `eq.${TURNO_GUARDIA}`);
    assert.equal(filtros.get('prestadora_id'), `eq.${PRESTADORA}`);
    assert.equal(filtros.get('resuelto_por_tipo'), 'eq.titular');
    assert.equal(filtros.get('resuelto_por_id'), `eq.${LEGAJO}`);

    const [consultas] = consultasPedidas();
    assert.ok(consultas, 'a los consultados de ese pedido hay que avisarles');
    assert.equal(new URL(consultas.url, 'http://interno').searchParams.get('incidente_id'), `eq.${INCIDENTE}`);

    // El cierre lo hace la base: el backend no escribe el pedido.
    assert.equal(llamadas.filter((l) => l.clave === 'PATCH /rest/v1/incidentes_relevo').length, 0);
  });

  it('si el aviso falla, la llegada queda marcada igual', async () => {
    // Sin respuesta preparada, la base falsa contesta con error.
    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, {
      lat: LAT,
      lng: LNG,
      comprobacion: { motivoSinComprobar: 'nadie_para_mostrar' },
    });
    assert.equal(estado, 200);
    assert.equal(cuerpo.ok, true);
    assert.equal(turnoGuardiaMarcado(), true);
  });
});

// ============================================================================
// Plan A — el código lo muestra una persona en la pantalla de su teléfono
// ============================================================================

describe('check-in — Plan A: el código lo muestra una persona', () => {
  it('el código que muestra el Cliente marca la llegada, y al Cliente no se le avisa nada', async () => {
    codigosEnPantalla = [
      { sujeto_tipo: 'cliente', sujeto_id: CLIENTE, codigo_verificador: verificadorDelCodigo('123456'), expira_en: enUnRato(1) },
    ];

    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, {
      lat: LAT,
      lng: LNG,
      comprobacion: { codigo: '123456' },
    });
    assert.equal(estado, 200);
    assert.equal(cuerpo.ok, true);
    assert.equal(cuerpo.comprobacion, 'comprobada');
    assert.equal(turnoGuardiaMarcado(), true);

    const [fila] = comprobacionesGuardadas();
    assert.equal(fila.estado, 'comprobada');
    assert.equal(fila.medio, 'codigo_cliente');
    assert.equal(fila.sujeto_tipo, 'cliente');
    assert.equal(fila.sujeto_id, CLIENTE);
    assert.ok(fila.comprobada_en, 'tiene que quedar cuándo se comprobó');
    assert.equal(fila.motivo_sin_comprobar, null);

    // Que el código lo haya mostrado ella no cambia nada: fichó la entrada, y el mensaje avisa eso.
    assert.equal(mensajeDeLlegadaArmado(), true);
  });

  it('el código que muestra el Asistente que se va marca la llegada, y al Cliente sí se le avisa', async () => {
    hayRelevo = true;
    codigosEnPantalla = [
      { sujeto_tipo: 'asistente', sujeto_id: ASISTENTE_SALIENTE, codigo_verificador: verificadorDelCodigo('654321'), expira_en: enUnRato(1) },
    ];

    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, {
      lat: LAT,
      lng: LNG,
      comprobacion: { codigo: '654321' },
    });
    assert.equal(estado, 200);
    assert.equal(cuerpo.comprobacion, 'comprobada');

    const [fila] = comprobacionesGuardadas();
    assert.equal(fila.medio, 'codigo_asistente_saliente');
    assert.equal(fila.sujeto_tipo, 'asistente');
    assert.equal(fila.sujeto_id, ASISTENTE_SALIENTE);

    // El Cliente no participó de esta comprobación: tiene que enterarse de que el turno de guardia quedó
    // cubierta y por quién.
    assert.equal(mensajeDeLlegadaArmado(), true);
  });

  it('el código vale sólo para la guardia de hoy, aunque sea el que el Cliente muestra ahora', async () => {
    turnoGuardiaActual.fecha = '2020-01-01';
    codigosEnPantalla = [
      { sujeto_tipo: 'cliente', sujeto_id: CLIENTE, codigo_verificador: verificadorDelCodigo('123456'), expira_en: enUnRato(1) },
    ];

    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, {
      lat: LAT,
      lng: LNG,
      comprobacion: { codigo: '123456' },
    });
    assert.equal(estado, 400);
    assert.equal(cuerpo.motivo, 'codigo_incorrecto');
    assert.equal(turnoGuardiaMarcado(), false);
    assert.equal(comprobacionesGuardadas().length, 0);
  });

  it('un código vencido no marca nada, aunque sea el que esa persona mostró hace un minuto', async () => {
    codigosEnPantalla = [
      { sujeto_tipo: 'cliente', sujeto_id: CLIENTE, codigo_verificador: verificadorDelCodigo('123456'), expira_en: haceUnRato(1) },
    ];

    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, {
      lat: LAT,
      lng: LNG,
      comprobacion: { codigo: '123456' },
    });
    assert.equal(estado, 400);
    assert.equal(cuerpo.motivo, 'codigo_incorrecto');
    assert.equal(turnoGuardiaMarcado(), false);
    assert.equal(comprobacionesGuardadas().length, 0);
    // No fichó: no hay nada que avisarle al Cliente.
    assert.equal(mensajeDeLlegadaArmado(), false);
  });

  it('dos teléfonos del mismo Cliente mostrando a la vez: los dos códigos marcan la llegada', async () => {
    codigosEnPantalla = [
      { sujeto_tipo: 'cliente', sujeto_id: CLIENTE, codigo_verificador: verificadorDelCodigo('111111'), expira_en: enUnRato(1) },
      { sujeto_tipo: 'cliente', sujeto_id: CLIENTE, codigo_verificador: verificadorDelCodigo('222222'), expira_en: enUnRato(1) },
    ];

    const { estado } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, {
      lat: LAT,
      lng: LNG,
      comprobacion: { codigo: '111111' },
    });
    assert.equal(estado, 200);
    assert.equal(turnoGuardiaMarcado(), true);
  });

  it('un código vigente de otra casa no marca nada: se compara sólo contra quien podría estar en ésta', async () => {
    codigosEnPantalla = [
      { sujeto_tipo: 'cliente', sujeto_id: OTRO_CLIENTE, codigo_verificador: verificadorDelCodigo('999999'), expira_en: enUnRato(1) },
    ];

    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, {
      lat: LAT,
      lng: LNG,
      comprobacion: { codigo: '999999' },
    });
    assert.equal(estado, 400);
    assert.equal(cuerpo.motivo, 'codigo_incorrecto');
    assert.equal(turnoGuardiaMarcado(), false);
  });

  it('un código equivocado no marca la llegada, y eso no traba nada: el motivo sigue disponible', async () => {
    codigosEnPantalla = [
      { sujeto_tipo: 'cliente', sujeto_id: CLIENTE, codigo_verificador: verificadorDelCodigo('123456'), expira_en: enUnRato(1) },
    ];

    const primero = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, {
      lat: LAT,
      lng: LNG,
      comprobacion: { codigo: '000000' },
    });
    assert.equal(primero.estado, 400);
    assert.equal(primero.cuerpo.motivo, 'codigo_incorrecto');
    assert.equal(turnoGuardiaMarcado(), false);

    llamadas = [];
    const segundo = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, {
      lat: LAT,
      lng: LNG,
      comprobacion: { motivoSinComprobar: 'nadie_para_mostrar' },
    });
    assert.equal(segundo.estado, 200);
    assert.equal(segundo.cuerpo.comprobacion, 'sin_comprobar');
    assert.equal(turnoGuardiaMarcado(), true);
  });
});

describe('el código que se muestra en pantalla', () => {
  it('sale de seis dígitos, con los segundos que la Prestadora configuró, y en la base queda sólo el identificador de verificación', async () => {
    respuestas.set('GET /rest/v1/configuracion_ausencia_automatica', () => [{ segundos_codigo_en_pantalla: 45 }]);

    const { estado, cuerpo } = await pedir('GET', '/codigo-de-presencia');
    assert.equal(estado, 200);
    assert.match(cuerpo.codigo, /^\d{6}$/);
    assert.equal(cuerpo.segundos, 45);
    assert.ok(new Date(cuerpo.expiraEn) > new Date(), 'el vencimiento tiene que estar adelante');

    const guardado = llamadas.find((l) => l.clave === 'POST /rest/v1/codigos_de_presencia');
    const fila = Array.isArray(guardado.cuerpo) ? guardado.cuerpo[0] : guardado.cuerpo;
    assert.equal(fila.sujeto_tipo, 'asistente');
    assert.equal(fila.sujeto_id, LEGAJO);
    assert.equal(fila.prestadora_id, PRESTADORA);
    assert.equal(fila.codigo_verificador, verificadorDelCodigo(cuerpo.codigo));
    assert.equal(JSON.stringify(fila).includes(cuerpo.codigo), false, 'el código nunca se guarda en claro');

    // Vale dos vueltas: quien lo lee justo cuando la pantalla lo cambia no lo manda vencido.
    const segundosDeValidez = (new Date(fila.expira_en) - Date.now()) / 1000;
    assert.ok(segundosDeValidez > 85 && segundosDeValidez <= 90, `vale ${segundosDeValidez} segundos`);
    // Uno por pedido: si se pisara el de la misma persona, dos teléfonos se anularían entre sí.
    assert.equal(guardado.url.includes('on_conflict'), false);
  });

  it('sin fila de configuración usa los segundos de fábrica', async () => {
    const { estado, cuerpo } = await pedir('GET', '/codigo-de-presencia');
    assert.equal(estado, 200);
    assert.equal(cuerpo.segundos, 30);
  });

  it('cada pedido escribe un código nuevo: por eso una foto de la pantalla no sirve un minuto después', async () => {
    await pedir('GET', '/codigo-de-presencia');
    await pedir('GET', '/codigo-de-presencia');
    const escrituras = llamadas.filter((l) => l.clave === 'POST /rest/v1/codigos_de_presencia');
    assert.equal(escrituras.length, 2);
  });
});

// ============================================================================
// Plan B — el Asistente pide autorización y quien coordina la da
// ============================================================================

describe('Plan B — «no puedo leer el código QR»', () => {
  it('el pedido queda esperando en el Panel, con desde dónde, cuándo y por qué se pidió, y no marca ninguna llegada', async () => {
    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/comprobacion/pedido`, {
      momento: 'checkin',
      lat: LAT,
      lng: LNG,
      motivo: 'otro',
      detalle: '  El Cliente está dormido  ',
    });
    assert.equal(estado, 200);
    assert.equal(cuerpo.estado, 'pendiente_de_autorizacion');
    assert.ok(cuerpo.pedidoEn, 'tiene que quedar cuándo se pidió');

    const [fila] = comprobacionesGuardadas();
    assert.equal(fila.estado, 'pendiente_de_autorizacion');
    assert.equal(fila.momento, 'checkin');
    assert.equal(fila.lat, LAT);
    assert.equal(fila.lng, LNG);
    assert.equal(fila.motivo_del_pedido, 'otro');
    assert.equal(fila.detalle_del_pedido, 'El Cliente está dormido');
    assert.equal(fila.autorizada_por, null);
    assert.equal(turnoGuardiaMarcado(), false);
  });

  it('un pedido sin motivo, o con uno que no es de la lista del pedido, se rechaza', async () => {
    for (const motivo of [undefined, 'sin_conexion', 'cualquiera']) {
      const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/comprobacion/pedido`, { momento: 'checkin', motivo });
      assert.equal(estado, 400, `motivo ${motivo}`);
      assert.equal(cuerpo.motivo, 'faltan_datos');
    }
    assert.equal(comprobacionesGuardadas().length, 0);
  });

  it('un momento que no es ni llegada ni salida se rechaza', async () => {
    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/comprobacion/pedido`, { momento: 'a_mitad' });
    assert.equal(estado, 400);
    assert.equal(cuerpo.motivo, 'faltan_datos');
    assert.equal(comprobacionesGuardadas().length, 0);
  });

  it('si ya está autorizada, pedir otra vez no la vuelve a poner en espera', async () => {
    comprobacionGuardada = { id: COMPROBACION, estado: 'comprobada', momento: 'checkin', medio: 'autorizacion_prestadora' };
    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/comprobacion/pedido`, { momento: 'checkin' });
    assert.equal(estado, 200);
    assert.equal(cuerpo.estado, 'comprobada');
    assert.equal(comprobacionesGuardadas().length, 0);
  });

  it('mientras espera, la pantalla pregunta cómo viene y recibe sólo el estado', async () => {
    comprobacionGuardada = { id: COMPROBACION, estado: 'pendiente_de_autorizacion', momento: 'checkin', pedido_en: haceUnRato(1) };
    const { estado, cuerpo } = await pedir('GET', `/turnos-guardia/${TURNO_GUARDIA}/comprobacion/checkin`);
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, { estado: 'pendiente_de_autorizacion' });
  });

  it('sin pedido abierto, la pantalla no ve nada y no se inventa un estado', async () => {
    const { estado, cuerpo } = await pedir('GET', `/turnos-guardia/${TURNO_GUARDIA}/comprobacion/checkin`);
    assert.equal(estado, 200);
    assert.equal(cuerpo.estado, null);
  });

  it('autorizada, la llegada se marca desde el teléfono, la autorización no se pisa y al Cliente se le avisa', async () => {
    comprobacionGuardada = {
      id: COMPROBACION,
      estado: 'comprobada',
      momento: 'checkin',
      medio: 'autorizacion_prestadora',
      autorizada_por: USUARIO,
    };

    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, {
      lat: LAT,
      lng: LNG,
      comprobacion: { autorizada: true },
    });
    assert.equal(estado, 200);
    assert.equal(cuerpo.comprobacion, 'comprobada');
    assert.equal(turnoGuardiaMarcado(), true);
    assert.equal(comprobacionesGuardadas().length, 0, 'la autorización queda como la dejó quien coordina');
    assert.equal(mensajeDeLlegadaArmado(), true);
  });

  it('el teléfono que dice «autorizada» sin que nadie haya autorizado no marca nada', async () => {
    comprobacionGuardada = { id: COMPROBACION, estado: 'pendiente_de_autorizacion', momento: 'checkin', pedido_en: haceUnRato(1) };

    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, {
      lat: LAT,
      lng: LNG,
      comprobacion: { autorizada: true },
    });
    assert.equal(estado, 400);
    assert.equal(cuerpo.motivo, 'faltan_datos');
    assert.equal(turnoGuardiaMarcado(), false);
  });

  it('si nadie autoriza, el piso sigue estando: se entra igual con el motivo', async () => {
    comprobacionGuardada = { id: COMPROBACION, estado: 'pendiente_de_autorizacion', momento: 'checkin', pedido_en: haceUnRato(5) };

    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, {
      lat: LAT,
      lng: LNG,
      comprobacion: { motivoSinComprobar: 'prestadora_no_responde' },
    });
    assert.equal(estado, 200);
    assert.equal(cuerpo.comprobacion, 'sin_comprobar');
    assert.equal(turnoGuardiaMarcado(), true);
  });

  it('una salida autorizada se cierra sin código QR', async () => {
    turnoGuardiaActual = { ...turnoGuardiaActual, estado: 'activa', checkin_at: haceUnRato(600) };
    comprobacionGuardada = {
      id: COMPROBACION,
      estado: 'comprobada',
      momento: 'checkout',
      medio: 'autorizacion_prestadora',
      autorizada_por: USUARIO,
    };

    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkout`, {
      lat: LAT,
      lng: LNG,
      comprobacion: { autorizada: true },
    });
    assert.equal(estado, 200);
    assert.equal(cuerpo.comprobacion, 'comprobada');
    assert.equal(turnoGuardiaMarcado(), true);
  });
});

// ============================================================================
// El tope de pedidos por minuto (pendiente #177)
// ============================================================================

describe('el tope de pedidos por minuto en la llegada y la salida', () => {
  it('frena la prueba de códigos de a uno, que es el camino que no lleva cuenta de intentos', async () => {
    // Se prueba contra el código que alguien muestra en la pantalla de su teléfono (Plan A), que
    // no tiene contador propio: lo único que puede frenar ahí es el tope por minuto. Si el tope
    // no estuviera, las once respuestas serían iguales y esta prueba fallaría.
    process.env.TOPE_PEDIDOS_POR_MINUTO = '3';
    codigosEnPantalla = [
      { sujeto_tipo: 'cliente', sujeto_id: CLIENTE, codigo_verificador: verificadorDelCodigo('123456'), expira_en: enUnRato(1) },
    ];

    for (let vuelta = 1; vuelta <= 3; vuelta += 1) {
      const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, {
        lat: LAT,
        lng: LNG,
        comprobacion: { codigo: '000000' },
      });
      assert.equal(estado, 400, `el intento ${vuelta} tenía que llegar a probarse`);
      assert.equal(cuerpo.motivo, 'codigo_incorrecto');
    }

    const pasado = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, {
      lat: LAT,
      lng: LNG,
      comprobacion: { codigo: '000000' },
    });
    assert.equal(pasado.estado, 429);
    assert.equal(pasado.cuerpo.motivo, 'demasiados_pedidos');
    assert.equal(turnoGuardiaMarcado(), false);

    // Y con el tope alcanzado el Asistente entra igual eligiendo un motivo: el piso no se cuenta.
    const conMotivo = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, {
      lat: LAT,
      lng: LNG,
      comprobacion: { motivoSinComprobar: 'nadie_para_mostrar' },
    });
    assert.equal(conMotivo.estado, 200);
    assert.equal(conMotivo.cuerpo.comprobacion, 'sin_comprobar');
  });

  it('también frena los pedidos de código a la Prestadora', async () => {
    process.env.TOPE_PEDIDOS_POR_MINUTO = '2';

    for (let vuelta = 1; vuelta <= 2; vuelta += 1) {
      const { estado } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/comprobacion/pedido`, {
        momento: 'checkin',
        motivo: 'nadie_para_mostrar',
      });
      assert.equal(estado, 200, `el pedido ${vuelta} tenía que pasar`);
    }

    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/comprobacion/pedido`, {
      momento: 'checkin',
      motivo: 'nadie_para_mostrar',
    });
    assert.equal(estado, 429);
    assert.equal(cuerpo.motivo, 'demasiados_pedidos');
  });
});

// ============================================================================
// La salida: lo mismo, contra el acto que cierra el turno de guardia
// ============================================================================

describe('check-out — la misma comprobación, contra el acto que cierra la guardia', () => {
  beforeEach(() => {
    // Para probar el check-out hace falta un turno de guardia ya en curso, con el Reporte Diario de su
    // única Paciente ya cargado (default de arriba).
    turnoGuardiaActual.checkin_at = '2026-09-09T11:00:00.000Z';
    turnoGuardiaActual.estado = 'activa';
  });

  // La salida no tiene piso: ni un motivo de la lista, ni uno que no está, ni el pedido viejo sin
  // nada la cierran. Si alguno de los tres cerrara, `turnoGuardiaMarcado()` daría verdadero.
  for (const [caso, comprobacion] of [
    ['con un motivo de la lista', { motivoSinComprobar: 'prestadora_no_responde' }],
    ['con un motivo que no está en la lista', { motivoSinComprobar: 'se_lo_comio_el_perro' }],
    ['sin datos de comprobación', undefined],
  ]) {
    it(`una salida ${caso} no cierra la guardia y se rechaza como salida sin comprobar`, async () => {
      const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkout`, {
        lat: LAT,
        lng: LNG,
        ...(comprobacion ? { comprobacion } : {}),
      });
      assert.equal(estado, 400);
      assert.equal(cuerpo.motivo, 'salida_sin_comprobar');
      assert.equal(turnoGuardiaMarcado(), false);
      assert.equal(comprobacionesGuardadas().length, 0);
    });
  }

  it('el teléfono que dice «autorizada» sin que nadie haya autorizado la salida no cierra nada', async () => {
    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkout`, {
      lat: LAT,
      lng: LNG,
      comprobacion: { autorizada: true },
    });
    assert.equal(estado, 400);
    assert.equal(cuerpo.motivo, 'salida_sin_comprobar');
    assert.equal(turnoGuardiaMarcado(), false);
    assert.equal(comprobacionesGuardadas().length, 0);
  });

  it('el código que muestra el Cliente cierra la guardia y queda anotado como comprobado', async () => {
    codigosEnPantalla = [
      { sujeto_tipo: 'cliente', sujeto_id: CLIENTE, codigo_verificador: verificadorDelCodigo('123456'), expira_en: enUnRato(1) },
    ];

    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkout`, {
      lat: LAT,
      lng: LNG,
      comprobacion: { codigo: '123456' },
    });
    assert.equal(estado, 200);
    assert.equal(cuerpo.comprobacion, 'comprobada');

    const [fila] = comprobacionesGuardadas();
    assert.equal(fila.momento, 'checkout');
    assert.equal(fila.medio, 'codigo_cliente');
  });

  it('un código equivocado no cierra la guardia', async () => {
    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkout`, {
      lat: LAT,
      lng: LNG,
      comprobacion: { codigo: '000000' },
    });
    assert.equal(estado, 400);
    assert.equal(cuerpo.motivo, 'codigo_incorrecto');
    assert.equal(turnoGuardiaMarcado(), false);
  });

  // El Reporte Diario no traba la salida: si está pendiente, el turno queda en «Salida sin
  // Reporte Diario» por el mismo camino.
  it('con el Reporte Diario pendiente, la salida se cierra igual y la base sabe que está pendiente', async () => {
    respuestas.set('GET /rest/v1/reportes', () => []);
    codigosEnPantalla = [
      { sujeto_tipo: 'cliente', sujeto_id: CLIENTE, codigo_verificador: verificadorDelCodigo('123456'), expira_en: enUnRato(1) },
    ];

    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkout`, {
      lat: LAT,
      lng: LNG,
      comprobacion: { codigo: '123456' },
    });
    assert.equal(estado, 200);
    assert.equal(cuerpo.ok, true);
    const [cierre] = cierres();
    assert.equal(cierre.cuerpo.p_turno_guardia, TURNO_GUARDIA);
    assert.equal(cierre.cuerpo.p_reporte_atrasado, true);
    assert.equal(cierre.cuerpo.p_motivo, null);
    // Nadie escribe el cierre en la tabla por fuera de la función.
    assert.equal(llamadas.some((l) => l.clave === 'PATCH /rest/v1/turnos_guardia'), false);
  });

  it('con el Reporte Diario presentado, la base sabe que no queda ninguno pendiente', async () => {
    codigosEnPantalla = [
      { sujeto_tipo: 'cliente', sujeto_id: CLIENTE, codigo_verificador: verificadorDelCodigo('123456'), expira_en: enUnRato(1) },
    ];
    const { estado } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkout`, {
      lat: LAT,
      lng: LNG,
      comprobacion: { codigo: '123456' },
    });
    assert.equal(estado, 200);
    assert.equal(cierres()[0].cuerpo.p_reporte_atrasado, false);
  });

  it('un turno de guardia ya cerrado contesta que la salida ya está registrada', async () => {
    turnoGuardiaActual.checkout_at = '2026-09-09T19:00:00.000Z';
    turnoGuardiaActual.estado = 'completada';
    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkout`, {
      lat: LAT,
      lng: LNG,
      comprobacion: { codigo: '123456' },
    });
    assert.equal(estado, 200);
    assert.equal(cuerpo.yaRegistrado, true);
    assert.equal(cierres().length, 0);
  });
});

describe('el código vale para el turno de guardia del día de la Prestadora, no del reloj del servidor', () => {
  // A las 20 en hora universal del 1 de marzo, en Kiritimati ya es 2 de marzo a las 10.
  beforeEach(() => {
    mock.timers.enable({ apis: ['Date'], now: new Date('2026-03-01T20:00:00Z') });
    respuestas.set('GET /rest/v1/prestadoras', () => [{ zona_horaria: 'Pacific/Kiritimati' }]);
    codigosEnPantalla = [
      { sujeto_tipo: 'cliente', sujeto_id: CLIENTE, codigo_verificador: verificadorDelCodigo('123456'), expira_en: enUnRato(1) },
    ];
  });
  afterEach(() => mock.timers.reset());

  it('el código vale para el turno de guardia de hoy en la Prestadora, y la zona se lee con la sesión', async () => {
    turnoGuardiaActual = { ...turnoGuardiaActual, fecha: '2026-03-02' };
    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, {
      lat: LAT, lng: LNG, comprobacion: { codigo: '123456' },
    });
    assert.equal(estado, 200);
    assert.equal(cuerpo.comprobacion, 'comprobada');
    const zona = llamadas.find((l) => l.clave === 'GET /rest/v1/prestadoras');
    assert.equal(zona.credencial, sesionDePrueba(USUARIO), 'la zona se leyó con otra conexión');
  });

  it('el turno de guardia de ayer en la Prestadora no acepta el código', async () => {
    turnoGuardiaActual = { ...turnoGuardiaActual, fecha: '2026-03-01' };
    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, {
      lat: LAT, lng: LNG, comprobacion: { codigo: '123456' },
    });
    assert.notEqual(estado, 200);
    assert.equal(cuerpo.motivo, 'codigo_incorrecto');
    assert.equal(turnoGuardiaMarcado(), false);
  });

  it('sin la zona de la Prestadora no marca la llegada con código y avisa', async () => {
    turnoGuardiaActual = { ...turnoGuardiaActual, fecha: '2026-03-02' };
    respuestas.set('GET /rest/v1/prestadoras', () => [{ zona_horaria: null }]);
    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, {
      lat: LAT, lng: LNG, comprobacion: { codigo: '123456' },
    });
    assert.equal(estado, 500);
    assert.equal(cuerpo.error, 'falla_del_sistema');
    assert.equal(turnoGuardiaMarcado(), false);
  });
});

describe('las funciones que CeltaTech no le dejó encendidas a la Prestadora', () => {
  const apagar = (...funciones) => respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => ({
    ...funcionesEncendidas(),
    ...Object.fromEntries(funciones.map((f) => [claveDeFuncion(f), false])),
  }));

  it('sin la prestación directa, el check-in contesta que la función no está contratada y no marca nada', async () => {
    apagar('directa.habilitado');
    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, {
      lat: LAT, lng: LNG, comprobacion: { motivoSinComprobar: 'otro' },
    });
    assert.equal(estado, 403);
    assert.equal(cuerpo.motivo, 'funcion_no_contratada');
    assert.equal(turnoGuardiaMarcado(), false);
  });

  it('si la lectura de las funciones falla, se niega todo', async () => {
    respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => []);
    const { estado, cuerpo } = await pedir('GET', '/turnos-guardia');
    assert.equal(estado, 403);
    assert.equal(cuerpo.motivo, 'funcion_no_contratada');
  });

  for (const [funcion, metodo, ruta] of [
    ['contenidos.habilitado', 'GET', '/contenidos'],
    ['calificaciones.habilitado', 'GET', '/calificaciones'],
    ['directa.ausencias', 'GET', '/coberturas'],
    ['directa.relevo_automatico', 'GET', '/consultas-de-relevo'],
  ]) {
    it(`sin «${funcion}», ${metodo} ${ruta} contesta que la función no está contratada`, async () => {
      apagar(funcion);
      const { estado, cuerpo } = await pedir(metodo, ruta);
      assert.equal(estado, 403);
      assert.equal(cuerpo.motivo, 'funcion_no_contratada');
    });
  }
});

// ============================================================================
// El titular que llega tarde, con el turno de guardia ya dado a un reemplazo
// ============================================================================

describe('check-in del titular cuyo turno de guardia se le dio a un reemplazo', () => {
  const INCIDENTE = '44444444-4444-4444-8444-444444444444';
  const REEMPLAZO = '55555555-5555-4555-8555-555555555555';
  let devuelto;
  let resultadoDeLaBase;

  beforeEach(() => {
    devuelto = false;
    resultadoDeLaBase = 'turno_devuelto';
    // Con la sesión del titular el turno de guardia ya no es suyo: es del reemplazo, hasta que la
    // base se lo devuelve.
    respuestas.set('GET /rest/v1/turnos_guardia', ({ url }) => {
      const delTitular = url.includes(`asistente_id=eq.${LEGAJO}`);
      if (delTitular && !devuelto) return [];
      return [{ ...turnoGuardiaActual, asistente_id: devuelto ? LEGAJO : REEMPLAZO }];
    });
    respuestas.set('GET /rest/v1/incidentes_relevo', () => [{
      id: INCIDENTE,
      turno_guardia_entrante_id: TURNO_GUARDIA,
      elegido_asistente_id: REEMPLAZO,
      titular_llego_at: null,
      titular_decision: null,
      resuelto_at: haceUnRato(20),
      iniciado_at: haceUnRato(40),
    }]);
    respuestas.set('POST /rest/v1/rpc/el_titular_llega_al_turno_reasignado', () => {
      if (resultadoDeLaBase === 'turno_devuelto') devuelto = true;
      return resultadoDeLaBase;
    });
  });

  const llegadas = () => llamadas.filter((l) => l.clave === 'POST /rest/v1/rpc/el_titular_llega_al_turno_reasignado');

  it('la base decide con la sesión del titular, y si le devuelve el turno de guardia sigue normal', async () => {
    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, { lat: LAT, lng: LNG });
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, { ok: true, resultadoTitular: 'turno_devuelto' });
    const [llegada] = llegadas();
    assert.deepEqual(llegada.cuerpo, { p_turno: TURNO_GUARDIA, p_lat: LAT, p_lng: LNG });
    // La llegada la marca la base: la ruta no escribe el check-in por su cuenta. Lo único que
    // anota es que el Cliente ya recibió el mensaje de llegada.
    const escrituras = llamadas.filter((l) => l.clave === 'PATCH /rest/v1/turnos_guardia');
    assert.ok(escrituras.every((l) => !('checkin_at' in (l.cuerpo ?? {}))));
    assert.equal(mensajeDeLlegadaArmado(), true);
  });

  for (const resultado of ['reemplazo_ya_llego', 'decide_el_coordinador']) {
    it(`con «${resultado}» contesta sin marcar la llegada como suya`, async () => {
      resultadoDeLaBase = resultado;
      const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, { lat: LAT, lng: LNG });
      assert.equal(estado, 200);
      assert.deepEqual(cuerpo, { ok: false, resultadoTitular: resultado });
      assert.equal(llegadas().length, 1);
    });
  }

  it('sin pedido de relevo que lo nombre como titular, sigue siendo un turno de guardia ajeno', async () => {
    respuestas.set('GET /rest/v1/incidentes_relevo', () => []);
    const { estado } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, { lat: LAT, lng: LNG });
    assert.equal(estado, 404);
    assert.equal(llegadas().length, 0);
  });

  it('el error de la base sale como motivo, nunca crudo', async () => {
    respuestas.set('POST /rest/v1/rpc/el_titular_llega_al_turno_reasignado', undefined);
    const { estado, cuerpo } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, { lat: LAT, lng: LNG });
    assert.ok(estado >= 400);
    assert.ok(!JSON.stringify(cuerpo).includes('la prueba no preparó'));
  });
});

describe('una falla de la base no se confunde con que el dato no existe', () => {
  const REPORTE = `/turnos-guardia/${TURNO_GUARDIA}/reporte/confirmar`;
  let registro;

  beforeEach(() => {
    registro = [];
    mock.method(console, 'error', (...partes) => registro.push(partes.join(' ')));
    turnoGuardiaActual.checkin_at = '2026-09-09T11:00:00.000Z';
    turnoGuardiaActual.estado = 'activa';
    respuestas.set('GET /rest/v1/reportes', () => []);
    respuestas.set('POST /rest/v1/reportes', () => [{ id: 'reporte-nuevo' }]);
  });
  afterEach(() => mock.restoreAll());

  const escribio = (tabla) => llamadas.some((l) => l.clave === `POST /rest/v1/${tabla}`);
  async function quedoRegistrado(texto) {
    for (let i = 0; i < 100; i += 1) {
      if (registro.some((r) => r.includes(texto))) return true;
      await new Promise((listo) => setTimeout(listo, 10));
    }
    return false;
  }

  it('el turno de guardia que no se puede leer no se contesta como inexistente', async () => {
    respuestas.set('GET /rest/v1/turnos_guardia', undefined);
    const { estado } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/descanso/terminar`);
    assert.equal(estado, 500);
  });

  it('el descanso abierto que no se puede leer no se contesta como que no hay ninguno', async () => {
    const { estado } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/descanso/terminar`);
    assert.ok(llamadas.some((l) => l.clave === 'GET /rest/v1/descansos_turno_guardia'));
    assert.equal(estado, 500);
  });

  it('la salida con el Paciente que no se puede leer no se contesta como que no hay ninguna', async () => {
    const { estado } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/salida-con-el-paciente/terminar`);
    assert.ok(llamadas.some((l) => l.clave === 'GET /rest/v1/salidas_con_el_paciente'));
    assert.equal(estado, 500);
  });

  it('el Reporte no se guarda sin los signos vitales que se cargaron', async () => {
    const normal = respuestas.get('GET /rest/v1/asistentes');
    respuestas.set('GET /rest/v1/asistentes', (pedido) => {
      const select = new URL(pedido.url, 'http://interno').searchParams.get('select');
      return select === 'tipo_asistente_id' ? undefined : normal(pedido);
    });
    const { estado } = await pedir('POST', REPORTE, { signosVitales: { temperatura: 36.5 } });
    assert.equal(estado, 500);
    assert.equal(escribio('reportes'), false);
  });

  it('con el Reporte guardado, no saber a quién avisarle queda en el registro y se contesta bien', async () => {
    respuestas.set('GET /rest/v1/pacientes', undefined);
    const { estado } = await pedir('POST', REPORTE, { estadoAnimo: 'tranquilo' });
    assert.equal(estado, 200);
    assert.ok(await quedoRegistrado('a quién avisarle del reporte'));
  });

  // Cada pedido se hace primero con la base entera y después con una sola lectura caída: así se
  // comprueba esa lectura y ninguna otra.
  function hacerFallar(clave, columnas) {
    const normal = respuestas.get(clave);
    respuestas.set(clave, (pedido) => {
      const select = new URL(pedido.url, 'http://interno').searchParams.get('select') ?? '';
      if (select.startsWith(columnas)) return undefined;
      return typeof normal === 'function' ? normal(pedido) : normal;
    });
  }
  function prepararVacias(tablas) {
    for (const tabla of tablas) {
      if (!respuestas.has(`GET /rest/v1/${tabla}`)) respuestas.set(`GET /rest/v1/${tabla}`, () => []);
    }
    respuestas.set('POST /rest/v1/rpc/alcanza_la_informacion_de_salud_la_sesion', () => false);
    respuestas.set('POST /rest/v1/rpc/contactos_de_emergencia_del_cliente', () => []);
    respuestas.set('POST /rest/v1/consultas_a_hce', () => []);
  }

  for (const [tabla, columnas] of [['asistentes', 'id,nombre'], ['certificados', ''], ['prestadoras', 'dias_aviso']]) {
    it(`el perfil con la base caída en ${tabla} contesta la falla`, async () => {
      prepararVacias(['certificados', 'asistente_lugares', 'opciones_de_lista']);
      assert.equal((await pedir('GET', '/perfil')).estado, 200, registro.join('\n'));
      hacerFallar(`GET /rest/v1/${tabla}`, columnas);
      assert.equal((await pedir('GET', '/perfil')).estado, 500);
    });
  }

  for (const [tabla, columnas] of [
    ['turnos_guardia', ''],
    ['asistentes', 'tipo_asistente_id'],
    ['descansos_turno_guardia', ''],
    ['salidas_con_el_paciente', ''],
  ]) {
    it(`el turno de guardia con la base caída en ${tabla} contesta la falla`, async () => {
      prepararVacias(['descansos_turno_guardia', 'salidas_con_el_paciente', 'autorizaciones_monitoreo_paciente', 'extensiones_de_turno_guardia', 'opciones_de_lista']);
      assert.equal((await pedir('GET', `/turnos-guardia/${TURNO_GUARDIA}`)).estado, 200, registro.join('\n'));
      hacerFallar(`GET /rest/v1/${tabla}`, columnas);
      assert.equal((await pedir('GET', `/turnos-guardia/${TURNO_GUARDIA}`)).estado, 500);
    });
  }

  it('sin poder leer la tolerancia de la Prestadora no se marca la llegada con una distinta', async () => {
    turnoGuardiaActual.checkin_at = null;
    turnoGuardiaActual.estado = 'programada';
    respuestas.set('GET /rest/v1/configuracion_ausencia_automatica', undefined);
    const { estado } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, { lat: LAT, lng: LNG });
    assert.equal(estado, 500);
    assert.ok(!llamadas.some((l) => l.clave === 'PATCH /rest/v1/turnos_guardia'));
  });

  it('la constancia del aviso de llegada que no se puede guardar queda en el registro', async () => {
    turnoGuardiaActual.checkin_at = null;
    turnoGuardiaActual.estado = 'programada';
    respuestas.set('PATCH /rest/v1/turnos_guardia', ({ cuerpo }) =>
      ('push_llegada_enviado_at' in cuerpo ? undefined : [{ id: TURNO_GUARDIA }]));
    const { estado } = await pedir('POST', `/turnos-guardia/${TURNO_GUARDIA}/checkin`, { lat: LAT, lng: LNG });
    assert.equal(estado, 200);
    assert.ok(await quedoRegistrado('anotando el aviso de llegada'));
  });

  it('la calificación que no se puede leer no se contesta como inexistente', async () => {
    respuestas.set('GET /rest/v1/calificaciones_asistente', undefined);
    const { estado } = await pedir('PATCH', '/calificaciones/calificacion-1/descargo', { descargo: 'Texto inventado' });
    assert.equal(estado, 500);
  });

  // El nombre del Cliente sale de su cuenta. Sin poder leerla, la conversación no se entrega con el
  // nombre vacío ni se da por leída.
  for (const ruta of ['/intermediacion/conversaciones', '/intermediacion/conversaciones/conversacion-1']) {
    it(`${ruta} con la cuenta del Cliente sin poder leerse contesta la falla general`, async () => {
      respuestas.set('GET /rest/v1/prestadora_modalidades', () => [{ modalidad: 'intermediacion' }]);
      respuestas.set('GET /rest/v1/conversaciones_intermediacion', () => [{
        id: 'conversacion-1', prestadora_id: PRESTADORA, cliente_id: CLIENTE, asistente_id: LEGAJO,
      }]);
      respuestas.set('GET /rest/v1/mensajes_intermediacion', () => []);
      respuestas.set('PATCH /rest/v1/mensajes_intermediacion', () => []);
      respuestas.set('GET /rest/v1/clientes', () => [{ id: CLIENTE, usuarios: { nombre: 'Cliente de prueba' } }]);
      assert.equal((await pedir('GET', ruta)).estado, 200, registro.join('\n'));

      llamadas = [];
      respuestas.set('GET /rest/v1/clientes', undefined);
      const { estado, cuerpo } = await pedir('GET', ruta);
      assert.equal(estado, 500);
      assert.deepEqual(cuerpo, { error: 'falla_del_sistema' });
      assert.ok(!llamadas.some((l) => l.clave === 'PATCH /rest/v1/mensajes_intermediacion'));
    });
  }

  it('las palabras de alerta que no se pueden leer quedan en el registro', async () => {
    const { estado } = await pedir('POST', REPORTE, { textoLibre: 'Texto inventado' });
    assert.equal(estado, 200);
    assert.ok(await quedoRegistrado('configuracion_alertas_ia'));
  });
});

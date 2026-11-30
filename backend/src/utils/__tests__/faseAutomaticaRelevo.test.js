/**
 * La fase automática de la escalada de relevo: a quién sale a buscar y a quién no.
 *
 *   npm test --prefix backend
 *
 * POR QUÉ EXISTE ESTA PRUEBA. Hasta acá la fase automática no buscaba a nadie: le avisaba a quien
 * coordina que tendría que haber arrancado. Ahora sale a preguntar quién cubre, y eso son mensajes
 * que le llegan a gente real. Lo que se mira acá es justamente lo que no se puede ver desde
 * afuera: a quiénes se les escribió, en qué orden, y a quiénes no.
 *
 * Nadie recibe el push en esta prueba —no hay claves VAPID cargadas—, así que todos los mensajes
 * caen al canal de respaldo. Eso es a propósito: es el camino que deja ver el destinatario.
 */
import { strict as assert } from 'node:assert';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { respuestaDeSecretosDePrueba } from '../../__tests__/secretosDeTercerosDePrueba.js';

const PRESTADORA = '11111111-1111-1111-1111-111111111111';
const PLANTILLA = '22222222-2222-2222-2222-222222222222';
const TURNO_GUARDIA = '33333333-3333-3333-3333-333333333333';
const AUSENTE = 'aaaaaaaa-0000-0000-0000-000000000001';
const SUPLENTE_LIBRE = 'aaaaaaaa-0000-0000-0000-000000000002';
const SUPLENTE_OCUPADO = 'aaaaaaaa-0000-0000-0000-000000000003';
const FRANQUERO = 'aaaaaaaa-0000-0000-0000-000000000004';

const TELEFONOS = {
  [AUSENTE]: '+5491100000001',
  [SUPLENTE_LIBRE]: '+5491100000002',
  [SUPLENTE_OCUPADO]: '+5491100000003',
  [FRANQUERO]: '+5491100000004',
};

const INCIDENTE = { id: '44444444-4444-4444-4444-444444444444', turno_guardia_entrante_id: TURNO_GUARDIA, nivel_actual: 1 };

/** El turno de guardia que quedó sin nadie: de 22:00 a 06:00, la que cruza la medianoche. */
const TURNO_GUARDIA_ENTRANTE = {
  id: TURNO_GUARDIA,
  asistente_id: AUSENTE,
  fecha: '2026-09-15',
  hora_inicio: '22:00',
  hora_fin: '06:00',
};

const respuestas = new Map();
let consultas = [];
/** Lo que se pidió anotar en `consultas_de_relevo`, tal como llegó. */
let anotadas = [];
/** Quiénes figuran hoy como Padrón activo de la Prestadora. */
let padronActivo = [];
/** Quiénes movieron su interruptor a "no disponible" desde su aplicación. */
let noDisponibles = new Set();
/** Quiénes tienen la cuenta desactivada desde su Legajo. */
let desactivados = new Set();
/** A quiénes ya se les preguntó por este pedido, el Coordinador o una vuelta anterior. */
let yaConsultados = [];

const baseFalsa = createServer((req, res) => {
  let cuerpo = '';
  req.on('data', (parte) => (cuerpo += parte));
  req.on('end', () => {
    const direccion = new URL(req.url, 'http://interno');
    const clave = `${req.method} ${direccion.pathname}`;
    consultas.push(clave);
    if (clave === 'POST /rest/v1/consultas_de_relevo') {
      anotadas.push({ fila: JSON.parse(cuerpo), conflicto: direccion.searchParams.get('on_conflict'), preferencia: req.headers.prefer });
    }

    const preparada = respuestas.get(clave);
    const valor = typeof preparada === 'function' ? preparada(direccion.searchParams, cuerpo ? JSON.parse(cuerpo) : null) : preparada;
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
// Sin claves de push nadie recibe el mensaje al celular y todos caen al canal de respaldo, que es
// el que deja ver a qué número salió cada mensaje.
delete process.env.VAPID_PUBLIC_KEY;
delete process.env.VAPID_PRIVATE_KEY;

const fetchDeVerdad = globalThis.fetch;
let pedidosAMeta = [];
globalThis.fetch = async (url, opciones) => {
  const direccion = String(url);
  if (!direccion.startsWith('https://graph.facebook.com/')) return fetchDeVerdad(url, opciones);
  pedidosAMeta.push(opciones?.body ? JSON.parse(opciones.body) : null);
  return new Response(JSON.stringify({ messages: [{ id: 'wamid.de-mentira' }] }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};

const { adentro } = await import('../../__tests__/adentroDeUnaPrestadora.js');
const fase = await import('../faseAutomaticaRelevo.js');
const correrFaseAutomatica = adentro(fase.correrFaseAutomatica);
const { aQuienesSeLesEscribe } = fase;

after(() => {
  globalThis.fetch = fetchDeVerdad;
  baseFalsa.close();
});

/** El identificador que viaja en un `?columna=eq.<valor>` de PostgREST. */
function valorDe(busqueda, columna) {
  return (busqueda.get(columna) ?? '').replace(/^eq\./, '');
}

beforeEach(() => {
  pedidosAMeta = [];
  consultas = [];
  anotadas = [];
  respuestas.clear();
  // Como la base: la fila se anota y vuelve con su identificador, salvo que esa persona ya tuviera
  // una consulta por este pedido.
  respuestas.set('POST /rest/v1/consultas_de_relevo', (_busqueda, fila) =>
    yaConsultados.includes(fila.asistente_id) ? [] : [{ id: fila.id }],
  );
  respuestas.set('GET /rest/v1/consultas_de_relevo', () => yaConsultados.map((asistente_id) => ({ asistente_id })));
  respuestas.set('PATCH /rest/v1/consultas_de_relevo', () => []);
  yaConsultados = [];
  respuestas.set('GET /rest/v1/configuracion_escalada_coordinador', () => [{ relevo_confirmado_at: null }]);

  respuestas.set('GET /rest/v1/configuracion_escalada_relevo', () => [
    { orden_prioridad: ['suplente', 'franquero'], plantilla_mensaje: 'Necesitamos quien cubra esta noche.' },
  ]);
  respuestas.set('GET /rest/v1/turnos_guardia', (busqueda) =>
    busqueda.has('id')
      ? [TURNO_GUARDIA_ENTRANTE]
      : [
          TURNO_GUARDIA_ENTRANTE,
          // De 18:00 a 02:00: empieza antes que la entrante y sigue corriendo después de la
          // medianoche, así que a las 22:00 esta persona ya está trabajando.
          { id: 'otra', asistente_id: SUPLENTE_OCUPADO, fecha: '2026-09-15', hora_inicio: '18:00', hora_fin: '02:00' },
        ],
  );
  padronActivo = [AUSENTE, SUPLENTE_LIBRE, SUPLENTE_OCUPADO, FRANQUERO];
  noDisponibles = new Set();
  desactivados = new Set();
  // La base falsa filtra de verdad por `disponible`: si alguien sacara ese filtro
  // de la consulta, acá volverían todos y la prueba lo vería.
  respuestas.set('GET /rest/v1/asistentes', (busqueda) =>
    busqueda.has('estado')
      ? padronActivo
          .filter((id) => busqueda.get('disponible') !== 'eq.true' || !noDisponibles.has(id))
          .filter((id) => busqueda.get('cuenta_desactivada') !== 'eq.false' || !desactivados.has(id))
          .map((id) => ({ id }))
      : [{ telefono: TELEFONOS[valorDe(busqueda, 'id')] ?? null }],
  );
  respuestas.set('GET /rest/v1/personal_emergencia', () => [
    {
      asistente_id: FRANQUERO,
      tipo: 'franquero',
      asistentes: {
        estado: 'activo',
        disponible: !noDisponibles.has(FRANQUERO),
        cuenta_desactivada: desactivados.has(FRANQUERO),
      },
    },
  ]);
  respuestas.set('GET /rest/v1/configuracion_notificaciones', () => [
    { emails: [], activo: true, whatsapp_activo: true, notificar_cliente: false, plantilla_whatsapp_id: PLANTILLA },
  ]);
  respuestas.set('GET /rest/v1/configuracion_whatsapp_prestadora', () => [
    { activo: true, phone_number_id: '200000000000002', waba_id: '100000000000001' },
  ]);
  respuestas.set('GET /rest/v1/secretos_de_terceros', respuestaDeSecretosDePrueba(PRESTADORA, { whatsapp_access_token: 'token-de-mentira' }));
  respuestas.set('GET /rest/v1/plantillas_whatsapp', () => [
    {
      id: PLANTILLA,
      prestadora_id: PRESTADORA,
      nombre_interno: 'Convocatoria de relevo',
      idioma: 'es-AR',
      cuerpo_texto: '{{1}}: {{2}}',
      estado: 'aprobada',
    },
  ]);
  respuestas.set('GET /rest/v1/push_subscriptions', () => []);
});

const correr = () => correrFaseAutomatica({ incidente: INCIDENTE, prestadoraId: PRESTADORA, idioma: 'es-AR' });

describe('a quiénes sale a buscar la fase automática', () => {
  it('le escribe al suplente libre y al franquero, y no al que faltó', async () => {
    const hecho = await correr();

    const destinos = pedidosAMeta.map((p) => p.to);
    assert.deepEqual(destinos, [TELEFONOS[SUPLENTE_LIBRE], TELEFONOS[FRANQUERO]]);
    assert.equal(hecho.contactados, 2);
  });

  it('no le escribe a quien está adentro de una guardia que se pisa', async () => {
    await correr();

    assert.ok(!pedidosAMeta.map((p) => p.to).includes(TELEFONOS[SUPLENTE_OCUPADO]));
  });

  it('tampoco a quien sigue adentro de la guardia de anoche', async () => {
    // La que quedó sin nadie empieza a las 06:00 de la mañana. Quien entró ayer a las 22:00 sale
    // recién a las 08:00: buscando sólo por la fecha de hoy, aparecería libre.
    const temprana = { ...TURNO_GUARDIA_ENTRANTE, fecha: '2026-09-16', hora_inicio: '06:00', hora_fin: '14:00' };
    respuestas.set('GET /rest/v1/turnos_guardia', (busqueda) =>
      busqueda.has('id')
        ? [temprana]
        : [
            temprana,
            { id: 'anoche', asistente_id: SUPLENTE_OCUPADO, fecha: '2026-09-15', hora_inicio: '22:00', hora_fin: '08:00' },
          ],
    );

    await correr();

    assert.deepEqual(pedidosAMeta.map((p) => p.to), [TELEFONOS[SUPLENTE_LIBRE], TELEFONOS[FRANQUERO]]);
  });

  // El interruptor de disponibilidad lo mueve el propio Asistente
  // (`asistentes.disponible`). Acá se respeta sin preguntar, y esa es la diferencia
  // con el panel de cobertura: allá la lista la lee una persona, que puede llamarlo igual porque
  // sabe algo que el sistema no sabe; acá no hay nadie leyendo, sale un mensaje solo.
  it('no le escribe a quien se puso como no disponible', async () => {
    noDisponibles.add(SUPLENTE_LIBRE);

    await correr();

    assert.ok(!pedidosAMeta.map((p) => p.to).includes(TELEFONOS[SUPLENTE_LIBRE]));
    assert.deepEqual(pedidosAMeta.map((p) => p.to), [TELEFONOS[FRANQUERO]]);
  });

  it('y estar anotado en el roster de emergencia no lo hace una excepción', async () => {
    noDisponibles.add(FRANQUERO);

    await correr();

    assert.deepEqual(pedidosAMeta.map((p) => p.to), [TELEFONOS[SUPLENTE_LIBRE]]);
  });

  // Una cuenta desactivada no entra y no se le asigna nada: tampoco se la sale a buscar.
  it('no le escribe al suplente con la cuenta desactivada', async () => {
    desactivados.add(SUPLENTE_LIBRE);

    await correr();

    assert.deepEqual(pedidosAMeta.map((p) => p.to), [TELEFONOS[FRANQUERO]]);
  });

  it('ni al del roster de emergencia con la cuenta desactivada', async () => {
    padronActivo = [AUSENTE, SUPLENTE_LIBRE, SUPLENTE_OCUPADO];
    desactivados.add(FRANQUERO);

    await correr();

    assert.deepEqual(pedidosAMeta.map((p) => p.to), [TELEFONOS[SUPLENTE_LIBRE]]);
  });

  it('el orden que escribió la Prestadora es el orden en que salen los mensajes', async () => {
    respuestas.set('GET /rest/v1/configuracion_escalada_relevo', () => [
      { orden_prioridad: ['franquero', 'suplente'], plantilla_mensaje: 'Necesitamos quien cubra esta noche.' },
    ]);

    await correr();

    assert.deepEqual(pedidosAMeta.map((p) => p.to), [TELEFONOS[FRANQUERO], TELEFONOS[SUPLENTE_LIBRE]]);
  });

  it('el mensaje que sale es el que escribió la Prestadora, sin retoques', async () => {
    await correr();

    const valores = pedidosAMeta[0].template.components[0].parameters.map((p) => p.text);
    assert.equal(valores[1], 'Necesitamos quien cubra esta noche.');
  });

  it('sin nivel de escalada configurado no se contacta a nadie, y se dice por qué', async () => {
    respuestas.set('GET /rest/v1/configuracion_escalada_relevo', () => []);

    const hecho = await correr();

    assert.equal(pedidosAMeta.length, 0);
    assert.equal(hecho.sinNivel, true);
    // Ni siquiera se le pregunta a la base quién está disponible: sin orden cargado no hay a quién
    // escribirle, y esas consultas serían por nada.
    assert.ok(!consultas.includes('GET /rest/v1/personal_emergencia'));
  });

  it('sin orden de prioridad cargado tampoco, y se dice por qué', async () => {
    respuestas.set('GET /rest/v1/configuracion_escalada_relevo', () => [
      { orden_prioridad: [], plantilla_mensaje: 'Necesitamos quien cubra esta noche.' },
    ]);

    const hecho = await correr();

    assert.equal(pedidosAMeta.length, 0);
    assert.equal(hecho.sinOrden, true);
  });

  it('al familiar no le escribe el sistema: ese escalón queda en manos de quien coordina', async () => {
    respuestas.set('GET /rest/v1/configuracion_escalada_relevo', () => [
      { orden_prioridad: ['familiar'], plantilla_mensaje: 'Necesitamos quien cubra esta noche.' },
    ]);

    const hecho = await correr();

    assert.equal(pedidosAMeta.length, 0);
    assert.equal(hecho.quedaElFamiliar, true);
    assert.equal(hecho.sinOrden, false);
  });

  it('quien se fue de la Prestadora no es un candidato, aunque siga anotado en el roster', async () => {
    // El roster de emergencia no se limpia cuando alguien se va: el renglón sigue ahí, con el
    // Asistente dado de baja. Ese no es un candidato peor puesto; no es un candidato.
    respuestas.set('GET /rest/v1/personal_emergencia', () => [
      { asistente_id: FRANQUERO, tipo: 'franquero', asistentes: { estado: 'baja' } },
    ]);
    padronActivo = padronActivo.filter((id) => id !== FRANQUERO);

    const hecho = await correr();

    assert.deepEqual(pedidosAMeta.map((p) => p.to), [TELEFONOS[SUPLENTE_LIBRE]]);
    assert.equal(hecho.contactados, 1);
  });
});

describe('a quién se le preguntó queda anotado', () => {
  it('una consulta por cada persona a la que le llegó el mensaje, con el rol que la nombró primero', async () => {
    // El franquero también está libre en el Padrón: queda con el rol que la Prestadora puso antes.
    respuestas.set('GET /rest/v1/configuracion_escalada_relevo', () => [
      { orden_prioridad: ['franquero', 'suplente'], plantilla_mensaje: 'Necesitamos quien cubra esta noche.' },
    ]);

    await correr();

    assert.deepEqual(
      anotadas.map(({ fila: { id, ...resto } }) => resto),
      [
        { prestadora_id: PRESTADORA, incidente_id: INCIDENTE.id, asistente_id: FRANQUERO, rol: 'franquero', origen: 'automatica' },
        { prestadora_id: PRESTADORA, incidente_id: INCIDENTE.id, asistente_id: SUPLENTE_LIBRE, rol: 'suplente', origen: 'automatica' },
      ],
    );
    // Cada consulta lleva su identificador desde antes de escribirle, para que el aviso la abra.
    for (const { fila } of anotadas) assert.match(fila.id, /^[0-9a-f-]{36}$/);
  });

  it('si se le vuelve a escribir en otro nivel, no se duplica', async () => {
    await correr();

    for (const { conflicto, preferencia } of anotadas) {
      assert.equal(conflicto, 'incidente_id,asistente_id');
      assert.match(preferencia, /resolution=ignore-duplicates/);
    }
  });

  it('a quien no se pudo contactar le queda la consulta con el plazo vencido, y no cuenta como contactado', async () => {
    delete TELEFONOS[FRANQUERO];
    let hecho;
    try {
      hecho = await correr();
    } finally {
      TELEFONOS[FRANQUERO] = '+5491100000004';
    }

    assert.deepEqual(anotadas.map((a) => a.fila.asistente_id), [SUPLENTE_LIBRE, FRANQUERO]);
    assert.equal(consultas.filter((c) => c === 'PATCH /rest/v1/consultas_de_relevo').length, 1);
    assert.equal(hecho.contactados, 1);
  });

  it('si no se puede anotar a uno, no se le escribe, y el mensaje al siguiente sale igual', async () => {
    respuestas.set('POST /rest/v1/consultas_de_relevo', (_busqueda, fila) =>
      fila.asistente_id === SUPLENTE_LIBRE ? undefined : [{ id: fila.id }],
    );

    const hecho = await correr();

    assert.deepEqual(pedidosAMeta.map((p) => p.to), [TELEFONOS[FRANQUERO]]);
    assert.equal(hecho.contactados, 1);
  });

  it('a quien ya fue consultado por este pedido no se le vuelve a preguntar', async () => {
    yaConsultados = [SUPLENTE_LIBRE];

    const hecho = await correr();

    assert.deepEqual(pedidosAMeta.map((p) => p.to), [TELEFONOS[FRANQUERO]]);
    assert.deepEqual(anotadas.map((a) => a.fila.asistente_id), [FRANQUERO]);
    assert.equal(hecho.contactados, 1);
  });

  it('si otra revisión lo anotó antes, tampoco se le escribe dos veces', async () => {
    // La lectura no lo ve, pero al anotarlo la base contesta que ya estaba.
    respuestas.set('POST /rest/v1/consultas_de_relevo', (_busqueda, fila) =>
      fila.asistente_id === SUPLENTE_LIBRE ? [] : [{ id: fila.id }],
    );

    await correr();

    assert.deepEqual(pedidosAMeta.map((p) => p.to), [TELEFONOS[FRANQUERO]]);
  });
});

describe('con la convocatoria de relevos confirmada', () => {
  it('la fase automática no le escribe a nadie: pregunta la convocatoria', async () => {
    respuestas.set('GET /rest/v1/configuracion_escalada_coordinador', () => [{ relevo_confirmado_at: '2026-09-01T00:00:00Z' }]);

    const hecho = await correr();

    assert.equal(pedidosAMeta.length, 0);
    assert.equal(anotadas.length, 0);
    assert.equal(hecho.gobiernaLaConvocatoria, true);
    assert.equal(hecho.contactados, 0);
  });
});

describe('la lista de a quiénes se les escribe', () => {
  it('respeta el orden de los roles y no le escribe dos veces a la misma persona', () => {
    const porRol = new Map([
      ['suplente', ['ana', 'luis']],
      ['franquero', ['luis', 'marta']],
    ]);

    assert.deepEqual(aQuienesSeLesEscribe(['franquero', 'suplente'], porRol), [
      { asistenteId: 'luis', rol: 'franquero' },
      { asistenteId: 'marta', rol: 'franquero' },
      { asistenteId: 'ana', rol: 'suplente' },
    ]);
  });

  it('un rol que la Prestadora no cargó no agrega a nadie', () => {
    assert.deepEqual(aQuienesSeLesEscribe(['emergencia'], new Map([['suplente', ['ana']]])), []);
  });
});

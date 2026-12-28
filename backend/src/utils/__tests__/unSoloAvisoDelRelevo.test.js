process.env.TZ = 'UTC';

/**
 * Que la revisión de avisos al Coordinador no salga a buscar quién cubre un relevo.
 *
 *   npm test --prefix backend
 *
 * POR QUÉ EXISTE ESTA PRUEBA. Quien sale a buscar quién cubre un relevo es sólo la convocatoria de
 * relevos (`utils/convocatoriaDeRelevo.js`), y es ella la que le avisa a quien coordina cuando
 * alguien dice que sí y cuando la lista se termina sin nadie. La revisión de avisos al Coordinador
 * insiste, avisa al respaldo y escala, pero no pregunta a nadie ni manda el aviso de la búsqueda:
 * si lo hiciera, al Coordinador le llegarían dos avisos por el mismo hecho, y a los Asistentes, dos
 * preguntas por el mismo turno de guardia.
 *
 * Lo que se sostiene, con la convocatoria confirmada y sin confirmar:
 *   1. LA REVISIÓN NO LEE EL ORDEN DE LA BÚSQUEDA, NO ANOTA NINGUNA BÚSQUEDA Y NO MANDA CORREOS.
 *   2. CONTROL: LA REVISIÓN SÍ LEYÓ EL PEDIDO DE RELEVO. Sin este caso, una revisión que no mirara
 *      nada pasaría la prueba.
 *
 * Datos inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const ZONA = 'America/Argentina/Buenos_Aires';
const INCIDENTE = '66666666-6666-4666-8666-666666666666';
const TURNO_GUARDIA = '77777777-7777-4777-8777-777777777777';
const MS_POR_MINUTO = 60 * 1000;

/** Qué contesta la base a cada `MÉTODO /ruta`. Sin preparar, vacío. */
const respuestas = new Map();
/** Lo que se prepara para que la base conteste con un error. */
const FALLA = Symbol('falla');
let llamadas = [];

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const direccion = new URL(req.url, 'http://interno');
    const clave = `${req.method} ${direccion.pathname}`;
    llamadas.push({ clave, filtros: direccion.searchParams, cuerpo: crudo ? JSON.parse(crudo) : null });

    const preparada = respuestas.get(clave);
    const valor = typeof preparada === 'function' ? preparada(direccion.searchParams) : (preparada ?? []);
    if (valor === FALLA) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'falla inventada de la base' }));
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

// Los correos no salen de verdad: se cuentan.
process.env.RESEND_API_KEY = 'clave-de-prueba';
process.env.REMITENTE_AVISOS = 'avisos@ejemplo.test';
const fetchDeVerdad = globalThis.fetch;
let correos = [];
globalThis.fetch = (url, opciones) => {
  if (String(url).startsWith('https://api.resend.com/')) {
    correos.push(opciones?.body ? JSON.parse(opciones.body) : null);
    return Promise.resolve(new Response(JSON.stringify({ id: 'correo-de-prueba' }), { status: 200 }));
  }
  return fetchDeVerdad(url, opciones);
};

const { adentro, PRESTADORA_DE_PRUEBA } = await import('../../__tests__/adentroDeUnaPrestadora.js');
const modulo = await import('../revisarNotificacionesCoordinador.js');
const { alContestar, avanzarConvocatoria, avisarCierre } = await import('../convocatoriaDeRelevo.js');
const revisarNotificacionesCoordinador = adentro(modulo.revisarNotificacionesCoordinador);

const errorDeVerdad = console.error;
console.error = () => {};

after(() => {
  console.error = errorDeVerdad;
  globalThis.fetch = fetchDeVerdad;
  baseFalsa.close();
});

beforeEach(() => {
  respuestas.clear();
  llamadas = [];
  correos = [];
});

/** Las veces que la revisión anotó a alguien como consultado para cubrir el relevo. */
const anotacionesDeUnaBusqueda = () => llamadas.filter(
  (l) => l.clave === 'POST /rest/v1/consultas_de_relevo',
);

/** Las veces que la revisión leyó el orden y el texto de la búsqueda vieja. */
const lecturasDelOrdenViejo = () => llamadas.filter((l) => l.clave === 'GET /rest/v1/configuracion_escalada_relevo');

function prepararVuelta() {
  const ahora = Date.now();
  respuestas.set('GET /rest/v1/prestadoras', [{ id: PRESTADORA_DE_PRUEBA, zona_horaria: ZONA, idioma: 'es-AR' }]);
  respuestas.set('GET /rest/v1/configuracion_escalada_coordinador', [
    {
      prestadora_id: PRESTADORA_DE_PRUEBA,
      umbrales_premura: [],
      minutos_antes_backup: null,
      coordinador_backup_id: null,
      fase_automatica_activa: true,
      minutos_antes_fase_automatica: 10,
    },
  ]);
  respuestas.set('GET /rest/v1/incidentes_relevo', [
    {
      id: INCIDENTE,
      turno_guardia_entrante_id: TURNO_GUARDIA,
      nivel_actual: 1,
      iniciado_at: new Date(ahora - 30 * MS_POR_MINUTO).toISOString(),
      // La insistencia de rutina acaba de salir: lo que se mira es sólo el aviso de la fase.
      ultima_notificacion_at: new Date(ahora).toISOString(),
      veces_notificado: 1,
      backup_notificado_at: null,
    },
  ]);
  // Un turno de guardia que termina mañana: el incidente sigue abierto.
  const manana = new Date(ahora + 24 * 60 * MS_POR_MINUTO).toISOString().slice(0, 10);
  respuestas.set('GET /rest/v1/turnos_guardia', [
    { id: TURNO_GUARDIA, fecha: manana, hora_inicio: '08:00', hora_fin: '20:00', dias_hasta_el_fin: 0, paciente_id: null, servicio_id: null },
  ]);
  respuestas.set('PATCH /rest/v1/incidentes_relevo', [{ id: INCIDENTE }]);
  respuestas.set('GET /rest/v1/configuracion_notificaciones', [
    { emails: ['coordinacion@ejemplo.test'], activo: true, whatsapp_activo: false, notificar_cliente: false },
  ]);
}

describe('la revisión de avisos al Coordinador no sale a buscar relevo', () => {
  it('con la búsqueda automática encendida', async () => {
    prepararVuelta();
    await revisarNotificacionesCoordinador();
    assert.ok(
      llamadas.some((l) => l.clave === 'GET /rest/v1/incidentes_relevo'),
      'la revisión no leyó el pedido de relevo: la prueba no mira nada',
    );
    assert.equal(lecturasDelOrdenViejo().length, 0);
    assert.equal(anotacionesDeUnaBusqueda().length, 0);
    assert.equal(correos.length, 0);
  });
});

const ASISTENTE = '88888888-8888-4888-8888-888888888888';
const CONSULTA = '99999999-9999-4999-8999-999999999999';
const DOCUMENTOS = 'POST /rest/v1/rpc/documentos_que_bloquean_a_los_asistentes';

/** Antes de cada mensaje a un Asistente se busca su teléfono: eso es lo que se cuenta. */
const mensajesAlAsistente = () => llamadas.filter(
  (l) => l.clave === 'GET /rest/v1/asistentes' && l.filtros.get('select') === 'telefono',
);

describe('el aviso de que el pedido se cerró', () => {
  beforeEach(() => {
    respuestas.set('GET /rest/v1/consultas_de_relevo', [{ id: CONSULTA, asistente_id: ASISTENTE }]);
  });

  it('le llega a quien marcó esta llamada', async () => {
    respuestas.set('PATCH /rest/v1/consultas_de_relevo', [{ id: CONSULTA, asistente_id: ASISTENTE }]);
    assert.equal(await avisarCierre(PRESTADORA_DE_PRUEBA, INCIDENTE), 1);
    assert.equal(mensajesAlAsistente().length, 1);
    const marca = llamadas.find((l) => l.clave === 'PATCH /rest/v1/consultas_de_relevo');
    assert.equal(marca.filtros.get('avisado_del_cierre_at'), 'is.null');
  });

  it('si otro cierre ya la marcó, no se avisa de nuevo', async () => {
    respuestas.set('PATCH /rest/v1/consultas_de_relevo', []);
    assert.equal(await avisarCierre(PRESTADORA_DE_PRUEBA, INCIDENTE), 0);
    assert.equal(mensajesAlAsistente().length, 0);
  });

  it('si no se puede marcar, no se avisa: queda para la próxima vuelta', async () => {
    respuestas.set('PATCH /rest/v1/consultas_de_relevo', FALLA);
    await assert.rejects(avisarCierre(PRESTADORA_DE_PRUEBA, INCIDENTE));
    assert.equal(mensajesAlAsistente().length, 0);
  });
});

describe('la convocatoria que sigue', () => {
  let resuelto;
  beforeEach(() => {
    prepararVuelta();
    resuelto = null;
    const manana = new Date(Date.now() + 24 * 60 * MS_POR_MINUTO).toISOString().slice(0, 10);
    respuestas.set('GET /rest/v1/turnos_guardia', [
      { id: TURNO_GUARDIA, fecha: manana, hora_inicio: '08:00', hora_fin: '20:00', dias_hasta_el_fin: 0, paciente_id: null, servicio_id: null, asistente_id: null },
    ]);
    respuestas.set('GET /rest/v1/configuracion_escalada_coordinador', [
      { fase_automatica_activa: true, minutos_antes_fase_automatica: 0, orden_de_llamado: ['padron'], modo_de_convocatoria: 'de_a_uno', minutos_para_responder: 5 },
    ]);
    respuestas.set('GET /rest/v1/incidentes_relevo', () => [{
      id: INCIDENTE, prestadora_id: PRESTADORA_DE_PRUEBA, turno_guardia_entrante_id: TURNO_GUARDIA,
      iniciado_at: new Date(Date.now() - 30 * MS_POR_MINUTO).toISOString(), resuelto_at: resuelto, convocatoria_sin_nadie_at: null,
    }]);
    respuestas.set('GET /rest/v1/asistentes', [
      { id: ASISTENTE, prestadora_id: PRESTADORA_DE_PRUEBA, nombre: 'Relevo Inventado', estado: 'activo', cuenta_desactivada: false, disponible: true },
    ]);
  });

  it('control: con el pedido abierto, le pregunta al primero', async () => {
    await avanzarConvocatoria(PRESTADORA_DE_PRUEBA, INCIDENTE);
    assert.equal(anotacionesDeUnaBusqueda().length, 1);
  });

  it('si el pedido se resolvió mientras se armaba la lista, no le pregunta a nadie', async () => {
    respuestas.set('GET /rest/v1/personal_emergencia', () => {
      resuelto = new Date().toISOString();
      return [];
    });
    assert.equal(await avanzarConvocatoria(PRESTADORA_DE_PRUEBA, INCIDENTE), 'nada');
    assert.equal(anotacionesDeUnaBusqueda().length, 0);
  });

  it('a quien le faltan documentos no se le pregunta', async () => {
    respuestas.set(DOCUMENTOS, [{ asistente_id: ASISTENTE, documentos: ['Constancia Inventada'] }]);
    await avanzarConvocatoria(PRESTADORA_DE_PRUEBA, INCIDENTE);
    assert.equal(anotacionesDeUnaBusqueda().length, 0);
  });

  for (const [que, clave, select] of [
    ['la consulta', 'GET /rest/v1/consultas_de_relevo', 'id,asistente_id,minutos_que_indica,incidente_id'],
    ['el Asistente', 'GET /rest/v1/asistentes', 'nombre'],
  ]) {
    it(`un «sí» con ${que} sin poder leerse se informa como falla`, async () => {
      const consulta = { id: CONSULTA, asistente_id: ASISTENTE, incidente_id: INCIDENTE, respuesta: 'disponible', minutos_que_indica: 20, descartada_at: null };
      respuestas.set('GET /rest/v1/consultas_de_relevo', [consulta]);
      const normal = respuestas.get(clave);
      respuestas.set(clave, (filtros) => (filtros.get('select') === select ? FALLA : normal));
      await assert.rejects(
        alContestar({ prestadoraId: PRESTADORA_DE_PRUEBA, consultaId: CONSULTA, incidenteId: INCIDENTE, respuesta: 'disponible' }),
      );
    });
  }
});

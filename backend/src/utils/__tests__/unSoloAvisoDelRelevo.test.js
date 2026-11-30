process.env.TZ = 'UTC';

/**
 * Que al Coordinador le llegue un solo aviso por cada hecho del relevo que no llega.
 *
 *   npm test --prefix backend
 *
 * POR QUÉ EXISTE ESTA PRUEBA. Hay dos procesos que salen a buscar quién cubre un relevo: la fase
 * automática vieja, que corre adentro de la revisión de avisos al Coordinador, y la convocatoria de
 * relevos nueva. Las dos le avisan a quien coordina. Con la convocatoria confirmada por la
 * Prestadora, la que lleva la alarma es la nueva, y la vieja no tiene que avisar nada: si avisara,
 * al Coordinador le llegarían dos avisos por el mismo hecho.
 *
 * Lo que se sostiene:
 *   1. CON LA CONVOCATORIA A CARGO, LA REVISIÓN NO MANDA EL AVISO DE LA FASE VIEJA, ni lo anota.
 *   2. CONTROL: SIN LA CONVOCATORIA CONFIRMADA, EL AVISO DE LA FASE VIEJA SALE UNA VEZ. Sin este
 *      caso, una revisión que no avisara nunca pasaría la prueba.
 *   3. EN CADA CONFIGURACIÓN, A LO SUMO UNO DE LOS DOS PROCESOS ESTÁ A CARGO. Si alguna vez la
 *      condición de uno y la del otro se despegan, la prueba falla.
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
const revisarNotificacionesCoordinador = adentro(modulo.revisarNotificacionesCoordinador);
const { laConvocatoriaLlevaLaAlarma } = modulo;
const { proximoPaso } = await import('../convocatoriaDeRelevo.js');
const { mensajeDelSistema } = await import('../../i18n/avisos.js');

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

const ASUNTO_DE_LA_FASE_VIEJA = mensajeDelSistema('incidente_relevo_fase_automatica', 'es-AR', {}).asunto;

/** Los correos al Coordinador que cuentan la fase automática vieja. */
const avisosDeLaFaseVieja = () => correos.filter((c) => c?.subject === ASUNTO_DE_LA_FASE_VIEJA);

/** Las veces que la revisión anotó que salió el aviso de la fase vieja. */
const anotacionesDeLaFaseVieja = () => llamadas.filter(
  (l) => l.clave === 'PATCH /rest/v1/incidentes_relevo' && l.cuerpo?.fase_automatica_notificada_at,
);

function prepararVuelta({ relevoConfirmado }) {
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
      relevo_confirmado_at: relevoConfirmado ? new Date(ahora - 24 * 60 * MS_POR_MINUTO).toISOString() : null,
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
      fase_automatica_notificada_at: null,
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
  // La fase vieja, si corre, no encuentra el nivel cargado: igual avisa.
  respuestas.set('GET /rest/v1/configuracion_escalada_relevo', []);
}

describe('el aviso de la fase automática vieja', () => {
  it('con la convocatoria de relevos a cargo de la alarma, no sale ni se anota', async () => {
    prepararVuelta({ relevoConfirmado: true });
    await revisarNotificacionesCoordinador();
    assert.equal(avisosDeLaFaseVieja().length, 0);
    assert.equal(anotacionesDeLaFaseVieja().length, 0);
  });

  it('control: sin la convocatoria confirmada, sale una sola vez', async () => {
    prepararVuelta({ relevoConfirmado: false });
    await revisarNotificacionesCoordinador();
    assert.equal(anotacionesDeLaFaseVieja().length, 1);
    assert.equal(avisosDeLaFaseVieja().length, 1);
  });
});

describe('quién lleva la alarma', () => {
  const incidente = { id: INCIDENTE, iniciado_at: new Date(Date.now() - 30 * MS_POR_MINUTO).toISOString(), resuelto_at: null };

  for (const activa of [true, false]) {
    for (const confirmado of [true, false]) {
      it(`encendida: ${activa}, confirmada: ${confirmado}; avisa a lo sumo uno de los dos procesos`, () => {
        const config = {
          fase_automatica_activa: activa,
          relevo_confirmado_at: confirmado ? '2026-01-01T00:00:00.000Z' : null,
          convocatoria_arranque: 'siempre',
          convocatoria_modo: 'de_a_uno',
          orden_de_llamado: ['emergencia'],
        };
        const actuaLaNueva = proximoPaso({ config, incidente }).tipo !== 'nada';
        const actuaLaVieja = activa && !laConvocatoriaLlevaLaAlarma(config);
        assert.equal(laConvocatoriaLlevaLaAlarma(config), actuaLaNueva);
        assert.ok(!(actuaLaNueva && actuaLaVieja), 'los dos procesos le avisarían al Coordinador');
      });
    }
  }
});

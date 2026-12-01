/**
 * Que la alarma grave de una guardia sin cerrar salga aunque la insistencia no haya podido salir.
 *
 *   npm test --prefix backend
 *
 * POR QUÉ EXISTE ESTA PRUEBA. Cada guardia sin cerrar tiene cuatro avisos en la misma vuelta: la
 * insistencia a quien coordina, el aviso al respaldo, la escalada y la alarma grave. Cuando el
 * despachante de correo rechazaba la insistencia —con el cupo diario agotado—, el rechazo cortaba la
 * guardia entera y los avisos que venían detrás no salían en esa vuelta. Lo que tiene que sostenerse:
 *
 *   1. CON LA INSISTENCIA RECHAZADA, LA ALARMA GRAVE SALE IGUAL en la misma vuelta: queda anotada y
 *      se intenta mandar.
 *   2. EL RECHAZO QUEDA DICHO en el registro del servidor, con el nombre del aviso que no salió.
 *
 * Con el sistema roto —un rechazo que corta la guardia— la alarma grave no se anota y la prueba
 * falla. Datos inventados, como manda CLAUDE.md §6.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const TURNO_GUARDIA = '33333333-3333-4333-8333-333333333333';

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
    const cuerpo = typeof preparada === 'function' ? preparada(direccion.searchParams) : (preparada ?? []);
    const unoSolo = (req.headers.accept || '').includes('vnd.pgrst.object+json');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(unoSolo && Array.isArray(cuerpo) ? cuerpo[0] ?? null : cuerpo));
  });
});

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;
prepararCredencialDePrueba();

// El despachante de correo, de mentira: rechaza todo, como con el cupo diario agotado.
process.env.RESEND_API_KEY = 'clave-de-prueba';
process.env.REMITENTE_AVISOS = 'avisos@ejemplo.test';
let correosIntentados = [];
const fetchDeVerdad = globalThis.fetch;
globalThis.fetch = async (url, opciones) => {
  if (String(url).startsWith('https://api.resend.com/')) {
    correosIntentados.push(JSON.parse(opciones?.body ?? '{}').subject ?? '');
    return new Response(JSON.stringify({ name: 'daily_quota_exceeded' }), { status: 429 });
  }
  return fetchDeVerdad(url, opciones);
};

// Después de las variables de entorno: la conexión se arma al importar.
const { adentro, PRESTADORA_DE_PRUEBA } = await import('../../__tests__/adentroDeUnaPrestadora.js');
const { revisarNotificacionesCoordinador } = await import('../revisarNotificacionesCoordinador.js');
const unaVuelta = adentro(revisarNotificacionesCoordinador);

const errorDeVerdad = console.error;
const avisosDelServidor = [];
console.error = (...partes) => avisosDelServidor.push(partes.join(' '));

after(() => {
  console.error = errorDeVerdad;
  globalThis.fetch = fetchDeVerdad;
  baseFalsa.close();
});

beforeEach(() => {
  respuestas.clear();
  llamadas = [];
  correosIntentados = [];
  avisosDelServidor.length = 0;
});

function prepararLaPrestadora() {
  respuestas.set('GET /rest/v1/configuracion_escalada_coordinador', [{
    prestadora_id: PRESTADORA_DE_PRUEBA,
    umbrales_premura: [{ hasta_minutos: 60, intervalo_minutos: 10 }],
    minutos_antes_backup: 30,
    coordinador_backup_id: null,
    minutos_gracia_cierre_turno_guardia: 15,
    horas_antes_aviso_grave_sin_cerrar: 4,
    minutos_antes_todos_los_coordinadores: null,
  }]);
  respuestas.set('GET /rest/v1/prestadoras', [{ zona_horaria: 'America/Argentina/Buenos_Aires', pais: 'AR' }]);
  respuestas.set('GET /rest/v1/configuracion_prestadora', [{ email: 'coordinacion@ejemplo.test' }]);
  // Una guardia de hace meses que nadie cerró ni avisó: le tocan la insistencia y la alarma grave.
  respuestas.set('GET /rest/v1/turnos_guardia', [{
    id: TURNO_GUARDIA,
    fecha: '2026-01-10',
    hora_inicio: '08:00',
    hora_fin: '16:00',
    dias_hasta_el_fin: 0,
    paciente_id: null,
    checkout_at: null,
    aviso_sin_cerrar_at: null,
    aviso_sin_cerrar_veces: 0,
    aviso_sin_cerrar_backup_at: null,
    aviso_sin_cerrar_grave_at: null,
    asistentes: { nombre: 'Asistente de prueba' },
  }]);
  respuestas.set('PATCH /rest/v1/turnos_guardia', [{ id: TURNO_GUARDIA }]);
}

const anotados = () => llamadas
  .filter((l) => l.clave === 'PATCH /rest/v1/turnos_guardia')
  .map((l) => l.cuerpo);

describe('guardia sin cerrar con la insistencia rechazada', () => {
  it('la alarma grave se anota y se intenta mandar en la misma vuelta', async () => {
    prepararLaPrestadora();
    await unaVuelta();

    const cambios = anotados();
    assert.ok(cambios.some((c) => 'aviso_sin_cerrar_at' in c), 'la insistencia se anota');
    assert.ok(cambios.some((c) => 'aviso_sin_cerrar_grave_at' in c), 'la alarma grave se anota aunque la insistencia rebotó');
    // Dos correos intentados: la insistencia, que rebotó, y la alarma grave.
    assert.equal(correosIntentados.length, 2);
  });

  it('el rechazo queda dicho, con el aviso que no salió y la guardia', async () => {
    prepararLaPrestadora();
    await unaVuelta();

    assert.ok(
      avisosDelServidor.some((a) => a.includes('No salió la insistencia de guardia sin cerrar') && a.includes(TURNO_GUARDIA)),
      avisosDelServidor.join('\n'),
    );
  });
});

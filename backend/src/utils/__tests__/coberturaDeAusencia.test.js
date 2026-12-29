/**
 * Que la cobertura de un turno fijo siga a la ausencia, y que devolverle el turno al titular no se
 * lleve lo que ya pasó.
 *
 *   npm test --prefix backend
 *
 * Lo que tiene que garantizar:
 *
 *   1. HASTA DÓNDE SE CUBRE. Con fecha prevista por delante, o con la vuelta anotada, hasta la fecha
 *      de fin. Con la prevista pasada y sin vuelta, hasta pasado mañana: la cobertura sigue sin
 *      inventar un fin.
 *   2. DEVOLVER AL TITULAR mueve de vuelta los turnos de guardia programados desde el día pedido, borra su
 *      constancia de sustitución y no toca las anteriores.
 *   3. EL TRABAJO PROGRAMADO TRABAJA EN LA PRESTADORA QUE RECIBE: cada consulta sale atada a ella.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const PRESTADORA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const TITULAR = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const COBERTURA = 'cccccccc-cccc-cccc-cccc-cccccccccccc';

const respuestas = new Map();
let llamadas = [];
/** Cuál de los pedidos rechaza la base, o `null`. */
let falla = null;

/**
 * La Prestadora certificada, y su zona horaria cuando se la piden sola: esa consulta espera una
 * fila y no una lista.
 */
function prestadoraEnBuenosAires(filtros) {
  if (filtros.get('select') === 'zona_horaria') return { zona_horaria: 'America/Argentina/Buenos_Aires' };
  return [{ id: PRESTADORA }];
}

/** Lo que dice adentro una credencial, o `null` si no se puede leer. */
function leerCredencial(autorizacion) {
  try {
    return JSON.parse(Buffer.from(autorizacion.replace('Bearer ', '').split('.')[1], 'base64url').toString());
  } catch {
    return null;
  }
}

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const direccion = new URL(req.url, 'http://interno');
    const clave = `${req.method} ${direccion.pathname}`;
    llamadas.push({
      clave,
      filtros: direccion.searchParams,
      cuerpo: crudo ? JSON.parse(crudo) : null,
      credencial: leerCredencial(req.headers.authorization ?? ''),
    });
    if (falla?.(llamadas.at(-1))) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'la base no contestó' }));
      return;
    }
    const preparada = respuestas.get(clave);
    const valor = typeof preparada === 'function' ? preparada(direccion.searchParams) : (preparada ?? []);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(valor));
  });
});

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;
prepararCredencialDePrueba();

const { conexionDe } = await import('../../__tests__/adentroDeUnaPrestadora.js');
const supabase = conexionDe();
const { aplicarReemplazoAceptado, hastaDondeCubrir,devolverAlTitular, extenderCoberturasDeAusencia } = await import('../coberturaDeAusencia.js');

after(() => baseFalsa.close());

beforeEach(() => {
  respuestas.clear();
  falla = null;
  llamadas = [];
});

describe('hasta dónde se cubre', () => {
  const HOY = '2026-10-10';

  it('con la fecha prevista por delante, hasta esa fecha', () => {
    assert.equal(hastaDondeCubrir({ fecha_fin: '2026-10-20', fecha_vuelta_real: null }, HOY), '2026-10-20');
  });

  it('con la vuelta anotada, hasta el día anterior a la vuelta', () => {
    assert.equal(hastaDondeCubrir({ fecha_fin: '2026-10-05', fecha_vuelta_real: '2026-10-06' }, HOY), '2026-10-05');
  });

  it('con la prevista pasada y sin vuelta, hasta pasado mañana', () => {
    assert.equal(hastaDondeCubrir({ fecha_fin: '2026-10-05', fecha_vuelta_real: null }, HOY), '2026-10-12');
  });

  it('la suspensión por documentos, sin límite hasta que termina', () => {
    const suspension = { tipo: 'suspension_por_documentos', fecha_inicio: '2026-10-01', fecha_fin: null, fecha_vuelta_real: null };
    assert.equal(hastaDondeCubrir(suspension, HOY), null);
    assert.equal(hastaDondeCubrir({ ...suspension, fecha_fin: '2026-10-09', fecha_vuelta_real: HOY }, HOY), '2026-10-09');
  });
});

describe('devolver al titular', () => {
  it('devuelve las guardias programadas desde el día pedido y borra su constancia', async () => {
    respuestas.set('GET /rest/v1/turnos_guardia_cobertura', [
      { id: 'f-1', turno_guardia_original_id: 'g-pasada' },
      { id: 'f-2', turno_guardia_original_id: 'g-futura' },
    ]);
    // La base contesta sólo las que cumplen el filtro de fecha: la pasada no vuelve.
    respuestas.set('GET /rest/v1/turnos_guardia', [{ id: 'g-futura' }]);

    const devueltas = await devolverAlTitular({
      db: supabase,
      cobertura: { id: COBERTURA, prestadora_id: PRESTADORA },
      titularId: TITULAR,
      desde: '2026-10-10',
    });

    assert.deepEqual(devueltas, ['g-futura']);
    const lectura = llamadas.find((l) => l.clave === 'GET /rest/v1/turnos_guardia');
    assert.equal(lectura.filtros.get('fecha'), 'gte.2026-10-10');
    assert.equal(lectura.filtros.get('estado'), 'eq.programada');

    const cambios = llamadas.filter((l) => l.clave === 'PATCH /rest/v1/turnos_guardia');
    assert.equal(cambios.length, 1);
    assert.deepEqual(cambios[0].cuerpo, { asistente_id: TITULAR });
    assert.equal(cambios[0].filtros.get('id'), 'eq.g-futura');

    const borradas = llamadas.filter((l) => l.clave === 'DELETE /rest/v1/turnos_guardia_cobertura');
    assert.equal(borradas.length, 1);
    assert.equal(borradas[0].filtros.get('id'), 'eq.f-2');
  });
});

describe('el reemplazo aceptado', () => {
  it('si no se puede anotar el aviso, los turnos de guardia quedan cubiertos y la falla se registra', async (t) => {
    const registro = t.mock.method(console, 'error', () => {});
    respuestas.set('GET /rest/v1/coberturas_de_ausencia', [
      {
        id: COBERTURA,
        prestadora_id: PRESTADORA,
        serie_id: 'serie-1',
        asistente_sustituto_id: 'sustituto-1',
        ausencias: { id: 'ausencia-1', asistente_id: TITULAR, fecha_inicio: '2026-10-10', fecha_fin: '2026-10-12', fecha_vuelta_real: null },
      },
    ]);
    respuestas.set('GET /rest/v1/turnos_guardia', [{ id: 'g-1', prestadora_id: PRESTADORA, asistente_id: TITULAR, fecha: '2026-10-11' }]);
    falla = ({ clave, cuerpo }) => clave === 'PATCH /rest/v1/turnos_guardia' && 'push_asignacion_enviado_at' in cuerpo;

    const resultado = await aplicarReemplazoAceptado({
      db: supabase, prestadoraId: PRESTADORA, ausenciaId: 'ausencia-1', sustitutoId: 'sustituto-1', hoy: '2026-10-10',
    });

    assert.deepEqual(resultado, { cubiertas: ['g-1'], titularId: TITULAR });
    assert.ok(registro.mock.calls.some((c) => c.arguments.join(' ').includes('la base no contestó')));
  });
});

describe('el trabajo programado', () => {
  it('lee las coberturas de la Prestadora que recibe, y de ninguna otra', async () => {
    respuestas.set('GET /rest/v1/prestadoras', prestadoraEnBuenosAires);

    await extenderCoberturasDeAusencia(PRESTADORA);

    const lecturas = llamadas.filter((l) => l.clave === 'GET /rest/v1/coberturas_de_ausencia');
    assert.deepEqual(lecturas.map((l) => l.filtros.get('prestadora_id')), [`eq.${PRESTADORA}`]);
  });

  it('todo va con la credencial del trabajo de esa Prestadora', async () => {
    respuestas.set('GET /rest/v1/prestadoras', prestadoraEnBuenosAires);
    respuestas.set('GET /rest/v1/coberturas_de_ausencia', [
      {
        id: COBERTURA,
        prestadora_id: PRESTADORA,
        serie_id: 'serie-1',
        asistente_sustituto_id: 'sustituto-1',
        ausencias: { id: 'ausencia-1', asistente_id: TITULAR, fecha_inicio: '2026-01-01', fecha_fin: null, fecha_vuelta_real: '2026-01-05' },
      },
    ]);

    await extenderCoberturasDeAusencia(PRESTADORA);

    const deLaPrestadora = llamadas;
    assert.ok(deLaPrestadora.some((l) => l.clave === 'GET /rest/v1/turnos_guardia_cobertura'), 'no llegó a devolver al titular');
    for (const llamada of deLaPrestadora) {
      assert.equal(llamada.credencial?.role, 'trabajo_sin_persona', `${llamada.clave} fue con otra credencial`);
      assert.equal(llamada.credencial.prestadora_id, PRESTADORA, `${llamada.clave} fue fuera de la Prestadora`);
    }
  });
});

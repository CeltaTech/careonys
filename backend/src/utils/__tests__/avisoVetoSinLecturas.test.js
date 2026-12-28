/**
 * Si no se puede leer a quién avisarle de un veto, o a quién coordina un equipo, no se calla.
 *
 *   npm test --prefix backend
 *
 * La base es de mentira y contesta por HTTP. Datos inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const PRESTADORA = '11111111-1111-1111-1111-111111111111';
const COORDINADOR = '22222222-2222-2222-2222-222222222222';
const SERVICIO = '33333333-3333-3333-3333-333333333333';

/** El `MÉTODO /ruta` que la base rechaza, o `null`. */
let falla = null;
const RESPUESTAS = {
  'GET /rest/v1/prestadoras': [{ pais: 'AR', zona_horaria: 'America/Argentina/Buenos_Aires' }],
  'GET /rest/v1/servicios': [{ etiqueta: 'Servicio inventado' }],
};

const baseFalsa = createServer((req, res) => {
  req.resume();
  req.on('end', () => {
    const clave = `${req.method} ${new URL(req.url, 'http://interno').pathname}`;
    const valor = RESPUESTAS[clave] ?? [];
    const unoSolo = (req.headers.accept || '').includes('vnd.pgrst.object+json');
    res.writeHead(clave === falla ? 400 : 200, { 'Content-Type': 'application/json' });
    if (clave === falla) res.end(JSON.stringify({ message: 'la base no contestó' }));
    else res.end(JSON.stringify(unoSolo && Array.isArray(valor) ? valor[0] ?? null : valor));
  });
});
await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;
prepararCredencialDePrueba();

const { avisarElVeto } = await import('../avisoVetoDeDecision.js');

after(() => baseFalsa.close());
beforeEach(() => {
  falla = null;
});

describe('el aviso de un veto al Coordinador', () => {
  const avisar = () => avisarElVeto(PRESTADORA, {
    decidida_por: COORDINADOR, decidida_at: '2026-03-01T12:00:00Z', servicio_id: SERVICIO,
  }, 'Motivo inventado');

  it('si no se puede leer al Coordinador, queda registrado que el aviso no salió', async (t) => {
    const registro = t.mock.method(console, 'error', () => {});
    falla = 'GET /rest/v1/usuarios';
    await avisar();
    const escrito = registro.mock.calls.map((c) => c.arguments.join(' '));
    assert.ok(escrito.some((e) => e.includes('el aviso al Coordinador no salió') && e.includes('la base no contestó')), escrito.join('\n'));
  });

  it('si no se puede leer el Servicio, queda registrado', async (t) => {
    const registro = t.mock.method(console, 'error', () => {});
    falla = 'GET /rest/v1/servicios';
    await avisar();
    assert.ok(registro.mock.calls.some((c) => c.arguments.join(' ').includes('la base no contestó')));
  });
});

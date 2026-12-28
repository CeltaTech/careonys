/**
 * La configuración de un aviso: una lectura que falla queda registrada y no se confunde con un
 * aviso sin configurar.
 *
 *   npm test --prefix backend
 *
 * La base es de mentira y contesta por HTTP. Datos inventados.
 */
import { strict as assert } from 'node:assert';
import { after, it } from 'node:test';
import { createServer } from 'node:http';

const PRESTADORA = '11111111-1111-1111-1111-111111111111';
let falla = false;

const baseFalsa = createServer((req, res) => {
  req.resume();
  req.on('end', () => {
    res.writeHead(falla ? 400 : 200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(falla ? { message: 'la base no contestó' } : []));
  });
});
await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;

const { configuracionEvento } = await import('../email.js');

after(() => baseFalsa.close());

it('si la lectura falla devuelve null y lo registra', async (t) => {
  const registro = t.mock.method(console, 'error', () => {});
  falla = true;
  assert.equal(await configuracionEvento('evento_inventado', PRESTADORA), null);
  const textos = registro.mock.calls.map((c) => c.arguments.join(' '));
  assert.ok(textos.some((x) => x.includes('evento_inventado') && x.includes('la base no contestó')));
});

it('sin fila devuelve null y no registra nada', async (t) => {
  const registro = t.mock.method(console, 'error', () => {});
  falla = false;
  assert.equal(await configuracionEvento('evento_inventado', PRESTADORA), null);
  assert.equal(registro.mock.callCount(), 0);
});

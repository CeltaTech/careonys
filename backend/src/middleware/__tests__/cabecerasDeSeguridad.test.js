import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

import { cabecerasDeSeguridad } from '../cabecerasDeSeguridad.js';

test('toda respuesta lleva las cabeceras de seguridad, y una ruta puede cambiar la suya', async () => {
  const app = express();
  app.use(cabecerasDeSeguridad);
  app.get('/datos', (_req, res) => res.json({}));
  app.get('/en-vivo', (_req, res) => res.set('Cache-Control', 'no-cache').json({}));
  const servidor = app.listen(0);
  await new Promise((listo) => servidor.once('listening', listo));
  const direccion = `http://127.0.0.1:${servidor.address().port}`;
  try {
    for (const ruta of ['/datos', '/no-existe']) {
      const { headers } = await fetch(`${direccion}${ruta}`);
      assert.match(headers.get('strict-transport-security'), /max-age=31536000/);
      assert.equal(headers.get('x-content-type-options'), 'nosniff');
      assert.equal(headers.get('x-frame-options'), 'DENY');
      assert.match(headers.get('content-security-policy'), /default-src 'none'/);
      assert.equal(headers.get('cache-control'), 'no-store');
    }
    assert.equal((await fetch(`${direccion}/en-vivo`)).headers.get('cache-control'), 'no-cache');
  } finally {
    servidor.close();
  }
});

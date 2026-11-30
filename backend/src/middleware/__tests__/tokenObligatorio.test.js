/**
 * El token es obligatorio en el Panel: sin él, la puerta del Panel no deja pasar ningún pedido,
 * salvo el de salir.
 *
 *   node --test src/middleware/__tests__/tokenObligatorio.test.js
 *
 * El token es el número de 6 cifras que muestra una aplicación del teléfono. Quien lo escribió
 * trae una sesión de segundo nivel; quien entró sólo con la contraseña, una de primer nivel.
 *
 * La base es de mentira: contesta la cuenta de quien pide y anota todo lo demás que se le pide.
 * Con el sistema roto —la puerta que no mira el nivel, o que lo mira sólo cuando viene— las
 * pruebas dan al revés.
 *
 * Datos inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';

const PERSONA = '66666666-6666-6666-6666-666666666666';
const PRESTADORA = '77777777-7777-7777-7777-777777777777';

let llamadas = [];
let perfil = null;

const baseFalsa = createServer((req, res) => {
  const url = new URL(req.url, 'http://interno');
  res.setHeader('Content-Type', 'application/json');
  if (url.pathname === '/auth/v1/user') {
    res.end(JSON.stringify({ id: PERSONA, aud: 'authenticated', role: 'authenticated' }));
    return;
  }
  llamadas.push(`${req.method} ${url.pathname}`);
  if (req.method === 'GET' && url.pathname === '/rest/v1/usuarios') {
    const unoSolo = (req.headers.accept || '').includes('vnd.pgrst.object+json');
    res.end(JSON.stringify(unoSolo ? perfil : [perfil]));
    return;
  }
  res.end(JSON.stringify([]));
});

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;
process.env.SUPABASE_ANON_KEY = 'clave-publica-de-mentira';

const { sesionDePrueba } = await import('../../__tests__/sesionDePrueba.js');
const { requiereRolPanel, requiereRolPanelAunSinToken } = await import('../requiereRolPanel.js');

after(() => {
  baseFalsa.close();
});

beforeEach(() => {
  llamadas = [];
  perfil = { rol: 'coordinador', prestadora_id: PRESTADORA, desactivada_en: null };
});

/** Pasa un pedido por la puerta y devuelve si siguió y con qué estado y cuerpo se cortó. */
async function pasar(puerta, aal) {
  const req = { method: 'POST', originalUrl: '/api/panel/x', headers: { authorization: sesionDePrueba(PERSONA, { aal }) } };
  const corte = {};
  const res = {
    statusCode: 200,
    status(codigo) { corte.estado = codigo; this.statusCode = codigo; return this; },
    json(cuerpo) { corte.cuerpo = cuerpo; return this; },
  };
  let siguio = false;
  await puerta(req, res, () => { siguio = true; });
  return { siguio, req, ...corte };
}

describe('el token es obligatorio en el Panel', () => {
  for (const aal of ['aal1', null, '']) {
    it(`una sesión de nivel ${JSON.stringify(aal)} no pasa, con su código`, async () => {
      const { siguio, estado, cuerpo } = await pasar(requiereRolPanel, aal);
      assert.equal(siguio, false);
      assert.equal(estado, 403);
      assert.equal(cuerpo.codigo, 'token_requerido');
      assert.ok(!llamadas.some((l) => l.startsWith('POST') || l.startsWith('PATCH')),
        'sin el token quedó algo escrito en la base');
    });
  }

  it('una sesión con el token pasa', async () => {
    const { siguio, req } = await pasar(requiereRolPanel, 'aal2');
    assert.equal(siguio, true);
    assert.equal(req.usuarioPanel.prestadoraId, PRESTADORA);
  });

  it('para salir alcanza con la contraseña, y no se anota una entrada', async () => {
    const { siguio, req } = await pasar(requiereRolPanelAunSinToken, 'aal1');
    assert.equal(siguio, true);
    assert.equal(req.usuarioPanel.id, PERSONA);
    assert.deepEqual(llamadas, ['GET /rest/v1/usuarios'], 'se escribió algo más que leer la cuenta');
  });

  it('una cuenta desactivada no pasa ni para salir', async () => {
    perfil = { ...perfil, desactivada_en: '2027-01-01T00:00:00Z' };
    const { siguio, estado } = await pasar(requiereRolPanelAunSinToken, 'aal1');
    assert.equal(siguio, false);
    assert.equal(estado, 403);
  });
});

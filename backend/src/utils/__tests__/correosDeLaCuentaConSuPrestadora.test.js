/**
 * Los correos de activar la cuenta y de restablecer la contraseña salen a nombre de la Prestadora.
 *
 *   npm test --prefix backend
 *
 * QUÉ SE PRUEBA. Cada Prestadora manda desde su propia dirección, con su nombre, y las respuestas
 * van a su correo de contacto (`docs/MARCA.md`). El correo que se manda sin decir de qué Prestadora
 * es sale igual, pero desde la dirección común y sin dirección de respuesta: no falla nada y nadie
 * se entera. Por eso la última prueba lee todos los envíos del backend y exige que cada uno lo diga.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const PRESTADORA = '11111111-1111-4111-8111-111111111111';
const CUENTA = '33333333-3333-4333-8333-333333333333';

let casilla;

const baseFalsa = createServer((req, res) => {
  req.resume();
  req.on('end', () => {
    const { pathname } = new URL(req.url, 'http://interno');
    let filas = [];
    if (pathname === '/rest/v1/prestadoras') filas = [{ nombre_fantasia: 'Cuidar del Sur', logo_url: null, casilla_envio: casilla }];
    if (pathname === '/rest/v1/configuracion_prestadora') filas = [{ dominio: 'cuidardelsur', email: 'contacto@ejemplo.test' }];
    if (pathname === '/rest/v1/tokens_activacion_cuenta') filas = [{ id: 'enlace-inventado' }];
    const unoSolo = (req.headers.accept || '').includes('vnd.pgrst.object+json');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(unoSolo ? (filas[0] ?? null) : filas));
  });
});

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;
process.env.PWA_CLIENTES_URL = 'https://clientes.ejemplo.test';
process.env.RESEND_API_KEY = 'inventada';
process.env.REMITENTE_AVISOS = 'avisos@ejemplo.test';
prepararCredencialDePrueba();

const fetchOriginal = globalThis.fetch;
let mandados = [];
globalThis.fetch = async (url, opciones) => {
  if (!String(url).includes('api.resend.com')) return fetchOriginal(url, opciones);
  mandados.push(JSON.parse(opciones.body));
  return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
};

const { enviarActivacionCuenta } = await import('../activacionCuenta.js');
const { emitirElEnlaceYAvisar } = await import('../recuperacionDeClave.js');

after(() => {
  globalThis.fetch = fetchOriginal;
  baseFalsa.close();
});

beforeEach(() => {
  mandados = [];
  casilla = 'cuidardelsur';
});

const CORREOS = {
  'activar la cuenta': () => enviarActivacionCuenta({
    usuarioId: CUENTA, email: 'persona@ejemplo.test', nombre: 'Persona inventada', rol: 'cliente', prestadoraId: PRESTADORA,
  }),
  'restablecer la contraseña': () => emitirElEnlaceYAvisar(
    { id: CUENTA, nombre: 'Persona inventada', rol: 'cliente', prestadora_id: PRESTADORA }, 'persona@ejemplo.test',
  ),
};

for (const [cual, mandar] of Object.entries(CORREOS)) {
  describe(`el correo de ${cual}`, () => {
    it('sale con el nombre y la dirección de la Prestadora, y las respuestas van a su contacto', async () => {
      await mandar();
      assert.equal(mandados.length, 1);
      assert.equal(mandados[0].from, '"Cuidar del Sur" <cuidardelsur@ejemplo.test>');
      assert.equal(mandados[0].reply_to, 'contacto@ejemplo.test');
      assert.deepEqual(mandados[0].to, ['persona@ejemplo.test']);
    });

    it('sin dirección propia sale de la común, igual con el nombre y las respuestas de la Prestadora', async () => {
      casilla = null;
      await mandar();
      assert.equal(mandados[0].from, '"Cuidar del Sur" <avisos@ejemplo.test>');
      assert.equal(mandados[0].reply_to, 'contacto@ejemplo.test');
    });
  });
}

/** Cada llamada a `enviarEmail`, entera: desde su paréntesis hasta el que lo cierra. */
function enviosDe(codigo) {
  return [...codigo.matchAll(/(?<!function )\benviarEmail\(/g)].map(({ index }) => {
    let fin = codigo.indexOf('(', index);
    let abiertos = 0;
    do {
      if (codigo[fin] === '(') abiertos += 1;
      if (codigo[fin] === ')') abiertos -= 1;
      fin += 1;
    } while (abiertos > 0 && fin < codigo.length);
    return codigo.slice(index, fin);
  });
}

describe('todos los correos del backend', () => {
  it('dicen de qué Prestadora son, o que no son de ninguna', () => {
    const raiz = fileURLToPath(new URL('../../', import.meta.url));
    const envios = readdirSync(raiz, { recursive: true })
      .filter((archivo) => archivo.endsWith('.js') && !archivo.includes('__tests__'))
      .flatMap((archivo) => enviosDe(readFileSync(join(raiz, archivo), 'utf8')).map((envio) => ({ archivo, envio })));
    assert.ok(envios.length > 10, 'no se encontraron los envíos: cambió la forma de llamarlos');
    assert.deepEqual(envios.filter(({ envio }) => !/\bprestadoraId\b/.test(envio)).map(({ archivo }) => archivo), []);
  });
});
